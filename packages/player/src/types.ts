/**
 * What the player needs to show a demo. The server (or the export) resolves
 * asset ids to image addresses and the theme to concrete values first, so the
 * player never talks to the server.
 */
export type HotspotStyle = 'pulse' | 'ring' | 'box';
export type CaptionSide = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export type PlayerImage = {
  src: string;
  /** Optional responsive sources, "url 480w, url 960w". */
  srcset?: string | undefined;
  width: number;
  height: number;
};

export type PlayerStep = {
  id: string;
  image: PlayerImage;
  caption: string;
  hotspot: {
    x: number;
    y: number;
    w: number;
    h: number;
    style: HotspotStyle;
    side: CaptionSide;
  } | null;
  buttonText: string | null;
};

export type PlayerTheme = {
  color: string;
  textOnColor: string;
  font: string;
  radius: number;
  logo: PlayerImage | null;
};

export type PlayerLabels = {
  next: string;
  back: string;
  restart: string;
  /** "Step {n} of {total}" */
  stepOf: string;
  fullscreen: string;
  exitFullscreen: string;
  pause: string;
  play: string;
  endTitle: string;
  imageFailed: string;
  retry: string;
  /** Screen reader name for a step without a caption. */
  untitledStep: string;
  /** "{text} (opens in a new tab)" */
  newTab: string;
  /** Region name: "Interactive demo: {title}" */
  region: string;
};

export type PlayerMode = 'page' | 'embed' | 'preview' | 'file';

export type PlayerData = {
  title: string;
  steps: PlayerStep[];
  end: { message: string; button: { text: string; url: string } | null };
  settings: { autoplay: boolean; autoplaySeconds: number };
  theme: PlayerTheme;
  labels: PlayerLabels;
  mode: PlayerMode;
};

export const PLAYER_DATA_ID = 'demo-player-data';
export const PLAYER_ROOT_ID = 'demo-player';
/** Message the embedded player sends so the host page can size its frame. */
export const HEIGHT_MESSAGE = 'demo:height';
