import 'server-only';
import type { MessageKey } from '@kliki/i18n';
import { DemoFileError } from '@kliki/schema';
import { z, ZodError } from 'zod';
import { demoMessages } from './action-state';
import { keyInUse } from './api-context';
import { apiErrorMessage } from './api-errors';
import { callerFor, type Caller } from './api-keys';
import { ApiProblem, operations, type Operation } from './api-operations';
import { DemoError } from './demos';
import { getT } from './i18n';
import { ImageError } from './images';
import { rateLimit } from './rate-limit';
import { BadJson, BodyTooLarge, clientAddress } from './request';
import { RuleError } from './rule-error';
import { WorkspaceError } from './workspaces';

/** What the REST routes and the MCP server share: who asks, what they may do, what went wrong. */

export const API_RATE = { max: 300, seconds: 60 } as const;

const english = (key: MessageKey) => getT()(key);

/** Known problems with a message a program's author can read. Anything else is our fault. */
export function toProblem(error: unknown): ApiProblem | null {
  if (error instanceof ApiProblem) return error;
  if (error instanceof WorkspaceError)
    return error.code === 'not_found'
      ? new ApiProblem(404, 'not_found', 'There is no such thing in this workspace.')
      : new ApiProblem(403, 'forbidden', 'The person this key belongs to may not do this.');
  if (error instanceof DemoError)
    return new ApiProblem(422, error.code, english(demoMessages[error.code]));
  if (error instanceof RuleError)
    return new ApiProblem(422, error.key.split('.').pop()!, english(error.key));
  if (error instanceof ImageError) {
    const code = `image_${error.code}`;
    return new ApiProblem(422, code, english(apiErrorMessage(code)));
  }
  if (error instanceof ZodError)
    return new ApiProblem(
      422,
      'invalid',
      error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
        .join('; '),
    );
  if (error instanceof BodyTooLarge) return new ApiProblem(413, 'too_large', 'This is too large.');
  if (error instanceof BadJson) return new ApiProblem(400, 'bad_json', 'The body is not JSON.');
  if (error instanceof DemoFileError) return new ApiProblem(422, error.code, 'Not a demo file.');
  return null;
}

/** The caller behind the request's key, or a problem to answer with. */
export async function authenticate(request: Request): Promise<Caller> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const caller = token ? await callerFor(token) : null;
  if (!caller) {
    // Only wrong keys count here, so guessing is slow and nobody else notices.
    if (token && !(await rateLimit(`api-key-wrong:${clientAddress(request)}`, 30, 300)))
      throw new ApiProblem(429, 'rate_limited', 'Too many wrong keys. Wait a few minutes.');
    throw new ApiProblem(401, 'bad_key', 'Send a valid API key as "Authorization: Bearer …".');
  }
  await countCall(caller);
  return caller;
}

export async function countCall(caller: Caller) {
  if (!(await rateLimit(`api:${caller.keyId}`, API_RATE.max, API_RATE.seconds)))
    throw new ApiProblem(429, 'rate_limited', `At most ${API_RATE.max} requests a minute.`);
}

export async function perform(caller: Caller, op: Operation, input: unknown): Promise<unknown> {
  if (!caller.scopes.includes(op.scope))
    throw new ApiProblem(403, 'missing_scope', `This key lacks the permission ${op.scope}.`);
  const parsed = op.input.parse(input);
  return keyInUse.run({ id: caller.keyId, name: caller.keyName }, () =>
    op.run(caller, parsed as never),
  );
}

const pattern = (path: string) =>
  new RegExp(`^${path.replace(/\{(\w+)\}/g, (_, name: string) => `(?<${name}>[^/]+)`)}$`);
const routes = operations.map((op) => ({ op, at: pattern(op.path) }));

export function route(method: string, path: string) {
  const here = routes.flatMap(({ op, at }) => {
    const match = at.exec(path);
    return match ? [{ op, params: { ...match.groups } }] : [];
  });
  return {
    found: here.find((r) => r.op.method === method) ?? null,
    allowed: here.map((r) => r.op.method),
  };
}

/** The OpenAPI 3.1 description, from the same list the routes come from. */
export function openApi(baseUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of operations) {
    const inPath = [...op.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    const schema = z.toJSONSchema(op.input, { io: 'input' }) as {
      properties: Record<string, object>;
      required?: string[];
    };
    const rest = Object.entries(schema.properties).filter(([name]) => !inPath.includes(name));
    const required = (schema.required ?? []).filter((name) => !inPath.includes(name));
    const reads = op.method === 'GET' || op.method === 'DELETE';
    const { $schema: _, ...answer } = z.toJSONSchema(op.output, { io: 'input' });
    (paths[op.path] ??= {})[op.method.toLowerCase()] = {
      operationId: op.name,
      summary: op.summary,
      description: `${op.description ? `${op.description}\n\n` : ''}Permission: \`${op.scope}\``,
      parameters: [
        ...inPath.map((name) => ({
          name,
          in: 'path',
          required: true,
          schema: schema.properties[name],
        })),
        ...(reads
          ? rest.map(([name, s]) => ({
              name,
              in: 'query',
              required: required.includes(name),
              schema: s,
            }))
          : []),
      ],
      ...(!reads && rest.length
        ? {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: { type: 'object', properties: Object.fromEntries(rest), required },
                },
                ...(op.name === 'add_image'
                  ? Object.fromEntries(
                      ['image/png', 'image/jpeg', 'image/webp'].map((type) => [type, {}]),
                    )
                  : {}),
              },
            },
          }
        : {}),
      responses: {
        '200': { description: 'Done', content: { 'application/json': { schema: answer } } },
        default: {
          description: 'A problem',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } },
        },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Kliki API', version: '1' },
    servers: [{ url: `${baseUrl}/api/v1` }],
    security: [{ key: [] }],
    components: {
      securitySchemes: { key: { type: 'http', scheme: 'bearer' } },
      schemas: {
        Problem: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: { code: { type: 'string' }, message: { type: 'string' } },
            },
          },
        },
      },
    },
    paths,
  };
}
