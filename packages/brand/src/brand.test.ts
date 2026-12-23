import { describe, expect, it } from 'vitest';
import { brand, iconMonoSvg, iconSvg, wordmarkSvg } from './brand';

describe('brand', () => {
  it('spells the name with one capital K', () => {
    expect(brand.name).toMatch(/^K[a-z]+$/);
  });

  it('labels every logo with the configured name', () => {
    for (const svg of [
      wordmarkSvg({ ink: '#000', accent: '#f00' }),
      iconSvg(),
      iconMonoSvg('#000'),
    ]) {
      expect(svg).toContain(`aria-label="${brand.name}`);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    }
  });

  it('uses only the colours it is given', () => {
    const svg = wordmarkSvg({ ink: '#111111', accent: '#222222' });
    const colours = new Set(svg.match(/#[0-9a-fA-F]{6}/g));
    expect([...colours].sort()).toEqual(['#111111', '#222222']);
  });

  it('one-colour icon uses a single paint colour', () => {
    const svg = iconMonoSvg('#123456');
    const paints = (svg.match(/fill="(#[0-9a-fA-F]{6})"/g) ?? []).filter(
      (m) => !/#fff|#000/i.test(m),
    );
    expect(new Set(paints)).toEqual(new Set(['fill="#123456"']));
  });

  it('keeps text colours readable', () => {
    expect(contrast(brand.colors.muted, brand.colors.paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.colors.ink, brand.colors.paper)).toBeGreaterThanOrEqual(7);
    expect(contrast(brand.colors.onAccent, brand.colors.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
