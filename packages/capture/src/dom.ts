/** Helpers that read a page. Run inside the page or an extension's content script. */

/** Things people click. Clicks on something inside them count as clicks on them. */
const INTERACTIVE = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  'label',
  'option',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  ...[
    'button',
    'link',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'tab',
    'option',
    'checkbox',
    'radio',
    'switch',
    'treeitem',
    'textbox',
    'searchbox',
    'combobox',
    'gridcell',
  ].map((role) => `[role="${role}"]`),
  '[onclick]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const TEXT_INPUTS = new Set([
  'text',
  'search',
  'email',
  'tel',
  'url',
  'password',
  'number',
  'date',
  'datetime-local',
  'month',
  'week',
  'time',
]);

const INPUT_ROLES: Record<string, string> = {
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  number: 'spinbutton',
  search: 'searchbox',
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  file: 'button',
  color: 'button',
};

const TAG_ROLES: Record<string, string> = {
  A: 'link',
  BUTTON: 'button',
  SUMMARY: 'button',
  TEXTAREA: 'textbox',
  SELECT: 'combobox',
  OPTION: 'option',
  IMG: 'img',
};

/** The element the person meant: the clickable thing around what was hit. */
export function interactiveTarget(path: EventTarget[]): Element | null {
  const elements = path.filter((node): node is Element => node instanceof Element);
  const hit = elements[0] ?? null;
  const found = elements.find((el) => el.matches(INTERACTIVE)) ?? null;
  if (found?.tagName === 'LABEL') return (found as HTMLLabelElement).control ?? found;
  return found ?? hit;
}

export function isTextField(el: Element): boolean {
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') return TEXT_INPUTS.has((el as HTMLInputElement).type);
  return el instanceof HTMLElement && el.isContentEditable;
}

export function roleOf(el: Element): string {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit.toLowerCase().slice(0, 40);
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.hasAttribute('list')) return 'combobox';
    return INPUT_ROLES[input.type] ?? 'textbox';
  }
  if (isTextField(el)) return 'textbox';
  return TAG_ROLES[el.tagName] ?? '';
}

const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Text a person can see in an element, without what's typed into fields. */
export function visibleText(el: Element, limit = 400): string {
  let out = '';
  const walk = (node: Node) => {
    if (out.length > limit) return;
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
      return;
    }
    if (!(node instanceof Element)) return;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(node.tagName)) return;
    if (node.getAttribute('aria-hidden') === 'true') return;
    if (node !== el && (isTextField(node) || node.tagName === 'SELECT')) return;
    if (node instanceof HTMLElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (style.display !== 'inline') out += ' ';
    }
    if (node.tagName === 'IMG') out += ` ${node.getAttribute('alt') ?? ''} `;
    if (node.tagName.toLowerCase() === 'svg') {
      out += ` ${node.getAttribute('aria-label') ?? node.querySelector('title')?.textContent ?? ''} `;
      return;
    }
    for (const child of node.shadowRoot?.childNodes ?? []) walk(child);
    for (const child of node.childNodes) walk(child);
  };
  walk(el);
  return tidy(out);
}

/** The name a person would call the element. Never the value typed into it. */
export function nameOf(el: Element): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const byId = (ids: string | null) =>
    tidy(
      (ids ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => {
          const node = root.getElementById?.(id);
          return node && !isTextField(node) ? visibleText(node) : '';
        })
        .join(' '),
    );
  const labelled = byId(el.getAttribute('aria-labelledby')) || tidy(el.getAttribute('aria-label'));
  if (labelled) return labelled;

  const labels = (el as HTMLInputElement).labels;
  if (labels?.length) {
    const text = tidy([...labels].map((l) => visibleText(l)).join(' '));
    if (text) return text;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    // A button's value is its visible text; any other value is what someone typed.
    if (['submit', 'button', 'reset'].includes(input.type) && input.value) return tidy(input.value);
    if (input.type === 'submit') return 'Submit';
    if (input.type === 'image') return tidy(input.alt);
  }
  if (isTextField(el) || el.tagName === 'SELECT')
    return tidy(
      el.getAttribute('placeholder') ??
        el.getAttribute('aria-placeholder') ??
        el.getAttribute('data-placeholder') ??
        el.getAttribute('title'),
    );
  return (
    visibleText(el) ||
    tidy(el.getAttribute('alt')) ||
    tidy(el.getAttribute('title')) ||
    tidy(el.querySelector('[aria-label]')?.getAttribute('aria-label')) ||
    tidy(el.querySelector('svg title')?.textContent)
  );
}

/** Shortens at a word, so captions stay readable. */
export function shorten(text: string, max = 80): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
