/**
 * Everything one hears in a video. The effects and the music are made here from plain waves, so
 * they cost nothing and belong to nobody. All of it is numbers in, numbers out: no browser needed.
 */
import type { Track } from './board';
import { clamp, mix as blend } from './ease';
import type { Beat, Plan, SoundEvent } from './timing';

export const RATE = 48_000;
export type Stereo = [Float32Array, Float32Array];
const TAU = Math.PI * 2;
const samples = (seconds: number) => Math.max(1, Math.round(seconds * RATE));
const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** The same noise every time, so the same video sounds the same. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 1073741823.5 - 1;
  };
}
function made(seconds: number, wave: (t: number, i: number) => number): Float32Array {
  const out = new Float32Array(samples(seconds));
  for (let i = 0; i < out.length; i++) out[i] = wave(i / RATE, i);
  return out;
}
/** Noise around one pitch that can move. */
function wind(
  seconds: number,
  pitchAt: (k: number) => number,
  width: number,
  loud: (k: number) => number,
  seed: number,
) {
  const next = noise(seed);
  let [low, band] = [0, 0];
  return made(seconds, (t) => {
    const k = t / seconds;
    const f = 2 * Math.sin((Math.PI * Math.min(7000, pitchAt(k))) / RATE);
    const high = next() - low - width * band;
    band += f * high;
    low += f * band;
    return band * loud(k);
  });
}

function click(): Float32Array {
  const next = noise(11);
  const tick = (t: number, tone: number) =>
    t < 0
      ? 0
      : (next() * Math.exp(-t * 900) * 0.7 + Math.sin(TAU * tone * t) * Math.exp(-t * 260)) * 0.5;
  // Down, and a little later up again.
  return made(0.16, (t) => tick(t, 1500) + tick(t - 0.075, 2100) * 0.6);
}
const whoosh = () =>
  wind(
    0.7,
    (k) => 260 + 1900 * Math.sin(Math.PI * k) ** 2,
    0.55,
    (k) => Math.sin(Math.PI * k ** 0.8) ** 2 * 0.3,
    23,
  );
function rise(): Float32Array {
  const air = wind(
    0.6,
    (k) => 500 + 2200 * k,
    0.5,
    (k) => Math.sin(Math.PI * k) ** 2 * 0.1,
    5,
  );
  let phase = 0;
  return made(0.6, (t, i) => {
    const k = t / 0.6;
    phase += (TAU * (330 + 330 * k)) / RATE;
    return Math.sin(phase) * Math.sin(Math.PI * k) ** 2 * 0.13 + air[i]!;
  });
}
/** Something steps out: a short round tone that jumps up. */
function popped(): Float32Array {
  let phase = 0;
  return made(0.18, (t) => {
    phase += (TAU * (420 + 520 * Math.min(1, t / 0.05))) / RATE;
    return Math.sin(phase) * Math.exp(-t * 26) * Math.min(1, t * 400) * 0.22;
  });
}
function typed(seconds: number): Float32Array {
  const next = noise(37);
  const out = new Float32Array(samples(seconds + 0.1));
  for (let at = 0; at < seconds; at += 0.075 + (next() + 1) * 0.022) {
    const [tone, loud] = [900 + next() * 220, 0.17 + next() * 0.05];
    const from = samples(at);
    for (let i = 0; i < RATE * 0.03 && from + i < out.length; i++) {
      const t = i / RATE;
      out[from + i]! += (next() * 0.8 + Math.sin(TAU * tone * t)) * Math.exp(-t * 240) * loud;
    }
  }
  return out;
}
function count(seconds: number): Float32Array {
  const out = new Float32Array(samples(seconds + 0.2));
  // Slower and slower, like the number itself.
  const ticks = 16;
  for (let n = 0; n <= ticks; n++) {
    const k = 1 - (1 - n / ticks) ** 0.5;
    const from = samples(k * seconds);
    const last = n === ticks;
    for (let i = 0; i < RATE * 0.12 && from + i < out.length; i++) {
      const t = i / RATE;
      out[from + i]! +=
        Math.sin(TAU * (last ? 1320 : 990) * t) *
        Math.exp(-t * (last ? 28 : 95)) *
        (last ? 0.16 : 0.09);
    }
  }
  return out;
}
function chime(root: number): Float32Array {
  const notes = [root + 12, root + 16, root + 19, root + 24];
  return made(2.6, (t) => {
    let sum = 0;
    notes.forEach((note, i) => {
      const s = t - i * 0.07;
      if (s < 0) return;
      const f = pitch(note);
      sum +=
        (Math.sin(TAU * f * s) +
          0.35 * Math.sin(TAU * f * 2.01 * s) * Math.exp(-s * 4) +
          0.12 * Math.sin(TAU * f * 3.98 * s) * Math.exp(-s * 9)) *
        Math.exp(-s * 1.9) *
        Math.min(1, s * 300);
    });
    return sum * 0.075;
  });
}

export function effect(event: SoundEvent, root = 60): Float32Array {
  switch (event.kind) {
    case 'click':
      return click();
    case 'whoosh':
      return whoosh();
    case 'rise':
      return rise();
    case 'pop':
      return popped();
    case 'type':
      return typed(event.seconds ?? 1);
    case 'count':
      return count(event.seconds ?? 1);
    case 'chime':
      return chime(root);
  }
}

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------

type Style = {
  bpm: number;
  /** The first note of its key, as on a piano: 60 is the middle C. */
  root: number;
  /** Four chords, in steps above the root. */
  chords: number[][];
  bass: number[];
  /** How bright the held chords are, in Hz. */
  open: number;
  kick: number[];
  clap: boolean;
  hat: boolean;
  pluck: number;
};
const styles: Record<Exclude<Track, 'none'>, Style> = {
  calm: {
    bpm: 84,
    root: 60,
    chords: [
      [5, 9, 12, 16],
      [4, 7, 11, 14],
      [2, 5, 9, 12],
      [0, 4, 7, 11],
    ],
    bass: [-19, -20, -22, -24],
    open: 700,
    kick: [],
    clap: false,
    hat: false,
    pluck: 0.8,
  },
  bright: {
    bpm: 112,
    root: 62,
    chords: [
      [0, 4, 7, 12],
      [-1, 2, 7, 11],
      [0, 4, 9, 12],
      [0, 5, 9, 12],
    ],
    bass: [-24, -17, -15, -19],
    open: 1100,
    kick: [0, 2],
    clap: false,
    hat: true,
    pluck: 1,
  },
  drive: {
    bpm: 124,
    root: 60,
    chords: [
      [0, 4, 9, 12],
      [0, 5, 9, 12],
      [0, 4, 7, 12],
      [-1, 2, 7, 11],
    ],
    bass: [-15, -19, -24, -17],
    open: 1500,
    kick: [0, 1, 2, 3],
    clap: true,
    hat: true,
    pluck: 0.85,
  },
};
export const beatOfTrack = (track: Track): Beat | null =>
  track === 'none' ? null : { seconds: 60 / styles[track].bpm, first: 0 };
export const rootOfTrack = (track: Track) => (track === 'none' ? 60 : styles[track].root);

/** Music of any length. It opens up after a few bars, and its last chord comes at `ending`. */
export function music(track: Exclude<Track, 'none'>, seconds: number, ending: number): Stereo {
  const style = styles[track];
  const beat = 60 / style.bpm;
  const bar = beat * 4;
  const length = samples(seconds);
  const [left, right] = [new Float32Array(length), new Float32Array(length)];
  const stop = Math.min(ending, seconds);
  const bars = Math.ceil(stop / bar);

  /** Adds a sound that starts at `at`, a little to one side. */
  const add = (at: number, long: number, side: number, wave: (t: number) => number) => {
    const from = Math.round(at * RATE);
    const [l, r] = [Math.sqrt((1 - side) / 2), Math.sqrt((1 + side) / 2)];
    for (let i = 0, n = Math.min(samples(long), length - from); i < n; i++) {
      const v = wave(i / RATE);
      left[from + i]! += v * l;
      right[from + i]! += v * r;
    }
  };
  const pad = (at: number, long: number, chord: number[], loud: number) =>
    chord.forEach((step, n) => {
      const f = pitch(style.root + step - 12);
      for (const [off, side] of [
        [0.9975, -0.55],
        [1.0025, 0.55],
      ] as const) {
        let low = 0;
        let lower = 0;
        const soft = 1 - Math.exp((-TAU * style.open) / RATE);
        add(at, long + 0.5, side, (t) => {
          const saw = 2 * ((f * off * t + n * 0.21) % 1) - 1;
          low += soft * (saw - low);
          lower += soft * (low - lower);
          return lower * loud * Math.min(1, t / 0.25) * clamp((long + 0.5 - t) / 0.5);
        });
      }
    });
  const pluck = (at: number, note: number, loud: number, side: number) => {
    const f = pitch(note);
    // With two echoes.
    for (const [after, part, to] of [
      [0, 1, side],
      [beat * 0.75, 0.35, -side],
      [beat * 1.5, 0.15, side],
    ] as const)
      if (at + after < stop + 1)
        add(
          at + after,
          0.7,
          to,
          (t) =>
            (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * 2 * f * t) * Math.exp(-t * 12)) *
            Math.exp(-t * 7) *
            Math.min(1, t * 400) *
            loud *
            part,
        );
  };
  const hiss = noise(91);

  for (let b = 0; b < bars; b++) {
    const at = b * bar;
    const chord = style.chords[b % 4]!;
    const long = Math.min(bar, stop - at);
    const open = b >= 2;
    pad(at, long, chord, 0.05);
    if (b >= 1) {
      const f = pitch(style.root + style.bass[b % 4]!);
      const hits = style.kick.length === 4 ? [0, 0.5, 1.5, 2, 2.5, 3.5] : [0, 2];
      for (const h of hits)
        if (h * beat < long)
          add(
            at + h * beat,
            Math.min(beat * (hits.length > 2 ? 0.45 : 1.8), long - h * beat),
            0,
            (t) =>
              (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t)) *
              0.15 *
              Math.min(1, t * 200) *
              Math.exp(-t * 1.2) *
              clamp((beat * 1.8 - t) * 40),
          );
    }
    for (let n = 0; n < 8; n++) {
      if ((n * beat) / 2 >= long) break;
      const order = [0, 2, 1, 3, 2, 1, 3, 2];
      const quiet = b === 0 && n % 2 ? 0 : n % 2 ? 0.06 : 0.085;
      if (quiet)
        pluck(
          at + (n * beat) / 2,
          style.root + chord[order[n]!]! + 12,
          quiet * style.pluck,
          n % 2 ? 0.4 : -0.4,
        );
    }
    if (!open) continue;
    for (const k of style.kick)
      if (k * beat < long) {
        let phase = 0;
        add(at + k * beat, 0.28, 0, (t) => {
          phase += (TAU * (46 + 95 * Math.exp(-t * 34))) / RATE;
          return Math.sin(phase) * Math.exp(-t * 13) * 0.33;
        });
      }
    if (style.hat)
      for (let n = 0; n < 4; n++) {
        const h = (n + 0.5) * beat;
        let last = 0;
        if (h < long)
          add(at + h, 0.05, 0.25, (t) => {
            const v = hiss();
            const high = v - last;
            last = v;
            return high * Math.exp(-t * 110) * 0.045;
          });
      }
    if (style.clap)
      for (const n of [1, 3]) {
        let [low, band] = [0, 0];
        if (n * beat < long)
          add(at + n * beat, 0.14, 0, (t) => {
            const high = hiss() - low - 0.9 * band;
            band += 0.2 * high;
            low += 0.2 * band;
            return band * Math.exp(-t * 34) * 0.12;
          });
      }
  }
  if (stop < seconds) {
    const rest = seconds - stop;
    const home = style.root;
    pad(stop, rest, [0, 4, 7, 12], 0.05);
    const f = pitch(home - 24);
    add(
      stop,
      rest,
      0,
      (t) => Math.sin(TAU * f * t) * 0.16 * Math.exp(-t * 0.9) * Math.min(1, t * 200),
    );
    [12, 16, 19, 24].forEach((n, i) => pluck(stop + i * 0.05, home + n, 0.08, i % 2 ? 0.4 : -0.4));
  }
  fade([left, right], 0, Math.min(1.6, seconds / 3));
  return [left, right];
}

/** Lets a sound come and go softly. */
function fade(sound: Stereo, come: number, go: number) {
  for (const side of sound) {
    const [a, b] = [Math.round(come * RATE), Math.round(go * RATE)];
    for (let i = 0; i < a && i < side.length; i++) side[i]! *= i / a;
    for (let i = 0; i < b && i < side.length; i++)
      side[side.length - 1 - i]! *= Math.sin(((i / b) * Math.PI) / 2);
  }
}

/** Makes somebody's own music as long as the video: starts it again where it ends too early. */
export function stretch(own: Stereo, seconds: number): Stereo {
  const length = samples(seconds);
  const have = own[0].length;
  const cross = Math.min(Math.round(1.5 * RATE), Math.floor(have / 4));
  const out: Stereo = [new Float32Array(length), new Float32Array(length)];
  for (let from = 0; from < length; from += have - cross) {
    for (let i = 0; i < have && from + i < length; i++) {
      const loud = Math.min(from ? i / cross : 1, from + have < length ? (have - i) / cross : 1, 1);
      out[0][from + i]! += own[0][i]! * loud;
      out[1][from + i]! += own[1][i]! * loud;
    }
    if (have <= cross) break;
  }
  fade(out, 0.02, Math.min(2, seconds / 3));
  return out;
}

/** Finds the beat of a piece of music, or null where there is none to be sure of. */
export function findBeat([left, right]: Stereo): Beat | null {
  const hop = 480; // A hundredth of a second.
  const most = Math.min(Math.floor(left.length / hop), 6000);
  if (most < 600) return null;
  const rises: number[] = [];
  let before = 0;
  let low = 0;
  for (let n = 0; n < most; n++) {
    let sum = 0;
    for (let i = n * hop; i < (n + 1) * hop; i += 4) {
      const v = (left[i]! + right[i]!) / 2;
      // Mostly the low sounds: the drum and the bass carry the beat.
      low += 0.08 * (v - low);
      sum += low * low + 0.15 * v * v;
    }
    const loud = Math.log(1e-6 + sum / hop);
    rises.push(Math.max(0, loud - before));
    before = loud;
  }
  const middle = rises.reduce((a, b) => a + b, 0) / most;
  const beats = rises.map((v) => Math.max(0, v - middle));
  const whole = beats.reduce((a, b) => a + b * b, 0);
  if (whole <= 0) return null;
  const like = (lag: number) => {
    const [a, k] = [Math.floor(lag), lag % 1];
    let sum = 0;
    for (let i = 0; i + a + 1 < most; i++)
      sum += beats[i]! * blend(beats[i + a]!, beats[i + a + 1]!, k);
    return sum / whole;
  };
  let best = { lag: 0, score: 0 };
  // From 75 to 150 beats a minute.
  for (let lag = 40; lag <= 80; lag += 0.25) {
    const score = like(lag) + 0.5 * like(lag * 2) + 0.25 * like(lag * 4);
    if (score > best.score) best = { lag, score };
  }
  if (best.score < 0.35) return null;
  let first = { at: 0, score: -1 };
  for (let at = 0; at < best.lag; at++) {
    let score = 0;
    for (let t = at; t < most; t += best.lag) score += beats[Math.round(t)] ?? 0;
    if (score > first.score) first = { at, score };
  }
  return { seconds: best.lag / 100, first: first.at / 100 };
}

// ---------------------------------------------------------------------------
// Together
// ---------------------------------------------------------------------------

/** How loud a sound is where there is any. */
function loudness(sound: Stereo): number {
  let [sum, n] = [0, 0];
  const [l, r] = sound;
  for (let i = 0; i < l.length; i += 7) {
    const v = (l[i]! + r[i]!) / 2;
    if (Math.abs(v) < 0.004) continue;
    sum += v * v;
    n += 1;
  }
  return n ? Math.sqrt(sum / n) : 0;
}

export type Placed = { at: number; sound: Stereo };
export type Ingredients = {
  seconds: number;
  effects: SoundEvent[];
  voices: Placed[];
  clips: Placed[];
  music: Stereo | null;
  root: number;
};
const LEVEL = { voice: 0.13, clip: 0.1, music: 0.075, under: 0.3 } as const;

/** Puts all sounds together. The music makes room while somebody speaks. */
export function mixdown(all: Ingredients): Stereo {
  const length = samples(all.seconds);
  const out: Stereo = [new Float32Array(length), new Float32Array(length)];
  const put = (sound: Stereo, at: number, gain: (i: number) => number) => {
    const from = Math.round(at * RATE);
    for (const side of [0, 1] as const) {
      const [to, of] = [out[side], sound[side]];
      for (let i = Math.max(0, -from); i < of.length && from + i < length; i++)
        to[from + i]! += of[i]! * gain(i);
    }
  };
  const even = (sound: Stereo, level: number) => {
    const loud = loudness(sound);
    return loud ? Math.min(6, level / loud) : 0;
  };

  if (all.music) {
    const step = RATE / 100;
    const talks = new Uint8Array(Math.ceil(length / step) + 2);
    for (const { at, sound } of [...all.voices, ...all.clips])
      talks.fill(
        1,
        Math.max(0, Math.floor((at - 0.2) * 100)),
        Math.ceil((at + sound[0].length / RATE) * 100),
      );
    const gains = new Float32Array(talks.length);
    let now = talks[0] ? LEVEL.under : 1;
    for (let i = 0; i < talks.length; i++) {
      const to = talks[i] ? LEVEL.under : 1;
      // Quickly out of the way, slowly back.
      now += (to - now) * (to < now ? 0.12 : 0.025);
      gains[i] = now;
    }
    const level = even(all.music, LEVEL.music);
    put(
      all.music,
      0,
      (i) =>
        level *
        blend(gains[Math.floor(i / step)]!, gains[Math.floor(i / step) + 1]!, (i % step) / step),
    );
  }
  for (const [list, level] of [
    [all.voices, LEVEL.voice],
    [all.clips, LEVEL.clip],
  ] as const)
    for (const { at, sound } of list) {
      const gain = even(sound, level);
      put(sound, at, () => gain);
    }
  for (const e of all.effects) {
    const wave = effect(e, all.root);
    put([wave, wave], e.at, () => 0.8);
  }
  // Never too loud, and without a hard edge.
  for (const side of out)
    for (let i = 0; i < length; i++) {
      const v = side[i]!;
      const a = Math.abs(v);
      if (a > 0.7) side[i] = Math.sign(v) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
    }
  return out;
}

/** The moment the music ends: with the logo. */
export const endingOf = (plan: Plan): number =>
  plan.sounds.find((s) => s.kind === 'chime')?.at ?? Math.max(0, plan.seconds - 2);
