import 'server-only';
import { getAuth } from './auth';
import { errorResponse, isSameOrigin, jsonError } from './request';

type User = { id: string; email: string; name: string; sessionId: string };

/**
 * Wraps a route handler for signed-in users. Requests that change data must
 * come from this site's own pages. Rule violations become JSON errors.
 */
export function withUser<C>(
  handler: (request: Request, user: User, context: C) => Promise<Response>,
  options: { changes: boolean },
) {
  return async (request: Request, context: C): Promise<Response> => {
    if (options.changes && !isSameOrigin(request)) return jsonError('cross_site', 403);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return jsonError('signed_out', 401);
    try {
      return await handler(request, { ...session.user, sessionId: session.session.id }, context);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
