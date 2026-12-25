import { withUser } from '@/lib/api';
import { readPicture } from '@/lib/assets';

/**
 * A picture at full size, for changing texts in it. It comes from this address and not from
 * the storage, because browsers don't let a page read the pixels of another site's pictures.
 */
export const GET = withUser<RouteContext<'/api/assets/[assetId]/picture'>>(
  async (_request, user, context) => {
    const { assetId } = await context.params;
    const { bytes, mime } = await readPicture(user.id, assetId);
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': mime, 'Cache-Control': 'private, no-store' },
    });
  },
  { changes: false },
);
