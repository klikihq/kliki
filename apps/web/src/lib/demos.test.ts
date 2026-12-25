import {
  addSteps,
  docFromUpdate,
  readDemo,
  setEndButton,
  setHotspot,
  titleText,
  updateText,
  Y,
} from '@kliki/doc';
import { db } from '@kliki/db';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset, signAssets } from './assets';
import {
  applyDocUpdate,
  checkDemoPassword,
  createDemo,
  DemoError,
  getDraft,
  listVersions,
  makeVersionLive,
  publishDemo,
  readDocState,
  resolvePublicDemo,
  unpublishDemo,
  updateSharing,
} from './demos';
import { listDemos, trashDemo } from './organise';
import { createWorkspace, WorkspaceError } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

const isCode = (code: string) => (e: unknown) =>
  (e instanceof WorkspaceError || e instanceof DemoError) && e.code === code;

/** Loads the stored draft, changes it like the editor would and sends the difference. */
async function edit(actorId: string, demoId: string, change: (doc: Y.Doc) => void) {
  const doc = docFromUpdate(await readDocState(actorId, demoId));
  const before = Y.encodeStateVector(doc);
  change(doc);
  return applyDocUpdate(
    actorId,
    demoId,
    Y.encodeStateAsUpdate(doc, before),
    Y.encodeStateVector(doc),
  );
}

async function setup() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  const image = await createImageAsset(owner.id, workspace.id, await makePng());
  const demo = await createDemo(owner.id, workspace.id, 'Tour');
  return { owner, workspace, image, demo };
}

describe('demo drafts', () => {
  it('saves editor changes and keeps the list in step', async () => {
    const { owner, workspace, image, demo } = await setup();
    await edit(owner.id, demo.id, (doc) => {
      const [id] = addSteps(doc, [{ assetId: image.id, caption: 'Click here' }]);
      setHotspot(doc, id!, { x: 10, y: 10, w: 20, h: 10, style: null, side: 'auto' });
      updateText(titleText(doc), 'Product tour');
    });
    const { content } = await getDraft(owner.id, demo.id);
    expect(content.title).toBe('Product tour');
    expect(content.steps).toHaveLength(1);
    expect(content.steps[0]).toMatchObject({ assetId: image.id, caption: 'Click here' });

    const [listed] = await listDemos(owner.id, workspace.id);
    expect(listed).toMatchObject({ title: 'Product tour', stepCount: 1, status: 'draft' });
    expect(listed!.cover?.id).toBe(image.id);
  });

  it('returns changes made in another tab', async () => {
    const { owner, image, demo } = await setup();
    const tabA = docFromUpdate(await readDocState(owner.id, demo.id));
    await edit(owner.id, demo.id, (doc) =>
      addSteps(doc, [{ assetId: image.id, caption: 'from B' }]),
    );
    const missing = await applyDocUpdate(
      owner.id,
      demo.id,
      new Uint8Array(),
      Y.encodeStateVector(tabA),
    );
    Y.applyUpdate(tabA, missing);
    expect(readDemo(tabA).steps.map((s) => s.caption)).toEqual(['from B']);
  });

  it('refuses images from another workspace', async () => {
    const { owner, demo } = await setup();
    const other = await makeUser('Other');
    const otherWorkspace = await createWorkspace(other.id, 'Other');
    const foreign = await createImageAsset(other.id, otherWorkspace.id, await makePng());
    await expect(
      edit(owner.id, demo.id, (doc) => addSteps(doc, [{ assetId: foreign.id }])),
    ).rejects.toSatisfy(isCode('foreign_asset'));
    expect((await getDraft(owner.id, demo.id)).content.steps).toHaveLength(0);
  });

  it('lets viewers read but not save, and hides demos from other workspaces', async () => {
    const { workspace, image, demo } = await setup();
    const viewer = await makeUser('Viewer');
    await db.member.create({
      data: { workspaceId: workspace.id, userId: viewer.id, role: 'viewer' },
    });
    const outsider = await makeUser('Outsider');
    const elsewhere = await createWorkspace(outsider.id, 'Elsewhere');

    await expect(getDraft(viewer.id, demo.id)).resolves.toBeTruthy();
    await expect(
      edit(viewer.id, demo.id, (doc) => updateText(titleText(doc), 'x')),
    ).rejects.toSatisfy(isCode('forbidden'));
    await expect(publishDemo(viewer.id, demo.id)).rejects.toSatisfy(isCode('forbidden'));
    await expect(getDraft(outsider.id, demo.id)).rejects.toSatisfy(isCode('not_found'));
    await expect(readDocState(outsider.id, demo.id)).rejects.toSatisfy(isCode('not_found'));
    await expect(trashDemo(outsider.id, demo.id)).rejects.toSatisfy(isCode('not_found'));
    await expect(listDemos(outsider.id, workspace.id)).rejects.toSatisfy(isCode('not_found'));
    // Another workspace cannot get links to this workspace's images, even knowing the id.
    expect(await signAssets(elsewhere.id, [image.id], 60)).toEqual([]);
    expect(await signAssets(workspace.id, [image.id], 60)).toHaveLength(1);
  });

  it('refuses updates that are not a valid document', async () => {
    const { owner, demo } = await setup();
    await expect(
      applyDocUpdate(owner.id, demo.id, new Uint8Array([1, 2, 3, 4, 5]), null),
    ).rejects.toSatisfy(isCode('invalid_content'));
  });
});

describe('publishing', () => {
  it('needs a step and a finished end button', async () => {
    const { owner, image, demo } = await setup();
    await expect(publishDemo(owner.id, demo.id)).rejects.toSatisfy(isCode('no_steps'));
    await edit(owner.id, demo.id, (doc) => {
      addSteps(doc, [{ assetId: image.id }]);
      setEndButton(doc, { text: 'Try it', url: '' });
    });
    await expect(publishDemo(owner.id, demo.id)).rejects.toSatisfy(isCode('end_button'));
    await edit(owner.id, demo.id, (doc) => setEndButton(doc, { url: 'javascript:alert(1)' }));
    await expect(publishDemo(owner.id, demo.id)).rejects.toSatisfy(isCode('end_button'));
    await edit(owner.id, demo.id, (doc) => setEndButton(doc, { url: 'https://example.com/start' }));
    await expect(publishDemo(owner.id, demo.id)).resolves.toMatchObject({ number: 1 });
  });

  it('keeps every published version fixed', async () => {
    const { owner, workspace, image, demo } = await setup();
    await edit(owner.id, demo.id, (doc) => addSteps(doc, [{ assetId: image.id, caption: 'one' }]));
    expect((await publishDemo(owner.id, demo.id)).number).toBe(1);
    // Publishing again with no changes reuses the version.
    expect((await publishDemo(owner.id, demo.id)).number).toBe(1);
    expect((await listDemos(owner.id, workspace.id))[0]!.status).toBe('published');

    await edit(owner.id, demo.id, (doc) => addSteps(doc, [{ assetId: image.id, caption: 'two' }]));
    expect((await listDemos(owner.id, workspace.id))[0]!.status).toBe('changed');
    const live = await resolvePublicDemo(demo.publicId);
    expect(live.status === 'ok' && live.content.steps.map((s) => s.caption)).toEqual(['one']);

    expect((await publishDemo(owner.id, demo.id)).number).toBe(2);
    const first = await db.demoVersion.findFirstOrThrow({ where: { demoId: demo.id, number: 1 } });
    await expect(
      db.demoVersion.update({ where: { id: first.id }, data: { content: { title: 'tampered' } } }),
    ).rejects.toThrow(/cannot be changed/i);

    await makeVersionLive(owner.id, demo.id, first.id);
    const back = await resolvePublicDemo(demo.publicId);
    expect(back.status === 'ok' && back.content.steps.map((s) => s.caption)).toEqual(['one']);
    expect((await listVersions(owner.id, demo.id)).map((v) => [v.number, v.live])).toEqual([
      [2, false],
      [1, true],
    ]);
  });

  it('serves only published, unexpired demos and checks passwords', async () => {
    const { owner, image, demo } = await setup();
    expect((await resolvePublicDemo(demo.publicId)).status).toBe('not_published');
    expect((await resolvePublicDemo('nope')).status).toBe('not_found');
    await edit(owner.id, demo.id, (doc) => addSteps(doc, [{ assetId: image.id }]));
    await publishDemo(owner.id, demo.id);
    expect((await resolvePublicDemo(demo.publicId)).status).toBe('ok');

    await updateSharing(owner.id, {
      demoId: demo.id,
      visibility: 'public',
      password: 'open sesame',
      removePassword: false,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect((await resolvePublicDemo(demo.publicId)).status).toBe('expired');
    const row = await db.demo.findUniqueOrThrow({ where: { id: demo.id } });
    expect(row.passwordHash).not.toContain('open sesame');
    expect(await checkDemoPassword(row.passwordHash!, 'open sesame')).toBe(true);
    expect(await checkDemoPassword(row.passwordHash!, 'wrong')).toBe(false);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: 'demo.sharing' } });
    expect(JSON.stringify(audit.metadata)).not.toContain('open sesame');

    await unpublishDemo(owner.id, demo.id);
    expect((await resolvePublicDemo(demo.publicId)).status).toBe('not_published');
  });
});
