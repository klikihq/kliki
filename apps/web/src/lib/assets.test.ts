import { addSteps, docFromUpdate, Y } from '@kliki/doc';
import { db } from '@kliki/db';
import { verifySignedKey } from '@kliki/storage';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, meanColour, readAll, setupTempStorage } from '../../test/files';
import { createImageAsset, readPicture, redactAsset } from './assets';
import { runFileCleanup, UNUSED_GRACE_HOURS } from './cleanup';
import { applyDocUpdate, createDemo, getVersionContent, publishDemo, readDocState } from './demos';
import { deleteForGood, trashDemo } from './organise';
import { ImageError, processImage } from './images';
import { fileSigningSecret } from './storage';
import { createWorkspace, deleteWorkspace, WorkspaceError } from './workspaces';

const storage = setupTempStorage();
beforeEach(resetDatabase);

async function allKeys(assetId: string) {
  const asset = await db.asset.findUniqueOrThrow({
    where: { id: assetId },
    include: { variants: true },
  });
  return [asset.key, ...asset.variants.map((v) => v.key)];
}

async function useInDemo(actorId: string, workspaceId: string, assetId: string) {
  const demo = await createDemo(actorId, workspaceId);
  const doc = docFromUpdate(await readDocState(actorId, demo.id));
  const before = Y.encodeStateVector(doc);
  addSteps(doc, [{ assetId, caption: 'A step' }]);
  await applyDocUpdate(actorId, demo.id, Y.encodeStateAsUpdate(doc, before), null);
  return demo;
}

describe('image checks', () => {
  it('reads the real type and refuses SVG, text and animations', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script></svg>',
    );
    await expect(processImage(svg)).rejects.toSatisfy(
      (e) => e instanceof ImageError && ['unsupported', 'not_image'].includes(e.code),
    );
    await expect(processImage(Buffer.from('just text, named .png'))).rejects.toSatisfy(
      (e) => e instanceof ImageError && e.code === 'not_image',
    );
    const gif = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#000' } })
      .gif()
      .toBuffer();
    await expect(processImage(gif)).rejects.toSatisfy(
      (e) => e instanceof ImageError && e.code === 'unsupported',
    );
    const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .png()
      .toBuffer();
    await expect(processImage(tiny)).rejects.toSatisfy(
      (e) => e instanceof ImageError && e.code === 'too_small',
    );
  });

  it('drops metadata and makes smaller copies', async () => {
    const withExif = await sharp(await makePng(1200, 700))
      .withExif({ IFD0: { Artist: 'Secret Person', ImageDescription: 'GPS here' } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeTruthy();
    const processed = await processImage(withExif);
    expect((await sharp(processed.master.bytes).metadata()).exif).toBeUndefined();
    expect(processed.master.bytes.includes('Secret Person')).toBe(false);
    expect(processed.variants.map((v) => v.width)).toEqual([480, 960, 1200]);
  });

  it('stores uploads under generated names and gives signed, expiring links', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Team');
    const image = await createImageAsset(owner.id, workspace.id, await makePng());
    const keys = await allKeys(image.id);
    for (const key of keys) {
      expect(key.startsWith(`${workspace.id}/`)).toBe(true);
      expect(await storage.exists(key)).toBe(true);
    }
    const url = new URL(image.src);
    const key = url.pathname.replace('/api/files/', '');
    const secret = fileSigningSecret();
    expect(
      verifySignedKey(
        secret,
        key,
        url.searchParams.get('expires'),
        url.searchParams.get('signature'),
      ),
    ).toBe(true);
    expect(
      verifySignedKey(
        secret,
        `${key}x`,
        url.searchParams.get('expires'),
        url.searchParams.get('signature'),
      ),
    ).toBe(false);
    expect(
      verifySignedKey(
        secret,
        key,
        String(Number(url.searchParams.get('expires')) + 60),
        url.searchParams.get('signature'),
      ),
    ).toBe(false);
  });

  it('lets only editors upload', async () => {
    const owner = await makeUser('Owner');
    const viewer = await makeUser('Viewer');
    const workspace = await createWorkspace(owner.id, 'Team');
    await db.member.create({
      data: { workspaceId: workspace.id, userId: viewer.id, role: 'viewer' },
    });
    await expect(createImageAsset(viewer.id, workspace.id, await makePng())).rejects.toSatisfy(
      (e) => e instanceof WorkspaceError && e.code === 'forbidden',
    );
  });
});

describe('blur and cover', () => {
  it('changes the stored image for good and deletes the original and every size', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Team');
    const image = await createImageAsset(owner.id, workspace.id, await makePng(800, 500));
    const demo = await useInDemo(owner.id, workspace.id, image.id);
    const published = await publishDemo(owner.id, demo.id);
    const oldKeys = await allKeys(image.id);
    const area = { x: 0, y: 0, w: 12, h: 12 }; // the black square
    expect(await meanColour(await readAll(storage, oldKeys[0]!), area)).toEqual([0, 0, 0]);

    await redactAsset(owner.id, image.id, [area], 'redact');

    for (const key of oldKeys) expect(await storage.exists(key)).toBe(false);
    expect(await db.storageTombstone.count()).toBe(0);
    const newKeys = await allKeys(image.id);
    expect(newKeys.some((k) => oldKeys.includes(k))).toBe(false);
    for (const key of newKeys) {
      const bytes = await readAll(storage, key);
      expect(await meanColour(bytes, { x: 2, y: 2, w: 8, h: 8 })).not.toEqual([0, 0, 0]);
    }

    // The published version and a restore both point at the same, now-changed image.
    const versions = await db.demoVersion.findMany({ where: { demoId: demo.id } });
    expect(versions).toHaveLength(1);
    const restored = await getVersionContent(owner.id, demo.id, versions[0]!.id);
    expect(restored.steps[0]!.assetId).toBe(image.id);
    expect(published.number).toBe(1);
    const asset = await db.asset.findUniqueOrThrow({ where: { id: image.id } });
    expect(asset.redactedAt).not.toBeNull();
  });

  it('blurs so fine detail such as text can no longer be read', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Team');
    // Thin black and white stripes stand in for small text.
    const width = 600;
    const height = 400;
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        raw.fill(Math.floor(x / 2) % 2 ? 255 : 0, (y * width + x) * 3, (y * width + x) * 3 + 3);
    const stripes = await sharp(raw, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    const image = await createImageAsset(owner.id, workspace.id, stripes);
    const spread = async (bytes: Buffer) => {
      const region = await sharp(bytes)
        .extract({ left: 20, top: 20, width: 120, height: 80 })
        .png()
        .toBuffer();
      return (await sharp(region).stats()).channels[0]!.stdev;
    };
    const [before] = await allKeys(image.id);
    expect(await spread(await readAll(storage, before!))).toBeGreaterThan(100);

    await redactAsset(owner.id, image.id, [{ x: 0, y: 0, w: 30, h: 30 }], 'blur');
    const [after] = await allKeys(image.id);
    expect(await spread(await readAll(storage, after!))).toBeLessThan(10);
    expect(await storage.exists(before!)).toBe(false);
  });

  it('blurs the copies from before and after a text was changed too', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Team');
    const png = await makePng();
    const add = (from: string | null) => createImageAsset(owner.id, workspace.id, png, from);
    const first = await add(null);
    const second = await add(first.id);
    const third = await add(second.id);
    const other = await add(null);
    await redactAsset(owner.id, second.id, [{ x: 0, y: 0, w: 12, h: 12 }], 'redact');
    const marked = await db.asset.findMany({ where: { redactedAt: { not: null } } });
    expect(marked.map((a) => a.id).sort()).toEqual([first.id, second.id, third.id].sort());
    expect(marked.some((a) => a.id === other.id)).toBe(false);

    // Nobody can tie a picture to one of another workspace, or read it.
    const outsider = await makeUser('Outsider');
    const theirs = await createWorkspace(outsider.id, 'Theirs');
    const missing = (e: unknown) => e instanceof WorkspaceError && e.code === 'not_found';
    await expect(createImageAsset(outsider.id, theirs.id, png, first.id)).rejects.toSatisfy(
      missing,
    );
    await expect(readPicture(outsider.id, first.id)).rejects.toSatisfy(missing);
    expect((await readPicture(owner.id, first.id)).mime).toBe('image/png');
  });

  it('refuses people outside the workspace', async () => {
    const owner = await makeUser('Owner');
    const outsider = await makeUser('Outsider');
    const workspace = await createWorkspace(owner.id, 'Team');
    await createWorkspace(outsider.id, 'Theirs');
    const image = await createImageAsset(owner.id, workspace.id, await makePng());
    await expect(
      redactAsset(outsider.id, image.id, [{ x: 0, y: 0, w: 10, h: 10 }], 'blur'),
    ).rejects.toSatisfy((e) => e instanceof WorkspaceError && e.code === 'not_found');
  });
});

describe('file clean-up', () => {
  it('deletes images nothing uses after a grace period, and keeps the rest', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Team');
    const used = await createImageAsset(owner.id, workspace.id, await makePng());
    const unused = await createImageAsset(owner.id, workspace.id, await makePng());
    const demo = await useInDemo(owner.id, workspace.id, used.id);
    const unusedKeys = await allKeys(unused.id);

    const now = Date.now();
    await runFileCleanup(new Date(now));
    expect(await db.asset.count()).toBe(2); // marked, not yet deleted
    await runFileCleanup(new Date(now + (UNUSED_GRACE_HOURS + 1) * 3600_000));
    expect(await db.asset.findUnique({ where: { id: unused.id } })).toBeNull();
    expect(await db.asset.findUnique({ where: { id: used.id } })).not.toBeNull();
    for (const key of unusedKeys) expect(await storage.exists(key)).toBe(false);

    // Published versions keep their images even after the draft drops them.
    await publishDemo(owner.id, demo.id);
    await trashDemo(owner.id, demo.id);
    await deleteForGood(owner.id, demo.id);
    await runFileCleanup(new Date(now + 48 * 3600_000));
    await runFileCleanup(new Date(now + 96 * 3600_000));
    expect(await db.asset.findUnique({ where: { id: used.id } })).toBeNull();
  });

  it('removes all of a workspace’s files when the workspace is deleted', async () => {
    const owner = await makeUser('Owner');
    const workspace = await createWorkspace(owner.id, 'Doomed');
    const image = await createImageAsset(owner.id, workspace.id, await makePng());
    const keys = await allKeys(image.id);
    await deleteWorkspace(owner.id, workspace.id, 'Doomed');
    for (const key of keys) expect(await storage.exists(key)).toBe(false);
    expect(await db.storageTombstone.count()).toBe(0);
  });
});
