import { ApiProblem, IMAGE_BYTES } from '@/lib/api-operations';
import { API_RATE, authenticate, perform, route, toProblem } from '@/lib/api-server';
import { BadJson, readBody } from '@/lib/request';

/**
 * Version 1 of the API. Called with a key and never with cookies, so other sites gain
 * nothing by calling it from a visitor's browser.
 */

const answer = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

async function inputOf(request: Request, name: string): Promise<Record<string, unknown>> {
  if (request.method === 'GET' || request.method === 'DELETE')
    return Object.fromEntries(new URL(request.url).searchParams);
  const isImage = name === 'add_image';
  const type = request.headers.get('content-type') ?? '';
  const body = await readBody(request, isImage ? IMAGE_BYTES * 1.4 : 1024 * 1024);
  if (isImage && !type.includes('json')) return { data: Buffer.from(body).toString('base64') };
  if (!body.byteLength) return {};
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(body));
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // Told below.
  }
  throw new BadJson();
}

async function handle(request: Request, context: RouteContext<'/api/v1/[...path]'>) {
  try {
    const caller = await authenticate(request);
    const { path } = await context.params;
    const { found, allowed } = route(request.method, `/${path.join('/')}`);
    if (!found)
      throw allowed.length
        ? new ApiProblem(405, 'wrong_method', `Use ${allowed.join(' or ')} here.`)
        : new ApiProblem(404, 'no_such_address', 'There is nothing at this address.');
    const input = await inputOf(request, found.op.name);
    return answer(await perform(caller, found.op, { ...input, ...found.params }), 200);
  } catch (error) {
    const problem = toProblem(error);
    if (!problem) {
      console.error('API request failed', error);
      return answer({ error: { code: 'server', message: 'Something went wrong here.' } }, 500);
    }
    return answer({ error: { code: problem.code, message: problem.message } }, problem.status, {
      ...(problem.status === 429 ? { 'Retry-After': String(API_RATE.seconds) } : {}),
      ...(problem.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
    });
  }
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST };
