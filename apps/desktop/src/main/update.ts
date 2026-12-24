import { app } from 'electron';
import { autoUpdater } from 'electron-updater';

/** Set while building an installer that is signed. The system refuses to update others anyway. */
declare const SIGNED: boolean;

/** Looks for a new version once a day. It is installed when the recorder is closed. */
export function watchForUpdates(found: (version: string) => void) {
  if (!SIGNED || !app.isPackaged) return;
  autoUpdater.on('update-downloaded', ({ version }) => found(version));
  autoUpdater.on('error', (error) => console.error('Update:', error.message));
  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 24 * 60 * 60_000).unref();
}
