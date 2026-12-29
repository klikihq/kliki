/**
 * Changes a person made to a saved page. The editor and the player's preview show
 * them on top of it; before anyone else sees the page they become part of it, so
 * what was changed or hidden can't be found in what viewers get.
 */
import type { PageEdit, PageLabel } from '@kliki/schema';
import { FILE } from './files';
import type { PageElement, PageNode, SavedPage } from './types';

export function editPage(page: SavedPage, edits: PageEdit[]): SavedPage {
  if (!edits.length) return page;
  const byElement = new Map<number, PageEdit[]>();
  for (const e of edits) byElement.set(e.k, [...(byElement.get(e.k) ?? []), e]);

  function change(node: PageNode): PageNode[] {
    if (typeof node === 'string') return [node];
    let next: PageElement = node;
    for (const e of byElement.get(node.k) ?? []) {
      if (e.type === 'hide') return [emptied(node)];
      if (e.type === 'text') {
        // Each text an element holds is changed on its own; the elements between them stay.
        const parts = [...(next.children ?? [])];
        const at = parts.flatMap((c, i) => (typeof c === 'string' ? [i] : []))[e.n];
        if (at === undefined) continue;
        parts[at] = e.text;
        next = { ...next, children: parts };
      }
      if (e.type === 'label') next = { ...next, attrs: { ...next.attrs, [e.name]: e.text } };
      if (e.type === 'image') {
        const { srcset: _, ...attrs } = next.attrs ?? {};
        next = { ...next, attrs: { ...attrs, src: FILE + e.assetId } };
      }
    }
    return [
      {
        ...next,
        ...(next.children ? { children: next.children.flatMap(change) } : {}),
        ...(next.shadow ? { shadow: next.shadow.flatMap(change) } : {}),
        ...(next.frame ? { frame: change(next.frame)[0] as PageElement } : {}),
      },
    ];
  }
  return { ...page, root: change(page.root)[0] as PageElement };
}

/** Nothing of what was in it stays, not even its attributes. */
const emptied = (node: PageElement): PageElement => ({
  k: node.k,
  tag: node.svg ? 'g' : 'span',
  ...(node.svg ? { svg: true as const } : {}),
  attrs: { style: 'display:none' },
});

/** Every text and label in a page, for finding and replacing. */
export type PageText = { k: number; text: string } & (
  { type: 'text'; n: number } | { type: 'label'; name: PageLabel }
);

/** The schema's names, written out: importing them would put its library into the player. */
const LABELS = Object.keys({
  placeholder: 1,
  value: 1,
  alt: 1,
  title: 1,
  'aria-label': 1,
  label: 1,
} satisfies Record<PageLabel, 1>) as PageLabel[];

export function textsOf(page: SavedPage): PageText[] {
  const out: PageText[] = [];
  const look = (node: PageNode) => {
    if (typeof node === 'string' || node.tag === 'style') return;
    let n = 0;
    for (const child of node.children ?? [])
      if (typeof child === 'string') {
        if (child.trim()) out.push({ k: node.k, type: 'text', n, text: child });
        n += 1;
      } else look(child);
    for (const name of LABELS) {
      const text = node.attrs?.[name];
      if (text && !(name === 'value' && node.tag !== 'input'))
        out.push({ k: node.k, type: 'label', name, text });
    }
    node.shadow?.forEach(look);
    if (node.frame) look(node.frame);
  };
  look(page.root);
  return out;
}

/** The kinds of input that people write in. */
const WRITTEN = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'number']);
const writable = ({ tag, attrs }: PageElement): boolean =>
  tag === 'textarea' ||
  (tag === 'input' && WRITTEN.has((attrs?.type ?? '').toLowerCase())) ||
  (attrs?.contenteditable !== undefined && attrs.contenteditable !== 'false');
/** The field somebody writes in when they click an element: that one, or the only one in it. */
export function fieldAt(page: SavedPage, k: number): number | null {
  const found = elementOf(page, k);
  if (!found) return null;
  if (writable(found.element)) return k;
  const inside = found.inside.filter((n) => writable(elementOf(page, n)!.element));
  return inside.length === 1 ? inside[0]! : null;
}
/** What stands in a field. */
export function writtenIn(page: SavedPage, k: number): string {
  const found = elementOf(page, k);
  if (!found) return '';
  if (found.tag === 'input') return found.element.attrs?.value ?? '';
  const inside = new Set(found.inside);
  return textsOf(page)
    .flatMap((t) => (t.type === 'text' && inside.has(t.k) ? [t.text] : []))
    .join('');
}
/** The page with other text in a field. */
export function writeIn(page: SavedPage, k: number, text: string): SavedPage {
  const change = (node: PageNode): PageNode => {
    if (typeof node === 'string') return node;
    if (node.k === k)
      return node.tag === 'input'
        ? { ...node, attrs: { ...node.attrs, value: text } }
        : { ...node, children: [text] };
    return {
      ...node,
      ...(node.children ? { children: node.children.map(change) } : {}),
      ...(node.shadow ? { shadow: node.shadow.map(change) } : {}),
      ...(node.frame ? { frame: change(node.frame) as PageElement } : {}),
    };
  };
  return { ...page, root: change(page.root) as PageElement };
}

export type FoundElement = {
  tag: string;
  element: PageElement;
  /** The one around it. */
  parent: number | null;
  /** Its own number and those of everything in it. */
  inside: number[];
};
/** Looks an element up by its number. */
export function elementOf(page: SavedPage, k: number): FoundElement | null {
  const below = (node: PageElement): PageElement[] =>
    [...(node.children ?? []), ...(node.shadow ?? []), ...(node.frame ? [node.frame] : [])].filter(
      (n) => typeof n !== 'string',
    );
  const all = (node: PageElement): number[] => [node.k, ...below(node).flatMap(all)];
  const look = (node: PageElement, parent: number | null): FoundElement | null => {
    if (node.k === k) return { tag: node.tag, element: node, parent, inside: all(node) };
    for (const child of below(node)) {
      const found = look(child, node.k);
      if (found) return found;
    }
    return null;
  };
  return look(page.root, null);
}

/** The first words in an element, to tell it from others. */
export function placeOfText(node: PageElement): string {
  const words = (n: PageNode): string =>
    typeof n === 'string' ? n : n.tag === 'style' ? '' : (n.children ?? []).map(words).join(' ');
  return (words(node).replace(/\s+/g, ' ').trim() || node.attrs?.alt || '').slice(0, 60);
}
