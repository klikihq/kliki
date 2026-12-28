import type { PageNode, SavedPage } from './types';

/** Saved files are named "file:<id>" in a page. Anything else, such as "#a" or "data:", stays as it is. */
export const FILE = 'file:';
const ADDRESSES = new Set(['src', 'href']);
const IN_CSS = /url\("file:([\w-]+)"\)/g;

/**
 * Up to 0.6.1 an import was cut at a ";" in its address. What was left of it, such as
 * '1,900&display=swap");', made browsers skip the next rules. No rule starts like that.
 */
const LEFTOVER = /(^|[\n}])(?:[^{}"'()\s]*["']?\)[^{}"'();]*;)+/g;

export const addressesInCss = (css: string, file: (id: string) => string) =>
  css.replace(LEFTOVER, '$1').replace(IN_CSS, (_, id: string) => `url("${file(id)}")`);

export function addressInAttribute(name: string, value: string, file: (id: string) => string) {
  if (ADDRESSES.has(name) && value.startsWith(FILE)) return file(value.slice(FILE.length));
  return value.includes('url(') ? addressesInCss(value, file) : value;
}

/** Ids of the files a page shows. */
export function filesOf(page: SavedPage): string[] {
  const ids = new Set<string>();
  const add = (id: string) => (ids.add(id), '');
  const look = (node: PageNode) => {
    if (typeof node === 'string') return;
    if (node.tag === 'style') addressesInCss(String(node.children?.[0] ?? ''), add);
    for (const [name, value] of Object.entries(node.attrs ?? {}))
      addressInAttribute(name, value, add);
    node.children?.forEach(look);
    node.shadow?.forEach(look);
    if (node.frame) look(node.frame);
  };
  look(page.root);
  return [...ids];
}
