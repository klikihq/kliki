import { DemoContent, emptyContent, textFields, translationState } from '@kliki/schema';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { hashContent } from './server';
import {
  addChapter,
  addLanguage,
  addSteps,
  bringPageBack,
  captionText,
  createUndoManager,
  deleteSteps,
  docAssetIds,
  duplicateSteps,
  endButtonProblem,
  headingText,
  initDemoDoc,
  keyBetween,
  keysBetween,
  moveSteps,
  nudgeSteps,
  pasteSteps,
  putPageAside,
  readDemo,
  readSteps,
  readValidDemo,
  removeLanguage,
  replaceContent,
  restoreStep,
  setChoices,
  setEndButton,
  setHotspot,
  setNext,
  setStepImage,
  shiftIndex,
  setTranslation,
  setVoice,
  titleText,
  updateText,
} from './index';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

function counter() {
  let n = 0;
  return () => `s${++n}`;
}

function newDoc() {
  const doc = new Y.Doc();
  initDemoDoc(doc);
  return doc;
}

describe('order keys', () => {
  it('always lands strictly between its neighbours', () => {
    let keys = ['V'];
    for (let i = 0; i < 2000; i++) {
      const at = Math.floor(Math.random() * (keys.length + 1));
      const key = keyBetween(keys[at - 1] ?? null, keys[at] ?? null);
      keys.splice(at, 0, key);
      if (at > 0) expect(keys[at - 1]! < key).toBe(true);
      if (at < keys.length - 1) expect(key < keys[at + 1]!).toBe(true);
    }
    keys = keysBetween(null, null, 300);
    expect([...keys].sort()).toEqual(keys);
    expect(Math.max(...keys.map((k) => k.length))).toBeLessThan(5);
  });
});

describe('steps', () => {
  it('adds, moves, duplicates and deletes', () => {
    const doc = newDoc();
    const id = counter();
    const [s1, s2, s3] = addSteps(doc, [{ assetId: A }, { assetId: B }, { assetId: C }], 'end', id);
    expect(readSteps(doc).map((s) => s.id)).toEqual([s1, s2, s3]);

    moveSteps(doc, [s3!], null);
    expect(readSteps(doc).map((s) => s.id)).toEqual([s3, s1, s2]);
    nudgeSteps(doc, [s3!], 1);
    expect(readSteps(doc).map((s) => s.id)).toEqual([s1, s3, s2]);

    const [copy] = duplicateSteps(doc, [s1!], id);
    expect(readSteps(doc).map((s) => s.assetId)).toEqual([A, A, C, B]);
    deleteSteps(doc, [copy!, s2!]);
    expect(readSteps(doc).map((s) => s.id)).toEqual([s1, s3]);
    expect(docAssetIds(doc).sort()).toEqual([A, C].sort());
  });

  it('keeps hotspots inside the image', () => {
    const doc = newDoc();
    const [s1] = addSteps(doc, [{ assetId: A }]);
    setHotspot(doc, s1!, { x: 98, y: -5, w: 10, h: 10, style: null, side: 'auto' });
    expect(readDemo(doc).steps[0]!.hotspot).toMatchObject({ x: 90, y: 0, w: 10, h: 10 });
    expect(DemoContent.safeParse(readDemo(doc)).success).toBe(true);
  });

  it('leaves out an unfinished end button', () => {
    const doc = newDoc();
    setEndButton(doc, { text: 'Book a call' });
    expect(endButtonProblem(doc)).toBe('incomplete');
    expect(readDemo(doc).end.button).toBeNull();
    setEndButton(doc, { url: 'javascript:alert(1)' });
    expect(endButtonProblem(doc)).toBe('bad_link');
    setEndButton(doc, { url: 'https://example.com/book' });
    expect(readDemo(doc).end.button).toEqual({
      text: 'Book a call',
      url: 'https://example.com/book',
    });
  });
});

describe('text', () => {
  it('changes only what differs', () => {
    const doc = newDoc();
    const title = titleText(doc);
    updateText(title, 'Send a campaign');
    const events: number[] = [];
    title.observe((e) => events.push(e.delta.length));
    updateText(title, 'Send a WhatsApp campaign');
    expect(title.toString()).toBe('Send a WhatsApp campaign');
    expect(events).toEqual([2]); // retain + insert, nothing deleted
  });
});

describe('undo', () => {
  it('undoes one action at a time, and only local changes', () => {
    const doc = newDoc();
    const undo = createUndoManager(doc);
    const [s1] = addSteps(doc, [{ assetId: A }]);
    undo.stopCapturing();
    deleteSteps(doc, [s1!]);
    expect(readSteps(doc)).toHaveLength(0);
    undo.undo();
    expect(readSteps(doc).map((s) => s.id)).toEqual([s1]);

    // A change from someone else is not undone by our undo.
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
    updateText(captionText(remote, s1!)!, 'Their caption');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote, Y.encodeStateVector(doc)), 'remote');
    undo.stopCapturing();
    undo.undo();
    expect(readDemo(doc).steps).toHaveLength(0);
    undo.redo();
    expect(readDemo(doc).steps[0]!.caption).toBe('Their caption');
  });
});

describe('merging two copies', () => {
  it('keeps every step when one person moves and another edits', () => {
    const one = newDoc();
    const [s1, s2, s3] = addSteps(one, [{ assetId: A }, { assetId: B }, { assetId: C }]);
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));

    moveSteps(one, [s1!], 'end');
    updateText(captionText(two, s1!)!, 'Edited while moved');
    deleteSteps(two, [s2!]);

    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(readDemo(one)).toEqual(readDemo(two));
    expect(readSteps(one).map((s) => s.id)).toEqual([s3, s1]);
    expect(readDemo(one).steps[1]!.caption).toBe('Edited while moved');
  });
});

describe('restoring a version', () => {
  it('replaces the draft and can be undone', () => {
    const doc = newDoc();
    const [s1] = addSteps(doc, [{ assetId: A, caption: 'old' }]);
    const version = readDemo(doc);
    updateText(captionText(doc, s1!)!, 'new');
    addSteps(doc, [{ assetId: B }]);
    const undo = createUndoManager(doc);
    replaceContent(doc, version);
    expect(readDemo(doc)).toEqual(version);
    undo.undo();
    expect(readDemo(doc).steps).toHaveLength(2);
  });

  it('builds a document from published content', () => {
    const content = { ...emptyContent('Tour'), steps: readDemo(newDoc()).steps };
    const doc = new Y.Doc();
    initDemoDoc(doc, content);
    expect(readDemo(doc)).toEqual(content);
  });
});

describe('a saved page and its picture', () => {
  const spot = { x: 10, y: 10, w: 10, h: 5, style: null, side: 'auto' as const, k: 7 };
  const make = () => {
    const doc = newDoc();
    const [first, second] = addSteps(doc, [{ assetId: A }, { assetId: B }]);
    const page = {
      assetId: C,
      guide: false,
      edits: [{ type: 'image' as const, k: 3, assetId: B }],
      links: [{ k: 4, target: { to: 'step' as const, step: second! } }],
    };
    deleteSteps(doc, [first!]);
    const [id] = addSteps(doc, [{ assetId: A, page, hotspot: spot }], null);
    return { doc, id: id!, page, step: () => readSteps(doc).find((s) => s.id === id)! };
  };

  it('goes to the picture and back, with changes, links and hotspot', () => {
    const { doc, id, page, step } = make();
    const before = step();
    expect(before).not.toHaveProperty('pageAside');
    putPageAside(doc, id);
    expect(step()).toMatchObject({ page: null, pageAside: { ...page, spot } });
    expect(step().hotspot?.k).toBeUndefined();
    // Nothing may delete the page or its pictures meanwhile.
    expect(docAssetIds(doc)).toEqual(expect.arrayContaining([A, B, C]));
    expect(readValidDemo(doc)?.steps[0]?.pageAside).toBeDefined();
    bringPageBack(doc, id);
    expect(step()).toEqual(before);
  });

  it('keeps a hotspot that was moved on the picture', () => {
    const { doc, id, step } = make();
    putPageAside(doc, id);
    setHotspot(doc, id, { ...spot, k: null, x: 50 });
    bringPageBack(doc, id);
    expect(step().hotspot).toMatchObject({ x: 50 });
    expect(step().hotspot?.k ?? null).toBeNull();
  });

  it('is in copies, survives a restored version, and does not count as a change', () => {
    const { doc, id, page, step } = make();
    putPageAside(doc, id);
    const [copy] = duplicateSteps(doc, [id]);
    expect(readSteps(doc).find((s) => s.id === copy)?.pageAside).toMatchObject(page);
    const now = readDemo(doc);
    const published = {
      ...now,
      steps: now.steps.map(({ pageAside: _, ...rest }) => rest),
    };
    expect(hashContent(now)).toBe(hashContent(published));
    replaceContent(doc, published);
    expect(step().pageAside).toMatchObject(page);
  });
});

describe('branches', () => {
  const to = (step: string) => ({ to: 'step' as const, step });

  it('copies lead to each other, and to steps that exist here', () => {
    const doc = new Y.Doc();
    initDemoDoc(doc);
    const [a, b, c] = addSteps(doc, [{ assetId: A }, { assetId: B }, { assetId: C }]) as string[];
    setNext(doc, a!, to(b!));
    setChoices(doc, b!, [{ id: 'x', text: 'Back', target: to(c!) }]);
    const [a2, b2] = duplicateSteps(doc, [a!, b!]) as string[];
    const copies = readSteps(doc);
    expect(copies.find((s) => s.id === a2)!.next).toEqual(to(b2!));
    expect(copies.find((s) => s.id === b2)!.choices[0]!.target).toEqual(to(c!));

    const other = new Y.Doc();
    initDemoDoc(other);
    pasteSteps(other, readDemo(doc).steps.slice(1, 2), 'end');
    expect(readSteps(other)[0]!.choices[0]!.target).toBeNull();
  });

  it('restoring an earlier version keeps ways to a step whose picture changed', () => {
    const doc = new Y.Doc();
    initDemoDoc(doc);
    const [a, b] = addSteps(doc, [{ assetId: A }, { assetId: B }]) as string[];
    setNext(doc, a!, to(b!));
    const before = readDemo(doc);
    setStepImage(doc, b!, C);
    replaceContent(doc, before);
    const steps = readSteps(doc);
    expect(steps.map((s) => s.assetId)).toEqual([A, B]);
    expect(steps[0]!.next).toEqual(to(steps[1]!.id));
  });

  it('adds a chapter without a picture', () => {
    const doc = new Y.Doc();
    initDemoDoc(doc);
    const id = addChapter(doc, 'end');
    updateText(headingText(doc, id)!, 'Setup');
    expect(readValidDemo(doc)!.steps[0]).toMatchObject({
      kind: 'chapter',
      heading: 'Setup',
      assetId: null,
    });
  });
});

describe('translations and voice', () => {
  const setup = () => {
    const doc = newDoc();
    const [a, b] = addSteps(doc, [
      { assetId: A, caption: 'Open settings' },
      { assetId: B, caption: 'Save' },
    ]) as [string, string];
    addLanguage(doc, 'de');
    const field = textFields(readDemo(doc)).find((f) => f.key === `s.${a}.caption`)!;
    setTranslation(doc, 'de', field, 'Einstellungen öffnen');
    return { doc, a, b, field };
  };
  const state = (doc: Y.Doc, key: string) => {
    const demo = readDemo(doc);
    return translationState(
      textFields(demo).find((f) => f.key === key)!,
      demo.translations[0]!.texts[key],
    );
  };

  it('marks a translation outdated when the original changes, and current again when it is put back', () => {
    const { doc, a, b, field } = setup();
    expect(state(doc, field.key)).toBe('done');
    expect(state(doc, `s.${b}.caption`)).toBe('missing');
    updateText(captionText(doc, a)!, 'Open your settings');
    expect(state(doc, field.key)).toBe('outdated');
    updateText(captionText(doc, a)!, 'Open settings');
    expect(state(doc, field.key)).toBe('done');
  });

  it('drops translations of deleted steps and brings them back with undo', () => {
    const { doc, a, field } = setup();
    const undo = createUndoManager(doc);
    deleteSteps(doc, [a]);
    expect(readDemo(doc).translations).toEqual([{ lang: 'de', texts: {} }]);
    undo.undo();
    expect(readDemo(doc).translations[0]!.texts[field.key]!.text).toBe('Einstellungen öffnen');
  });

  it('copies translations and recordings with a step, and restores both', () => {
    const { doc, a } = setup();
    setVoice(doc, a, { assetId: C, seconds: 3, text: 'Hello' });
    expect(docAssetIds(doc)).toContain(C);
    const before = readDemo(doc);
    const [copy] = duplicateSteps(doc, [a]) as [string];
    expect(readDemo(doc).translations[0]!.texts[`s.${copy}.caption`]!.text).toBe(
      'Einstellungen öffnen',
    );
    expect(readSteps(doc).find((s) => s.id === copy)!.voice?.assetId).toBe(C);
    removeLanguage(doc, 'de');
    setVoice(doc, a, null);
    expect(readDemo(doc).translations).toEqual([]);
    replaceContent(doc, before);
    expect(readDemo(doc)).toEqual(before);
  });
});

describe('several people at once', () => {
  /** Everything each of them did, sent to the others. */
  const exchange = (...docs: Y.Doc[]) => {
    for (const from of docs)
      for (const to of docs) if (from !== to) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
  };
  const copy = (doc: Y.Doc) => {
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    return other;
  };

  it('keeps the demo valid when two people together write more than fits', () => {
    const a = newDoc();
    const [id] = addSteps(a, [{ assetId: A, caption: '' }]) as [string];
    const b = copy(a);
    updateText(captionText(a, id)!, 'a'.repeat(1500));
    updateText(captionText(b, id)!, 'b'.repeat(1500));
    exchange(a, b);
    expect(readDemo(a)).toEqual(readDemo(b));
    expect(DemoContent.safeParse(readDemo(a)).success).toBe(true);
  });

  it('brings back a step someone else deleted, once and in its place', () => {
    const a = newDoc();
    const [, second] = addSteps(a, [
      { assetId: A, caption: 'one' },
      { assetId: B, caption: 'two' },
      { assetId: C, caption: 'three' },
    ]) as [string, string, string];
    const before = readDemo(a);
    const lost = readSteps(a).find((s) => s.id === second)!;
    const b = copy(a);
    deleteSteps(a, [second]);
    exchange(a, b);
    // Both who were on it bring it back at the same moment.
    restoreStep(a, lost);
    restoreStep(b, lost);
    exchange(a, b);
    expect(readDemo(a)).toEqual(before);
    expect(readDemo(b)).toEqual(before);
  });

  it.each([
    ['before the cursor', [{ insert: 'xy' }], 3, 5],
    ['at the cursor', [{ retain: 3 }, { insert: 'xy' }], 3, 3],
    ['after the cursor', [{ retain: 4 }, { insert: 'xy' }], 3, 3],
    ['deleted before it', [{ delete: 2 }], 3, 1],
    ['deleted around it', [{ retain: 1 }, { delete: 9 }], 3, 1],
    ['both', [{ delete: 1 }, { insert: 'abc' }], 3, 5],
  ])('moves the cursor with text changed %s', (_, delta, index, expected) => {
    expect(shiftIndex(delta, index)).toBe(expected);
  });
});
