/** Puts invented data into an empty page, so a picture of it shows what it is for. */
import type { PageElement, PageNode, SavedPage } from './types';

export type Sample = {
  /** The element whose content it replaces. */
  k: number;
  columns: string[];
  rows: string[][];
  bars: { name: string; value: number }[];
};

export function addSamples(page: SavedPage, samples: Sample[], color: string): SavedPage {
  const byElement = new Map(samples.map((s) => [s.k, s]));
  if (!byElement.size) return page;
  let last = 0;
  const count = (node: PageNode) => {
    if (typeof node === 'string') return;
    last = Math.max(last, node.k);
    for (const c of [...(node.children ?? []), ...(node.shadow ?? [])]) count(c);
    if (node.frame) count(node.frame);
  };
  count(page.root);
  const el = (tag: string, style: string, ...children: PageNode[]): PageElement => ({
    k: ++last,
    tag,
    attrs: { style },
    children,
  });

  function drawn(sample: Sample): PageElement {
    if (sample.bars.length) {
      const most = Math.max(...sample.bars.map((b) => b.value), 1);
      return el(
        'div',
        'display:flex;align-items:flex-end;gap:16px;height:220px;padding:16px;box-sizing:border-box;width:100%',
        ...sample.bars.map((b) =>
          el(
            'div',
            'flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:8px;text-align:center;font-size:13px',
            el(
              'div',
              `height:${Math.round((b.value / most) * 80)}%;background:${color};border-radius:6px 6px 0 0`,
            ),
            el('div', 'overflow:hidden;white-space:nowrap;opacity:.7', b.name),
          ),
        ),
      );
    }
    const cell = 'padding:12px 16px;font-size:14px;white-space:nowrap;text-align:left';
    return el(
      'table',
      'width:100%;border-collapse:collapse;color:inherit',
      el(
        'tbody',
        '',
        ...(sample.columns.length
          ? [
              el(
                'tr',
                '',
                ...sample.columns.map((c) =>
                  el('th', `${cell};font-size:12px;font-weight:600;opacity:.65`, c),
                ),
              ),
            ]
          : []),
        ...sample.rows.map((row) =>
          el(
            'tr',
            'border-top:1px solid rgba(128,128,128,.25)',
            ...row.map((c, i) => el('td', i ? cell : `${cell};font-weight:600`, c)),
          ),
        ),
      ),
    );
  }

  const change = (node: PageNode): PageNode => {
    if (typeof node === 'string') return node;
    const sample = byElement.get(node.k);
    if (sample && !node.svg) return { ...node, children: [drawn(sample)] };
    return {
      ...node,
      ...(node.children ? { children: node.children.map(change) } : {}),
      ...(node.shadow ? { shadow: node.shadow.map(change) } : {}),
      ...(node.frame ? { frame: change(node.frame) as PageElement } : {}),
    };
  };
  return { ...page, root: change(page.root) as PageElement };
}
