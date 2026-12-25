import en from '../messages/en.json' with { type: 'json' };

/**
 * Interface text lives in messages/<locale>.json. English is complete;
 * other locales (Hindi next) fall back to English key by key.
 *
 * Placeholders use {name}. {brand} is filled from @kliki/brand by the app,
 * so no translation file spells out the product name.
 */

export type Messages = typeof en;
export const locales = ['en'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;
type Paths<T> = T extends string
  ? never
  : { [K in keyof T]: T[K] extends string ? K : Join<K, Paths<T[K]>> }[keyof T];

export type MessageKey = Paths<Messages>;
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

const catalogues: Record<Locale, unknown> = { en };

function lookup(tree: unknown, key: string): string | undefined {
  let node: unknown = tree;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function format(template: string, vars: Vars = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Returns a translator. `base` values (such as {brand}) apply to every message. */
export function createTranslator(locale: Locale = defaultLocale, base: Vars = {}): Translate {
  const catalogue = catalogues[locale] ?? catalogues[defaultLocale];
  // Asked for again at every redraw. Only texts that exist are kept, so it can't grow.
  const known = new Map<string, string>();
  return (key, vars) => {
    let template = known.get(key);
    if (template === undefined) {
      template = lookup(catalogue, key) ?? lookup(catalogues[defaultLocale], key);
      if (template === undefined) return format(key, { ...base, ...vars });
      known.set(key, template);
    }
    return format(template, { ...base, ...vars });
  };
}

export function isLocale(value: string | undefined | null): value is Locale {
  return !!value && (locales as readonly string[]).includes(value);
}

export { en as englishMessages };
