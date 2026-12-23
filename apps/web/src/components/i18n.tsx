'use client';

import { brand } from '@kliki/brand';
import { createTranslator, defaultLocale, type Translate } from '@kliki/i18n';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

const TranslateContext = createContext<Translate | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const t = useMemo(() => createTranslator(defaultLocale, { brand: brand.name }), []);
  return <TranslateContext.Provider value={t}>{children}</TranslateContext.Provider>;
}

export function useT(): Translate {
  const t = useContext(TranslateContext);
  if (!t) throw new Error('useT needs I18nProvider');
  return t;
}
