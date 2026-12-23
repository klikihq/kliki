import { DemoContent, emptyContent } from '@kliki/schema';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addSteps,
  captionText,
  createUndoManager,
  deleteSteps,
  docAssetIds,
  duplicateSteps,
  endButtonProblem,
  initDemoDoc,
  keyBetween,
  keysBetween,
  moveSteps,
  nudgeSteps,
  readDemo,
  readSteps,
  replaceContent,
  setEndButton,
  setHotspot,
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
