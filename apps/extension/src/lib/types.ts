import type { Captured } from '@kliki/page/capture';
import type { RecordedAction, RecordedBox, RecordedStep } from '@kliki/schema';

export type Options = {
  /** Cover emails and phone numbers wherever pages show them. */
  contacts: boolean;
  /** Cover text the person typed wherever pages repeat it. */
  typed: boolean;
  /** Keep recording on other sites and in new tabs. */
  follow: boolean;
  /** Save the page itself with every step, not only a picture of it. */
  pages: boolean;
};

export type HiddenPart = { origin: string; path: string | null; selector: string };

/** The recording in progress. Kept in session storage: memory only, never on disk. */
export type Active = {
  id: string;
  options: Options;
  tabs: number[];
  count: number;
  nextIndex: number;
  paused: boolean;
  /** The tab went somewhere the recorder may not read. */
  blocked: boolean;
  typed: string[];
  hidden: HiddenPart[];
  /** The first page has said where the control is. */
  greeted?: boolean;
  /** Lets this recording's page scripts recognise each other. */
  channel: string;
};

export type StoredRecording = {
  id: string;
  server: string;
  workspaceId: string;
  createdAt: number;
  finished: boolean;
  /** Its steps have copies of the pages. */
  pages?: boolean;
};

export type StoredStep = RecordedStep & { recordingId: string; image: Blob };

/** A copied page before its files are fetched. */
export type StoredPage = {
  id: string;
  recordingId: string;
  captured: Captured;
  frames: [string, Captured][];
};
/** A page that is ready to be sent. */
export type ReadyPage = { id: string; recordingId: string; body: Blob; hashes: string[] };

export type PageState = Pick<
  Active,
  'options' | 'count' | 'paused' | 'typed' | 'hidden' | 'channel'
> & {
  strings: Record<string, string>;
  /** The recording has just begun: say where its control is. */
  intro?: boolean;
};

export type Press = {
  id: string;
  action: RecordedAction;
  /** Percent of the visible page. null until an outer page has worked it out. */
  click: { x: number; y: number } | null;
  box: RecordedBox | null;
  label: string;
  role: string;
};

export type ToBackground =
  | { t: 'hello' }
  | { t: 'dirty' }
  | { t: 'settled' }
  | { t: 'press'; press: Press }
  | { t: 'place'; id: string; click: Press['click']; box: Press['box'] }
  | { t: 'commit'; id: string }
  /** A copy of the page for a step, or of an embedded page under the name it was asked for by. */
  | { t: 'copy'; id: string; captured: Captured; frames: string[] }
  | { t: 'frame-copy'; id: string; captured: Captured }
  | { t: 'double'; first: string; second: string }
  | { t: 'typed'; values: string[] }
  | { t: 'hide'; part: HiddenPart }
  | { t: 'frame' }
  | { t: 'control'; action: ControlAction }
  | { t: 'connect'; server: string }
  | { t: 'disconnect' }
  | { t: 'start'; tabId: number; workspaceId: string; options: Options }
  | { t: 'resume-tab'; tabId: number }
  | { t: 'status' };

export type ControlAction = 'pause' | 'resume' | 'undo' | 'finish' | 'cancel' | 'pick' | 'pick-end';

export type ToPage =
  | { t: 'state'; state: PageState | null }
  /** `now`: someone is clicking, so the control has to make way. */
  | { t: 'prepare'; now: boolean }
  | { t: 'release' }
  | { t: 'copy'; id: string }
  | { t: 'notice'; key: string }
  | { t: 'pick'; on: boolean };

/** In CSS pixels from the top left of the visible page. */
export type Box = { x: number; y: number; w: number; h: number };

export type Prepared = {
  doc: string;
  title: string;
  width: number;
  height: number;
  scale: number;
  /** Embedded pages to paint over in the picture. */
  covers: Box[];
};
