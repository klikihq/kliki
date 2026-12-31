/** Reads and masks pages. Nothing here decides anything. */
import { findPrivate, scrub } from '@kliki/capture';
import type { ElementHandle, Frame, Locator, Page } from 'playwright-core';
import type { Facts } from './guard';
import { start } from './plan';

export type Box = { x: number; y: number; width: number; height: number };
export type Item = { ref: string; role: string; name: string; box: Box | null };
export type View = {
  /** What the AI may read: roles, names and text, without private details or field contents. */
  text: string;
  items: Item[];
  url: string;
  title: string;
};

/** Longer pages are cut, and the AI is told so. */
const MAX_TEXT = 40_000;
const FIELDS = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox']);
const LINE = /^(\s*)- (.*)$/;
const NODE = /^([a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]*\])*)(?::(?: (.*))?)?$/;

/**
 * Turns Playwright's page outline into text for the AI and a list of elements.
 * The outline includes what is typed into fields, passwords too, so contents
 * of fields are dropped unless they came from the plan.
 */
export function readOutline(outline: string, known: readonly string[], hide: readonly string[]) {
  const items: Item[] = [];
  const out: string[] = [];
  const clean = (text: string) => scrub(text, { contacts: true, typed: hide });
  let insideField = -1;
  for (const raw of outline.split('\n')) {
    const line = LINE.exec(raw);
    if (!line) continue;
    const depth = line[1]!.length;
    if (insideField >= 0 && depth > insideField) continue;
    insideField = -1;
    let body = line[2]!;
    // Lines with special characters are quoted as a whole.
    const quoted = /^'((?:[^']|'')*)'(:.*)?$/.exec(body);
    if (quoted) body = quoted[1]!.replaceAll("''", "'") + (quoted[2] ?? '');
    const node = NODE.exec(body);
    if (!node) {
      out.push(`${line[1]}- ${clean(body)}`);
      continue;
    }
    const [, role = '', name = '', attributes = '', value = ''] = node;
    if (role === 'text') {
      out.push(`${line[1]}- text: ${clean(value)}`);
      continue;
    }
    const realName = name.replace(/\\(.)/g, '$1');
    const ref = /\[ref=([\w]+)\]/.exec(attributes)?.[1];
    const box = /\[box=(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)\]/.exec(attributes);
    if (ref)
      items.push({
        ref,
        role,
        name: realName,
        box: box ? { x: +box[1]!, y: +box[2]!, width: +box[3]!, height: +box[4]! } : null,
      });
    const state = attributes.replace(/ \[(?:box|cursor|active)[^\]]*\]/g, '');
    let content = value ? `: ${clean(value)}` : '';
    if (FIELDS.has(role)) {
      if (role !== 'combobox') insideField = depth;
      const plain = value.replace(/^"(.*)"$/, '$1');
      content = plain ? `: ${known.includes(plain) ? plain : '(filled in)'}` : '';
    }
    out.push(`${line[1]}- ${role}${name ? ` "${clean(realName)}"` : ''}${state}${content}`);
  }
  let text = out.join('\n');
  if (text.length > MAX_TEXT)
    text = `${start(text, MAX_TEXT)}\n(The page goes on. The rest is left out.)`;
  return { text, items };
}

export async function readPage(
  page: Page,
  known: readonly string[],
  hide: readonly string[],
): Promise<View> {
  const outline = await page.ariaSnapshot({ mode: 'ai', boxes: true, timeout: 10_000 });
  return {
    ...readOutline(outline, known, hide),
    url: page.url(),
    title: scrub(await page.title(), { contacts: true, typed: hide }),
  };
}

/** A page in few words for the plan: what there is to press and read, without the scaffolding. */
export function brief(view: View, max: number): string {
  const lines = view.text.split('\n').flatMap((line) => {
    const said = line
      .replace(/ \[[^\]]*\]/g, '')
      .trim()
      .replace(/^- /, '');
    // "generic:" and "list:" only say that something follows.
    return !said || /^[a-z]+:?$/.test(said) ? [] : [said];
  });
  const text = lines.join('\n');
  return text.length > max ? `${start(text, max)}\n(more below)` : text;
}

/** Waits until the page stops changing, for at most `limit` ms. */
export async function settle(page: Page, limit = 6000) {
  const end = Date.now() + limit;
  await page.waitForLoadState('load', { timeout: limit }).catch(() => undefined);
  let last = '';
  while (Date.now() < end) {
    const now = await page.ariaSnapshot({ timeout: 3000 }).catch(() => null);
    if (now !== null && now === last) return;
    last = now ?? '';
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export const byRef = (page: Page, ref: string): Locator => page.locator(`aria-ref=${ref}`);

/** The clickable thing at a point, for when the outline has no name for it. */
export async function atPoint(page: Page, x: number, y: number) {
  const handle = await page.evaluateHandle(
    ([px, py]) => {
      let el = document.elementFromPoint(px!, py!);
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(px!, py!);
        if (!inner || inner === el) break;
        el = inner;
      }
      return (
        el?.closest(
          'a[href],button,input,select,textarea,summary,label,[role],[onclick],[tabindex],[contenteditable]',
        ) ?? el
      );
    },
    [x, y],
  );
  return handle.asElement() as ElementHandle<Element> | null;
}

/** `label` is for people. `name` is for the safety check and can hold more than one text. */
export type Named = Facts & { label: string };

/** What the browser says about an element. `named` comes from the outline when there is one. */
export async function readFacts(
  target: Locator | ElementHandle<Element>,
  named?: { role: string; name: string },
): Promise<Named> {
  const read = (el: Element) => {
    const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
    const attr = (name: string) => el.getAttribute(name) ?? '';
    const input = el as HTMLInputElement;
    const form = input.form ?? el.closest('form');
    const dialog = el.closest('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]');
    const heading = document.querySelector('h1,[role=heading][aria-level="1"]');
    const tag = el.tagName;
    const button = tag === 'INPUT' && ['submit', 'button', 'reset'].includes(input.type);
    return {
      role:
        attr('role') ||
        (tag === 'A'
          ? 'link'
          : tag === 'BUTTON' || button
            ? 'button'
            : tag === 'SELECT'
              ? 'combobox'
              : tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable
                ? 'textbox'
                : tag === 'INPUT'
                  ? ['checkbox', 'radio'].includes(input.type)
                    ? input.type
                    : 'textbox'
                  : ''),
      name: tidy(
        attr('aria-label') ||
          (button ? input.value : '') ||
          (input.labels?.length ? input.labels[0]?.textContent : '') ||
          (tag === 'INPUT' || tag === 'TEXTAREA' ? attr('placeholder') : el.textContent) ||
          attr('title') ||
          attr('alt'),
      ).slice(0, 200),
      tag,
      type: tag === 'INPUT' || tag === 'BUTTON' ? input.type : '',
      autocomplete: attr('autocomplete'),
      hints: [attr('id'), attr('name'), attr('placeholder')].join(' '),
      payment: !!form?.querySelector(
        '[autocomplete^="cc-"],[name*="card" i][name*="num" i],[name="cvc" i],[name="cvv" i]',
      ),
      dialog: dialog ? tidy((dialog as HTMLElement).innerText).slice(0, 600) : '',
      heading: tidy(heading?.textContent).slice(0, 200),
      path: location.pathname,
      lang: document.documentElement.lang,
      link: tag === 'A' && /^https?:/.test((el as HTMLAnchorElement).href),
      submits: !!input.form && ['submit', 'image'].includes(input.type),
    };
  };
  // Both kinds of target can run a function on the element; their types just differ.
  const found = await (target as Locator).evaluate(read);
  if (!named) return { ...found, label: found.name };
  // The outline's name follows the accessibility rules, so it wins; the page's own text is kept
  // for the safety check, because a page can label "Send" as something else.
  const both = found.name && found.name !== named.name ? `${named.name} ${found.name}` : named.name;
  return {
    ...found,
    label: named.name || found.name,
    role: named.role,
    name: found.role === 'button' ? both.trim() : named.name,
  };
}

// ---------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------

export type Mask = {
  /** Extra words to hide, such as names and what the person typed themselves. */
  words: readonly string[];
  /** Parts the person picked, per site. */
  parts: readonly { origin: string; selector: string }[];
};

type Found = { texts: string[]; fields: { value: string; secret: boolean }[] };

/** Collects a frame's text and fields, and remembers them for `cover`. */
function collect(): Found {
  const store = window as unknown as { __recorderMask?: { nodes: Text[]; fields: Element[] } };
  const nodes: Text[] = [];
  const fields: Element[] = [];
  const walk = (root: Node) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Text) {
        if (node.data.trim()) nodes.push(node);
      } else {
        const el = node as HTMLElement;
        if (el.shadowRoot) walk(el.shadowRoot);
        if (el.matches('input,textarea')) fields.push(el);
      }
    }
  };
  walk(document);
  store.__recorderMask = { nodes, fields };
  return {
    texts: nodes.map((node) => node.data),
    fields: fields.map((el) => {
      const input = el as HTMLInputElement;
      const secret =
        ['password', 'email', 'tel'].includes(input.type) ||
        /password|one-time-code|^cc-|email|tel/.test(input.autocomplete);
      return { value: secret ? '' : input.value, secret };
    }),
  };
}

function cover(plan: { spans: [number, number, number][]; dots: number[]; selectors: string[] }) {
  const store = window as unknown as {
    __recorderMask?: { nodes: Text[]; fields: HTMLElement[] };
    __recorderUndo?: () => void;
  };
  const { nodes, fields } = store.__recorderMask!;
  const undo: (() => void)[] = [];
  const style = (el: HTMLElement | SVGElement, name: string, value: string) => {
    const before = el.style.getPropertyValue(name);
    const priority = el.style.getPropertyPriority(name);
    el.style.setProperty(name, value, 'important');
    undo.push(() => el.style.setProperty(name, before, priority));
  };
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    '::highlight(recorder-private){color:transparent;-webkit-text-fill-color:transparent;text-shadow:none;background-color:#c9c9d2}',
  );
  const highlight = new Highlight();
  const roots = new Set<Document | ShadowRoot>([document]);
  for (const [index, start, end] of plan.spans) {
    const node = nodes[index];
    if (!node?.isConnected) continue;
    // Highlights aren't painted on SVG text.
    if (node.parentElement instanceof SVGElement) style(node.parentElement, 'opacity', '0');
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    highlight.add(range);
    roots.add(node.getRootNode() as Document | ShadowRoot);
  }
  for (const root of roots)
    if (root.adoptedStyleSheets) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      undo.push(() => {
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
      });
    }
  CSS.highlights.set('recorder-private', highlight);
  undo.push(() => CSS.highlights.delete('recorder-private'));
  for (const index of plan.dots)
    if (fields[index]) style(fields[index], '-webkit-text-security', 'disc');
  for (const selector of plan.selectors)
    try {
      for (const el of document.querySelectorAll<HTMLElement>(selector)) style(el, 'opacity', '0');
    } catch {
      // A selector this page can't read hides nothing here.
    }
  store.__recorderUndo = () => undo.reverse().forEach((fn) => fn());
}

function uncover() {
  const store = window as unknown as { __recorderMask?: unknown; __recorderUndo?: () => void };
  store.__recorderUndo?.();
  delete store.__recorderUndo;
  delete store.__recorderMask;
}

export function originOf(frame: Frame): string {
  try {
    return new URL(frame.url()).origin;
  } catch {
    return '';
  }
}

async function maskFrame(frame: Frame, mask: Mask): Promise<string> {
  const found = await frame.evaluate(collect);
  const options = { contacts: true, typed: mask.words };
  await frame.evaluate(cover, {
    spans: found.texts.flatMap((text, index) =>
      findPrivate(text, options).map((s) => [index, s.start, s.end] as [number, number, number]),
    ),
    dots: found.fields.flatMap((field, index) =>
      field.secret || findPrivate(field.value, options).length ? [index] : [],
    ),
    selectors: mask.parts.filter((p) => p.origin === originOf(frame)).map((p) => p.selector),
  });
  return JSON.stringify(found);
}

export class CantMask extends Error {
  constructor() {
    super('cant_mask');
    this.name = 'CantMask';
  }
}

export type Shot = { png: Buffer; jpeg: Buffer };

/**
 * A picture with private details covered, or an error. The page is read again
 * afterwards: if its text changed meanwhile, the picture may show something
 * uncovered, so it is thrown away and taken again.
 */
export async function maskedShot(page: Page, mask: Mask): Promise<Shot> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const frames = page.frames().filter((f) => !f.isDetached());
    const before = new Map<Frame, string>();
    // Frames we can't look into are painted over.
    const closed: Locator[] = [];
    try {
      for (const frame of frames) {
        try {
          before.set(frame, await maskFrame(frame, mask));
        } catch (error) {
          if (frame === page.mainFrame()) throw error;
          const element = await frame.frameElement().catch(() => null);
          const src = await element?.getAttribute('src').catch(() => null);
          closed.push(
            src ? page.locator(`iframe[src=${JSON.stringify(src)}]`) : page.locator('iframe'),
          );
        }
      }
      const shot = {
        mask: closed,
        maskColor: '#c9c9d2',
        animations: 'disabled',
        caret: 'hide',
      } as const;
      const png = await page.screenshot({ ...shot, type: 'png', timeout: 15_000 });
      const jpeg = await page.screenshot({
        ...shot,
        type: 'jpeg',
        quality: 75,
        scale: 'css',
        timeout: 15_000,
      });
      let same = page.frames().length === frames.length;
      for (const [frame, text] of before)
        same &&= JSON.stringify(await frame.evaluate(collect)) === text;
      if (same) return { png, jpeg };
    } catch {
      // The page moved on while we looked. Try again.
    } finally {
      await Promise.allSettled([...before.keys()].map((frame) => frame.evaluate(uncover)));
    }
    await settle(page, 2000);
  }
  throw new CantMask();
}

/** Where something stands once it has stopped moving, or after a while at the latest. */
export async function restingPlace(target: {
  boundingBox: () => Promise<Box | null>;
}): Promise<Box | null> {
  let last = await target.boundingBox();
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const now = await target.boundingBox();
    if (samePlace(last, now)) return now;
    last = now;
  }
  return last;
}
export const samePlace = (a: Box | null, b: Box | null) =>
  a === b ||
  (!!a &&
    !!b &&
    (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(a[side] - b[side]) < 2));

/** A selector for the part at a point, so it stays hidden on later pages. */
export async function selectorAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px!, py!);
      if (!el || el === document.documentElement || el === document.body) return null;
      const parts: string[] = [];
      let node: Element | null = el;
      while (node && node !== document.documentElement) {
        if (node.id && !/\d{3,}/.test(node.id)) {
          parts.unshift(`#${CSS.escape(node.id)}`);
          break;
        }
        const tag = node.tagName.toLowerCase();
        const same = [...(node.parentElement?.children ?? [])].filter(
          (n) => n.tagName === node!.tagName,
        );
        parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
        node = node.parentElement;
      }
      return parts.join('>');
    },
    [x, y],
  );
}

/** Things only the person may deal with. */
export async function wallOn(page: Page): Promise<'sign_in' | 'captcha' | null> {
  for (const frame of page.frames()) {
    if (
      /recaptcha\/api2\/(?:anchor|bframe)|hcaptcha\.com\/|challenges\.cloudflare\.com/.test(
        frame.url(),
      )
    ) {
      const box = await (
        await frame.frameElement().catch(() => null)
      )
        ?.boundingBox()
        .catch(() => null);
      // Invisible checks have tiny or hidden frames; those need nobody.
      if (box && box.width > 200 && box.height > 50 && box.y > -1000) return 'captcha';
    }
  }
  const secret = page.locator(
    'input[type=password]:visible, input[autocomplete="one-time-code"]:visible',
  );
  return (await secret.count().catch(() => 0)) > 0 ? 'sign_in' : null;
}
