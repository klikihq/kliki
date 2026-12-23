import { brand } from '@kliki/brand';
import { createTranslator, defaultLocale } from '@kliki/i18n';

/** Server-side translator. Locale detection arrives with the second language. */
export function getT() {
  return createTranslator(defaultLocale, { brand: brand.name });
}
