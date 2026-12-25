import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import type { PlayerData } from '@kliki/player';
import {
  DemoContent,
  emptyContent,
  fingerprint,
  plainStep,
  textFields,
  type PageInput,
  type Step,
} from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as getFile } from '@/app/api/files/[...key]/route';
import { getEnv } from '@/env';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, makeWav, setupTempStorage } from '../../test/files';
import { createAudioAsset, createImageAsset, redactAsset, signMedia } from './assets';
import { AudioError, processAudio } from './audio';
import { addComment, deleteComment, listComments, resolveComment } from './comments';
import { createDemoFromContent, DemoError, getDraft, publishDemo, updateSharing } from './demos';
import { deleteForGood, trashDemo } from './organise';
import { exportDemo, importDemo } from './export';
import { createPage, deletePage, getPage, listPages, savePage, setPageLive } from './pages';
import { signedPlayerData } from './player-data';
import { servePublicPage } from './public-page';
import { getResults, getVisit, listVisits } from './results';
import { RuleError } from './rule-error';
import { recordEvents, visitToken } from './visits';
import { createWorkspace, WorkspaceError } from './workspaces';

/** A recording: no times, no other languages. */
const plain = { cues: [], from: null, langs: {} };
const storage = setupTempStorage();
beforeEach(resetDatabase);

async function team() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  const image = await createImageAsset(owner.id, workspace.id, await makePng(640, 400));
  const outsider = await makeUser('Outsider');
  await createWorkspace(outsider.id, 'Theirs');
  const viewer = await makeUser('Viewer');
  await db.member.create({
    data: { workspaceId: workspace.id, userId: viewer.id, role: 'viewer' },
  });
  const editor = await makeUser('Editor');
  await db.member.create({
    data: { workspaceId: workspace.id, userId: editor.id, role: 'editor' },
  });
  const step = (id: string, more: Partial<Step> = {}): Step => ({
    ...plainStep,
    id,
    assetId: image.id,
    caption: `Step ${id}`,
    ...more,
  });
  const make = async (title: string, steps: Step[], more: Partial<DemoContent> = {}) =>
    createDemoFromContent(
      owner.id,
      workspace.id,
      DemoContent.parse({ ...emptyContent(title), steps, ...more }),
    );
  const live = async (title: string) => {
    const demo = await make(title, [step('a')]);
    await publishDemo(owner.id, demo.id);
    return db.demo.findUniqueOrThrow({ where: { id: demo.id } });
  };
  return { owner, workspace, image, outsider, viewer, editor, step, make, live };
}

const code = (c: string) => (e: unknown) =>
  (e instanceof DemoError || e instanceof WorkspaceError || e instanceof AudioError) &&
  e.code === c;

describe('recordings', () => {
  it('measures the sound itself and drops everything around it', () => {
    const { bytes, seconds } = processAudio(makeWav({ seconds: 1.5, extra: 'made by someone' }));
    expect(seconds).toBe(1.5);
    expect(bytes.toString('latin1')).not.toContain('made by');
    expect(bytes.length).toBe(44 + 1.5 * 16_000 * 2);
    expect(processAudio(bytes).seconds).toBe(1.5);
  });

  it('refuses other files, other formats, and wrong lengths', () => {
    const fails = (file: Buffer, why: string) =>
      expect(() => processAudio(file)).toThrowError(
        expect.objectContaining({ code: why }) as unknown as Error,
      );
    fails(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'.repeat(3)), 'not_audio');
    fails(makeWav({ channels: 2 }), 'not_audio');
    fails(makeWav({ rate: 48_000 }), 'not_audio');
    fails(makeWav({ seconds: 0.1 }), 'empty');
    fails(makeWav({ seconds: 121, rate: 8000 }), 'too_long');
    const endless = makeWav();
    endless.writeUInt32LE(0xffffffff, 16); // a chunk that claims to be huge
    fails(endless, 'not_audio');
  });

  it('are for editors of the workspace, and never treated as pictures', async () => {
    const { owner, workspace, outsider, viewer } = await team();
    const audio = await createAudioAsset(owner.id, workspace.id, makeWav());
    for (const [who, why] of [
      [outsider, 'not_found'],
      [viewer, 'forbidden'],
    ] as const)
      await expect(createAudioAsset(who.id, workspace.id, makeWav())).rejects.toSatisfy(code(why));
    const theirs = await db.workspace.findFirstOrThrow({ where: { name: 'Theirs' } });
    expect(await signMedia(theirs.id, [audio.id], 60)).toEqual([]);
    await expect(
      redactAsset(owner.id, audio.id, [{ x: 0, y: 0, w: 10, h: 10 }], 'blur'),
    ).rejects.toThrow();
  });

  it('are served in parts, which some browsers need to play them', async () => {
    const { owner, workspace } = await team();
    const { src } = await createAudioAsset(owner.id, workspace.id, makeWav());
    const url = new URL(src, getEnv().APP_URL);
    const key = decodeURIComponent(url.pathname).replace('/api/files/', '').split('/');
    const get = (range?: string) =>
      getFile(new Request(url, { headers: range ? { range } : {} }), {
        params: Promise.resolve({ key }),
      });
    const whole = await get();
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('audio/wav');
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    const all = Buffer.from(await whole.arrayBuffer());
    const part = await get('bytes=0-1');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 0-1/${all.length}`);
    expect(Buffer.from(await part.arrayBuffer()).toString()).toBe('RI');
    const rest = await get('bytes=44-');
    expect(Buffer.from(await rest.arrayBuffer()).equals(all.subarray(44))).toBe(true);
    expect((await get('bytes=999999999-')).status).toBe(200);
  });
});

describe('publishing', () => {
  it('stops at buttons that lead nowhere, and at recordings without words', async () => {
    const { owner, workspace, step, make } = await team();
    const publish = async (steps: Step[]) => publishDemo(owner.id, (await make('T', steps)).id);
    const choice = (target: Step['choices'][number]['target'], text = 'Go') => [
      { id: 'c', text, target },
    ];
    await expect(
      publish([step('a', { choices: choice({ to: 'step', step: 'gone' }) })]),
    ).rejects.toSatisfy(code('broken_path'));
    await expect(publish([step('a', { choices: choice(null, '') })])).rejects.toSatisfy(
      code('broken_path'),
    );
    await expect(
      publish([step('a', { next: { to: 'demo', demo: 'nosuchdemo12' } })]),
    ).rejects.toSatisfy(code('demo_target'));
    const audio = await createAudioAsset(owner.id, workspace.id, makeWav());
    const voice = { assetId: audio.id, seconds: 1, text: '', ...plain };
    await expect(publish([step('a', { voice })])).rejects.toSatisfy(code('voice_text'));
    await publish([step('a', { voice: { ...voice, text: 'Hello' } })]);
    // A loop is allowed.
    await publish([step('a'), step('b', { next: { to: 'step', step: 'a' } })]);
  });

  it("won't link to a demo of another workspace", async () => {
    const { owner, outsider, step, make } = await team();
    const theirs = await db.workspace.findFirstOrThrow({ where: { name: 'Theirs' } });
    const image = await createImageAsset(outsider.id, theirs.id, await makePng());
    const other = await createDemoFromContent(
      outsider.id,
      theirs.id,
      DemoContent.parse({
        ...emptyContent('Secret'),
        steps: [{ ...plainStep, id: 'x', assetId: image.id }],
      }),
    );
    await publishDemo(outsider.id, other.id);
    const { publicId } = await db.demo.findUniqueOrThrow({ where: { id: other.id } });
    const demo = await make('T', [step('a', { next: { to: 'demo', demo: publicId } })]);
    await expect(publishDemo(owner.id, demo.id)).rejects.toSatisfy(code('demo_target'));
  });
});

describe('a demo with everything in it', () => {
  async function full() {
    const t = await team();
    const audio = await createAudioAsset(t.owner.id, t.workspace.id, makeWav());
    const target = await t.live('Second demo');
    const steps = [
      t.step('intro', {
        kind: 'chapter',
        assetId: null,
        heading: 'Welcome',
        caption: 'Hi {{name}}',
      }),
      t.step('a', {
        voice: { assetId: audio.id, seconds: 1, text: 'Look here', ...plain },
        buttonText: 'Onwards',
        form: {
          title: 'About you',
          submitText: 'Go',
          required: false,
          fields: [
            {
              id: 'q',
              type: 'choice',
              label: 'Size',
              required: true,
              options: ['S', 'L'],
              variable: null,
            },
          ],
        },
      }),
      t.step('b', {
        choices: [
          { id: 'c1', text: 'Again', target: { to: 'step', step: 'a' } },
          { id: 'c2', text: 'Other demo', target: { to: 'demo', demo: target.publicId } },
          { id: 'c3', text: 'Site', target: { to: 'url', url: 'https://example.com/more' } },
          { id: 'c4', text: 'Done', target: { to: 'end' } },
        ],
      }),
    ];
    const base = {
      ...emptyContent('Everything'),
      steps,
      variables: [{ name: 'name', fallback: 'there' }],
      end: {
        ...emptyContent('').end,
        message: 'Bye',
        button: { text: 'Start', url: 'https://example.com/start' },
      },
    };
    const texts = Object.fromEntries(
      textFields(base).map((f) => [f.key, { text: `DE ${f.text}`, from: fingerprint(f.text) }]),
    );
    const demo = await t.make('Everything', steps, {
      ...base,
      translations: [{ lang: 'de', texts }],
    });
    return { ...t, demo, target, audio, texts };
  }

  it('exports one offline file that imports back whole', async () => {
    const { owner, workspace, demo, target, audio } = await full();
    const { html } = await exportDemo(owner.id, demo.id);
    expect(html).not.toContain(getEnv().APP_URL);
    expect(html).not.toContain(`/d/${target.publicId}`);
    expect(html).toContain('media-src data:');
    expect(html).not.toMatch(/(src|href)="https?:/);

    const copy = await importDemo(owner.id, workspace.id, html);
    const original = (await getDraft(owner.id, demo.id)).content;
    const content = (await getDraft(owner.id, copy.id)).content;
    expect(content.translations).toEqual(original.translations);
    expect(content.steps[0]).toMatchObject({ kind: 'chapter', heading: 'Welcome', assetId: null });
    const voice = content.steps[1]!.voice!;
    expect(voice).toMatchObject({ seconds: 1, text: 'Look here' });
    expect(voice.assetId).not.toBe(audio.id);
    expect(await signMedia(workspace.id, [voice.assetId], 60)).toHaveLength(1);
    // The other demo has another address elsewhere, so the editor asks again.
    expect(content.steps[2]!.choices.map((c) => c.target)).toEqual([
      { to: 'step', step: 'a' },
      { to: 'demo', demo: '' },
      { to: 'url', url: 'https://example.com/more' },
      { to: 'end' },
    ]);
    await expect(publishDemo(owner.id, copy.id)).rejects.toSatisfy(code('broken_path'));
  });

  it('gives the player every translated text under the name it looks for', async () => {
    const { owner, workspace, demo, target } = await full();
    const { content } = await getDraft(owner.id, demo.id);
    const theme = await db.theme.findUnique({ where: { workspaceId: workspace.id } });
    const data = (await signedPlayerData(
      content,
      workspace.id,
      (theme ?? { color: '#000000', font: 'system', radius: 8, logoAssetId: null }) as never,
      'embed',
      600,
    )) as PlayerData;
    expect(data.languages?.map((l) => [l.code, l.name])).toEqual([
      ['en', 'English'],
      ['de', 'Deutsch'],
    ]);
    expect(data.steps[2]!.choices![1]!.target).toEqual({
      to: 'url',
      here: true,
      url: `/embed/${target.publicId}`,
    });
    expect(data.steps[1]!.voice!.src).toContain('/api/files/');
    const german = data.languages![1]!.texts;
    expect(Object.keys(german).sort()).toEqual(
      textFields(content)
        .map((f) => f.key)
        .sort(),
    );
  });
});

describe('what people chose', () => {
  it('counts each button once per use, and only real buttons', async () => {
    const { owner, step, make } = await team();
    const demo = await make('Fork', [
      step('a', {
        choices: [
          { id: 'left', text: 'Left', target: null },
          { id: 'right', text: 'Right', target: { to: 'end' } },
        ],
      }),
      step('b'),
    ]);
    await publishDemo(owner.id, demo.id);
    const { publishedVersionId } = await db.demo.findUniqueOrThrow({ where: { id: demo.id } });
    const opened = new Date(Date.now() - 600_000);
    const send = (who: string, picks: [string, string][]) => {
      const token = visitToken({
        demoId: demo.id,
        versionId: publishedVersionId!,
        linkId: null,
        referrer: null,
        embedded: false,
        now: opened,
      });
      const events = [
        { n: 1, t: 'view' as const, at: 1 },
        { n: 2, t: 'step_seen' as const, at: 2, step: 'a' },
        ...picks.map(([s, choice], i) => ({
          n: 3 + i,
          t: 'choice_made' as const,
          at: 10 + i,
          step: s,
          choice,
        })),
      ];
      return recordEvents(
        { token, visitor: who.padEnd(20, '_'), now: 5000, active: 3000, touch: false, events },
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36',
        new Date(opened.getTime() + 5000),
      );
    };
    await send('ann', [['a', 'left']]);
    await send('bob', [
      ['a', 'left'],
      ['a', 'right'],
      ['a', 'invented'],
      ['b', 'left'],
    ]);
    const filter = { from: null, to: null, linkId: null };
    const results = await getResults(owner.id, demo.id, filter);
    expect(results.choices).toEqual([
      {
        stepId: 'a',
        number: 1,
        caption: 'Step a',
        options: [
          { text: 'Left', count: 2 },
          { text: 'Right', count: 1 },
        ],
      },
    ]);
    const { visits } = await listVisits(owner.id, demo.id, filter, 1);
    const paths = await Promise.all(
      visits.map(async (v) => (await getVisit(owner.id, demo.id, v.id)).visit.events),
    );
    expect(paths.flat().filter((e) => e.choice === 'Right')).toHaveLength(1);
  });
});

describe('comments', () => {
  it('are for editors of that workspace only', async () => {
    const { owner, editor, viewer, outsider, step, make } = await team();
    const demo = await make('T', [step('a')]);
    const input = { demoId: demo.id, place: 'a', body: 'Shorter?' };
    await addComment(editor.id, input);
    const [comment] = await listComments(owner.id, demo.id);
    expect(comment).toMatchObject({
      place: 'a',
      body: 'Shorter?',
      author: 'Editor',
      resolved: false,
    });
    for (const [who, why] of [
      [viewer, 'forbidden'],
      [outsider, 'not_found'],
    ] as const) {
      await expect(listComments(who.id, demo.id)).rejects.toSatisfy(code(why));
      await expect(addComment(who.id, input)).rejects.toSatisfy(code(why));
      await expect(resolveComment(who.id, comment!.id, true)).rejects.toSatisfy(code(why));
      await expect(deleteComment(who.id, comment!.id)).rejects.toSatisfy(code(why));
    }
    await resolveComment(owner.id, comment!.id, true);
    expect((await listComments(editor.id, demo.id))[0]!.resolved).toBe(true);
    // An editor may delete only their own.
    await addComment(owner.id, { ...input, body: 'Mine' });
    const mine = (await listComments(editor.id, demo.id)).find((c) => c.body === 'Mine')!;
    expect(mine.canDelete).toBe(false);
    await expect(deleteComment(editor.id, mine.id)).rejects.toSatisfy(code('forbidden'));
    await deleteComment(owner.id, comment!.id);
    expect(await listComments(owner.id, demo.id)).toHaveLength(1);
    // Never part of the demo that others get.
    expect((await exportDemo(owner.id, demo.id)).html).not.toContain('Mine');
    await trashDemo(owner.id, demo.id);
    await deleteForGood(owner.id, demo.id);
    expect(await db.comment.count()).toBe(0);
  });
});

describe('pages', () => {
  const get = async (publicId: string, mode: 'page' | 'embed' = 'page', query = '') => {
    const path = `/${mode === 'embed' ? 'embed/' : ''}p/${publicId}${query}`;
    const response = await servePublicPage(
      new Request(`${getEnv().APP_URL}${path}`),
      publicId,
      mode,
    );
    return { response, html: await response.text() };
  };
  const showcase = (demos: string[], title = 'Tours'): PageInput => ({
    kind: 'showcase',
    title,
    content: { intro: '', sections: [{ id: 's', title: 'Basics <b>', demos }] },
  });

  it('show only live demos of the same workspace, and only once switched on', async () => {
    const { owner, workspace, outsider, viewer, editor, step, make, live } = await team();
    const good = await live('Good tour');
    const draft = await make('Hidden draft', [step('a')]);
    const id = await createPage(owner.id, workspace.id, 'showcase', 'Tours');
    const { publicId } = await db.demoPage.findUniqueOrThrow({ where: { id } });
    await expect(setPageLive(owner.id, id, true)).rejects.toBeInstanceOf(RuleError);
    await savePage(owner.id, id, showcase([good.id, draft.id, randomUUID()]));
    expect((await getPage(owner.id, id)).page.content).toMatchObject({
      sections: [{ demos: [good.id, draft.id] }],
    });
    expect((await get(publicId)).response.status).toBe(404);

    for (const work of [
      () => getPage(outsider.id, id),
      () => savePage(outsider.id, id, showcase([good.id])),
      () => setPageLive(outsider.id, id, true),
      () => deletePage(outsider.id, id),
      () => listPages(outsider.id, workspace.id),
      () => createPage(outsider.id, workspace.id, 'showcase', 'X'),
    ])
      await expect(work()).rejects.toSatisfy(code('not_found'));
    await expect(savePage(viewer.id, id, showcase([good.id]))).rejects.toSatisfy(code('forbidden'));
    expect(await listPages(viewer.id, workspace.id)).toHaveLength(1);
    await getPage(editor.id, id);

    await setPageLive(owner.id, id, true);
    const { response, html } = await get(publicId);
    expect(response.status).toBe(200);
    const csp = response.headers.get('content-security-policy')!;
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('script-src');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(html).toContain('Good tour');
    expect(html).toContain(`/d/${good.publicId}`);
    expect(html).not.toContain('Hidden draft');
    expect(html).toContain('Basics &lt;b&gt;');
    // A live page can't be saved in a broken state.
    await expect(savePage(owner.id, id, showcase([]))).rejects.toBeInstanceOf(RuleError);
    await setPageLive(owner.id, id, false);
    expect((await get(publicId)).response.status).toBe(404);
  });

  it('hide the picture of a demo with a password, and a demo that has ended', async () => {
    const { owner, workspace, live } = await team();
    const locked = await live('Locked');
    const ended = await live('Ended');
    await updateSharing(owner.id, {
      demoId: locked.id,
      visibility: 'unlisted',
      password: 'letmein',
      removePassword: false,
      expiresAt: '',
    });
    await db.demo.update({ where: { id: ended.id }, data: { expiresAt: new Date(0) } });
    const id = await createPage(owner.id, workspace.id, 'showcase', 'Tours');
    await savePage(owner.id, id, showcase([locked.id, ended.id]));
    await setPageLive(owner.id, id, true);
    const { publicId } = await db.demoPage.findUniqueOrThrow({ where: { id } });
    const { html } = await get(publicId);
    expect(html).toContain('Locked');
    expect(html).not.toContain('Ended');
    expect(html).not.toContain('<img');
  });

  it('work as a hub in another app: search, then open a demo in place', async () => {
    const { owner, workspace, live } = await team();
    const [one, two] = [await live('Invite your team'), await live('Export a report')];
    const id = await createPage(owner.id, workspace.id, 'showcase', 'Help');
    await savePage(owner.id, id, showcase([one.id, two.id], 'Help'));
    await setPageLive(owner.id, id, true);
    const { publicId } = await db.demoPage.findUniqueOrThrow({ where: { id } });
    const list = await get(publicId, 'embed', '?find=REPORT');
    expect(list.html).toContain('Export a report');
    expect(list.html).not.toContain('Invite your team');
    expect(list.html).toContain(`open=${two.publicId}`);
    const none = await get(publicId, 'embed', '?find=%22%3E%3Cscript%3E');
    expect(none.html).not.toContain('<script');
    const open = await get(publicId, 'embed', `?find=report&open=${two.publicId}`);
    expect(open.html).toContain(`src="/embed/${two.publicId}"`);
    expect(open.html).toContain(`/embed/p/${publicId}?find=report"`);
    expect(open.response.headers.get('content-security-policy')).toContain("frame-src 'self'");
    expect((await get(publicId, 'embed', '?open=somethingelse')).html).not.toContain('<iframe');
  });

  it('ask questions and show the demos whose rules fit', async () => {
    const { owner, workspace, live } = await team();
    const [admin, user, both] = [
      await live('For admins'),
      await live('For users'),
      await live('Basics'),
    ];
    const id = await createPage(owner.id, workspace.id, 'routing', 'Find yours');
    await savePage(owner.id, id, {
      kind: 'routing',
      title: 'Find yours',
      content: {
        intro: '',
        questions: [
          {
            id: 'role',
            text: 'What do you do?',
            options: [
              { id: 'admin', text: 'Admin' },
              { id: 'user', text: 'User' },
              { id: 'other', text: 'Other' },
            ],
          },
        ],
        rules: [
          { id: 'r1', when: { role: 'admin' }, demos: [admin.id] },
          { id: 'r2', when: { role: 'user' }, demos: [user.id] },
        ],
        otherwise: [both.id],
      },
    });
    await setPageLive(owner.id, id, true);
    const { publicId } = await db.demoPage.findUniqueOrThrow({ where: { id } });
    expect((await get(publicId)).html).toContain('name="q1" value="admin"');
    const shown = async (query: string) => {
      const { html } = await get(publicId, 'page', query);
      return ['For admins', 'For users', 'Basics'].filter((title) => html.includes(title));
    };
    expect(await shown('?q1=admin')).toEqual(['For admins']);
    expect(await shown('?q1=user')).toEqual(['For users']);
    expect(await shown('?q1=other')).toEqual(['Basics']);
    expect(await shown('?q1=invented')).toEqual([]);
    // A second question comes after the first, which travels along.
    await savePage(owner.id, id, {
      kind: 'routing',
      title: 'Find yours',
      content: {
        intro: '',
        questions: ['role', 'size'].map((question) => ({
          id: question,
          text: `Which ${question}?`,
          options: [
            { id: 'admin', text: 'Admin' },
            { id: 'user', text: 'User' },
          ],
        })),
        rules: [{ id: 'r1', when: { role: 'admin', size: 'user' }, demos: [admin.id] }],
        otherwise: [both.id],
      },
    });
    const first = (await get(publicId)).html;
    expect(first).toContain('Question 1 of 2');
    expect(first).not.toContain('Which size?');
    const second = (await get(publicId, 'page', '?q1=admin')).html;
    expect(second).toContain('<input type="hidden" name="q1" value="admin">');
    expect(second).toContain('name="q2" value="user"');
    expect(second).not.toContain('Which role?');
    expect(await shown('?q1=admin&q2=user')).toEqual(['For admins']);
    expect(await shown('?q1=user&q2=user')).toEqual(['Basics']);
    // A rule whose demo went offline falls back too, so nobody sees an empty page.
    await db.demo.update({ where: { id: admin.id }, data: { publishedVersionId: null } });
    expect(await shown('?q1=admin&q2=user')).toEqual(['Basics']);
  });
});

it('keeps recordings that a demo uses, and only those', async () => {
  const { runFileCleanup, UNUSED_GRACE_HOURS } = await import('./cleanup');
  const { owner, workspace, step, make } = await team();
  const used = await createAudioAsset(owner.id, workspace.id, makeWav());
  const unused = await createAudioAsset(owner.id, workspace.id, makeWav());
  await make('T', [step('a', { voice: { assetId: used.id, seconds: 1, text: 'Hi', ...plain } })]);
  const files = await db.asset.findMany({ where: { kind: 'audio' } });
  await runFileCleanup();
  await runFileCleanup(new Date(Date.now() + (UNUSED_GRACE_HOURS + 1) * 3_600_000));
  const kept = (await db.asset.findMany({ where: { kind: 'audio' } })).map((a) => a.id);
  expect(kept).toEqual([used.id]);
  const gone = files.find((f) => f.id === unused.id)!;
  expect(await storage.get(gone.key)).toBeNull();
});
