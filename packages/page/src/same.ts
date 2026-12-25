/**
 * Finds the same element in another saved page. Every step has a copy of its own, and the
 * numbers in it are its own too, so elements are told by what they are and where they stand.
 */
import type { PageEdit } from '@kliki/schema';
import type { PageElement, PageNode, SavedPage } from './types';

type Place = { node: PageElement; /** From the page down, such as "div2". */ path: string[] };

const isElement = (n: PageNode): n is PageElement => typeof n !== 'string';
const words = (n: PageNode): string =>
  typeof n === 'string'
    ? n
    : n.tag === 'style'
      ? ''
      : [...(n.children ?? []), ...(n.shadow ?? [])].map(words).join(' ');
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

function placesOf(page: SavedPage): Place[] {
  const out: Place[] = [];
  const look = (node: PageElement, path: string[]) => {
    out.push({ node, path });
    for (const [mark, nodes] of [
      ['', node.children],
      ['^', node.shadow],
      ['>', node.frame && [node.frame]],
    ] as const) {
      const counts = new Map<string, number>();
      for (const child of (nodes ?? []).filter(isElement)) {
        const n = (counts.get(child.tag) ?? 0) + 1;
        counts.set(child.tag, n);
        look(child, [...path, `${mark}${child.tag}${n}`]);
      }
    }
  };
  look(page.root, []);
  return out;
}

/** How much of two paths is the same, from both ends, from 0 to 1. */
function alike(a: string[], b: string[]): number {
  const most = Math.max(a.length, b.length);
  if (!most) return 1;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const rest = Math.min(a.length, b.length) - start;
  while (end < rest && a.at(-1 - end) === b.at(-1 - end)) end++;
  return (start + end) / most;
}

function best(from: Place, to: Place[], fits: (node: PageElement) => boolean): PageElement | null {
  const said = tidy(words(from.node));
  const scored = to
    .filter((p) => p.node.tag === from.node.tag && fits(p.node))
    .map((p) => {
      const [a, b] = [from.node.attrs ?? {}, p.node.attrs ?? {}];
      const near = alike(from.path, p.path);
      const sameWords = !!said && tidy(words(p.node)) === said;
      const sameId = !!a.id && a.id === b.id;
      const samePicture = !!a.src && a.src === b.src;
      // Something else can stand in the same place, and the same words can stand elsewhere.
      const sure = sameWords || sameId || samePicture || near === 1;
      const score =
        near * 3 +
        (sameWords ? 3 : 0) +
        (sameId ? 3 : 0) +
        (samePicture ? 2 : 0) +
        (a.class === b.class ? 1 : 0);
      return { node: p.node, sure, score };
    })
    .filter((s) => s.sure)
    .sort((a, b) => b.score - a.score);
  // Two that are equally likely: better none than the wrong one.
  if (!scored.length || (scored[1] && scored[1].score === scored[0]!.score)) return null;
  return scored[0]!.node;
}

/** The number of the same element in another page, or null if it isn't there for certain. */
export function sameElement(from: SavedPage, k: number, to: SavedPage): number | null {
  const place = placesOf(from).find((p) => p.node.k === k);
  return place ? (best(place, placesOf(to), () => true)?.k ?? null) : null;
}

const textAt = (node: PageElement, n: number) =>
  (node.children ?? []).filter((c) => typeof c === 'string')[n];

/**
 * The same changes for another page. A text is only changed where it said the same before,
 * so a date or a name that differs from step to step stays.
 */
export function sameEdits(from: SavedPage, edits: PageEdit[], to: SavedPage): PageEdit[] {
  const [here, there] = [placesOf(from), placesOf(to)];
  return edits.flatMap((edit): PageEdit[] => {
    const place = here.find((p) => p.node.k === edit.k);
    if (!place) return [];
    const fits = (node: PageElement): boolean => {
      if (edit.type === 'text') {
        const old = textAt(place.node, edit.n);
        const other = textAt(node, edit.n);
        return old !== undefined && other !== undefined && tidy(old) === tidy(other);
      }
      if (edit.type === 'label') return place.node.attrs?.[edit.name] === node.attrs?.[edit.name];
      if (edit.type === 'image') return place.node.attrs?.src === node.attrs?.src;
      return true;
    };
    const found = best(place, there, fits);
    return found ? [{ ...edit, k: found.k }] : [];
  });
}
