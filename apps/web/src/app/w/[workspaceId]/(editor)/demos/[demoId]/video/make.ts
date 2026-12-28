import {
  beatOfTrack,
  endingOf,
  Film,
  mixdown,
  music,
  RATE,
  rootOfTrack,
  stretch,
  type Beat,
  type Look,
  type Material,
  type Plan,
  type Stereo,
} from '@kliki/studio';
import { AI_COMMENT } from '@/lib/ai-comment';
import { fileOfCanvas } from '../canvas-file';
import { filmTools } from '../film';

export type OwnMusic = { name: string; sound: Stereo; beat: Beat | null };

export const beatFor = (look: Look, own: OwnMusic | null): Beat | null =>
  own ? own.beat : beatOfTrack(look.track);

/** What the sound of a video is made of. The functions may answer from memory. */
export type Sounds = {
  voice: (assetId: string) => Promise<Stereo | null>;
  clip: (step: string) => Promise<Stereo | null>;
  own: OwnMusic | null;
  /** What the person in the corner says. */
  camera?: Stereo | null;
};

/** Everything one hears, or null where the video is silent. */
export async function soundFor(plan: Plan, look: Look, from: Sounds): Promise<Stereo | null> {
  const voices = [];
  for (const v of plan.voices) {
    const sound = await from.voice(v.assetId);
    if (sound) voices.push({ at: v.at, sound });
  }
  if (from.camera) voices.push({ at: 0, sound: from.camera });
  const clips = [];
  for (const c of plan.clips) {
    // As in the demo: a voice replaces the sound of the clip.
    const sound = plan.voices.some((v) => v.index === c.index) ? null : await from.clip(c.step);
    if (sound) clips.push({ at: c.at, sound });
  }
  const { seconds } = plan;
  const bed = from.own
    ? stretch(from.own.sound, seconds)
    : look.track === 'none'
      ? null
      : music(look.track, seconds, endingOf(plan));
  const effects = look.effects ? plan.sounds : [];
  if (!bed && !voices.length && !clips.length && !effects.length) return null;
  return mixdown({
    seconds,
    effects,
    voices,
    clips,
    music: bed,
    root: from.own ? 60 : rootOfTrack(look.track),
  });
}

export function bufferOf([left, right]: Stereo): AudioBuffer {
  const buffer = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate: RATE });
  buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
  return buffer;
}

export const qualities = {
  smooth: { pixels: 1, fps: 60, bitrate: 12_000_000 },
  standard: { pixels: 1, fps: 30, bitrate: 8_000_000 },
  small: { pixels: 2 / 3, fps: 30, bitrate: 3_500_000 },
} as const;
export type Quality = keyof typeof qualities;

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

export async function makeVideo(options: {
  plan: Plan;
  look: Look;
  material: Material;
  sound: Stereo | null;
  quality: Quality;
  title: string;
  signal: AbortSignal;
  onProgress: (part: number) => void;
}): Promise<Blob> {
  const { plan, material, sound, signal } = options;
  const { pixels, fps, bitrate } = qualities[options.quality];
  const m = await filmTools();
  const film = Film.open(plan, options.look, material, { pixels });
  const target = new m.BufferTarget();
  const output = new m.Output({
    format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  try {
    const pictures = new m.CanvasSource(film.canvas, {
      codec: 'avc',
      bitrate,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(pictures, { frameRate: fps });
    const sounds = sound ? new m.AudioBufferSource({ codec: 'aac', bitrate: 160_000 }) : null;
    if (sounds) output.addAudioTrack(sounds);
    const ai = !!sound && plan.voices.some((v) => material.ai(v.assetId));
    output.setMetadataTags({ title: options.title, ...(ai ? { comment: AI_COMMENT } : {}) });
    await output.start();
    const count = Math.max(1, Math.round(plan.seconds * fps));
    const added = sounds && sound ? sounds.add(bufferOf(sound)).then(() => sounds.close()) : null;
    for (let n = 0; n < count; n++) {
      signal.throwIfAborted();
      const t = plan.from + n / fps;
      await film.load(t);
      film.draw(t);
      if (film.stage.lost) throw new Error('context lost');
      await pictures.add(n / fps, 1 / fps);
      if (n % 5 === 0) {
        options.onProgress(n / count);
        await breathe();
      }
    }
    pictures.close();
    await added;
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  } finally {
    film.close();
  }
}

/** One moment as a picture. */
export async function makePicture(
  plan: Plan,
  look: Look,
  material: Material,
  t: number,
): Promise<Blob> {
  const film = Film.open(plan, look, material);
  try {
    await film.load(t);
    film.draw(t);
    return fileOfCanvas(film.canvas, 'image/jpeg', 0.92);
  } finally {
    film.close();
  }
}
