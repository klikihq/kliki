import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { StoredRecording, StoredStep } from './types';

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
}

let opened: Promise<IDBPDatabase<Schema>> | undefined;
const database = () =>
  (opened ??= openDB<Schema>('recorder', 1, {
    upgrade(db) {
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
  await (await database()).delete('steps', id);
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

export async function deleteRecording(id: string) {
  const tx = (await database()).transaction(['recordings', 'steps', 'frames'], 'readwrite');
  for (const key of await tx.objectStore('steps').index('recording').getAllKeys(id))
    await tx.objectStore('steps').delete(key);
  await tx.objectStore('recordings').delete(id);
  await tx.objectStore('frames').clear();
  await tx.done;
}
