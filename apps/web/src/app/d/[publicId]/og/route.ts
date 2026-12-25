import { db } from '@kliki/db';
import { readAssetBytes } from '@/lib/assets';
import { resolvePublicDemo } from '@/lib/demos';
import { socialImage } from '@/lib/images';

/** Preview image for link unfurls: the first picture. Not shown for demos with a password or an email list. */
export async function GET(_request: Request, context: RouteContext<'/d/[publicId]/og'>) {
  const { publicId } = await context.params;
  const found = await resolvePublicDemo(publicId);
  const first =
    found.status === 'ok' && !found.demo.passwordHash && !found.demo.allowedEmails.length
      ? found.content.steps.find((s) => s.assetId)?.assetId
      : undefined;
  if (found.status !== 'ok' || !first) return new Response('Not found', { status: 404 });
  const asset = await db.asset.findFirst({
    where: {
      id: first,
      kind: { notIn: ['audio', 'page', 'video'] },
      workspaceId: found.demo.workspaceId,
    },
    include: { variants: { orderBy: { width: 'asc' } } },
  });
  if (!asset) return new Response('Not found', { status: 404 });
  const source = asset.variants.find((v) => v.width >= 1200) ?? asset.variants.at(-1);
  const image = await socialImage(await readAssetBytes(source?.key ?? asset.key));
  return new Response(image as Uint8Array<ArrayBuffer>, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
