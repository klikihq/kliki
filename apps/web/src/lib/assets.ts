import 'server-only';
import { db, type Prisma } from '@kliki/db';
import { newKey } from '@kliki/storage';
import { audit } from './audit';
import { processAudio } from './audio';
import {
  processImage,
  processLogo,
  redactImage,
  type ProcessedImage,
  type RedactArea,
  type RedactMode,
} from './images';
import { getStorage } from './storage';
import { processVideo } from './video';
import { requireAccess, WorkspaceError } from './workspaces';

/** How long links to private images last. Pages ask for new ones when they load. */
export const EDITOR_LINK_SECONDS = 60 * 60;
export const PUBLIC_LINK_SECONDS = 6 * 60 * 60;

export type SignedImage = {
  id: string;
  src: string;
  srcset?: string;
  width: number;
  height: number;
};

type Client = typeof db | Prisma.TransactionClient;

async function storeProcessed(workspaceId: string, image: ProcessedImage, kind: string) {
  const storage = getStorage();
  const masterKey = newKey(workspaceId, kind, image.master.ext);
  const variants = image.variants.map((v) => ({ ...v, key: newKey(workspaceId, kind, 'webp') }));
  const written: string[] = [];
  try {
    await storage.put(masterKey, image.master.bytes, { contentType: image.master.mime });
    written.push(masterKey);
    for (const v of variants) {
      await storage.put(v.key, v.bytes, { contentType: 'image/webp' });
      written.push(v.key);
    }
  } catch (error) {
    await Promise.allSettled(written.map((key) => storage.delete(key)));
    throw error;
  }
  return { masterKey, variants, written };
}

async function createFromProcessed(
  actorId: string,
  workspaceId: string,
  image: ProcessedImage,
  kind: string,
  originId: string | null = null,
) {
  const stored = await storeProcessed(workspaceId, image, kind);
  try {
    return await db.asset.create({
      data: {
        workspaceId,
        kind,
        key: stored.masterKey,
        mime: image.master.mime,
        width: image.master.width,
        height: image.master.height,
        bytes: image.master.bytes.byteLength,
        createdById: actorId,
        originId,
        variants: {
          create: stored.variants.map((v) => ({
            width: v.width,
            height: v.height,
            key: v.key,
            mime: 'image/webp',
            bytes: v.bytes.byteLength,
          })),
        },
      },
    });
  } catch (error) {
    await Promise.allSettled(stored.written.map((key) => getStorage().delete(key)));
    throw error;
  }
}

/** Kinds that aren't pictures. */
const OTHER_KINDS = ['audio', 'page', 'video'];

/**
 * Stores an uploaded screenshot for a workspace. Editors and above. `madeFrom` is the
 * picture it is a changed copy of, so blurring reaches both.
 */
export async function createImageAsset(
  actorId: string,
  workspaceId: string,
  bytes: Uint8Array,
  madeFrom: string | null = null,
) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const from =
    madeFrom === null
      ? null
      : await db.asset.findFirst({
          where: { id: madeFrom, workspaceId, kind: { notIn: OTHER_KINDS } },
        });
  if (madeFrom !== null && !from) throw new WorkspaceError('not_found');
  const image = await processImage(bytes);
  const asset = await createFromProcessed(
    actorId,
    workspaceId,
    image,
    'img',
    from && (from.originId ?? from.id),
  );
  const [signed] = await signAssets(workspaceId, [asset.id], EDITOR_LINK_SECONDS);
  return signed!;
}

/** A picture as it is stored, for changing it in the editor. */
export async function readPicture(actorId: string, assetId: string) {
  const asset = await db.asset.findUnique({ where: { id: assetId } });
  if (!asset || OTHER_KINDS.includes(asset.kind)) throw new WorkspaceError('not_found');
  await requireAccess(asset.workspaceId, actorId, 'demos.edit');
  return { bytes: await readAssetBytes(asset.key), mime: asset.mime };
}

/** Stores an image from an imported file. The caller has checked the actor may edit demos. */
export async function storeImportedImage(actorId: string, workspaceId: string, bytes: Uint8Array) {
  const image = await processImage(bytes);
  return createFromProcessed(actorId, workspaceId, image, 'img');
}

/** Keeps a file that isn't a picture, as an asset of its own. */
async function storeOther(
  actorId: string,
  workspaceId: string,
  kind: 'audio' | 'video',
  file: {
    bytes: Uint8Array;
    mime: string;
    ext: string;
    width: number;
    height: number;
    ai?: string | null;
    voiceId?: string | null;
  },
  /** Runs together with the entry in the database, and can still stop it. */
  guard?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const key = newKey(workspaceId, kind, file.ext);
  await getStorage().put(key, file.bytes, { contentType: file.mime });
  try {
    return await db.$transaction(async (tx) => {
      await guard?.(tx);
      const { id } = await tx.asset.create({
        data: {
          workspaceId,
          kind,
          key,
          mime: file.mime,
          width: file.width,
          height: file.height,
          bytes: file.bytes.byteLength,
          createdById: actorId,
          ai: file.ai ?? null,
          voiceId: file.voiceId ?? null,
        },
      });
      return id;
    });
  } catch (error) {
    await getStorage()
      .delete(key)
      .catch(() => undefined);
    throw error;
  }
}

/** Stores a clip. The caller has checked the actor may edit demos. */
export async function storeVideo(actorId: string, workspaceId: string, input: Uint8Array) {
  const { bytes, ...shape } = await processVideo(input);
  const id = await storeOther(actorId, workspaceId, 'video', {
    bytes,
    mime: 'video/mp4',
    ext: 'mp4',
    width: shape.width,
    height: shape.height,
  });
  return { id, ...shape };
}

export async function createVideoAsset(actorId: string, workspaceId: string, bytes: Uint8Array) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const stored = await storeVideo(actorId, workspaceId, bytes);
  const [signed] = await signMedia(workspaceId, [stored.id], EDITOR_LINK_SECONDS);
  return { ...signed!, ...stored };
}

export type SignedAudio = { id: string; src: string; ai: boolean };

/** Stores a voiceover. The caller has checked the actor may edit demos. */
export async function storeAudio(
  actorId: string,
  workspaceId: string,
  input: Uint8Array,
  made: { ai: 'standard' | 'cloned' | null; voiceId?: string } = { ai: null },
  guard?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const { bytes, seconds, ai } = processAudio(input, { ai: !!made.ai });
  const id = await storeOther(
    actorId,
    workspaceId,
    'audio',
    {
      bytes,
      mime: 'audio/wav',
      ext: 'wav',
      width: 0,
      height: 0,
      // A file that says so itself keeps its label, whoever uploads it.
      ai: made.ai ?? (ai ? 'standard' : null),
      voiceId: made.voiceId ?? null,
    },
    guard,
  );
  return { id, seconds };
}

export async function createAudioAsset(actorId: string, workspaceId: string, bytes: Uint8Array) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const { id, seconds } = await storeAudio(actorId, workspaceId, bytes);
  const [signed] = await signMedia(workspaceId, [id], EDITOR_LINK_SECONDS);
  return { ...signed!, seconds };
}

/** Short-lived links to a workspace's recordings and clips. Other ids are left out. */
export async function signMedia(
  workspaceId: string,
  ids: string[],
  expiresInSeconds: number,
): Promise<SignedAudio[]> {
  const wanted = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!wanted.length) return [];
  const assets = await db.asset.findMany({
    // Without a voice that was taken back: the words are shown instead.
    where: {
      workspaceId,
      kind: { in: ['audio', 'video'] },
      id: { in: wanted },
      silencedAt: null,
    },
    select: { id: true, key: true, ai: true },
  });
  return Promise.all(
    assets.map(async (a) => ({
      id: a.id,
      ai: !!a.ai,
      src: await getStorage().signedUrl(a.key, { expiresInSeconds }),
    })),
  );
}

/** Stores a theme logo. Admins and above. */
export async function createLogoAsset(actorId: string, workspaceId: string, bytes: Uint8Array) {
  await requireAccess(workspaceId, actorId, 'theme.manage');
  const image = await processLogo(bytes);
  return createFromProcessed(actorId, workspaceId, image, 'logo');
}

/**
 * Short-lived links for a workspace's images. Ids from other workspaces are
 * silently left out, so a crafted id never reveals another workspace's file.
 */
export async function signAssets(
  workspaceId: string,
  ids: string[],
  expiresInSeconds: number,
): Promise<SignedImage[]> {
  const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!unique.length) return [];
  const assets = await db.asset.findMany({
    where: { workspaceId, kind: { notIn: OTHER_KINDS }, id: { in: unique } },
    include: { variants: { orderBy: { width: 'asc' } } },
  });
  const storage = getStorage();
  return Promise.all(
    assets.map(async (asset) => {
      const options = { expiresInSeconds };
      if (!asset.variants.length) {
        return {
          id: asset.id,
          src: await storage.signedUrl(asset.key, options),
          width: asset.width,
          height: asset.height,
        };
      }
      const links = await Promise.all(
        asset.variants.map(async (v) => ({
          width: v.width,
          url: await storage.signedUrl(v.key, options),
        })),
      );
      const main = links.filter((l) => l.width <= 1600).at(-1) ?? links[0]!;
      return {
        id: asset.id,
        src: main.url,
        srcset: links.map((l) => `${l.url} ${l.width}w`).join(', '),
        width: asset.width,
        height: asset.height,
      };
    }),
  );
}

/** Reads an asset's stored file (the full-size copy). */
export async function readAssetBytes(key: string): Promise<Buffer> {
  const file = await getStorage().get(key);
  if (!file) throw new Error(`Missing file ${key}`);
  const chunks: Buffer[] = [];
  for await (const chunk of file.body) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/** Marks files for deletion in the same transaction as the change that orphaned them. */
export async function tombstone(client: Client, keys: string[]) {
  if (keys.length)
    await client.storageTombstone.createMany({
      data: keys.map((key) => ({ key })),
      skipDuplicates: true,
    });
}

/** Deletes files now; failures stay as tombstones for the clean-up job to retry. */
export async function deleteStoredFiles(keys: string[]): Promise<number> {
  const storage = getStorage();
  let failed = 0;
  for (const key of keys) {
    try {
      await storage.delete(key);
      await db.storageTombstone.deleteMany({ where: { key } });
    } catch (error) {
      failed += 1;
      await db.storageTombstone.updateMany({
        where: { key },
        data: { attempts: { increment: 1 }, lastError: String(error).slice(0, 500) },
      });
    }
  }
  return failed;
}

/**
 * Blurs or covers parts of an image, for good. The asset keeps its id, so every
 * draft, version and undo step that refers to it now shows the changed image.
 * The original file and all its resized copies are deleted.
 */
export async function redactAsset(
  actorId: string,
  assetId: string,
  areas: RedactArea[],
  mode: RedactMode,
) {
  const found = await db.asset.findUnique({
    where: { id: assetId },
    select: { workspaceId: true, kind: true, originId: true },
  });
  if (!found || OTHER_KINDS.includes(found.kind)) throw new WorkspaceError('not_found');
  await requireAccess(found.workspaceId, actorId, 'demos.edit');

  // Undo, versions and what is online may still show the picture from before a text in it was
  // changed, or after. This one comes last: if another fails, the person can try again.
  const origin = found.originId ?? assetId;
  const family = await db.asset.findMany({
    where: {
      workspaceId: found.workspaceId,
      id: { not: assetId },
      OR: [{ id: origin }, { originId: origin }],
    },
    select: { id: true },
  });
  const changed = [...family.map((a) => a.id), assetId];
  for (const id of changed) await redactOne(actorId, id, areas, mode);
  const [signed] = await signAssets(found.workspaceId, [assetId], EDITOR_LINK_SECONDS);
  return signed!;
}

async function redactOne(
  actorId: string,
  assetId: string,
  areas: RedactArea[],
  mode: RedactMode,
): Promise<void> {
  let newKeys: string[] = [];
  const oldKeys = await db
    .$transaction(
      async (tx) => {
        // One change at a time per image, so no blurred copy is ever lost track of.
        await tx.$queryRaw`SELECT id FROM "Asset" WHERE id = ${assetId} FOR UPDATE`;
        const asset = await tx.asset.findUniqueOrThrow({
          where: { id: assetId },
          include: { variants: true },
        });
        const result = await redactImage(await readAssetBytes(asset.key), asset.mime, areas, mode);
        const stored = await storeProcessed(asset.workspaceId, result, asset.kind);
        newKeys = stored.written;
        const old = [asset.key, ...asset.variants.map((v) => v.key)];
        await tx.assetVariant.deleteMany({ where: { assetId } });
        await tx.asset.update({
          where: { id: assetId },
          data: {
            key: stored.masterKey,
            mime: result.master.mime,
            bytes: result.master.bytes.byteLength,
            redactedAt: new Date(),
            variants: {
              create: stored.variants.map((v) => ({
                width: v.width,
                height: v.height,
                key: v.key,
                mime: 'image/webp',
                bytes: v.bytes.byteLength,
              })),
            },
          },
        });
        await tombstone(tx, old);
        await audit(tx, {
          action: 'asset.redact',
          actorId,
          workspaceId: asset.workspaceId,
          targetType: 'asset',
          targetId: assetId,
          metadata: { mode, areas: areas.length },
        });
        return old;
      },
      { timeout: 60_000 },
    )
    .catch(async (error: unknown) => {
      await Promise.allSettled(newKeys.map((key) => getStorage().delete(key)));
      throw error;
    });

  await deleteStoredFiles(oldKeys);
}
