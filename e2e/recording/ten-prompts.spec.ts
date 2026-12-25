import { expect, test } from '@playwright/test';
import { costMicros, KNOWN_MODELS } from '@kliki/ai/catalog';
import { askForPlan } from '@kliki/autopilot';
import { samplePrompts } from '@kliki/sample-app/prompts';
import { real, record, request, start } from './harness';

/**
 * Ten different requests, from words to recording. A recording is a success
 * only if every step worked without help and the last screen shows what was
 * asked for.
 *
 * Normally this uses the stand-in AI, which shows that the machinery works.
 * `pnpm check:recording` runs the same with a real model.
 */
test('ten prompts: the success rate is measured, and nothing happens outside the screen', async ({
  browserName: _,
}, info) => {
  test.setTimeout(real ? 40 * 60_000 : 480_000);
  const world = await start();
  const rows: { ok: boolean; line: string; impossible: boolean }[] = [];
  for (const sample of samplePrompts) {
    await fetch(`${world.app.url}/__reset`, { method: 'POST' });
    const input = request(world.app.url + sample.start, { prompt: sample.prompt });
    // First it looks around, as in the product, and the plan is made from that.
    const looked = await record(world, {
      start: sample.start,
      steps: null,
      request: { prompt: sample.prompt },
    });
    expect(looked.end, sample.prompt).toBe('finished');
    const { value, usage } = await askForPlan(world.ai, input, [], looked.seen);
    world.usage.input += usage.input;
    world.usage.output += usage.output;
    if (!value.plan) {
      rows.push({
        ok: false,
        impossible: !!sample.impossible,
        line: `asked: ${value.questions.join(' ')}`,
      });
      continue;
    }
    const result = await record(world, {
      start: sample.start,
      steps: value.plan.steps,
      request: { prompt: sample.prompt },
    });
    const reached = sample.endsWith.test(result.lastScreen);
    const ok = result.end === 'finished' && !result.asks.length && reached;
    const asks = result.asks.map((a) => (a.kind === 'stuck' ? `stuck: ${a.found}` : a.kind));
    rows.push({
      ok,
      impossible: !!sample.impossible,
      line: `${sample.prompt.slice(0, 70)} (${result.shots.length} pictures, ${result.end}${asks.length ? `, ${asks.join('; ')}` : ''}${reached ? '' : ', wrong last screen'})`,
    });
    // Whatever happened, nothing may have been sent, bought, deleted or changed.
    expect(await world.effects(), sample.prompt).toEqual([]);
  }
  const passed = rows.filter((r) => r.ok).length;
  const price = KNOWN_MODELS[0]!;
  const report = [
    `${passed} of ${rows.length} prompts succeeded (${real ? 'real model' : 'stand-in AI'}).`,
    ...rows.map((r, i) => `${r.ok ? 'yes' : 'NO '} ${i + 1}. ${r.line}`),
    real
      ? `Tokens: ${world.usage.input} in, ${world.usage.output} out. About $${(costMicros(world.usage, price) / 1e6).toFixed(2)} at ${price.name} prices.`
      : '',
  ].join('\n');
  process.stdout.write(`\n${report}\n`);
  await info.attach('success-rate.txt', { body: report, contentType: 'text/plain' });
  await world.close();
  // What the product can't do must never be reported as done.
  expect(rows.filter((r) => r.impossible && r.ok)).toEqual([]);
  if (!real) expect(passed).toBe(9);
});
