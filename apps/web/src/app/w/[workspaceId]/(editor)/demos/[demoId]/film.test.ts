import { describe, expect, it } from 'vitest';
import { manifest, scormPackage } from '@/lib/scorm';
import { frameSize, readingSeconds } from './exports/make';
import { contain, lines } from './exports/paint';
import { writePdf } from './exports/pdf';
import { clock, filmSize, partsOf, walk } from './film';

describe('cutting a film', () => {
  it('makes parts between the moments, in order, and none that is too short', () => {
    expect(partsOf(10, [])).toEqual([{ start: 0, end: 10, kind: 'clip' }]);
    expect(partsOf(10, [6, 2]).map((p) => [p.start, p.end])).toEqual([
      [0, 2],
      [2, 6],
      [6, 10],
    ]);
    // At the start, twice at one place, and at the end.
    expect(partsOf(10, [0.1, 4, 4.2, 9.9]).map((p) => p.start)).toEqual([0, 4]);
    expect(partsOf(10, [4], new Map([[4, 'picture']])).map((p) => p.kind)).toEqual([
      'clip',
      'picture',
    ]);
  });
  it('keeps even sizes and no side over the limit', () => {
    expect(filmSize(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(filmSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(filmSize(1179, 2556)).toEqual({ width: 886, height: 1920 });
    expect(filmSize(3, 3)).toEqual({ width: 16, height: 16 });
  });
  it('writes times', () => {
    expect([0, 9.96, 61.2, 300].map(clock)).toEqual(['0:00.0', '0:10.0', '1:01.2', '5:00.0']);
  });
  it('gives the picture that shows at a time, from front to back', async () => {
    async function* pictures() {
      yield* [0.1, 0.2, 0.9].map((timestamp) => ({ canvas: timestamp, timestamp, duration: 0.1 }));
    }
    const film = walk(pictures() as unknown as Parameters<typeof walk>[0]);
    const seen = [];
    for (const at of [0, 0.15, 0.2, 0.5, 5]) seen.push(await film.at(at));
    expect(seen).toEqual([0.1, 0.1, 0.2, 0.2, 0.9]);
  });
});

describe('making a video or document', () => {
  const measure = (text: string) => text.length;
  it('breaks lines between words, and anywhere when it must', () => {
    expect(lines(measure, 'one two three', 7)).toEqual(['one two', 'three']);
    expect(lines(measure, 'a\n\nb', 7)).toEqual(['a', '', 'b']);
    expect(lines(measure, 'aaaaaaaaaa b', 4)).toEqual(['aaaa', 'aaaa', 'aa b']);
    expect(lines(measure, 'これは長い文章です', 4)).toEqual(['これは長', 'い文章で', 'す']);
  });
  it('fits pictures without bending them', () => {
    const box = { x: 0, y: 0, w: 100, h: 50 };
    expect(contain({ width: 10, height: 10 }, box)).toEqual({ x: 25, y: 0, w: 50, h: 50 });
    expect(contain({ width: 10, height: 10 }, box, false)).toEqual({ x: 45, y: 20, w: 10, h: 10 });
  });
  it('takes the shape of the pictures, within reason', () => {
    expect(frameSize([{ width: 960, height: 600 }], false, 1600)).toEqual({
      width: 1600,
      height: 1000,
    });
    expect(frameSize([{ width: 390, height: 844 }], false, 1600)).toEqual({
      width: 800,
      height: 1600,
    });
    expect(frameSize([{ width: 390, height: 844 }], true, 1600)).toEqual({
      width: 1600,
      height: 900,
    });
    expect(frameSize([], false, 800)).toEqual({ width: 800, height: 450 });
  });
  it('shows a step long enough to read it', () => {
    expect(readingSeconds('', 'normal')).toBe(2.5);
    expect(readingSeconds('', 'normal', true)).toBe(1.5);
    expect(readingSeconds('x'.repeat(60), 'normal')).toBeCloseTo(4);
    expect(readingSeconds('x'.repeat(60), 'quick')).toBeLessThan(3);
    expect(readingSeconds('x'.repeat(60), 'slow')).toBeGreaterThan(5);
    expect(readingSeconds('x'.repeat(1000), 'normal')).toBe(20);
  });
  it('writes a document whose table points at every object', async () => {
    const page = { jpeg: new Uint8Array([0xff, 0xd8, 0xff]), width: 1600, height: 1000 };
    const pdf = await writePdf([page, page], 'Tour (ü) \\', 'de').arrayBuffer();
    const text = Buffer.from(pdf).toString('latin1');
    const table = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(table, table + 4)).toBe('xref');
    const places = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(places).toHaveLength(9);
    places.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain('/Title <feff0054006f0075007200200028');
  });
});

describe('course packages', () => {
  it('names the demo safely, in both versions', () => {
    const old = manifest('1.2', 'x', 'A <b> & "c"');
    expect(old).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(old).toContain('adlcp:scormtype="sco"');
    expect(old).toContain('<schemaversion>1.2</schemaversion>');
    const later = manifest('2004', 'x', 'A');
    expect(later).toContain('adlcp:scormType="sco"');
    expect(later).toContain('<schemaversion>2004 4th Edition</schemaversion>');
    const zip = scormPackage('1.2', { id: 'x', title: 'A', html: '<p>' });
    expect(Buffer.from(zip.subarray(0, 2)).toString()).toBe('PK');
  });
});
