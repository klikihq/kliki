import 'server-only';
import { rateLimit } from './rate-limit';
import { deviceForToken } from './recorder';
import { clientAddress, errorResponse, jsonError } from './request';

/**
 * Wraps /api/recorder routes. They are called by the browser extension with a
 * bearer token and ignore cookies, so any origin may call them: another
 * website gains nothing without the token.
 */

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
};

function withCors(response: Response): Response {
  for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
  return response;
}

export const recorderOptions = () => withCors(new Response(null, { status: 204 }));

type Device = NonNullable<Awaited<ReturnType<typeof deviceForToken>>>;

export function openRecorderRoute(
  handler: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      if (!(await rateLimit(`recorder-connect:${clientAddress(request)}`, 20, 300)))
        return withCors(jsonError('rate_limited', 429));
      return withCors(await handler(request));
    } catch (error) {
      return withCors(errorResponse(error));
    }
  };
}

export function withRecorder<C>(
  handler: (request: Request, device: Device, context: C) => Promise<Response>,
) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      const device = token ? await deviceForToken(token) : null;
      if (!device) return withCors(jsonError('signed_out', 401));
      if (!(await rateLimit(`recorder:${device.id}`, 600, 60)))
        return withCors(jsonError('rate_limited', 429));
      return withCors(await handler(request, device, context));
    } catch (error) {
      return withCors(errorResponse(error));
    }
  };
}
