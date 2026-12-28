import { createHash, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { db } from '@kliki/db';
import {
  bringPageBack,
  docFromUpdate,
  putPageAside,
  setPageEdits,
  setPageLink,
  Y,
} from '@kliki/doc';
import { PAGE_LIMITS, type CapturedNode } from '@kliki/page';
import { extractDemoFileJson } from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as getFile } from '@/app/api/files/[...key]/route';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { runFileCleanup, UNUSED_GRACE_HOURS } from './cleanup';
import { applyDocUpdate, getDraft, publishDemo, readDocState } from './demos';
import { deleteForGood, trashDemo } from './organise';
import { exportDemo, importDemo } from './export';
import {
  createPageAsset,
  missingPageFiles,
  readPageUpload,
  signPages,
  storePageFile,
} from './page-assets';
import {
  addPageFile,
  addRecordedPage,
  addRecordedStep,
  approveRecorder,
  deviceForToken,
  finishRecording,
  redeemCode,
  startRecording,
} from './recorder';
import { getStorage } from './storage';
import { createWorkspace, deleteWorkspace } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const PICTURE = 'https://shop.example/a.png';

let last = 0;
const el = (
  tagName: string,
  attributes: Record<string, unknown> = {},
  ...children: (CapturedNode | string)[]
): CapturedNode => ({
  type: 2,
  id: ++last,
  tagName,
  attributes,
  childNodes: children.map((c) =>
    typeof c === 'string' ? { type: 3, id: ++last, textContent: c } : c,
  ),
});

async function recorded() {
  const user = await makeUser('Rae');
  const workspace = await createWorkspace(user.id, 'Team');
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const token = await redeemCode(await approveRecorder(user.id, 'Chrome', challenge), verifier);
  const device = (await deviceForToken(token))!;
  const actor = { userId: user.id, deviceId: device.id };
  const id = randomUUID();
  await startRecording(actor, { id, workspaceId: workspace.id, title: 'Shop' });
  const step = {
    id: randomUUID(),
    index: 0,
    action: 'click' as const,
    click: { x: 20, y: 30 },
    box: { x: 15, y: 28, w: 10, h: 4 },
    label: 'Buy',
    role: 'button',
    pageTitle: 'Shop',
    viewport: { width: 1280, height: 800, scale: 1 },
    caption: 'Click Buy.',
    uncertain: false,
  };
  await addRecordedStep(actor, id, step, await makePng());
  const picture = new Uint8Array(await makePng(40, 20));
  const button = el('button', { onclick: 'steal()' }, 'Buy');
  const upload = {
    page: {
      type: 0,
      id: ++last,
      childNodes: [
        el(
          'html',
          {},
          el('head', {}, el('script', {}, 'steal()')),
          el('body', {}, el('h1', {}, 'Dana Kowalski'), el('img', { src: PICTURE }), button),
        ),
      ],
    },
    width: 1280,
    height: 800,
    scroll: [0, 0] as [number, number],
    quirks: false,
    clicked: button.id,
    files: { [PICTURE]: sha(picture) },
  };
  return { user, workspace, actor, id, step, picture, upload };
}

async function finished() {
  const r = await recorded();
  await addPageFile(r.actor, r.id, r.picture);
  await addRecordedPage(r.actor, r.id, r.step.id, r.upload);
  const { demoId } = await finishRecording(r.actor, r.id, 1);
  return { ...r, demoId };
}

async function edit(userId: string, demoId: string, change: (doc: Y.Doc, step: string) => void) {
  const doc = docFromUpdate(await readDocState(userId, demoId));
  const before = Y.encodeStateVector(doc);
  const { content } = await getDraft(userId, demoId);
  change(doc, content.steps[0]!.id);
  await applyDocUpdate(userId, demoId, Y.encodeStateAsUpdate(doc, before), null);
}

/** What someone with the link gets. */
async function open(workspaceId: string, assetId: string) {
  const signed = await signPages(workspaceId, [assetId], 60);
  const read = async (address: string) => {
    const url = new URL(address);
    const key = url.pathname.replace('/api/files/', '').split('/');
    return getFile(new Request(url), { params: Promise.resolve({ key }) });
  };
  const response = await read(signed.pages.get(assetId)!.src);
  return { text: await response.text(), response, files: signed.files, read };
}

describe('saved web pages', () => {
  it('stores a cleaned page with its files, and points at what was clicked', async () => {
    const { user, workspace, actor, id, picture, upload, step } = await recorded();
    expect(await missingPageFiles(workspace.id, [sha(picture)])).toEqual([sha(picture)]);
    expect(await addPageFile(actor, id, picture)).toBeTruthy();
    expect(await missingPageFiles(workspace.id, [sha(picture)])).toEqual([]);
    const packed = gzipSync(JSON.stringify(upload));
    await addRecordedPage(actor, id, step.id, await readPageUpload(packed));
    const { demoId } = await finishRecording(actor, id, 1);
    const { content } = await getDraft(user.id, demoId);
    const saved = content.steps[0]!;
    expect(saved.page).not.toBeNull();
    expect(typeof saved.hotspot!.k).toBe('number');

    const { text, response, files, read } = await open(workspace.id, saved.page!.assetId);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(text).toContain('Dana Kowalski');
    expect(text).not.toMatch(/steal|shop\.example/);
    const file = await read(files[sha(picture)]!);
    expect(file.headers.get('content-type')).toBe('image/png');
    // Without it, icons used as masks and fonts stay empty in the closed frame.
    expect(file.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(picture);
  });

  it('accepts only pictures and fonts as files, by what is in them', async () => {
    const { workspace } = await recorded();
    const text = (s: string) => new TextEncoder().encode(s);
    expect(await storePageFile(workspace.id, text('<html><script>1</script>'))).toBeNull();
    expect(await storePageFile(workspace.id, text('alert(1)'))).toBeNull();
    expect(await storePageFile(workspace.id, text('<?xml version="1.0"?><x/>'))).toBeNull();
    expect(await storePageFile(workspace.id, new Uint8Array())).toBeNull();
    expect(await storePageFile(workspace.id, text('wOF2....'))).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses damaged uploads and small ones that unpack to something huge', async () => {
    await expect(readPageUpload(new Uint8Array([1, 2, 3]))).rejects.toThrow('invalid');
    await expect(readPageUpload(gzipSync('{"page":1}'))).rejects.toThrow('invalid');
    const bomb = gzipSync(Buffer.alloc(PAGE_LIMITS.bytes + 1024, 32));
    expect(bomb.byteLength).toBeLessThan(100_000);
    await expect(readPageUpload(bomb)).rejects.toThrow('too_large');
  });

  it('gives nothing to another workspace', async () => {
    const { user, workspace, demoId, picture, upload } = await finished();
    const { content } = await getDraft(user.id, demoId);
    const other = await createWorkspace(user.id, 'Other');
    const asset = content.steps[0]!.page!.assetId;
    expect((await signPages(other.id, [asset], 60)).pages.size).toBe(0);
    // Knowing a file's name doesn't make it part of a page elsewhere.
    expect(await missingPageFiles(other.id, [sha(picture)])).toEqual([sha(picture)]);
    const page = await createPageAsset(user.id, other.id, upload);
    expect((await signPages(other.id, [page.id], 60)).files).toEqual({});
    expect((await signPages(workspace.id, [asset], 60)).pages.size).toBe(1);
  });

  it('publishes and exports pages without what was changed, and imports them again', async () => {
    const { user, workspace, demoId } = await finished();
    const draft = (await getDraft(user.id, demoId)).content;
    const k = draft.steps[0]!.hotspot!.k!;
    const assetId = draft.steps[0]!.page!.assetId;
    const { text } = await open(workspace.id, assetId);
    const heading = Number(/"k":(\d+),"tag":"h1"/.exec(text)![1]);
    await edit(user.id, demoId, (doc, step) => {
      setPageEdits(doc, step, [{ type: 'text', k: heading, n: 0, text: 'Sam Sample' }]);
      setPageLink(doc, step, k, { to: 'end' });
    });
    await publishDemo(user.id, demoId);
    const version = await db.demoVersion.findFirstOrThrow({ where: { demoId } });
    const live = (version.content as unknown as typeof draft).steps[0]!;
    // The picture shows the old words too.
    expect(live.assetId).toBeNull();
    expect(live.page!.edits).toEqual([]);
    expect(live.page!.links).toHaveLength(1);
    expect(live.page!.assetId).not.toBe(assetId);
    const shown = await open(workspace.id, live.page!.assetId);
    expect(shown.text).toContain('Sam Sample');
    expect(shown.text).not.toContain('Kowalski');
    // The draft itself is as it was.
    expect((await getDraft(user.id, demoId)).content.steps[0]!.page!.assetId).toBe(assetId);

    const { html } = await exportDemo(user.id, demoId);
    expect(html).not.toMatch(/Kowalski|\/api\/files\//);
    const other = await createWorkspace(user.id, 'Other');
    const copy = await importDemo(user.id, other.id, html);
    const step = (await getDraft(user.id, copy.id)).content.steps[0]!;
    const again = await open(other.id, step.page!.assetId);
    expect(again.text).toContain('Sam Sample');
    expect(Object.keys(again.files)).toHaveLength(1);
    // Numbers stay, so links and hotspots still name the right elements.
    expect(step.page!.links[0]!.k).toBe(k);
    expect(again.text).toMatch(new RegExp(`"k":${k},"tag":"button"`));

    // A file someone tampered with is cleaned like anything else.
    const file = JSON.stringify(extractDemoFileJson(html)).replace(
      '"tag":"button"',
      '"tag":"button","attrs":{"onclick":"steal()","style":"background:url(https://evil.example/x)"},"was":"button"',
    );
    const bad = await importDemo(
      user.id,
      other.id,
      `<script id="demo-file">${file.replaceAll('<', '\\u003c')}</script>`,
    );
    const badStep = (await getDraft(user.id, bad.id)).content.steps[0]!;
    expect((await open(other.id, badStep.page!.assetId)).text).not.toMatch(/steal|evil/);
  });

  it('keeps a page while its picture is shown, and gives it to nobody', async () => {
    const { user, workspace, demoId } = await finished();
    const { assetId } = (await getDraft(user.id, demoId)).content.steps[0]!.page!;
    await edit(user.id, demoId, putPageAside);
    const later = (hours: number) => new Date(Date.now() + hours * 3600_000);
    for (const n of [1, 3, 5]) await runFileCleanup(later(UNUSED_GRACE_HOURS * n));

    await publishDemo(user.id, demoId);
    const version = await db.demoVersion.findFirstOrThrow({ where: { demoId } });
    expect(JSON.stringify(version)).not.toContain(assetId);
    const { html } = await exportDemo(user.id, demoId);
    expect(html).not.toMatch(/Kowalski|pageAside/);
    expect(html).not.toContain(assetId);

    await edit(user.id, demoId, bringPageBack);
    const step = (await getDraft(user.id, demoId)).content.steps[0]!;
    expect(step.page!.assetId).toBe(assetId);
    expect(step.hotspot!.k).toEqual(expect.any(Number));
    expect((await open(workspace.id, assetId)).text).toContain('Kowalski');
  });

  it('deletes pages and files when nothing shows them, and with the workspace', async () => {
    const { user, workspace, demoId } = await finished();
    const keys = (await db.pageFile.findMany()).map((f) => f.key);
    expect(keys).toHaveLength(1);
    const now = Date.now();
    const later = (hours: number) => new Date(now + hours * 3600_000);
    await runFileCleanup(later(UNUSED_GRACE_HOURS * 2));
    expect(await db.pageFile.count()).toBe(1);
    await trashDemo(user.id, demoId);
    await deleteForGood(user.id, demoId);
    for (const days of [3, 5, 7]) await runFileCleanup(later(days * 24));
    expect(await db.asset.count({ where: { kind: 'page' } })).toBe(0);
    expect(await db.pageFile.count()).toBe(0);
    expect(await getStorage().exists(keys[0]!)).toBe(false);

    const name = await storePageFile(workspace.id, new Uint8Array(await makePng(30, 30)));
    const { key } = await db.pageFile.findFirstOrThrow({ where: { hash: name! } });
    await deleteWorkspace(user.id, workspace.id, 'Team');
    expect(await getStorage().exists(key)).toBe(false);
  });
});
