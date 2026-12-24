import { brand } from '@kliki/brand';
import { createTranslator } from '@kliki/i18n';

export const t = createTranslator('en', { brand: brand.name });
export const productName = `${brand.name} Recorder`;
