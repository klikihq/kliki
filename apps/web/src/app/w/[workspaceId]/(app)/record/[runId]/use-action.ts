'use client';

import { useState } from 'react';
import type { ActionState } from '@/lib/action-state';

/** Runs a server action from a button, one at a time, and keeps its message. */
export function useAction() {
  const [state, setState] = useState<ActionState>({});
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<ActionState>) {
    setBusy(true);
    setState({});
    try {
      // Nothing comes back when the action goes to another page.
      setState((await work()) ?? {});
    } catch {
      setState({ error: 'common.errorOffline' });
    } finally {
      setBusy(false);
    }
  }
  return { state, busy, run };
}
