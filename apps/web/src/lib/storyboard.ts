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
  boardImages,
  Card,
  defaultLook,
  feels,
  grounds,
  kinds,
  Look,
  newScene,
  paces,
  possibleShots,
  shapes,
  shots,
  spread,
  tracks,
  type Kind,
  type Place,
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
  const [voices, images] = [boardAssets(board), boardImages(board)];
  const assetIds = [...voices, ...images];
  const { workspaceId } = demo;
  const known = await db.asset.count({
    where: {
      workspaceId,
      OR: [
        { kind: 'audio', id: { in: voices } },
        { kind: 'img', id: { in: images } },
      ],
    },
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

/** What was found on a saved page in the browser: AI can only point at what is really there. */
const FoundOn = z.object({
  step: z.string().max(64),
  /** Parts that belong together and can step out. */
  groups: z.array(z.array(Card).max(BOARD_LIMITS.cards)).max(6),
  /** Single parts with a name. */
  parts: z.array(Card).max(40),
  /** It is a field that is filled in: the step after that. */
  types: z.object({ to: z.string().max(64), known: z.boolean() }).optional(),
});
type FoundOn = z.infer<typeof FoundOn>;
const Common = {
  language: Language,
  instruction: z.string().trim().max(1000),
  found: z.array(FoundOn).max(BOARD_LIMITS.scenes).default([]),
};
export const DirectRequest = z.object({
  ...Common,
  seconds: z.union([z.literal(15), z.literal(25), z.literal(40), z.literal(60)]),
  look: Look.default(defaultLook),
});
export const ChangeRequest = z.object({
  ...Common,
  instruction: z.string().trim().min(1).max(1000),
  board: Board,
  /** Only this scene may change. */
  scene: z.string().max(64).nullable(),
});
const PICTURES = 8;
/** What may be sent of the words on each page. */
const PAGE_WORDS = 500;

const same = ['same'] as const;
const LookWish = z.object({
  shape: z.enum([...same, ...shapes]),
  ground: z.enum([...same, ...grounds]),
  pace: z.enum([...same, ...paces]),
  track: z.enum([...same, ...tracks]),
  feel: z.enum([...same, ...feels]),
});
const Items = z.array(z.object({ name: z.string(), text: z.string() }));
const SceneWish = z.object({
  kind: z.enum(['screen', 'title', 'compare', 'features']),
  step: z.number(),
  other: z.number(),
  shot: z.enum(shots),
  parts: z.array(z.string()),
  text: z.string(),
  number: z.string(),
  items: Items,
  voice: z.string(),
});
type SceneWish = z.infer<typeof SceneWish>;
const Directed = z.object({
  look: LookWish,
  openings: z.array(z.object({ text: z.string(), voice: z.string() })),
  scenes: z.array(SceneWish),
  end: z.object({ text: z.string(), voice: z.string() }),
  missing: z.array(z.string()),
});
const Changed = z.object({
  look: LookWish,
  scenes: z.array(
    SceneWish.extend({
      id: z.string(),
      keep: z.boolean(),
      kind: z.enum(kinds),
      note: z.string(),
      button: z.string(),
      seconds: z.number(),
    }),
  ),
  missing: z.array(z.string()),
});
type Changed = z.infer<typeof Changed>;
type Directed = z.infer<typeof Directed>;

const SCENES = `- scenes: choose the best steps, usually in the order of the demo, and leave out the rest, such as signing in or settings.
  - kind: screen = one step. title = only large words, for a new chapter or with one impressive number. compare = two steps next to each other, before (step) and after (other). features = two to four things the product does, as items; only what the demo really shows. Most scenes are screens.
  - step: the number of the step, 0 for title and features. other: the second step for compare, otherwise 0. Never use a step for two screens.
  - shot, for screens, one of those listed for the step:
    whole = the screen as it is; good for an overview.
    click = goes close and clicks; good when something happens next.
    type = goes close to a text box, types what was recorded letter by letter and sends it; very good to show how easy it is. The next step of the demo is part of it then: leave that one out, and go on with what comes after.
    lift = one part comes out of the screen; good for the detail that matters most.
    build = the screen puts itself together and its numbers count up; good for dashboards and lists, and for the first scene.
    cards = some parts that belong together leave the screen one by one and line up in a row; very strong, use it once or twice where parts are listed that show what the product can do.
    Use different ones.
  - parts: for cards, the names of the parts from one group of this step, exactly as they are listed, in the best order; for lift and click, one name from the list of single parts if something else than the usual place should be shown. Otherwise empty. Choose what fits the story, not all of them.
  - text: large words next to the screen, at most 45 characters. What it means for the viewer, not what is clicked. Over cards, their names as short sentences are good, such as "Code. SQL. API."
  - number: only if a number that is on this very screen is impressive on its own, exactly as it is written there. The text then goes on from it. Otherwise empty. At most one or two in a video.
  - items: for features: name (at most 24 characters) and text (at most 70). For compare: two names such as "Before" and "After", with empty texts. Otherwise empty.
  - voice: what a speaker says in this scene, one short spoken sentence that adds to the text instead of reading it out. Over cards, say their names in their order.
- missing: names of things the owner asked for that are on none of the screens, as short as possible. Usually empty. Never pretend that something is there.`;

const system = `${BASE}

You are now the director of a short product video made from this demo. It shows people who don't know the product what it does for them, so it is not a list of clicks. For this, the rules about captions above don't apply, but those about facts do.

Tell a small story: the title says what gets easier or better. Then the strongest moments, each a scene. The end says in a few words why to try it.

- look: "same" for each, unless the owner asks for something else or another choice clearly fits what they want.
- openings: exactly three different first scenes to choose from, the best first. text: at most 45 characters. One can ask a question, one can name the problem, one can promise the result. voice: one short sentence.
${SCENES}
- end.text: at most 40 characters. end.voice: one short sentence.
- You can put one or two important words of a text between *stars*, to color them. Never in voice.
- Never use {{ }} in your answer.`;

const changing = `${BASE}

You are the director of a product video that is made from this demo. Its storyboard is given. The owner asks for a change. For this, the rules about captions above don't apply, but those about facts do.

Change only what the owner asks for, and leave everything else exactly as it is. Give all scenes of the video in their new order.
- id: the id of a scene that is there already, or empty for a new one. A scene that you leave out is removed.
- keep: true if the scene stays exactly as it is; then its other fields don't matter and can be empty. Most scenes should be kept.
- note: a small line above the text, usually as it was. button: only for the end. seconds: how long it lasts, 0 = as long as it needs; to make a video shorter, rather remove weak scenes and shorten texts.
- look: "same" for each, unless the owner asks for something that needs another choice.
${SCENES}
- Never write or change quotes or names of customers yourself.
- You can put one or two important words of a text between *stars*, to color them. Never in voice.
- Names in {{ }} stay as they are.`;

/** Numbers that stand somewhere in the demo. */
const numbersIn = (text: string) =>
  [...text.matchAll(/\d[\d.,\u00a0\u202f ]*/g)].map((m) => m[0].replace(/[^\d]/g, ''));

type Seen = {
  step: Step;
  number: number;
  about: StepAbout;
  words: string;
  groups: Card[][];
  parts: Card[];
};

async function look(workspaceId: string, demo: DemoContent, found: FoundOn[]): Promise<Seen[]> {
  const seen: Seen[] = [];
  const on = new Map(found.map((f) => [f.step, f]));
  for (const [i, step] of demo.steps.entries()) {
    if (step.kind !== 'image') continue;
    let words = '';
    if (step.page) {
      const page = editPage(await pageOf(workspaceId, step.page.assetId), step.page.edits);
      const texts = textsOf(page).filter((t) => t.type === 'text');
      words = texts.map((t) => t.text.replace(/\s+/g, ' ').trim()).join(' | ');
    }
    const groups = on.get(step.id)?.groups.filter((g) => g.length > 1) ?? [];
    seen.push({
      step,
      number: i + 1,
      words,
      groups,
      parts: on.get(step.id)?.parts ?? [],
      about: {
        id: step.id,
        screen: !!(step.assetId || step.page),
        chapter: false,
        heading: '',
        caption: step.caption,
        spot: !!step.hotspot,
        clicked: !!step.hotspot && step.hotspot.style !== 'spotlight',
        page: !!step.page,
        cards: groups[0]?.map((c) => c.name),
        // Only what is known can be typed without a person.
        types: demo.steps.some((s) => s.id === on.get(step.id)?.types?.to)
          ? on.get(step.id)!.types
          : undefined,
      },
    });
  }
  return seen.filter((s) => s.about.screen);
}

export type Directing = {
  board: Board;
  /** Other ways to begin. The first one is already in the storyboard. */
  openings: { text: string; voice: string }[];
  /** What was asked for but is on none of the screens. */
  missing: string[];
};

async function withDirector<T extends { language: string; found: FoundOn[] }>(
  actorId: string,
  demoId: string,
  request: T,
  work: (tools: {
    ai: AiProvider;
    workspaceId: string;
    demo: DemoContent;
    seen: Seen[];
  }) => Promise<Directing>,
): Promise<Directing> {
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  if (!(await rateLimit(`director:${actorId}`, 30, 3600)))
    throw new RuleError('common.rateLimited');
  const content = readDemo(docFromUpdate(await readDocState(actorId, demoId)));
  const seen = await look(demo.workspaceId, content, request.found);
  if (!seen.length) throw new RuleError('exports.empty');
  const ai = await aiFor(demo.workspaceId, { userId: actorId, purpose: 'video' });
  try {
    return await work({ ai, workspaceId: demo.workspaceId, demo: content, seen });
  } catch (error) {
    if (error instanceof AiError) throw new RuleError(aiMessages[error.code]);
    if (error instanceof OverBudget) throw new RuleError('recordings.errors.monthLimit');
    throw error;
  }
}

/** A new storyboard. */
export async function directVideo(actorId: string, demoId: string, raw: unknown) {
  const request = DirectRequest.parse(raw);
  return withDirector(actorId, demoId, request, async ({ ai, workspaceId, demo, seen }) => {
    const language = languageName(request.language || demo.language);
    const parts = await shown(workspaceId, demo, seen);
    const count = { 15: '3', 25: '4 to 5', 40: '6 to 8', 60: '8 to 11' }[request.seconds];
    // People say about two and a half words a second.
    const words = Math.round(request.seconds * 2);
    parts.push({
      type: 'text',
      text: `The task: a video of about ${request.seconds} seconds with ${count} scenes between opening and end. All voice texts together: at most ${words} words. Write in ${language}.${wish(request.instruction)}`,
    });
    const { value } = await ai.ask({
      name: 'storyboard',
      system,
      parts,
      schema: Directed,
      maxTokens: 8000,
      signal: AbortSignal.timeout(180_000),
    });
    return boardFrom(value, demo, seen, request.look, request.instruction);
  });
}

/** The same storyboard with what somebody asked for, or only one scene of it. */
export async function changeVideo(actorId: string, demoId: string, raw: unknown) {
  const request = ChangeRequest.parse(raw);
  const { board, scene } = request;
  const only = scene ? board.scenes.find((s) => s.id === scene) : null;
  if (scene && !only) throw new RuleError('video.errors.sceneGone');
  return withDirector(actorId, demoId, request, async ({ ai, workspaceId, demo, seen }) => {
    const language = languageName(request.language || demo.language);
    // For one scene, one picture is enough.
    const near = only ? seen.filter((s) => s.step.id === only.step) : seen;
    const parts = await shown(workspaceId, demo, seen, near);
    const numbers = new Map(seen.map((s) => [s.step.id, s.number]));
    const now = board.scenes.map((s) => ({
      id: s.id,
      kind: s.kind,
      step: numbers.get(s.step ?? '') ?? 0,
      other: numbers.get(s.other ?? '') ?? 0,
      shot: s.shot,
      parts: s.cards.map((c) => c.name),
      note: s.note,
      text: s.text,
      number: s.number,
      items: s.items,
      button: s.button,
      seconds: s.seconds ?? 0,
      voice: s.voice?.text ?? '',
    }));
    const { wall: _, effects: __, subtitles: ___, ...looks } = board.look;
    parts.push({
      type: 'text',
      text: `${asData('The storyboard as it is now', JSON.stringify({ look: looks, scenes: now }))}
${only ? `Change only the scene with the id ${only.id}. Give only this one scene.` : ''} Write in ${language}.${wish(request.instruction)}`,
    });
    const { value } = await ai.ask({
      name: 'storyboard_change',
      system: changing,
      parts,
      schema: Changed,
      maxTokens: 12_000,
      signal: AbortSignal.timeout(180_000),
    });
    return changedBoard(value, board, demo, seen, only?.id ?? null, request.instruction);
  });
}

const wish = (instruction: string) =>
  instruction ? `\nWhat the owner of the demo wants: ${instruction}` : '';

/** The demo as AI sees it: words of every step, and pictures of some. */
async function shown(
  workspaceId: string,
  demo: DemoContent,
  seen: Seen[],
  near: Seen[] = seen,
): Promise<Part[]> {
  const parts: Part[] = [{ type: 'text', text: overview(demo) }];
  const pictured = new Set(spread(near, PICTURES));
  const names = (cards: Card[]) => cards.flatMap((c) => c.name || []).join(' | ');
  for (const s of seen) {
    const clicked = await clickedWords(workspaceId, s.step);
    const single = names(s.parts);
    parts.push({
      type: 'text',
      text: [
        `Step ${s.number}. Possible shots: ${wishable(s.about).join(', ')}.`,
        clicked && asData('Words of what is pointed out', clicked),
        ...s.groups.map((g, i) => asData(`Group ${i + 1} of parts for cards`, names(g))),
        single && near.length <= PICTURES && asData('Single parts', single),
        s.words && asData('Words on this screen', s.words.slice(0, PAGE_WORDS)),
      ]
        .filter(Boolean)
        .join('\n'),
    });
    const picture = pictured.has(s) ? await pictureOf(workspaceId, s.step) : null;
    if (picture) parts.push(picture);
  }
  return parts;
}

/** Where the recording left out what was typed, only a person can say what it was. */
const wishable = (about: StepAbout) =>
  possibleShots(about).filter((s) => s !== 'type' || about.types?.known);

/** Checks everything AI says against the demo. */
class Editor {
  readonly steps: Map<number, Seen>;
  private readonly known: Set<string>;
  readonly missing = new Set<string>();
  constructor(
    demo: DemoContent,
    seen: Seen[],
    /** What people wrote themselves is true. */
    also: string[] = [],
  ) {
    this.steps = new Map(seen.map((s) => [s.number, s]));
    this.known = new Set(
      numbersIn(
        [
          demo.title,
          demo.end.message,
          ...demo.steps.flatMap((s) => [s.heading, s.caption]),
          ...seen.map((s) => s.words),
          ...also,
        ].join('\n'),
      ),
    );
  }
  /** Single digits are mostly words: "3 clicks". Larger numbers have to come from the demo. */
  private honest = (text: string, names: string[]) =>
    numbersIn(text).every((n) => n.length < 2 || this.known.has(n)) &&
    braces(text).every((b) => names.includes(b));
  tidy(text: string, most: number, instead = '', names: string[] = []) {
    const plain = text.replace(/\s+/g, ' ').trim();
    return plain && plain.length <= most && this.honest(plain, names) ? plain : instead;
  }
  voice(text: string, before: Scene['voice'] = null): Scene['voice'] {
    const words = this.tidy(text.replaceAll('*', ''), BOARD_LIMITS.voiceText, '', [
      ...braces(before?.text ?? ''),
    ]);
    if (!words) return text.trim() ? before : null;
    // The same words are still spoken.
    if (words === before?.text) return before;
    return { text: words, assetId: null, seconds: 0, from: '' };
  }
  /** The parts with these names, if they are really on the screen. */
  private partsOf(at: Seen, names: string[]): Card[] {
    const plain = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const all = [...at.groups.flat(), ...at.parts];
    const found: Card[] = [];
    for (const name of names.slice(0, BOARD_LIMITS.cards)) {
      const wanted = plain(name);
      if (!wanted) continue;
      const card =
        all.find((c) => plain(c.name) === wanted) ??
        all.find((c) => c.name && ` ${plain(c.name)} `.includes(` ${wanted} `));
      if (!card) this.missing.add(name.slice(0, BOARD_LIMITS.name));
      else if (!found.includes(card)) found.push(card);
    }
    return found;
  }
  /** What a scene shows, or null where that isn't possible. */
  picture(
    wish: Pick<SceneWish, 'step' | 'other' | 'shot' | 'parts' | 'number' | 'items'> & {
      kind: Kind;
    },
  ): Partial<Scene> | null {
    const at = this.steps.get(wish.step);
    const own = numbersIn(wish.number);
    // A number has to stand on the very screen that is shown.
    const there = at?.words ? numbersIn(at.words) : [...this.known];
    const number =
      own.length === 1 && there.includes(own[0]!)
        ? this.tidy(wish.number, BOARD_LIMITS.number)
        : '';
    const items = wish.items.slice(0, BOARD_LIMITS.items).flatMap((i) => {
      const name = this.tidy(i.name, BOARD_LIMITS.name);
      return name ? [{ name, text: this.tidy(i.text, BOARD_LIMITS.itemText) }] : [];
    });
    if (wish.kind === 'features') return items.length > 1 ? { kind: 'features', items } : null;
    if (wish.kind === 'compare') {
      const other = this.steps.get(wish.other);
      if (!at || !other || at === other) return null;
      return { kind: 'compare', step: at.step.id, other: other.step.id, items: items.slice(0, 2) };
    }
    if (wish.kind !== 'screen')
      return { kind: wish.kind, number, ...(at ? { step: at.step.id } : {}) };
    if (!at) return null;
    const parts = this.partsOf(at, wish.parts);
    const possible = wishable(at.about);
    let shot = possible.includes(wish.shot) ? wish.shot : possible.at(-1)!;
    let focus: Place | null = null;
    let cards: Card[] = [];
    if (wish.shot === 'cards') {
      if (parts.length > 1) [shot, cards] = ['cards', parts];
      else if (parts[0]) [shot, focus] = ['lift', placeOf(parts[0])];
    } else if ((wish.shot === 'lift' || wish.shot === 'click') && parts[0])
      [shot, focus] = [wish.shot, placeOf(parts[0])];
    return { kind: 'screen', step: at.step.id, shot, focus, cards, number };
  }
  look(before: Look, wish: z.infer<typeof LookWish>): Look {
    const chosen = Object.fromEntries(Object.entries(wish).filter(([, v]) => v !== 'same'));
    return Look.parse({ ...before, ...chosen });
  }
  /** What was asked for and isn't there, in a few words each. */
  gaps = (names: string[]) =>
    [
      ...new Set([
        ...this.missing,
        ...names.map((n) => n.replace(/\s+/g, ' ').trim().slice(0, BOARD_LIMITS.name)),
      ]),
    ]
      .filter(Boolean)
      .slice(0, 6);
}
const placeOf = ({ name: _, ...place }: Card): Place => place;

/** Makes a storyboard of the answer, without what isn't true or isn't possible. */
export function boardFrom(
  answer: z.infer<typeof Directed>,
  demo: DemoContent,
  seen: Seen[],
  look: Look,
  /** What the owner said themselves is true. */
  said = '',
): Directing {
  const editor = new Editor(demo, seen, [said]);
  const openings = answer.openings.slice(0, 3).flatMap((o) => {
    const text = editor.tidy(o.text, 90);
    return text ? [{ text, voice: editor.voice(o.voice)?.text ?? '' }] : [];
  });
  const title = openings[0];
  const scenes: Scene[] = [
    newScene('title', {
      text: title?.text ?? demo.title.slice(0, 90),
      voice: title ? editor.voice(title.voice) : null,
    }),
  ];
  const used = new Set<string>();
  for (const s of answer.scenes.slice(0, 14)) {
    const picture = editor.picture(s);
    if (!picture) continue;
    const { kind = 'screen', step } = picture;
    if (kind === 'screen' && used.has(step!)) continue;
    if (kind === 'screen') used.add(step!);
    const typed = picture.shot === 'type' && editor.steps.get(s.step)?.about.types;
    if (typed) used.add(typed.to);
    const caption = editor.steps.get(s.step)?.step.caption ?? '';
    const text = editor.tidy(s.text, 90, kind === 'screen' && caption.length <= 90 ? caption : '');
    if (kind === 'title' && !text) continue;
    scenes.push(newScene(kind, { ...picture, text, voice: editor.voice(s.voice) }));
  }
  if (!used.size) throw new RuleError('ai.errors.unreadable');
  scenes.push(
    newScene('end', {
      text: editor.tidy(answer.end.text, 80, demo.title.slice(0, 80)),
      voice: editor.voice(answer.end.voice),
      button: (demo.end.button?.text ?? '').slice(0, BOARD_LIMITS.button),
    }),
  );
  const board = Board.parse({
    v: 1,
    style: 'launch',
    look: editor.look(look, answer.look),
    scenes,
  });
  return { board, openings, missing: editor.gaps(answer.missing) };
}

/** The storyboard after a change. What wasn't asked for can't change by accident. */
export function changedBoard(
  answer: Changed,
  board: Board,
  demo: DemoContent,
  seen: Seen[],
  only: string | null,
  wished = '',
): Directing {
  const said = board.scenes.flatMap((s) => [
    s.text,
    s.note,
    s.number,
    s.button,
    s.voice?.text ?? '',
    ...s.items.flatMap((i) => [i.name, i.text]),
  ]);
  const editor = new Editor(demo, seen, [...said, wished]);
  const old = new Map(board.scenes.map((s) => [s.id, s]));
  /** Kinds that hold what only a person can give. */
  const fixed = (kind: Kind) => ['quote', 'logos', 'devices'].includes(kind);
  const change = (s: Changed['scenes'][number]): Scene | null => {
    const before = old.get(s.id);
    if (s.keep) return before ?? null;
    if (!before && (fixed(s.kind) || s.kind === 'end')) return null;
    const picture = before && fixed(before.kind) ? {} : editor.picture(s);
    // Only its words are changed then.
    if (!picture && !before) return null;
    const names = braces([before?.text, before?.note].join(' '));
    const same = before?.step === picture?.step && before?.shot === picture?.shot;
    const base = before ?? newScene(picture!.kind!);
    return {
      ...base,
      ...picture,
      // Places somebody chose stay, if nobody asked for others.
      ...(same && before && !s.parts.length ? { focus: before.focus, cards: before.cards } : {}),
      // What was to be typed belongs to its screen.
      ...(picture?.step && picture.step !== before?.step ? { typed: '' } : {}),
      ...(before?.kind === 'end' ? { kind: 'end' as const, step: before.step } : {}),
      text: editor.tidy(
        s.text,
        BOARD_LIMITS.text,
        s.text.trim() ? (before?.text ?? '') : '',
        names,
      ),
      note: editor.tidy(
        s.note,
        BOARD_LIMITS.note,
        s.note.trim() ? (before?.note ?? '') : '',
        names,
      ),
      button: editor.tidy(s.button, BOARD_LIMITS.button, before?.button ?? ''),
      seconds: s.seconds >= 1 ? Math.min(s.seconds, BOARD_LIMITS.seconds) : null,
      voice: editor.voice(s.voice, before?.voice ?? null),
      // Nobody puts words into a customer's mouth.
      ...(before?.kind === 'quote' ? { text: before.text, note: before.note } : {}),
    };
  };
  let scenes: Scene[];
  if (only) {
    const wanted = answer.scenes.find((s) => s.id === only) ?? answer.scenes[0];
    const made = wanted && change({ ...wanted, id: only });
    scenes = board.scenes.map((s) => (s.id === only && made ? made : s));
  } else {
    const used = new Set<string>();
    scenes = answer.scenes.slice(0, BOARD_LIMITS.scenes).flatMap((s) => {
      if (used.has(s.id)) return [];
      if (s.id) used.add(s.id);
      return change(s) ?? [];
    });
  }
  if (!scenes.length) throw new RuleError('ai.errors.unreadable');
  return {
    board: Board.parse({
      ...board,
      look: only ? board.look : editor.look(board.look, answer.look),
      scenes,
    }),
    openings: [],
    missing: editor.gaps(answer.missing),
  };
}
