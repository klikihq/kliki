import { safeStorage } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { privateApps } from '../shared/apps';
import { Settings } from '../shared/ipc';

const defaults: Settings = {
  shortcuts: {
    capture: 'Alt+Shift+S',
    pause: 'Alt+Shift+P',
    undo: 'Alt+Shift+Z',
    finish: 'Alt+Shift+F',
  },
  excluded: privateApps,
  keep: false,
  contacts: true,
  workspaceId: '',
  server: '',
};
const File = z.object({ settings: Settings.partial().catch({}), token: z.string().catch('') });

/** Settings in a file; the token in it can only be read with the key in the system's keychain. */
export class SettingsFile {
  value: Settings;
  private token = '';
  private sealed = '';

  constructor(private readonly path: string) {
    let found: z.infer<typeof File> = { settings: {}, token: '' };
    try {
      found = File.parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      // The first start.
    }
    this.value = { ...defaults, ...found.settings };
    this.sealed = found.token;
  }

  /** Linux without a keychain only scrambles it, which isn't worth the name. */
  private keychain() {
    return (
      safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
    );
  }

  getToken(): string {
    if (!this.token && this.sealed && this.keychain())
      try {
        this.token = safeStorage.decryptString(Buffer.from(this.sealed, 'base64'));
      } catch {
        this.sealed = '';
      }
    return this.token;
  }

  /** Without a keychain it is only remembered until the recorder is closed. */
  setToken(token: string) {
    this.token = token;
    this.sealed =
      token && this.keychain() ? safeStorage.encryptString(token).toString('base64') : '';
    this.save();
  }

  change(settings: Partial<Settings>) {
    this.value = { ...this.value, ...settings };
    this.save();
  }

  private save() {
    writeFileSync(
      `${this.path}.new`,
      JSON.stringify({ settings: this.value, token: this.sealed }, null, 2),
      { mode: 0o600 },
    );
    renameSync(`${this.path}.new`, this.path);
  }
}
