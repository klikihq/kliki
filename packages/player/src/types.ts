import type { PageScript, SavedPage } from '@kliki/page';
import type { PageEdit } from '@kliki/schema';

/**
 * What the player needs to show a demo. The server (or the export) resolves
 * asset ids to image addresses and the theme to concrete values first, so the
 * player never talks to the server.
 */
export type HotspotStyle = 'pulse' | 'ring' | 'box' | 'spotlight';
export type CaptionSide = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export type PlayerImage = {
  src: string;
  /** Optional responsive sources, "url 480w, url 960w". */
  srcset?: string | undefined;
  width: number;
  height: number;
};

export type PlayerSound = {
  src: string;
  seconds: number;
  /** When each sentence is said. */
  cues?: { at: number; text: string }[];
  /** Made by AI. Viewers are always told. */
  ai?: boolean;
};
export type PlayerVoice = PlayerSound & {
  text: string;
  /** The same in other languages. */
  langs?: Record<string, PlayerSound>;
};

/** A clip. The step's image is its last moment. */
export type PlayerVideo = { src: string; seconds: number; sound: boolean; text: string };

/** One of the languages of a demo. The first in the list is the original. */
export type PlayerLanguage = { code: string; name: string; texts: Record<string, string> };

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
    /** What is sent for each option, when they are translated. */
    values?: string[];
    variable: string | null;
  }[];
};

/** Where a button or hotspot leads. The server turns other demos into addresses. */
export type PlayerTarget =
  | { to: 'step'; step: string }
  | { to: 'end' }
  /** `here`: another demo of this server, opened in the same place. */
  | { to: 'url'; url: string; here?: boolean };

/** A saved web page. The player fetches it from `src` when its step comes near. */
export type PlayerWebPage = {
  src: string;
  /** The page itself, in downloaded files. */
  data?: SavedPage;
  width: number;
  height: number;
  /** Only in the editor's own preview; viewers get pages with the changes in them. */
  edits?: PageEdit[];
  links: { k: number; target: PlayerTarget }[];
  /** false = nothing is pointed out; the viewer finds the way through the page's links. */
  guide: boolean;
};

export type PlayerStep = {
  id: string;
  /** A chapter is a title screen, with or without a picture. */
  kind?: 'image' | 'chapter';
  image: PlayerImage | null;
  page?: PlayerWebPage | null;
  video?: PlayerVideo | null;
  heading?: string;
  /** null or absent = the step below. */
  next?: PlayerTarget | null;
  /** Shown instead of the next button. */
  choices?: { id: string; text: string; target: PlayerTarget | null }[];
  caption: string;
  hotspot: {
    x: number;
    y: number;
    w: number;
    h: number;
    style: HotspotStyle;
    side: CaptionSide;
    /** On a saved page: the element it belongs to. */
    k?: number | null | undefined;
  } | null;
  buttonText: string | null;
  form?: PlayerForm | null;
  voice?: PlayerVoice | null;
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
  chapters: string;
  playClip: string;
  pauseClip: string;
  replayClip: string;
  soundOn: string;
  soundOff: string;
  captionsOn: string;
  captionsOff: string;
  /** Shown wherever a voice was made by AI. */
  aiVoice: string;
  /** Name of the words of a recording. */
  spoken: string;
  language: string;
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
  event?(
    type: 'step_seen' | 'step_completed' | 'choice_made' | 'button_clicked' | 'finished',
    step?: string,
    choice?: string,
  ): void;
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
  /** Our script for the frames that show saved web pages. */
  pageScript?: PageScript;
  /** Addresses of what the saved pages show, by name. */
  files?: Record<string, string>;
  /** Only when there is more than one. */
  languages?: PlayerLanguage[];
  settings: { autoplay: boolean; autoplaySeconds: number; frame?: 'none' | 'phone' };
  theme: PlayerTheme;
  labels: PlayerLabels;
  mode: PlayerMode;
};

export const PLAYER_DATA_ID = 'demo-player-data';
export const PLAYER_ROOT_ID = 'demo-player';
/** Message the embedded player sends so the host page can size its frame. */
export const HEIGHT_MESSAGE = 'demo:height';
