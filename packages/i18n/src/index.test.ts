import { describe, expect, it } from 'vitest';
import { createTranslator, englishMessages, format } from './index';

describe('i18n', () => {
  it('fills placeholders, including base values', () => {
    const t = createTranslator('en', { brand: 'Acme' });
    expect(t('setup.title')).toBe('Set up Acme');
    expect(t('invite.title', { workspace: 'Team' })).toBe('Join Team');
  });

  it('leaves unknown placeholders visible instead of blanking them', () => {
    expect(format('Hi {name}', {})).toBe('Hi {name}');
  });

  it('never spells out a product name in translation files', () => {
    const text = JSON.stringify(englishMessages).toLowerCase();
    expect(text).not.toContain('kliki');
  });
});

it('has no names with a dot, which could never be found', () => {
  const walk = (tree: object): string[] =>
    Object.entries(tree).flatMap(([name, value]) => [
      name,
      ...(typeof value === 'object' && value ? walk(value as object) : []),
    ]);
  expect(walk(englishMessages).filter((name) => name.includes('.'))).toEqual([]);
});
