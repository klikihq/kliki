import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AiProvider } from '@kliki/ai';
import { recordedHotspot } from '@kliki/capture';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { planOf, record, start, type World } from './harness';

/** Steps that press nothing light up the part they are about. */

let world: World;
let site: Server;
let at = '';

const names = ['Ada', 'Ben', 'Cleo', 'Dev'];
const html = `<!doctype html><title>Leads</title>
<style>body,h1{margin:0;font:16px sans-serif}
main{width:1280px;height:1700px;position:relative}
table{border-collapse:collapse;position:absolute;left:100px;top:200px}
td,th{width:200px;height:40px;padding:0;text-align:left}
#total{position:absolute;left:900px;top:100px;width:200px;height:60px;background:#f00;color:#f00}
#below{position:absolute;left:100px;top:1500px;width:300px;height:80px}</style>
<main aria-label="Everything"><h1>All leads</h1>
<div id="total" role="group" aria-label="Total">Total</div>
<table><tr><th>Name</th><th>Stage</th></tr>
${names.map((n, i) => `<tr><td>${n}</td><td>${i % 2 ? 'Warm' : 'Hot'} ${i}</td></tr>`).join('')}
</table>
<div id="below" role="group" aria-label="Forecast">Forecast</div>
<button onclick="this.textContent='Opened'" style="position:absolute;left:100px;top:100px">Filters</button></main>`;

test.beforeAll(async () => {
  world = await start();
  site = createServer((_, response) =>
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(html),
  );
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  await world.close();
  site.close();
});

/** Points at elements by name, one answer after the other, whatever the stand-in would say. */
type Part = { ref?: string; last?: string; caption: string };
function pointing(...answers: Part[]) {
  const asked: string[] = [];
  const ai: AiProvider = {
    ...world.ai,
    ask: async (question) => {
      if (question.name !== 'point_out') return world.ai.ask(question);
      const text = question.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
      asked.push(text);
      const next = answers.shift() ?? { caption: '' };
      const refOf = (name?: string) =>
        name ? (new RegExp(` "${name}"[^\\n]*\\[ref=(\\w+)\\]`).exec(text)?.[1] ?? name) : null;
      const value = {
        ref: refOf(next.ref),
        last: refOf(next.last),
        x: null,
        y: null,
        caption: next.caption,
      };
      return {
        value: question.schema.parse(value),
        usage: { input: 0, output: 0 },
      };
    },
  };
  return { asked, world: { ...world, ai } };
}

test('a part is lit up in the right place, with words for viewers', async () => {
  const { world, asked } = pointing({ ref: 'Total', caption: 'All your leads, counted.' });
  const result = await record(world, { start: at, steps: planOf([['show', 'Point out Total']]) });
  expect(result.end).toBe('finished');
  expect(result.shots).toHaveLength(1);
  expect(asked[0]).toContain('The step to show now: Point out Total');
  const { step, image } = result.shots[0]!;
  expect(step).toMatchObject({
    action: 'manual',
    click: null,
    caption: 'All your leads, counted.',
  });
  expect(recordedHotspot(step)).toMatchObject({ style: 'spotlight' });
  // The box holds the red part of the picture, and nothing but it.
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const red = (x: number, y: number) => {
    const i =
      (Math.round((y / 100) * info.height) * info.width + Math.round((x / 100) * info.width)) * 3;
    return data[i]! > 240 && data[i + 1]! < 20;
  };
  const { x, y, w, h } = step.box!;
  for (const [px, py] of [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ] as const) {
    const [dx, dy] = [px === x ? 1 : -1, py === y ? 1 : -1];
    expect(red(px + dx * 0.5, py + dy * 0.5)).toBe(true);
    expect(red(px - dx * 0.5, py - dy * 0.5)).toBe(false);
  }
  // On the saved page it belongs to the element, so it follows when texts change.
  expect(JSON.parse([...result.pages.values()][0]!.json).clicked).not.toBeNull();
});

test('a column goes from its first to its last cell', async () => {
  const { world } = pointing({ ref: 'Stage', last: 'Warm 3', caption: 'Hot or warm.' });
  const result = await record(world, { start: at, steps: planOf([['show', 'The Stage column']]) });
  const { box } = result.shots[0]!.step;
  expect(box!.x).toBeCloseTo((300 / 1280) * 100, 0);
  expect(box!.y).toBeCloseTo((200 / 800) * 100, 0);
  expect(box!.w).toBeCloseTo((200 / 1280) * 100, 0);
  expect(box!.h).toBeCloseTo((200 / 800) * 100, 0);
});

test('a part further down is scrolled to first', async () => {
  const { world } = pointing({ ref: 'Forecast', caption: 'What comes next.' });
  const result = await record(world, { start: at, steps: planOf([['show', 'The Forecast']]) });
  const { box } = result.shots[0]!.step;
  expect(box!.h).toBeCloseTo(10, 0);
  expect(box!.y + box!.h).toBeLessThanOrEqual(100);
});

test('one screen is shown again only to point at something else', async () => {
  const { world, asked } = pointing(
    { ref: 'Total', caption: 'The total.' },
    // The same again, twice: nothing new.
    { ref: 'Total', caption: 'The total again.' },
    { ref: 'Total', caption: 'And again.' },
    { ref: 'Stage', caption: 'The stage.' },
    // Nothing fits.
    { caption: 'Just the page.' },
  );
  const result = await record(world, {
    start: at,
    steps: planOf([
      ['show', 'Show the leads'],
      ['show', 'Show the leads once more'],
      ['show', 'Show the stage'],
      ['show', 'Show the page'],
    ]),
  });
  expect(result.end).toBe('finished');
  expect(result.shots.map((s) => [s.planKey, s.step.caption, !!s.step.box])).toEqual([
    ['s1.0', 'The total.', true],
    ['s3.0', 'The stage.', true],
  ]);
  expect(result.log.filter((l) => l.code === 'same_screen')).toHaveLength(2);
  expect(asked[1]).toContain('Already pointed out on this screen:\n- The total.');
  expect(asked[2]).toContain('That was pointed out already.');
});

test('nearly the whole screen is no highlight, and a wrong answer costs only the light', async () => {
  const { world, asked } = pointing(
    { ref: 'Everything', caption: 'Everything.' },
    { ref: 'e99999', caption: 'Made up.' },
  );
  const result = await record(world, { start: at, steps: planOf([['show', 'Show the leads']]) });
  expect(result.end).toBe('finished');
  expect(asked[1]).toContain('nearly the whole screen');
  expect(result.asks).toEqual([]);
  expect(result.shots.map((s) => [s.step.caption, s.step.box])).toEqual([['Show the leads', null]]);
});

test('the last picture after a click is pointed at too', async () => {
  const { world } = pointing({ ref: 'Opened', caption: 'It is open.' });
  const result = await record(world, { start: at, steps: planOf([['click', 'Press Filters']]) });
  expect(result.shots.map((s) => [s.planKey, s.step.action, !!s.step.box])).toEqual([
    ['s1.0', 'click', true],
    ['end.0', 'manual', true],
  ]);
  expect(result.shots[1]!.step.caption).toBe('It is open.');
});
