import { describe, expect, it } from 'vitest';
import { Changes } from './live';

describe('waiting for news', () => {
  it('answers at once when something is newer', async () => {
    const changes = new Changes();
    changes.bump();
    await changes.after(0, 60_000);
    expect(changes.version).toBe(1);
  });

  it('wakes everyone at the next change', async () => {
    const changes = new Changes();
    const both = Promise.all([changes.after(0, 60_000), changes.after(0, 60_000)]);
    changes.bump();
    await both;
  });

  it('gives up after a while, or when the person leaves', async () => {
    const changes = new Changes();
    await changes.after(0, 10);
    const leave = new AbortController();
    const waiting = changes.after(0, 60_000, leave.signal);
    leave.abort();
    await waiting;
    expect(changes.version).toBe(0);
  });
});
