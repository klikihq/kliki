/** A saved copy of a web page, as it is stored and shown. */

/** An element, or a text. */
export type PageNode = string | PageElement;
export type PageElement = {
  /** Its number, by which edits, links and hotspots name it. */
  k: number;
  tag: string;
  attrs?: Record<string, string>;
  children?: PageNode[];
  /** Inside its shadow root, which has styles of its own. */
  shadow?: PageNode[];
  /** An embedded page of the same site. */
  frame?: PageElement;
  svg?: true;
  /** Opened above everything else. */
  top?: 'modal' | 'popover';
  /** How far its content was scrolled. */
  scroll?: [left: number, top: number];
};

/** Why a copy may look different from the page. Shown to the person who made it. */
export type PageProblem =
  | 'frames' // embedded pages of other sites
  | 'media' // films and drawings that can't be copied
  | 'files' // pictures and fonts that couldn't be fetched
  | 'styles'; // style sheets that can't be read

export type SavedPage = {
  v: 1;
  /** Size of the browser window it was saved in. It is always laid out at this size. */
  width: number;
  height: number;
  scroll: [left: number, top: number];
  /** Browsers lay out old pages without a doctype differently. */
  quirks: boolean;
  root: PageElement;
  problems: PageProblem[];
};

/** What the capture library gives (rrweb-snapshot). Anything may be in it: it comes from outside. */
export type CapturedNode = {
  type: number;
  id: number;
  tagName?: string;
  attributes?: Record<string, unknown>;
  childNodes?: CapturedNode[];
  textContent?: string;
  isSVG?: boolean;
  isShadow?: boolean;
  compatMode?: string;
  /** Added by our recorder: the page inside an iframe, and style sheets made by scripts. */
  frame?: CapturedNode;
  sheets?: string[];
};

export const PAGE_LIMITS = {
  /** Captured, before cleaning. */
  bytes: 20 * 1024 * 1024,
  nodes: 60_000,
  depth: 400,
  /** One picture or font. */
  fileBytes: 8 * 1024 * 1024,
  files: 400,
} as const;
