/** When everything in a video happens. Worked out from the storyboard before anything is drawn. */
import { isPair, spread, type Board, type Card, type Pace, type Scene, type Shot } from './board';

export type Box = { x: number; y: number; w: number; h: number };
export type ScreenFacts = {
  width: number;
  height: number;
  /** Where the hotspot is, in parts of the picture from 0 to 1. */
  spot: Box | null;
  /** Seconds of film before the picture. */
  clip: number;
};
export type Facts = {
  /** What can step out of a screen, where that is known. */
  cards?: (step: string) => Card[] | undefined;
  screen: (step: string) => ScreenFacts | undefined;
  /** Both show the same page, perhaps with something opened or filled in. */
  same: (a: string, b: string) => boolean;
  /** The field that is clicked in a step and filled in before the next one. */
  entry: (step: string) => Entry | undefined;
};
export type Entry = {
  /** The step that shows it filled in. */
  to: string;
  /** Where it is, in parts of the picture. */
  field: Box;
  /** The element, on a saved page of `to`. */
  k: number | null;
  /** How many letters were typed. 0 = the recording left out what it was. */
  letters: number;
  /** What is clicked after that. */
  send: Box | null;
};

/** How a scene follows the one before it. */
export type Turn = 'start' | 'slide' | 'stay' | 'grow';
export type Part = {
  index: number;
  scene: Scene;
  /** Seconds from the start of the video. */
  from: number;
  length: number;
  turn: Turn;
  shot: Shot;
  /** The window stands on the right (1) or on the left (-1) of the words. */
  side: 1 | -1;
  /** The words are on a card over the picture instead of beside it. */
  card: boolean;
  /** Seconds from the start of the scene. */
  words: [from: number, to: number];
  clip: [from: number, to: number] | null;
  move: number | null;
  click: number | null;
  typing: [from: number, to: number] | null;
  /** The field, and the step that shows it filled in. */
  entry: Entry | null;
  /** What was typed is sent: when the cursor leaves, and when it clicks. */
  send: { box: Box; from: number; click: number } | null;
  /** The screen at its end. */
  last: string | null;
  /** What was clicked last and can open into something. Text boxes can't. */
  pressed: Box | null;
  lift: [from: number, to: number] | null;
  /** What it goes to, in parts of the picture. */
  spot: Box | null;
  /** What steps out of the window, one after the other. */
  cards: { at: number[]; list: Card[] } | null;
  /** Screens shown together before the end. */
  wall: string[];
  /** Screens drawn small: two that are compared, or a computer and a phone. */
  pair: string[];
  /** When its things come one after the other: features, logos, the second screen. */
  items: number[];
  /** When the logo of the end comes. */
  logo: number;
};
export type SoundEvent = {
  kind: 'whoosh' | 'click' | 'type' | 'rise' | 'count' | 'chime' | 'pop';
  at: number;
  seconds?: number;
};
export type Beat = { seconds: number; first: number };
export type Plan = {
  parts: Part[];
  /** What is filmed of it: a loop starts after the first turn, and ends in it. */
  from: number;
  seconds: number;
  sounds: SoundEvent[];
  voices: { at: number; assetId: string; seconds: number; index: number }[];
  clips: { at: number; step: string; seconds: number; index: number }[];
};

/** Every change from one scene to the next takes this long at most. */
export const TURN = 0.95;
const MOVE = 1;
/** After the click, before the first letter; after the last one; and on the way to the button. */
const [READY, DONE, WAY] = [0.4, 0.35, 0.75];
const MOST_TYPING = 3;
const WALL = 2.3;
/** The window is seen this long before anything leaves it, and one part takes this long. */
const SEEN = 1;
export const STEP_OUT = 0.95;
const speed: Record<Pace, number> = { calm: 0.75, normal: 1, quick: 1.35 };

/** Seconds somebody needs to read some words, about 19 letters a second. */
export function reading(
  scene: Pick<Scene, 'text' | 'note' | 'number'> & Partial<Pick<Scene, 'items'>>,
  pace: Pace,
): number {
  const count = (texts: string[]) => texts.join('').replaceAll('*', '').length;
  // Short lines in cards are taken in at a glance.
  const more = count(scene.items?.flatMap((i) => [i.name, i.text]) ?? []) / 2;
  const letters = count([scene.text, scene.note]) + more;
  if (!letters && !scene.number) return 0.9 / speed[pace];
  return Math.max(scene.number ? 2.2 : 1.5, Math.min(14, 0.8 + letters / 19) / speed[pace]);
}

/** When a voice says the names of the cards, about. Null where it doesn't say them in this order. */
function spokenAt(cards: Card[], scene: Scene, length: number): number[] | null {
  const { voice } = scene;
  if (!voice?.assetId || !voice.text) return null;
  const said = voice.text.toLowerCase();
  const at: number[] = [];
  let from = 0;
  for (const c of cards) {
    const found = said.indexOf(c.name.toLowerCase().replace(/…$/, ''), from);
    if (found < 0) return null;
    from = found + 1;
    const t = scene.voiceAt + (found / said.length) * voice.seconds - 0.2;
    at.push(Math.max(t, SEEN * 0.8, (at.at(-1) ?? 0) + 0.15));
  }
  return at.at(-1)! + STEP_OUT < length ? at : null;
}

export function plan(
  board: Board,
  facts: Facts,
  options: { beat?: Beat | null; loop?: boolean; rtl?: boolean } = {},
): Plan {
  const there = (step: string | null) => !!step && !!facts.screen(step);
  const shown = board.scenes
    .filter((s) =>
      s.kind === 'screen'
        ? there(s.step)
        : // Nothing to show yet: it is still being made.
          !isPair(s.kind) || (there(s.step) && there(s.other)),
    )
    .map((s) =>
      s.kind === 'features' ? { ...s, items: s.items.filter((i) => i.name || i.text) } : s,
    );
  const cyclic = !!options.loop && shown.some((s) => s.kind === 'screen');
  // A loop is silent.
  const scenes = cyclic
    ? shown.filter((s) => s.kind === 'screen').map((s) => ({ ...s, voice: null }))
    : shown;
  const parts: Part[] = [];
  let side: 1 | -1 = options.rtl ? 1 : -1;
  let from = 0;

  const cardsOf = (scene: Scene): Card[] =>
    scene.kind === 'screen' && scene.shot === 'cards' && scene.step
      ? scene.cards.length
        ? scene.cards
        : (facts.cards?.(scene.step) ?? [])
      : [];
  /** What is possible of what is wanted. */
  const shotOf = (scene: Scene): Shot => {
    const screen = scene.step ? facts.screen(scene.step) : undefined;
    if (scene.kind !== 'screen' || !screen) return 'whole';
    if (scene.shot === 'cards') return cardsOf(scene).length > 1 ? 'cards' : 'whole';
    if (scene.shot === 'type') {
      if (facts.entry(scene.step!)) return 'type';
      return scene.focus || screen.spot ? 'click' : 'whole';
    }
    return scene.shot === 'build' || scene.focus || screen.spot ? scene.shot : 'whole';
  };
  /** What is typed in a scene, and whether it is sent there. */
  const typingOf = (scene: Scene, next: Scene | undefined) => {
    const shot = shotOf(scene);
    const entry = shot === 'type' || shot === 'click' ? facts.entry(scene.step!) : undefined;
    // Somewhere else on this screen.
    if (!entry || (shot === 'click' && scene.focus)) return { entry: null, letters: 0, send: null };
    const own = shot === 'type' ? scene.typed.trim().length : 0;
    // A plain click only types if the next scene shows it.
    const letters = shot === 'type' || next?.step === entry.to ? own || entry.letters : 0;
    const again = next?.kind === 'screen' && next.step === entry.to && shotOf(next) === 'click';
    return { entry, letters, send: shot === 'type' && letters && !again ? entry.send : null };
  };
  const endOf = (scene: Scene, next: Scene | undefined) => {
    const { entry, letters, send } = typingOf(scene, next);
    const spot = facts.screen(scene.step ?? '')?.spot ?? null;
    return {
      last: entry && letters ? entry.to : scene.step,
      pressed: entry ? send : shotOf(scene) === 'click' ? (scene.focus ?? spot) : null,
    };
  };
  const turnOf = (before: Scene | undefined, now: Scene): Turn => {
    if (!before) return 'start';
    // After the cards there is no window any more.
    const single = (s: Scene) => s.kind === 'screen' || s.kind === 'title';
    if (!before.step || !now.step || !single(before) || !single(now) || shotOf(before) === 'cards')
      return 'slide';
    const { last, pressed } = endOf(before, now);
    if (last === now.step || facts.same(last!, now.step)) return 'stay';
    if (before.kind !== 'screen' || now.kind !== 'screen') return 'slide';
    // A page that puts itself together can't be there already.
    if (shotOf(now) === 'build') return 'slide';
    if (shotOf(before) !== 'click' && shotOf(before) !== 'type') return 'slide';
    const [a, b] = [facts.screen(before.step)!, facts.screen(now.step)!];
    const alike = Math.abs(Math.log((a.width / a.height) * (b.height / b.width))) < 0.05;
    // After a text box the next screen only appears: a box doesn't open.
    return alike && (!pressed || pressed.w * pressed.h < 0.2) ? 'grow' : 'slide';
  };

  scenes.forEach((scene, i) => {
    const before = i ? scenes[i - 1] : cyclic ? scenes.at(-1) : undefined;
    const turn = turnOf(before, scene);
    const screen = scene.step ? facts.screen(scene.step) : undefined;
    let shot = shotOf(scene);
    // A page that is already there can't put itself together any more.
    if (shot === 'build' && turn === 'stay') shot = 'whole';
    const cards = shot === 'cards' ? cardsOf(scene) : [];
    // One window: jumping from side to side would only make people dizzy.
    if (scene.kind === 'screen' && (turn !== 'stay' || before?.kind !== 'screen'))
      side = side === 1 ? -1 : 1;
    const clicks = shot === 'click' || shot === 'type';
    const card = scene.kind === 'screen' && clicks && turn === 'stay' && before?.kind === 'screen';
    const follower = scenes[i + 1] ?? (cyclic ? scenes[0] : undefined);
    const { entry, letters, send } = typingOf(scene, follower);
    /** Clicks and cards fall on the beat too. */
    const tick = options.beat?.seconds;
    const each = tick ? [tick / 4, tick / 2, tick].find((s) => s >= 0.15)! : 0.18;
    const typing = letters ? Math.min(MOST_TYPING, 0.3 + letters * 0.06) : 0;
    const clip = scene.kind === 'screen' ? (screen?.clip ?? 0) : 0;
    const screens = [
      ...new Set(scenes.flatMap((s) => (s.kind === 'screen' ? (s.step ?? []) : []))),
    ];
    const wall =
      scene.kind === 'end' && board.look.wall && screens.length >= 3 ? spread(screens, 4) : [];

    const things = isPair(scene.kind)
      ? 2
      : scene.kind === 'features'
        ? scene.items.length
        : scene.kind === 'logos'
          ? scene.images.length
          : 0;
    const gap = isPair(scene.kind) ? 0.9 : scene.kind === 'features' ? 0.35 : 0.12;
    const items = Array.from({ length: things }, (_, n) => 0.5 + n * gap);
    /** The scene when its words stay for `read` seconds. */
    const laid = (read: number) => {
      const start =
        scene.kind === 'end' ? (wall.length ? WALL : 0) + 0.45 : cards.length ? SEEN + 0.55 : 0.4;
      const film: Part['clip'] = clip ? [0.7, 0.7 + clip] : null;
      const known = Math.max(
        start + read,
        film ? film[1] + 0.25 : 0,
        shot === 'build' ? 2.4 : 0,
        things ? items.at(-1)! + 1.6 : 0,
        cards.length ? SEEN + (cards.length - 1) * Math.min(each, 0.5) + STEP_OUT + 0.7 : 0,
      );
      if (scene.kind !== 'screen')
        return {
          length: known + (scene.kind === 'end' ? 0.6 : 0.45),
          start,
          known,
          film,
          click: null,
        };
      if (!clicks) return { length: known + 0.45, start, known, film, click: null };
      const click = card ? Math.max(1.2, known) : known + MOVE + 0.15;
      let rest = 0.4 + (typing ? READY + typing + (send ? DONE + WAY : 0.1) : 0);
      if (tick) rest = Math.ceil(rest / tick - 0.15) * tick;
      return { length: click + rest, start, known, film, click };
    };
    const natural = reading(scene, board.look.pace);
    let read = natural;
    const wanted = Math.max(
      scene.seconds ?? laid(natural).length,
      scene.voice?.assetId ? scene.voiceAt + scene.voice.seconds + 0.35 : 0,
    );
    let goal = wanted;
    if (options.beat) {
      const { seconds, first } = options.beat;
      // The next scene comes on a beat.
      goal = first + Math.ceil((from + wanted - first) / seconds - 0.12) * seconds - from;
    }
    // Everything but the reading takes the time it takes.
    for (let n = 0; n < 2; n++) {
      const now = laid(read);
      read = Math.max(0.3, goal - (now.length - now.known) - now.start);
    }
    const done = laid(read);
    const { length, start, known, film, click } = done;
    const onBeat = (at: number) =>
      tick
        ? Math.round((from + at - options.beat!.first) / tick) * tick + options.beat!.first - from
        : at;
    parts.push({
      index: i,
      scene,
      from,
      length,
      turn,
      shot,
      side,
      card,
      words: [start, card ? click! + 0.15 : click !== null ? known : length],
      clip: film,
      move: click !== null && !card ? known : null,
      click,
      typing: click !== null && typing ? [click + READY, click + READY + typing] : null,
      entry: click !== null && entry ? entry : null,
      send:
        click !== null && send
          ? {
              box: send,
              from: click + READY + typing + DONE,
              click: click + READY + typing + DONE + WAY,
            }
          : null,
      ...endOf(scene, follower),
      lift: shot === 'lift' ? [Math.max(0.8, onBeat(1)), length - 0.05] : null,
      spot: shot === 'type' ? entry!.field : (scene.focus ?? screen?.spot ?? null),
      cards: cards.length
        ? {
            at:
              spokenAt(cards, scene, length) ??
              cards.map((_, n) => Math.max(0.8, onBeat(SEEN)) + n * Math.min(each, 0.5)),
            list: cards,
          }
        : null,
      wall,
      pair: isPair(scene.kind) ? [scene.step!, scene.other!] : [],
      items,
      logo: start,
    });
    from += length;
  });

  const seconds = from;
  if (cyclic) parts.push({ ...parts[0]!, index: parts.length, from: seconds, length: TURN + 0.05 });

  const sounds: SoundEvent[] = [];
  const voices: Plan['voices'] = [];
  const clips: Plan['clips'] = [];
  for (const p of cyclic ? parts.slice(0, -1) : parts) {
    const at = (t: number) => p.from + t;
    if (p.turn === 'slide' || p.turn === 'grow') sounds.push({ kind: 'whoosh', at: at(0) });
    if (p.click !== null) sounds.push({ kind: 'click', at: at(p.click) });
    if (p.send) sounds.push({ kind: 'click', at: at(p.send.click) });
    if (p.typing)
      sounds.push({ kind: 'type', at: at(p.typing[0]), seconds: p.typing[1] - p.typing[0] });
    if (p.lift) sounds.push({ kind: 'rise', at: at(p.lift[0]) });
    if (p.cards) for (const t of p.cards.at) sounds.push({ kind: 'pop', at: at(t) });
    if (p.items.length) for (const t of p.items) sounds.push({ kind: 'pop', at: at(t + 0.1) });
    if (p.shot === 'build') sounds.push({ kind: 'rise', at: at(0.5) });
    if (p.scene.number) sounds.push({ kind: 'count', at: at(p.words[0]), seconds: 1.4 });
    if (p.scene.kind === 'end') sounds.push({ kind: 'chime', at: at(p.logo) });
    const { voice, step } = p.scene;
    if (voice?.assetId)
      voices.push({
        at: at(p.scene.voiceAt),
        assetId: voice.assetId,
        seconds: voice.seconds,
        index: p.index,
      });
    if (p.clip && step)
      clips.push({ at: at(p.clip[0]), step, seconds: p.clip[1] - p.clip[0], index: p.index });
  }
  return { parts, from: cyclic ? TURN : 0, seconds, sounds, voices, clips };
}

export function partAt(film: Plan, t: number): Part {
  let found = film.parts[0]!;
  for (const p of film.parts) if (p.from <= t + 1e-6) found = p;
  return found;
}
