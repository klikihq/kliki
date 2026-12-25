import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  contrast,
  cover,
  lookAt,
  merge,
  sameText,
  tidyLine,
  toHex,
  type Raster,
  type Word,
} from './picture-text';

async function draw(svg: string, width = 400, height = 120): Promise<Raster> {
  const { data } = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svg}</svg>`,
    ),
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width, height };
}
const pixel = (r: Raster, x: number, y: number) => [
  ...r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 3),
];

describe('text in pictures', () => {
  // Bars stand in for letters, so the test doesn't depend on installed fonts.
  const button =
    '<rect width="400" height="120" fill="#fff"/><rect x="50" y="20" width="200" height="60" fill="#ff5a1f"/>' +
    [0, 1, 2, 3, 4]
      .map((i) => `<rect x="${80 + i * 20}" y="40" width="6" height="20" fill="#fff"/>`)
      .join('');

  it('sees its colours and where the letters are', async () => {
    const look = lookAt(await draw(button), { x: 76, y: 36, w: 98, h: 28 })!;
    expect(toHex(look.background)).toBe('#ff5a1f');
    expect(toHex(look.colour)).toBe('#ffffff');
    expect(look.ink).toEqual({ x: 80, y: 40, w: 86, h: 20 });
    expect(look.density).toBeCloseTo(30 / 86, 1);
    expect(lookAt(await draw(button), { x: 300, y: 20, w: 50, h: 50 })).toBeNull();
  });

  it('covers it with what is around it, also over a gradient', async () => {
    const plain = cover(await draw(button), { x: 78, y: 38, w: 90, h: 24 }, [255, 90, 31]);
    for (let i = 0; i < plain.data.length; i += 4)
      expect([...plain.data.slice(i, i + 4)]).toEqual([255, 90, 31, 255]);
    const gradient = await draw(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="400" height="120" fill="url(#g)"/><rect x="100" y="40" width="200" height="20" fill="#f00"/>',
    );
    const patch = cover(gradient, { x: 98, y: 38, w: 204, h: 24 }, [255, 0, 0]);
    const [r, g] = pixel(patch, 102, 12);
    expect(r).toBe(g);
    expect(Math.abs(r! - 128)).toBeLessThan(6);
  });

  it('makes light text on a colour dark on white', async () => {
    const seen = contrast(await draw(button));
    expect(pixel(seen, 83, 50)[0]).toBeLessThan(90);
    expect(pixel(seen, 200, 50)[0]).toBeGreaterThan(240);
    expect(pixel(seen, 350, 100)[0]).toBeGreaterThan(240);
  });

  it('drops icons at the ends of a line and what isn’t text', () => {
    const word = (text: string, confidence: number, x: number): Word => ({
      text,
      confidence,
      box: { x, y: 10, w: 20, h: 10 },
    });
    expect(
      tidyLine([word('3%', 41, 0), word('Set', 95, 30), word('location', 96, 60)]),
    ).toMatchObject({ text: 'Set location', box: { x: 30, y: 10, w: 50, h: 10 } });
    const everything = { ...word('everything', 96, 30), box: { x: 30, y: 10, w: 80, h: 14 } };
    const corner = { ...word('J', 92, 114), box: { x: 114, y: 5, w: 12, h: 30 } };
    expect(tidyLine([everything, corner])?.text).toBe('everything');
    expect(tidyLine([everything, { ...corner, box: { x: 114, y: 10, w: 6, h: 14 } }])?.text).toBe(
      'everything J',
    );
    expect(tidyLine([word('©', 80, 0), word('|', 95, 30)])).toBeNull();
    expect(tidyLine([word('ar', 80, 0)])).toBeNull();
    const box = { x: 0, y: 0, w: 100, h: 10 };
    expect(
      merge([
        { text: 'led PWD', box: { x: 40, y: 1, w: 30, h: 8 }, score: 500 },
        { text: 'Filed PWD License', box, score: 900 },
      ]).map((t) => t.text),
    ).toEqual(['Filed PWD License']);
  });

  it('knows the same text again although it was read a little differently', () => {
    expect(sameText('2 results for “Electrician”', '2 results for "Electrician"')).toBe(true);
    expect(sameText('Register today and grow locally', 'Register today and grow localiy')).toBe(
      true,
    );
    expect(sameText('Order 1041 was sent today', 'Order 1042 was sent today')).toBe(false);
    expect(sameText('Home', 'Hope')).toBe(false);
  });
});
