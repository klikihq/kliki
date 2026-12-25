import { db } from '@kliki/db';
import { emptyContent, plainStep } from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset } from './assets';
import { createDemoFromContent, demoFor, publishDemo, resolvePublicDemo } from './demos';
import {
  archiveDemo,
  deleteFolder,
  deleteForGood,
  emptyOldTrash,
  listDemos,
  placeDemo,
  renameFolder,
  restoreDemo,
  shelves,
  trashDemo,
  type DemoFilter,
} from './organise';
import { createWorkspace } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

async function setup() {
  const owner = await makeUser('Olga');
  const viewer = await makeUser('Vera');
  const outsider = await makeUser('Otto');
  const { id: workspaceId } = await createWorkspace(owner.id, 'Northwind');
  await createWorkspace(outsider.id, 'Elsewhere');
  await db.member.create({ data: { workspaceId, userId: viewer.id, role: 'viewer' } });
  const image = (await createImageAsset(owner.id, workspaceId, await makePng())).id;
  const demo = (title: string) =>
    createDemoFromContent(owner.id, workspaceId, {
      ...emptyContent(title),
      steps: [{ ...plainStep, id: 'a', assetId: image, caption: 'Hi' }],
    } as never);
  const find = async (filter: Partial<DemoFilter> = {}) =>
    (
      await listDemos(owner.id, workspaceId, {
        view: 'open',
        search: '',
        folder: null,
        tag: '',
        ...filter,
      })
    ).map((d) => d.title);
  return { owner, viewer, outsider, workspaceId, demo, find };
}
const place = (more = {}) => ({ folderId: null, newFolder: '', tags: [], ...more });

describe('folders, tags and search', () => {
  it('finds demos by title, tag and folder, and sorting changes no dates', async () => {
    const s = await setup();
    const orders = await s.demo('Export orders');
    const refunds = await s.demo('Refunds');
    await placeDemo(s.owner.id, orders.id, place({ newFolder: 'Sales', tags: ['Q1', 'q1'] }));
    // The same folder and tag, however they are written.
    await placeDemo(s.owner.id, refunds.id, place({ newFolder: 'sales', tags: ['q1', 'New'] }));
    const { folders, tags } = await shelves(s.owner.id, s.workspaceId);
    expect(folders.map((f) => f.name)).toEqual(['Sales']);
    expect(tags).toEqual(['New', 'q1']);
    expect(await s.find({ search: 'ORDER sal' })).toEqual(['Export orders']);
    expect(await s.find({ search: 'sal' })).toHaveLength(2);
    expect(await s.find({ tag: 'New' })).toEqual(['Refunds']);
    expect(await s.find({ search: '100%' })).toEqual([]);
    const after = await db.demo.findUniqueOrThrow({ where: { id: orders.id } });
    expect(after.updatedAt).toEqual(orders.updatedAt);

    const folder = folders[0]!.id;
    expect(await s.find({ folder })).toHaveLength(2);
    await renameFolder(s.owner.id, folder, 'Selling');
    await deleteFolder(s.owner.id, folder);
    expect(await s.find()).toHaveLength(2);
  });

  it('keeps others out', async () => {
    const s = await setup();
    const { id } = await s.demo('Orders');
    await placeDemo(s.owner.id, id, place({ newFolder: 'Sales' }));
    const folder = await db.folder.findFirstOrThrow();
    for (const who of [s.viewer.id, s.outsider.id])
      for (const attempt of [
        () => placeDemo(who, id, place()),
        () => archiveDemo(who, id, true),
        () => trashDemo(who, id),
        () => renameFolder(who, folder.id, 'Mine'),
        () => deleteFolder(who, folder.id),
      ])
        await expect(attempt()).rejects.toThrow();
    // Nor can a demo go into a folder of another workspace.
    const other = await db.workspace.findFirstOrThrow({ where: { name: 'Elsewhere' } });
    const theirs = await db.folder.create({ data: { workspaceId: other.id, name: 'Theirs' } });
    await expect(placeDemo(s.owner.id, id, place({ folderId: theirs.id }))).rejects.toThrow(
      'not_found',
    );
  });
});

describe('archive and trash', () => {
  it('archived demos stay reachable, those in the trash do not until restored', async () => {
    const s = await setup();
    const { id, publicId } = await s.demo('Orders');
    await publishDemo(s.owner.id, id);
    await archiveDemo(s.owner.id, id, true);
    expect([await s.find(), await s.find({ view: 'archive' })]).toEqual([[], ['Orders']]);
    expect((await resolvePublicDemo(publicId)).status).toBe('ok');

    await trashDemo(s.owner.id, id);
    expect([await s.find({ view: 'archive' }), await s.find({ view: 'trash' })]).toEqual([
      [],
      ['Orders'],
    ]);
    expect((await resolvePublicDemo(publicId)).status).toBe('not_found');
    await expect(demoFor(s.owner.id, id, 'demos.view')).rejects.toThrow('not_found');
    await expect(restoreDemo(s.viewer.id, id)).rejects.toThrow('forbidden');
    await expect(deleteForGood(s.outsider.id, id)).rejects.toThrow('not_found');
    await expect(
      listDemos(s.viewer.id, s.workspaceId, {
        view: 'trash',
        search: '',
        folder: null,
        tag: '',
      }),
    ).rejects.toThrow('forbidden');

    await restoreDemo(s.owner.id, id);
    expect((await resolvePublicDemo(publicId)).status).toBe('ok');
    // Only what is in the trash can be deleted for good.
    await expect(deleteForGood(s.owner.id, id)).rejects.toThrow('not_found');
  });

  it('empties the trash after 30 days, not before', async () => {
    const s = await setup();
    const { id } = await s.demo('Orders');
    await s.demo('Kept');
    await trashDemo(s.owner.id, id);
    const day = 86_400_000;
    await emptyOldTrash(new Date(Date.now() + 29 * day));
    expect(await db.demo.count()).toBe(2);
    await emptyOldTrash(new Date(Date.now() + 31 * day));
    expect((await db.demo.findMany()).map((d) => d.title)).toEqual(['Kept']);
    expect(await db.auditLog.count({ where: { action: 'demo.delete' } })).toBe(1);
  });
});
