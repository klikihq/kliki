import { readFileSync } from 'node:fs';
import { plainStep, type DemoContent, type Step } from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as getFile } from '@/app/api/files/[...key]/route';
import { db } from '@kliki/db';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset, createVideoAsset, signMedia } from './assets';
import { createDemoFromContent, getDraft, publishDemo } from './demos';
import { exportDemo, importDemo } from './export';
import { signedPlayerData } from './player-data';
import { themeFor } from './theme';
import { processVideo } from './video';
import { createWorkspace } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

/** Two seconds, 320 by 200, with a tone, a title and a comment. */
const clip = new Uint8Array(readFileSync(new URL('../../test/clip.mp4', import.meta.url)));
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

async function setup() {
  const user = await makeUser('Vi');
  const workspace = await createWorkspace(user.id, 'Team');
  const image = await createImageAsset(user.id, workspace.id, await makePng(320, 200));
  const video = await createVideoAsset(user.id, workspace.id, clip);
  const step = (more: Partial<Step['video']> = {}): Step => ({
    ...plainStep,
    id: 'a',
    page: null,
    assetId: image.id,
    video: {
      assetId: video.id,
      seconds: video.seconds,
      width: video.width,
      height: video.height,
      sound: video.sound,
      text: 'A tone',
      ...more,
    },
  });
  const content = (s: Step): DemoContent => ({
    title: 'Film',
    steps: [s],
    end: { message: '', button: null, form: null },
    settings: { autoplay: false, autoplaySeconds: 5, frame: 'phone' },
    variables: [],
    language: 'en',
    translations: [],
  });
  return { user, workspace, video, step, content };
}

describe('clips', () => {
  it('keeps the pictures and the sound, and nothing else that was in the file', async () => {
    expect(text(clip)).toContain('SECRET');
    const made = await processVideo(clip);
    expect(made).toMatchObject({ width: 320, height: 200, sound: true });
    expect(made.seconds).toBeGreaterThan(1.9);
    expect(made.seconds).toBeLessThan(2.2);
    expect(text(made.bytes)).not.toContain('SECRET');
    // What was made can be read again.
    expect(await processVideo(made.bytes)).toMatchObject({ width: 320, seconds: made.seconds });
  });

  it('refuses everything that is no such file', async () => {
    for (const bytes of [
      new Uint8Array(),
      new TextEncoder().encode('<html>'),
      new Uint8Array(await makePng(20, 20)),
      // Only its index, without any pictures.
      clip.slice(0, 700),
    ])
      await expect(processVideo(bytes)).rejects.toThrow(/not_video|empty/);
  });

  it('serves parts of a clip, and only inside its workspace', async () => {
    const { user, workspace, video } = await setup();
    const other = await createWorkspace(user.id, 'Other');
    expect(await signMedia(other.id, [video.id], 60)).toEqual([]);
    const [link] = await signMedia(workspace.id, [video.id], 60);
    const url = new URL(link!.src);
    const key = url.pathname.replace('/api/files/', '').split('/');
    const get = (range?: string) =>
      getFile(new Request(url, { headers: range ? { range } : {} }), {
        params: Promise.resolve({ key }),
      });
    const whole = await get();
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    const all = new Uint8Array(await whole.arrayBuffer());
    const part = await get('bytes=100-199');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 100-199/${all.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(all.slice(100, 200));
    const rest = await get('bytes=100-');
    expect((await rest.arrayBuffer()).byteLength).toBe(all.length - 100);
  });

  it('is published only with its words written down', async () => {
    const { user, workspace, step, content } = await setup();
    const make = (s: Step) => createDemoFromContent(user.id, workspace.id, content(s));
    await expect(
      make(step({ text: ' ' })).then((d) => publishDemo(user.id, d.id)),
    ).rejects.toMatchObject({ code: 'voice_text' });
    await make(step()).then((d) => publishDemo(user.id, d.id));
    await make(step({ text: '', sound: false })).then((d) => publishDemo(user.id, d.id));
  });

  it('is in the downloaded file, and comes back from it', async () => {
    const { user, workspace, video, step, content } = await setup();
    const demo = await createDemoFromContent(user.id, workspace.id, content(step()));
    const { html } = await exportDemo(user.id, demo.id);
    expect(html).toContain('media-src data: blob:');
    const other = await createWorkspace(user.id, 'Other');
    const copy = await importDemo(user.id, other.id, html);
    const back = (await getDraft(user.id, copy.id)).content;
    expect(back.settings.frame).toBe('phone');
    expect(back.steps[0]!.video).toMatchObject({ width: 320, sound: true, text: 'A tone' });
    expect(back.steps[0]!.video!.assetId).not.toBe(video.id);
    const theme = await themeFor(other.id);
    const data = await signedPlayerData(back, other.id, theme, 'page', 60);
    expect(data.steps[0]!.video!.src).toContain('/api/files/');
    expect(await db.asset.count({ where: { workspaceId: other.id, kind: 'video' } })).toBe(1);
  });
});
