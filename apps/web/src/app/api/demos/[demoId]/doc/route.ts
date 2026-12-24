import { MAX_UPDATE_BYTES } from '@kliki/doc/server';
import { applyDocUpdate, readDocState } from '@/lib/demos';
import { withUser } from '@/lib/api';
import { jsonError, readBody } from '@/lib/request';

type Context = RouteContext<'/api/demos/[demoId]/doc'>;

const binary = (bytes: Uint8Array) =>
  new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
  });

/** The editor's document, as one Yjs update. */
export const GET = withUser<Context>(
  async (_request, user, context) => {
    const { demoId } = await context.params;
    return binary(await readDocState(user.id, demoId));
  },
  { changes: false },
);

/**
 * Saves changes. Body: 4-byte big-endian length of the update, the update,
 * then the editor's state vector. Answers with the changes the editor lacks.
 */
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const body = await readBody(request, MAX_UPDATE_BYTES + 64 * 1024);
    if (body.byteLength < 4) return jsonError('invalid', 400);
    const length = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0);
    if (length > body.byteLength - 4) return jsonError('invalid', 400);
    const update = body.subarray(4, 4 + length);
    const vector = body.subarray(4 + length);
    return binary(await applyDocUpdate(user.id, demoId, update, vector.byteLength ? vector : null));
  },
  { changes: true },
);
