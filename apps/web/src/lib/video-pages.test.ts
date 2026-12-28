import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { db } from '@kliki/db';
import { plainStep, type DemoContent } from '@kliki/schema';
import { newScene, walkthrough } from '@kliki/studio/board';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset } from './assets';
import { runFileCleanup, UNUSED_GRACE_HOURS } from './cleanup';
import { createDemoFromContent, publishDemo } from './demos';
import { getStorage } from './storage';
import {
  countVideo,
  deleteVideoLink,
  listVideoLinks,
  serveVideoPage,
  shareVideo,
  videoSubtitles,
} from './video-links';
import { samplesFrom } from './video-samples';
import { deleteTemplate, listTemplates, saveTemplate } from './video-templates';
import { silence } from './voice-withdrawal';
import { createWorkspace } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);
const clip = new Uint8Array(readFileSync(new URL('../../test/clip.mp4', import.meta.url)));

async function setup() {
  const owner = await makeUser('Owner');
  const { id: workspaceId } = await createWorkspace(owner.id, 'Team');
  const assetId = (await createImageAsset(owner.id, workspaceId, await makePng())).id;
  const content: DemoContent = {
    title: 'Tour',
    steps: [{ ...plainStep, id: 'a', assetId, caption: 'Look' }],
    end: { message: 'Bye', button: null, form: null },
    settings: { autoplay: false, autoplaySeconds: 5, frame: 'none' },
    variables: [],
    language: 'en',
    translations: [],
  };
  const demo = await createDemoFromContent(owner.id, workspaceId, content);
  return { owner, workspaceId, demoId: demo.id, assetId };
}
const codeOf = (url: string) => url.split('/').at(-1)!;
const about = { title: 'Our <b>film</b>', subtitles: 'WEBVTT\n', sounds: [] as string[] };

async function sound(workspaceId: string, voiceId: string | null = null) {
  const id = randomUUID();
  const key = `${workspaceId}/audio/${id}.wav`;
  await getStorage().put(key, Buffer.from('RIFF'), { contentType: 'audio/wav' });
  const size = { bytes: 4, width: 0, height: 0 };
  await db.asset.create({
    data: {
      id,
      workspaceId,
      key,
      kind: 'audio',
      mime: 'audio/wav',
      ai: 'cloned',
      voiceId,
      ...size,
    },
  });
  return id;
}

describe('pages with a video', () => {
  it('show the film, count, and are gone when deleted', async () => {
    const { owner, demoId } = await setup();
    const link = await shareVideo(owner.id, demoId, about, clip, await makePng());
    const code = codeOf(link.url);
    let page = await serveVideoPage(code);
    expect(page.status).toBe(200);
    let html = await page.text();
    expect(html).toContain('Our &lt;b&gt;film&lt;/b&gt;');
    expect(html).not.toContain('<b>film');
    expect(html).toContain('<video');
    // The demo isn't online yet, so there is nothing to try.
    expect(html).not.toContain('Try it yourself');
    expect(html).not.toContain('made with AI');
    const csp = page.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('unsafe');
    await publishDemo(owner.id, demoId);
    html = await (await serveVideoPage(code)).text();
    expect(html).toContain('Try it yourself');
    expect(await videoSubtitles(code)).toBe('WEBVTT\n');

    await countVideo(code, 'opened');
    await countVideo(code, 'played');
    await countVideo('not-a-code', 'played');
    expect(await listVideoLinks(owner.id, demoId)).toMatchObject([
      { opened: 1, played: 1, finished: 0 },
    ]);

    // Its files stay as long as the page does.
    const later = new Date(Date.now() + (UNUSED_GRACE_HOURS + 1) * 3_600_000);
    await runFileCleanup();
    await runFileCleanup(later);
    expect(await db.asset.count({ where: { kind: 'video' } })).toBe(1);
    await deleteVideoLink(owner.id, demoId, link.id);
    page = await serveVideoPage(code);
    expect(page.status).toBe(404);
    await runFileCleanup();
    await runFileCleanup(later);
    expect(await db.asset.count({ where: { kind: 'video' } })).toBe(0);
  });

  it('are only for people of the workspace to make, and hidden with a demo in the trash', async () => {
    const { owner, demoId } = await setup();
    const stranger = await makeUser('Stranger');
    const png = await makePng();
    await expect(shareVideo(stranger.id, demoId, about, clip, png)).rejects.toThrow();
    await expect(listVideoLinks(stranger.id, demoId)).rejects.toThrow();
    const link = await shareVideo(owner.id, demoId, about, clip, png);
    await expect(deleteVideoLink(stranger.id, demoId, link.id)).rejects.toThrow();
    await db.demo.update({ where: { id: demoId }, data: { deletedAt: new Date() } });
    expect((await serveVideoPage(codeOf(link.url))).status).toBe(404);
  });

  it('go when a person takes back the voice that speaks in them', async () => {
    const { owner, workspaceId, demoId } = await setup();
    const voice = randomUUID();
    const mine = await sound(workspaceId, voice);
    const png = await makePng();
    const link = await shareVideo(owner.id, demoId, { ...about, sounds: [mine] }, clip, png);
    expect(await (await serveVideoPage(codeOf(link.url))).text()).toContain('made with AI');
    const [film] = await db.asset.findMany({ where: { kind: 'video' } });
    await db.$transaction((tx) => silence(tx, voice));
    expect((await serveVideoPage(codeOf(link.url))).status).toBe(404);
    expect(await db.asset.count({ where: { kind: 'video' } })).toBe(0);
    expect(await db.storageTombstone.count({ where: { key: film!.key } })).toBe(1);
    // And no new one can be made with it.
    const again = shareVideo(owner.id, demoId, { ...about, sounds: [mine] }, clip, png);
    await expect(again).rejects.toThrow();
  });
});

describe('templates', () => {
  it('are kept for the workspace, with their pictures, without the demo', async () => {
    const { owner, workspaceId, assetId } = await setup();
    const board = walkthrough({ title: 'Secret plan', end: 'Bye', button: '', steps: [] });
    board.scenes.push(newScene('logos', { images: [assetId] }));
    const { id } = await saveTemplate(owner.id, workspaceId, { name: ' House style ', board });
    const [kept] = await listTemplates(owner.id, workspaceId);
    expect(kept).toMatchObject({ id, name: 'House style' });
    expect(JSON.stringify(kept)).not.toContain('Secret plan');
    expect((await db.videoTemplate.findFirstOrThrow()).assetIds).toEqual([assetId]);

    const other = await makeUser('Other');
    const { id: elsewhere } = await createWorkspace(other.id, 'Elsewhere');
    await expect(listTemplates(other.id, workspaceId)).rejects.toThrow();
    // Nobody can take a picture of another workspace along.
    const stolen = saveTemplate(other.id, elsewhere, { name: 'x', board });
    await expect(stolen).rejects.toThrow();
    await deleteTemplate(other.id, elsewhere, id);
    expect(await listTemplates(owner.id, workspaceId)).toHaveLength(1);
    await deleteTemplate(owner.id, workspaceId, id);
    expect(await listTemplates(owner.id, workspaceId)).toHaveLength(0);
  });
});

describe('sample data', () => {
  const texts = [
    { k: 5, n: 0, text: '0' },
    { k: 9, n: 0, text: 'No orders yet' },
  ];
  it('only goes where the page has texts', () => {
    const made = samplesFrom(
      {
        texts: [
          { i: 1, text: ' 1,204 ' },
          { i: 7, text: 'nowhere' },
          { i: 2, text: 'Orders' },
        ],
        tables: [
          { i: 2, columns: ['Name', 'City'], rows: [['Maya R.'], ['Tom B.', 'Lyon']], bars: [] },
        ],
      },
      texts,
    );
    expect(made.texts).toEqual([{ k: 5, n: 0, text: '1,204' }]);
    expect(made.tables[0]!.rows).toEqual([
      ['Maya R.', ''],
      ['Tom B.', 'Lyon'],
    ]);
  });
  it('says so when there is nothing to use', () => {
    expect(() => samplesFrom({ texts: [{ i: 1, text: '0' }], tables: [] }, texts)).toThrow();
  });
});
