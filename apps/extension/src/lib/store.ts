import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ReadyPage, StoredPage, StoredRecording, StoredStep } from './types';

/**
 * Recordings on this computer, so a crash or lost connection loses nothing.
 * Deleted once uploaded or cancelled.
 */

export type StoredFrame = {
  tabId: number;
  recordingId: string;
  image: Blob;
  at: number;
  generation: number;
  clean: boolean;
  title: string;
  width: number;
  height: number;
  scale: number;
};

interface Schema extends DBSchema {
  recordings: { key: string; value: StoredRecording };
  steps: { key: string; value: StoredStep; indexes: { recording: string } };
  /** The newest picture per tab. Here because Chrome may stop the background script at any time. */
  frames: { key: number; value: StoredFrame };
  /** Copied web pages by their step: first as they were copied, then ready to be sent. */
  pages: { key: string; value: StoredPage; indexes: { recording: string } };
  ready: { key: string; value: ReadyPage; indexes: { recording: string } };
  /** Pictures and fonts of those pages. Steps share them. */
  files: { key: [string, string]; value: { recordingId: string; hash: string; blob: Blob } };
}

let opened: Promise<IDBPDatabase<Schema>> | undefined;
const database = () =>
  (opened ??= openDB<Schema>('recorder', 2, {
    upgrade(db, from) {
      if (from < 2) {
        db.createObjectStore('pages', { keyPath: 'id' }).createIndex('recording', 'recordingId');
        db.createObjectStore('ready', { keyPath: 'id' }).createIndex('recording', 'recordingId');
        db.createObjectStore('files', { keyPath: ['recordingId', 'hash'] });
      }
      if (from >= 1) return;
      db.createObjectStore('recordings', { keyPath: 'id' });
      db.createObjectStore('steps', { keyPath: 'id' }).createIndex('recording', 'recordingId');
      db.createObjectStore('frames', { keyPath: 'tabId' });
    },
  }));

export async function saveRecording(recording: StoredRecording) {
  await (await database()).put('recordings', recording);
}
export async function getRecording(id: string) {
  return (await database()).get('recordings', id);
}
export async function listRecordings() {
  return (await database()).getAll('recordings');
}

export async function saveStep(step: StoredStep) {
  await (await database()).put('steps', step);
}
export async function getStep(id: string) {
  return (await database()).get('steps', id);
}
export async function deleteStep(id: string) {
  const db = await database();
  await Promise.all([db.delete('steps', id), db.delete('pages', id), db.delete('ready', id)]);
}
export async function stepsOf(recordingId: string): Promise<StoredStep[]> {
  const steps = await (await database()).getAllFromIndex('steps', 'recording', recordingId);
  return steps.sort((a, b) => a.index - b.index);
}
export async function countSteps(recordingId: string) {
  return (await database()).countFromIndex('steps', 'recording', recordingId);
}

export async function saveFrame(frame: StoredFrame) {
  await (await database()).put('frames', frame);
}
export async function getFrame(tabId: number) {
  return (await database()).get('frames', tabId);
}
export async function clearFrames() {
  await (await database()).clear('frames');
}

export async function savePage(page: StoredPage) {
  await (await database()).put('pages', page);
}
export async function pagesOf(recordingId: string) {
  return (await database()).getAllFromIndex('pages', 'recording', recordingId);
}
export async function saveReady(page: ReadyPage, files: Map<string, Uint8Array<ArrayBuffer>>) {
  const tx = (await database()).transaction(['pages', 'ready', 'files'], 'readwrite');
  for (const [hash, bytes] of files)
    void tx
      .objectStore('files')
      .put({ recordingId: page.recordingId, hash, blob: new Blob([bytes]) });
  void tx.objectStore('ready').put(page);
  void tx.objectStore('pages').delete(page.id);
  await tx.done;
}
export async function readyPage(id: string) {
  const db = await database();
  const page = await db.get('ready', id);
  if (!page) return null;
  const files = await Promise.all(page.hashes.map((h) => db.get('files', [page.recordingId, h])));
  return { body: page.body, files: files.flatMap((f) => (f ? [f] : [])) };
}

export async function deleteRecording(id: string) {
  const tx = (await database()).transaction(
    ['recordings', 'steps', 'frames', 'pages', 'ready', 'files'],
    'readwrite',
  );
  for (const store of ['pages', 'ready'] as const)
    for (const key of await tx.objectStore(store).index('recording').getAllKeys(id))
      await tx.objectStore(store).delete(key);
  await tx.objectStore('files').delete(IDBKeyRange.bound([id, ''], [id, '\uffff']));
  for (const key of await tx.objectStore('steps').index('recording').getAllKeys(id))
    await tx.objectStore('steps').delete(key);
  await tx.objectStore('recordings').delete(id);
  await tx.objectStore('frames').clear();
  await tx.done;
}
