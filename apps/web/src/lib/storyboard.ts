import 'server-only';
import { AiError, type AiProvider, type Part } from '@kliki/ai';
import { db } from '@kliki/db';
import { docFromUpdate, readDemo } from '@kliki/doc';
import { editPage, textsOf } from '@kliki/page';
import { LanguageCode, languageName, type DemoContent, type Step } from '@kliki/schema';
import {
  Board,
  BOARD_LIMITS,
  boardAssets,
  defaultLook,
  Look,
  newScene,
  possibleShots,
  shots,
  spread,
  type Scene,
  type StepAbout,
} from '@kliki/studio/board';
import { z } from 'zod';
import { aiFor, aiMessages, OverBudget } from './ai';
import { readAssetBytes } from './assets';
import { demoFor, readDocState } from './demos';
import { pageOf } from './page-assets';
import { rateLimit } from './rate-limit';
import { RuleError } from './rule-error';
import { WorkspaceError } from './workspaces';
import { asData, BASE, braces, clickedWords, overview, pictureOf } from './writing';

/**
 * The storyboards of product videos. They are kept here, one for each language of a demo; the
 * videos are made in the browser. The AI director only proposes a storyboard: what it answers
 * is checked against the demo, and a person looks it over before a video is made.
 */

const Language = z.union([z.literal(''), LanguageCode]);

export const SaveVideo = z.object({
  language: Language,
  /** The version this one was made from; 0 = there was none. */
  version: z.number().int().min(0),
  board: Board,
});

export async function saveVideo(actorId: string, demoId: string, raw: unknown) {
  const { language, version, board } = SaveVideo.parse(raw);
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  const assetIds = boardAssets(board);
  const known = await db.asset.count({
    where: { workspaceId: demo.workspaceId, kind: 'audio', id: { in: assetIds } },
  });
  if (known !== assetIds.length) throw new RuleError('demoErrors.foreignAsset');
  const data = { board, assetIds };
  if (version === 0)
    try {
      await db.demoVideo.create({ data: { demoId, language, ...data } });
      return { version: 1 };
    } catch (error) {
      // Somebody else was quicker.
      if ((error as { code?: string }).code === 'P2002')
        throw new RuleError('video.errors.changed');
      throw error;
    }
  const { count } = await db.demoVideo.updateMany({
    where: { demoId, language, version },
    data: { ...data, version: { increment: 1 } },
  });
  if (!count) throw new RuleError('video.errors.changed');
  return { version: version + 1 };
}

export type SavedVideo = { version: number; board: Board };

/** The saved storyboards by language, without what can't be read any more. */
export async function savedVideos(actorId: string, demoId: string) {
  await demoFor(actorId, demoId, 'demos.edit');
  const rows = await db.demoVideo.findMany({ where: { demoId } });
  const videos: Record<string, SavedVideo> = {};
  for (const row of rows) {
    const board = Board.safeParse(row.board);
    if (board.success) videos[row.language] = { version: row.version, board: board.data };
  }
  const sounds = await db.asset.findMany({
    where: { id: { in: rows.flatMap((r) => r.assetIds) }, silencedAt: null },
    select: { id: true, ai: true },
  });
  return { videos, sounds: Object.fromEntries(sounds.map((s) => [s.id, !!s.ai])) };
}

/** A voice recording of the workspace, for the video that is being made. */
export async function videoSound(actorId: string, demoId: string, assetId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  const asset = await db.asset.findFirst({
    where: {
      id: z.uuid().parse(assetId),
      workspaceId: demo.workspaceId,
      kind: 'audio',
      // Not when the person took their voice back.
      silencedAt: null,
    },
  });
  if (!asset) throw new WorkspaceError('not_found');
  return readAssetBytes(asset.key);
}

// ---------------------------------------------------------------------------
// The AI director
// ---------------------------------------------------------------------------

export const DirectRequest = z.object({
  language: Language,
  seconds: z.union([z.literal(15), z.literal(25), z.literal(40)]),
  instruction: z.string().trim().max(1000),
  look: Look.default(defaultLook),
});
const PICTURES = 8;
/** What may be sent of the words on each page. */
const PAGE_WORDS = 500;

const Directed = z.object({
  title: z.object({ text: z.string(), voice: z.string() }),
  scenes: z.array(
    z.object({
      step: z.number(),
      shot: z.enum(shots),
      text: z.string(),
      number: z.string(),
      voice: z.string(),
    }),
  ),
  end: z.object({ text: z.string(), voice: z.string() }),
});
type Directed = z.infer<typeof Directed>;

const system = `${BASE}

You are now the director of a short product video made from this demo. It shows people who don't know the product what it does for them, so it is not a list of clicks. For this, the rules about captions above don't apply, but those about facts do.

Tell a small story: the title says what gets easier or better. Then the strongest moments, each a scene. The end says in a few words why to try it.

- title.text: at most 45 characters.
- scenes: choose the best steps, usually in the order of the demo, and leave out the rest, such as signing in or settings. Never the same step twice.
  - step: the number of the step.
  - shot, one of those listed for the step:
    whole = the screen as it is; good for an overview.
    click = goes close and clicks; good when something happens next.
    lift = one part comes out of the screen; good for the detail that matters most.
    build = the screen puts itself together and its numbers count up; good for dashboards and lists, and for the first scene.
    Use different ones.
  - text: large words next to the screen, at most 45 characters. What it means for the viewer, not what is clicked.
  - number: only if a number that is on this very screen is impressive on its own, exactly as it is written there. The text then goes on from it. Otherwise empty. At most one or two in a video.
  - voice: what a speaker says in this scene, one short spoken sentence that adds to the text instead of reading it out.
- end.text: at most 40 characters. end.voice: one short sentence.
- You can put one or two important words of a text between *stars*, to color them. Never in voice.
- Never use {{ }} in your answer.`;

/** Numbers that stand somewhere in the demo. */
const numbersIn = (text: string) =>
  [...text.matchAll(/\d[\d.,\u00a0\u202f ]*/g)].map((m) => m[0].replace(/[^\d]/g, ''));

type Seen = { step: Step; number: number; about: StepAbout; words: string };

async function look(workspaceId: string, demo: DemoContent): Promise<Seen[]> {
  const seen: Seen[] = [];
  for (const [i, step] of demo.steps.entries()) {
    if (step.kind !== 'image') continue;
    let words = '';
    if (step.page) {
      const page = editPage(await pageOf(workspaceId, step.page.assetId), step.page.edits);
      const texts = textsOf(page).filter((t) => t.type === 'text');
      words = texts.map((t) => t.text.replace(/\s+/g, ' ').trim()).join(' | ');
    }
    seen.push({
      step,
      number: i + 1,
      words,
      about: {
        id: step.id,
        screen: !!(step.assetId || step.page),
        chapter: false,
        heading: '',
        caption: step.caption,
        spot: !!step.hotspot,
        clicked: !!step.hotspot && step.hotspot.style !== 'spotlight',
        page: !!step.page,
      },
    });
  }
  return seen.filter((s) => s.about.screen);
}

export async function directVideo(actorId: string, demoId: string, raw: unknown): Promise<Board> {
  const request = DirectRequest.parse(raw);
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  if (!(await rateLimit(`director:${actorId}`, 30, 3600)))
    throw new RuleError('common.rateLimited');
  const content = readDemo(docFromUpdate(await readDocState(actorId, demoId)));
  const seen = await look(demo.workspaceId, content);
  if (!seen.length) throw new RuleError('exports.empty');
  const ai = await aiFor(demo.workspaceId, { userId: actorId, purpose: 'video' });
  try {
    const answer = await ask(ai, demo.workspaceId, content, seen, request);
    return boardFrom(answer, content, seen, request.look);
  } catch (error) {
    if (error instanceof AiError) throw new RuleError(aiMessages[error.code]);
    if (error instanceof OverBudget) throw new RuleError('recordings.errors.monthLimit');
    throw error;
  }
}

async function ask(
  ai: AiProvider,
  workspaceId: string,
  demo: DemoContent,
  seen: Seen[],
  request: z.infer<typeof DirectRequest>,
): Promise<Directed> {
  const language = languageName(request.language || demo.language);
  const parts: Part[] = [{ type: 'text', text: overview(demo) }];
  const pictured = new Set(spread(seen, PICTURES));
  for (const s of seen) {
    const clicked = await clickedWords(workspaceId, s.step);
    const possible = possibleShots(s.about).join(', ');
    parts.push({
      type: 'text',
      text: [
        `Step ${s.number}. Possible shots: ${possible}.`,
        clicked && asData('Words of what is pointed out', clicked),
        s.words && asData('Words on this screen', s.words.slice(0, PAGE_WORDS)),
      ]
        .filter(Boolean)
        .join('\n'),
    });
    const picture = pictured.has(s) ? await pictureOf(workspaceId, s.step) : null;
    if (picture) parts.push(picture);
  }
  const count = request.seconds === 15 ? '3' : request.seconds === 25 ? '4 to 5' : '6 to 8';
  // People say about two and a half words a second.
  const words = Math.round(request.seconds * 2);
  parts.push({
    type: 'text',
    text: `The task: a video of about ${request.seconds} seconds with ${count} scenes between title and end. All voice texts together: at most ${words} words. Write in ${language}.${
      request.instruction
        ? `\nWhat the owner of the demo wants for this video: ${request.instruction}`
        : ''
    }`,
  });
  const { value } = await ai.ask({
    name: 'storyboard',
    system,
    parts,
    schema: Directed,
    maxTokens: 8000,
    signal: AbortSignal.timeout(180_000),
  });
  return value;
}

/** Makes a storyboard of the answer, without what isn't true or isn't possible. */
export function boardFrom(answer: Directed, demo: DemoContent, seen: Seen[], look: Look): Board {
  const steps = new Map(seen.map((s) => [s.number, s]));
  const known = new Set(
    numbersIn(
      [demo.title, demo.end.message, ...demo.steps.flatMap((s) => [s.heading, s.caption])].join(
        '\n',
      ),
    ),
  );
  for (const s of seen) for (const n of numbersIn(s.words)) known.add(n);
  /** Single digits are mostly words: "3 clicks". Larger numbers have to come from the demo. */
  const honest = (text: string) =>
    numbersIn(text).every((n) => n.length < 2 || known.has(n)) && !braces(text).length;
  const tidy = (text: string, most: number, instead = '') => {
    const plain = text.replace(/\s+/g, ' ').trim();
    return plain && plain.length <= most && honest(plain) ? plain : instead;
  };
  const voice = (text: string): Scene['voice'] => {
    const words = tidy(text.replaceAll('*', ''), BOARD_LIMITS.voiceText);
    return words ? { text: words, assetId: null, seconds: 0, from: '' } : null;
  };

  const scenes: Scene[] = [
    newScene('title', {
      text: tidy(answer.title.text, 90, demo.title.slice(0, 90)),
      voice: voice(answer.title.voice),
    }),
  ];
  const used = new Set<number>();
  for (const s of answer.scenes.slice(0, 12)) {
    const at = steps.get(s.step);
    if (!at || used.has(s.step)) continue;
    used.add(s.step);
    // A number has to stand on the very screen that is shown.
    const there = at.words ? numbersIn(at.words) : [...known];
    const own = numbersIn(s.number);
    const number =
      own.length === 1 && there.includes(own[0]!) ? tidy(s.number, BOARD_LIMITS.number) : '';
    const possible = possibleShots(at.about);
    scenes.push(
      newScene('screen', {
        step: at.step.id,
        shot: possible.includes(s.shot) ? s.shot : possible.at(-1)!,
        text: tidy(s.text, 90, at.step.caption.length <= 90 ? at.step.caption : ''),
        number,
        voice: voice(s.voice),
      }),
    );
  }
  if (!used.size) throw new RuleError('ai.errors.unreadable');
  scenes.push(
    newScene('end', {
      text: tidy(answer.end.text, 80, demo.title.slice(0, 80)),
      voice: voice(answer.end.voice),
      button: (demo.end.button?.text ?? '').slice(0, BOARD_LIMITS.button),
    }),
  );
  return Board.parse({ v: 1, style: 'launch', look, scenes });
}
