/**
 * The storyboard: what a video shows, in order. People edit it, AI proposes it, and the film
 * is made from it. Nothing here needs a browser, so the server uses it too.
 */
import { z } from 'zod';

export const BOARD_LIMITS = {
  scenes: 130,
  text: 300,
  note: 120,
  number: 14,
  button: 40,
  voiceText: 500,
  cards: 6,
  name: 60,
  items: 4,
  itemText: 120,
  images: 8,
  seconds: 60,
  typed: 300,
} as const;

/**
 * How a screen is shown.
 * - whole: the window, seen from the side
 * - click: up close, with a cursor that clicks
 * - type: up close too: text is typed into a field, and sent
 * - lift: one part comes out of the window
 * - build: the page puts itself together and its numbers count up
 * - cards: some parts that belong together leave the window and line up under the words
 */
export const shots = ['whole', 'click', 'type', 'lift', 'build', 'cards'] as const;
export type Shot = (typeof shots)[number];
export const shapes = ['wide', 'tall', 'square'] as const;
export type Shape = (typeof shapes)[number];
export const grounds = ['dark', 'light', 'brand'] as const;
export type Ground = (typeof grounds)[number];
export const paces = ['calm', 'normal', 'quick'] as const;
export type Pace = (typeof paces)[number];
export const tracks = ['none', 'calm', 'bright', 'drive'] as const;
export type Track = (typeof tracks)[number];

/**
 * How everything moves and looks.
 * - cinematic: seen from the side, soft light, words rise
 * - minimal: flat and calm, words fade in
 * - bold: hard cuts with slabs of color, words slam
 * - playful: windows bounce, words pop, shapes in the background
 */
export const feels = ['cinematic', 'minimal', 'bold', 'playful'] as const;
export type Feel = (typeof feels)[number];
/**
 * - title, end: words, perhaps with a large number
 * - screen: one screen of the demo, see `shots`
 * - compare: two screens next to each other, before and after
 * - devices: a computer with a phone in front of it
 * - features: up to four things with a line about each
 * - quote: what a customer said
 * - logos: who uses it
 */
export const kinds = [
  'title',
  'screen',
  'compare',
  'devices',
  'features',
  'quote',
  'logos',
  'end',
] as const;
export type Kind = (typeof kinds)[number];
/** Kinds that need a second screen. */
export const isPair = (kind: Kind) => kind === 'compare' || kind === 'devices';
/** Before a voice starts, so the picture has changed by then. */
export const VOICE_AT = 0.25;

/** A place on a screen, in parts of it from 0 to 1. `k`: the element of a saved page that is there. */
const Part01 = z.number().min(0).max(1);
export const Place = z.object({
  k: z.number().int().nullable(),
  x: Part01,
  y: Part01,
  w: Part01,
  h: Part01,
});
export type Place = z.infer<typeof Place>;
export const Card = Place.extend({ name: z.string().max(BOARD_LIMITS.name) });
export type Card = z.infer<typeof Card>;

const Id = z.string().regex(/^[\w-]{1,64}$/);
export const BoardVoice = z.object({
  text: z.string().max(BOARD_LIMITS.voiceText),
  /** null = the words are there, but nobody has spoken them yet. */
  assetId: z.uuid().nullable(),
  seconds: z.number().min(0).max(300),
  /** Fingerprint of the words that were spoken, to notice later changes. */
  from: z.string().max(100),
});
export type BoardVoice = z.infer<typeof BoardVoice>;

export const Scene = z.object({
  id: Id,
  kind: z.enum(kinds),
  /** The screen it shows. A title can stand over one. */
  step: Id.nullable(),
  /** Words between *stars* are in the accent color. */
  text: z.string().max(BOARD_LIMITS.text),
  /** A small line above. */
  note: z.string().max(BOARD_LIMITS.note),
  /** Counts up, very large. */
  number: z.string().max(BOARD_LIMITS.number),
  shot: z.enum(shots),
  /** What to go to instead of the hotspot. */
  focus: Place.nullable().default(null),
  /** What is typed, instead of what was recorded. */
  typed: z.string().max(BOARD_LIMITS.typed).default(''),
  /** What steps out. Empty = what fits best. */
  cards: z.array(Card).max(BOARD_LIMITS.cards).default([]),
  /** At the end. */
  button: z.string().max(BOARD_LIMITS.button),
  /** null = as long as it takes to read or say. */
  seconds: z.number().min(1).max(BOARD_LIMITS.seconds).nullable(),
  voice: BoardVoice.nullable(),
  /** Seconds before the voice starts. */
  voiceAt: z.number().min(0).max(20).default(VOICE_AT),
  /** The second screen of a comparison, or the phone. */
  other: Id.nullable().default(null),
  /** Features, or what to call the two screens of a comparison. */
  items: z
    .array(
      z.object({
        name: z.string().max(BOARD_LIMITS.name),
        text: z.string().max(BOARD_LIMITS.itemText),
      }),
    )
    .max(BOARD_LIMITS.items)
    .default([]),
  /** Logos, or the photo of who said it. */
  images: z.array(z.uuid()).max(BOARD_LIMITS.images).default([]),
});
export type Scene = z.infer<typeof Scene>;

export const Look = z.object({
  shape: z.enum(shapes),
  ground: z.enum(grounds),
  pace: z.enum(paces),
  track: z.enum(tracks),
  effects: z.boolean(),
  /** All screens at once, before the end. */
  wall: z.boolean(),
  feel: z.enum(feels).default('cinematic'),
  /** What is said can be read too. */
  subtitles: z.boolean().default(false),
});
export type Look = z.infer<typeof Look>;

const Element = z.number().int().min(0).max(1_000_000);
const Cell = z.string().max(80);
/** Invented data for one screen: other words for some texts, and tables or bars where it is empty. */
export const Samples = z.object({
  /** What the screen looked like when they were made: they fit only that one. */
  mark: z.string().max(40).default(''),
  texts: z
    .array(z.object({ k: Element, n: z.number().int().min(0).max(100_000), text: Cell }))
    .max(200),
  tables: z
    .array(
      z.object({
        k: Element,
        columns: z.array(Cell).max(6),
        rows: z.array(z.array(Cell).max(6)).max(8),
        /** Instead of a table. */
        bars: z.array(z.object({ name: Cell, value: z.number().min(0).max(1e12) })).max(8),
      }),
    )
    .max(4),
});
export type Samples = z.infer<typeof Samples>;

export const Board = z
  .object({
    v: z.literal(1),
    style: z.enum(['walkthrough', 'launch']),
    look: Look,
    scenes: z.array(Scene).min(1).max(BOARD_LIMITS.scenes),
    /** Invented data for empty screens, by step. Only this video shows it. */
    samples: z.record(Id, Samples).optional(),
    /** What each step looked like when a video was last made, to notice later changes. */
    filmed: z.record(Id, z.string().max(40)).optional(),
  })
  .refine((b) => new Set(b.scenes.map((s) => s.id)).size === b.scenes.length, 'duplicate scene');
export type Board = z.infer<typeof Board>;

export const defaultLook: Look = {
  shape: 'wide',
  ground: 'dark',
  pace: 'normal',
  track: 'bright',
  effects: true,
  wall: true,
  feel: 'cinematic',
  subtitles: false,
};

let made = 0;
export const sceneId = () => `s${Date.now().toString(36)}${(made++).toString(36)}`;
export const newScene = (kind: Scene['kind'], more: Partial<Scene> = {}): Scene => ({
  id: sceneId(),
  kind,
  step: null,
  text: '',
  note: '',
  number: '',
  shot: 'whole',
  focus: null,
  typed: '',
  cards: [],
  button: '',
  seconds: null,
  voice: null,
  voiceAt: VOICE_AT,
  other: null,
  items: [],
  images: [],
  ...more,
});

/** What a storyboard may know about a step of the demo. */
export type StepAbout = {
  id: string;
  /** Without a picture: a title screen. */
  screen: boolean;
  chapter: boolean;
  heading: string;
  caption: string;
  /** Something is pointed out. */
  spot: boolean;
  /** It is clicked, rather than only shown. */
  clicked: boolean;
  /** It is a field that is filled in: the step after that. */
  types?: { to: string; /** What was typed is known. */ known: boolean } | undefined;
  /** A saved page, which can be taken apart. */
  page: boolean;
  /** The names of parts that belong together and can step out. */
  cards?: string[];
  /** A voiceover it already has. */
  voice?: BoardVoice | null;
};

/** What works at once. Close-ups need a place to go to: the hotspot, or one that was chosen. */
export const possibleShots = (
  step: StepAbout | undefined,
  scene?: Pick<Scene, 'focus' | 'cards'>,
): Shot[] =>
  !step?.screen
    ? ['whole']
    : [
        'whole',
        ...(step.spot || scene?.focus ? (['click', 'lift'] as const) : []),
        ...(step.types ? (['type'] as const) : []),
        ...(step.page ? (['build'] as const) : []),
        ...(step.cards?.length || scene?.cards.length ? (['cards'] as const) : []),
      ];

/** The storyboard of a whole demo, without AI. */
export function walkthrough(
  demo: { title: string; end: string; button: string; steps: StepAbout[] },
  look: Look = defaultLook,
): Board {
  const { steps } = demo;
  const first = steps.find((s) => s.screen && !s.chapter);
  const opening = steps[0]?.chapter ? steps[0] : null;
  const scenes: Scene[] = [
    newScene('title', {
      text: cut(opening?.heading || demo.title, BOARD_LIMITS.text),
      note: cut(
        opening?.caption && opening.caption.length <= BOARD_LIMITS.note ? opening.caption : '',
      ),
      step: first?.id ?? null,
    }),
  ];
  // The same cards step out only once.
  const shown = new Set<string>();
  const isNew = (cards: string[] | undefined) => {
    const key = cards?.join('\n');
    if (!key || shown.has(key)) return false;
    shown.add(key);
    return true;
  };
  /** Steps that are part of the scene before them: what was typed there is sent. */
  const joined = new Set<StepAbout>();
  for (const [i, step] of steps.entries()) {
    if (step === opening || joined.has(step)) continue;
    if (step.chapter)
      scenes.push(
        newScene('title', {
          text: cut(step.heading || step.caption, BOARD_LIMITS.text),
          note: cut(step.heading && step.caption.length <= BOARD_LIMITS.note ? step.caption : ''),
        }),
      );
    else if (step.screen) {
      const next = steps[i + 1];
      const types = !!step.types?.known;
      // What somebody says about the next step would be lost.
      if (types && next?.id === step.types!.to && next.clicked && !next.types && !next.voice)
        joined.add(next);
      scenes.push(
        newScene('screen', {
          step: step.id,
          text: cut(step.caption, BOARD_LIMITS.text),
          shot: types
            ? 'type'
            : step.clicked && step.spot
              ? 'click'
              : isNew(step.cards)
                ? 'cards'
                : step.spot
                  ? 'lift'
                  : 'whole',
          voice: step.voice ?? null,
        }),
      );
    }
  }
  scenes.length = Math.min(scenes.length, BOARD_LIMITS.scenes - 1);
  scenes.push(
    newScene('end', {
      text: cut(demo.end || demo.title, 120),
      button: cut(demo.button, BOARD_LIMITS.button),
    }),
  );
  return { v: 1, style: 'walkthrough', look, scenes };
}

function cut(text: string, most: number = BOARD_LIMITS.note): string {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= most ? tidy : `${tidy.slice(0, most - 1).trimEnd()}…`;
}

/** Makes a saved storyboard fit the demo as it is now: steps can be gone or changed. */
export function fitBoard(board: Board, steps: StepAbout[]): Board {
  const known = new Map(steps.map((s) => [s.id, s]));
  const scenes = board.scenes.flatMap((scene): Scene[] => {
    const step = scene.step ? known.get(scene.step) : undefined;
    if (scene.kind === 'screen' && !step?.screen) return [];
    const other = scene.other && known.get(scene.other)?.screen ? scene.other : null;
    // Only a saved page can be taken apart. For the rest, a place can still be chosen.
    const shot = scene.shot === 'build' && !step?.page ? 'whole' : scene.shot;
    return [{ ...scene, shot, other, step: step?.screen ? scene.step : null }];
  });
  return { ...board, scenes: scenes.length ? scenes : [newScene('title')] };
}

/** Every sound a storyboard refers to. */
export const boardAssets = (board: Board): string[] => [
  ...new Set(board.scenes.flatMap((s) => s.voice?.assetId ?? [])),
];

/** Every picture it refers to: logos, and photos of people. */
export const boardImages = (board: Board): string[] => [
  ...new Set(board.scenes.flatMap((s) => s.images)),
];

const NAMED = /\{\{\s*([a-z][a-z0-9_]{0,39})\s*\}\}/g;
export const namesIn = (text: string) => [...text.matchAll(NAMED)].map((m) => m[1]!);

/**
 * Puts values into {{name}}. A name nobody gave a value for is left out with the space or comma
 * before it, so "Hi {{name}}, look" becomes "Hi, look".
 */
export function fillText(text: string, values: Record<string, string>): string {
  const value = (name: string) => (Object.hasOwn(values, name) ? values[name]!.trim() : '');
  return text
    .replace(
      /([ \t]|, )?\{\{\s*([a-z][a-z0-9_]{0,39})\s*\}\}/g,
      (_, before: string, name: string) => (value(name) ? `${before ?? ''}${value(name)}` : ''),
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,]+/, '')
    .trim();
}

/** The same storyboard for one person. A small line that needs a missing value goes. */
export function personal(board: Board, values: Record<string, string>): Board {
  const has = (text: string) => namesIn(text).every((n) => values[n]?.trim());
  return {
    ...board,
    scenes: board.scenes.map((s) => ({
      ...s,
      text: fillText(s.text, values),
      note: has(s.note) ? fillText(s.note, values) : '',
      number: has(s.number) ? fillText(s.number, values) : '',
      button: fillText(s.button, values),
      items: s.items.map((i) => ({
        name: fillText(i.name, values),
        text: fillText(i.text, values),
      })),
    })),
  };
}

/** Some of many, evenly spread, with the first and the last. */
export function spread<T>(list: T[], most: number): T[] {
  if (list.length <= most) return list;
  return Array.from(
    { length: most },
    (_, i) => list[Math.round((i * (list.length - 1)) / (most - 1))]!,
  );
}
