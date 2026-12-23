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

export type FormProblem = 'required' | 'email' | 'phone' | 'choice' | 'tooLong';
export type FormResult = { ok: boolean; problems?: Record<string, FormProblem> | undefined };

export type PlayerForm = {
  title: string;
  submitText: string | null;
  required: boolean;
  fields: {
    id: string;
    type: 'text' | 'email' | 'phone' | 'choice' | 'consent';
    label: string;
    required: boolean;
    options: string[];
    variable: string | null;
  }[];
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
  form?: PlayerForm | null;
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
  form: string;
  /** "{label} (optional)" */
  optional: string;
  choose: string;
  send: string;
  sending: string;
  sent: string;
  sendFailed: string;
  skip: string;
  previewForm: string;
  problems: Record<FormProblem, string>;
  ask: string;
  askYes: string;
  askNo: string;
  /** Region name: "Interactive demo: {title}" */
  region: string;
};

export type PlayerMode = 'page' | 'embed' | 'preview' | 'file';

/** Where to report visits. Absent in previews and downloaded files. */
export type TrackSettings = { url: string; formUrl: string; token: string; ask: boolean };

/** What the page around the player may listen to. */
export type PlayerHooks = {
  event?(type: 'step_seen' | 'step_completed' | 'button_clicked' | 'finished', step?: string): void;
  submit?(place: string, answers: Record<string, string | boolean>): Promise<FormResult>;
};

export type PlayerData = {
  title: string;
  steps: PlayerStep[];
  end: {
    message: string;
    button: { text: string; url: string } | null;
    form?: PlayerForm | null;
  };
  /** Values for {{name}} in texts. Forms can change them while playing. */
  variables?: Record<string, string>;
  track?: TrackSettings;
  settings: { autoplay: boolean; autoplaySeconds: number };
  theme: PlayerTheme;
  labels: PlayerLabels;
  mode: PlayerMode;
};

export const PLAYER_DATA_ID = 'demo-player-data';
export const PLAYER_ROOT_ID = 'demo-player';
/** Message the embedded player sends so the host page can size its frame. */
export const HEIGHT_MESSAGE = 'demo:height';
