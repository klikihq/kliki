/**
 * Entry point of the browser bundle. Finds the demo data on the page and plays
 * it. The data is JSON in a <script type="application/json"> element, so the
 * page needs no inline script of its own.
 *
 * In an exported file the images are stored once, in the demo file data
 * (id "demo-file"), and the player data points at them as "ref:<id>".
 */
import type { SavedPage } from '@kliki/page';
import { mount, type PlayerHandle } from './player';
import { track } from './track';
import { PLAYER_DATA_ID, PLAYER_ROOT_ID, type PlayerData, type PlayerImage } from './types';

const FILE_DATA_ID = 'demo-file';
type Files = Record<string, { type: string; data: string }>;

function resolveRefs(data: PlayerData): PlayerData {
  const source = document.getElementById(FILE_DATA_ID);
  if (!source) return data;
  const file = JSON.parse(source.textContent || '{}') as {
    images?: Files;
    audio?: Files;
    videos?: Files;
    pages?: Record<string, SavedPage>;
    pageFiles?: Files;
    theme?: { logo?: { type: string; data: string } | null };
  };
  const images = file.images || {};
  const sound = (src: string) => {
    const found = file.audio?.[src.slice(4)];
    return found ? `data:${found.type};base64,${found.data}` : '';
  };
  /** Long addresses in a page stop some browsers from playing films, so these get one of their own. */
  const film = (src: string) => {
    const found = file.videos?.[src.slice(4)];
    if (!found) return '';
    const bytes = Uint8Array.from(atob(found.data), (c) => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: found.type }));
  };
  const resolve = (image: PlayerImage): PlayerImage => {
    if (!image.src.startsWith('ref:')) return image;
    const id = image.src.slice(4);
    const found = id === 'logo' ? file.theme?.logo : images[id];
    return found
      ? { ...image, src: `data:${found.type};base64,${found.data}`, srcset: undefined }
      : image;
  };
  return {
    ...data,
    steps: data.steps.map((s) => ({
      ...s,
      image: s.image && resolve(s.image),
      ...(s.page ? { page: { ...s.page, data: file.pages![s.page.src.slice(4)]! } } : {}),
      video: s.video && { ...s.video, src: film(s.video.src) },
      voice: s.voice && {
        ...s.voice,
        src: sound(s.voice.src),
        langs: Object.fromEntries(
          Object.entries(s.voice.langs ?? {}).map(([code, l]) => [
            code,
            { ...l, src: sound(l.src) },
          ]),
        ),
      },
    })),
    files: Object.fromEntries(
      Object.entries(file.pageFiles ?? {}).map(([name, f]) => [
        name,
        `data:${f.type};base64,${f.data}`,
      ]),
    ),
    theme: { ...data.theme, logo: data.theme.logo ? resolve(data.theme.logo) : null },
  };
}

const DemoPlayer: { mount: typeof mount; current?: PlayerHandle } = { mount };
(window as unknown as { DemoPlayer: typeof DemoPlayer }).DemoPlayer = DemoPlayer;

function start() {
  const source = document.getElementById(PLAYER_DATA_ID);
  const root = document.getElementById(PLAYER_ROOT_ID);
  if (!source || !root) return;
  try {
    const data = JSON.parse(source.textContent || '') as PlayerData;
    const hooks = data.track
      ? track(data.track, data.labels, data.settings.autoplay, root)
      : {
          // For a learning system around a downloaded demo.
          event: (type: string, step?: string) =>
            document.dispatchEvent(new CustomEvent('demo:event', { detail: { type, step } })),
        };
    DemoPlayer.current = mount(root, data.mode === 'file' ? resolveRefs(data) : data, hooks);
  } catch {
    root.textContent = root.dataset['failed'] || 'This demo could not be shown.';
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
