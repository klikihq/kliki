import type { RecordedAction, RecordedBox, RecordedStep } from '@kliki/schema';

export type Options = {
  /** Cover emails and phone numbers wherever pages show them. */
  contacts: boolean;
  /** Cover text the person typed wherever pages repeat it. */
  typed: boolean;
  /** Keep recording on other sites and in new tabs. */
  follow: boolean;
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
  /** Lets this recording's page scripts recognise each other. */
  channel: string;
};

export type StoredRecording = {
  id: string;
  server: string;
  workspaceId: string;
  createdAt: number;
  finished: boolean;
};

export type StoredStep = RecordedStep & { recordingId: string; image: Blob };

export type PageState = Pick<
  Active,
  'options' | 'count' | 'paused' | 'typed' | 'hidden' | 'channel'
> & { strings: Record<string, string> };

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
  | { t: 'prepare' }
  | { t: 'release' }
  | { t: 'notice'; key: string }
  | { t: 'pick'; on: boolean };

export type Prepared = {
  doc: string;
  title: string;
  width: number;
  height: number;
  scale: number;
};
