/**
 * Recordings on this computer. Each step is written the moment it is made, so a
 * crash loses nothing.
 *
 *   recordings/<id>/recording.json    everything but the pictures
 *   recordings/<id>/<step>.png
 *   recordings/<id>/video.webm        only when recording video
 */
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { StoredRecording, type RecordingInfo, type StoredStep } from '../shared/ipc';

const uuid = (id: string) => z.uuid().parse(id);

export class Store {
  /** One write after another, so two never mix. */
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly root: string) {}

  folder = (id: string) => join(this.root, uuid(id));
  picture = (id: string, step: string) => join(this.folder(id), `${uuid(step)}.png`);
  video = (id: string) => join(this.folder(id), 'video.webm');

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Written next to it first, so a crash never leaves half a file. */
  private async replace(file: string, data: string | Uint8Array) {
    await writeFile(`${file}.new`, data, { mode: 0o600 });
    await rename(`${file}.new`, file);
  }

  create(recording: StoredRecording) {
    return this.inTurn(async () => {
      await mkdir(this.folder(recording.id), { recursive: true, mode: 0o700 });
      await this.write(recording);
    });
  }

  private write(recording: StoredRecording) {
    return this.replace(
      join(this.folder(recording.id), 'recording.json'),
      JSON.stringify(recording),
    );
  }

  async read(id: string): Promise<StoredRecording> {
    return StoredRecording.parse(
      JSON.parse(await readFile(join(this.folder(id), 'recording.json'), 'utf8')),
    );
  }

  change(id: string, how: (recording: StoredRecording) => void): Promise<StoredRecording> {
    return this.inTurn(async () => {
      const recording = await this.read(id);
      how(recording);
      await this.write(recording);
      return recording;
    });
  }

  /** The picture first: a step without one would be worse than a picture without a step. */
  async addStep(id: string, step: StoredStep, png: Uint8Array) {
    await this.inTurn(() => this.replace(this.picture(id, step.details.id), png));
    return this.change(id, (r) => {
      r.steps.push(step);
      r.steps.sort((a, b) => a.time - b.time);
    });
  }

  async removeStep(id: string, step: string) {
    const recording = await this.change(id, (r) => {
      r.steps = r.steps.filter((s) => s.details.id !== step);
    });
    await rm(this.picture(id, step), { force: true });
    return recording;
  }

  async setPicture(id: string, step: string, png: Uint8Array) {
    await this.inTurn(() => this.replace(this.picture(id, step), png));
    return this.change(id, (r) => {
      for (const s of r.steps) if (s.details.id === step) s.picture += 1;
    });
  }

  remove(id: string) {
    return this.inTurn(() => rm(this.folder(id), { recursive: true, force: true }));
  }

  async list(): Promise<RecordingInfo[]> {
    const names = await readdir(this.root).catch(() => [] as string[]);
    const found: RecordingInfo[] = [];
    for (const name of names) {
      try {
        const r = await this.read(name);
        const video = r.video && (await stat(this.video(name)).catch(() => null)) !== null;
        found.push({ id: r.id, createdAt: r.createdAt, steps: r.steps.length, video, url: r.url });
      } catch {
        // Not a recording, or one that was never started. Left alone.
      }
    }
    return found.sort((a, b) => b.createdAt - a.createdAt);
  }
}
