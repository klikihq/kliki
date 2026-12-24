/** All a page can do outside itself: ask the main process by name, and be told things. */
import { contextBridge, ipcRenderer } from 'electron';

export type Bridge = {
  ask: (name: string, value?: unknown) => Promise<unknown>;
  on: (name: string, listener: (value: unknown) => void) => void;
};

const bridge: Bridge = {
  ask: async (name, value) => {
    const answer = (await ipcRenderer.invoke('ask', name, value)) as
      { ok: true; value: unknown } | { ok: false; error: string };
    if (!answer.ok) throw new Error(answer.error);
    return answer.value;
  },
  on: (name, listener) => {
    ipcRenderer.on('tell', (_event, told: string, value: unknown) => {
      if (told === name) listener(value);
    });
  },
};
contextBridge.exposeInMainWorld('app', bridge);
