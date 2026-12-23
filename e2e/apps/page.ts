export type Handler = (
  request: { path: string; query: URLSearchParams; form: URLSearchParams },
  hosts: Record<string, string>,
) => { body: string; type?: string; redirect?: string };

/** The colour that stands for state n. Steps of 20 survive image compression. */
export const markColour = (n: number) => [20 + n * 20, 60, 240 - n * 20] as const;

export const mark = (n: number) =>
  `<div id="mark" data-n="${n}" style="position:fixed;top:0;right:0;width:60px;height:60px;z-index:9;background:rgb(${markColour(n).join()})"></div>`;

export const page = (title: string, n: number, body: string, head = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px/1.5 sans-serif;margin:0;padding:24px;max-width:900px}button,input,select,textarea,a.b{font:inherit;padding:10px 14px;margin:6px 0}label{display:block}</style>${head}</head>
<body>${mark(n)}${body}</body></html>`;
