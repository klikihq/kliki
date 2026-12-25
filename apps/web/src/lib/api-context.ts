import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

/** The API key a request came with, so the audit log can name it whatever is done. */
export const keyInUse = new AsyncLocalStorage<{ id: string; name: string }>();
