import { describe, expect, it } from 'vitest';
import {
  contentAssetIds,
  contrastRatio,
  DemoContent,
  DemoFileError,
  emptyContent,
  EmbedDomain,
  extractDemoFileJson,
  Hotspot,
  isAllowedLink,
  jsonForScript,
  PublishableContent,
  readDemoFile,
  textColorOn,
} from './index';

const asset = '7f3c1c0e-5d1b-4b8e-9a39-2f1e8d0c6a11';
const step = (id: string) => ({
  id,
  kind: 'image' as const,
  assetId: asset,
  caption: 'Click Send',
  hotspot: { x: 10, y: 10, w: 20, h: 10, style: null, side: 'auto' as const },
  buttonText: null,
});

describe('demo content', () => {
  it('accepts an empty draft but not an empty publish', () => {
    expect(DemoContent.safeParse(emptyContent('Hi')).success).toBe(true);
    expect(PublishableContent.safeParse(emptyContent('Hi')).success).toBe(false);
    expect(PublishableContent.safeParse({ ...emptyContent(), steps: [step('a')] }).success).toBe(
      true,
    );
  });

  it('refuses duplicate step ids and hotspots outside the image', () => {
    expect(
      PublishableContent.safeParse({ ...emptyContent(), steps: [step('a'), step('a')] }).success,
    ).toBe(false);
    expect(
      Hotspot.safeParse({ x: 95, y: 0, w: 10, h: 10, style: null, side: 'auto' }).success,
    ).toBe(false);
  });

  it('lists each asset once', () => {
    expect(contentAssetIds({ steps: [step('a'), step('b')] })).toEqual([asset]);
  });
});

describe('links', () => {
  it.each([
    ['https://example.com/pricing', true],
    ['http://localhost:3000/x', true],
    ['http://example.com', false],
    ['javascript:alert(1)', false],
    ['data:text/html,hi', false],
    ['https://user:pw@example.com', false],
    ['not a url', false],
  ])('%s -> %s', (url, ok) => expect(isAllowedLink(url)).toBe(ok));
});

describe('theme colours', () => {
  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(textColorOn('#ff5a1f')).toBe('#000000');
    expect(textColorOn('#17161c')).toBe('#ffffff');
  });
});

describe('embed domains', () => {
  it.each([
    ['https://Example.com/path', 'example.com'],
    ['*.example.co.uk', '*.example.co.uk'],
    ['localhost:8080', 'localhost:8080'],
  ])('%s -> %s', (input, out) => expect(EmbedDomain.parse(input)).toBe(out));
  it('refuses junk', () => {
    expect(EmbedDomain.safeParse('exa mple.com').success).toBe(false);
    expect(EmbedDomain.safeParse("'none'").success).toBe(false);
  });
});

describe('demo files', () => {
  const file = {
    kind: 'interactive-demo',
    version: 1,
    exportedAt: '2026-12-23T10:00:00.000Z',
    demo: { ...emptyContent('Tour'), steps: [step('a')] },
    theme: { color: '#ff5a1f', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
    images: { [asset]: { type: 'image/png', width: 10, height: 10, data: 'AAAA' } },
  };

  it('round-trips through an HTML page without running it', () => {
    const html = `<html><script>alert(1)</script><script type="application/json" id="demo-file">${jsonForScript(
      { ...file, demo: { ...file.demo, title: '</script><script>alert(2)</script>' } },
    )}</script></html>`;
    const data = readDemoFile(extractDemoFileJson(html));
    expect(data.demo.title).toBe('</script><script>alert(2)</script>');
  });

  it('refuses newer, foreign and broken files', () => {
    expect(() => readDemoFile({ ...file, version: 99 })).toThrow(DemoFileError);
    expect(() => readDemoFile({ hello: 1 })).toThrow(DemoFileError);
    expect(() => readDemoFile({ ...file, images: {} })).toThrow(DemoFileError);
  });
});
