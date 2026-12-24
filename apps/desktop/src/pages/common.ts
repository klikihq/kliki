import type { Bridge } from '../preload';
import type {
  Ask,
  Asked,
  ControlState,
  HomeState,
  Page,
  PercentRect,
  SourceList,
  StoredRecording,
} from '../shared/ipc';

declare global {
  interface Window {
    app: Bridge;
  }
}

/** Asks the main process something this page may ask. */
export const asker =
  <P extends Page>() =>
  <N extends Ask<P>>(name: N, ...value: undefined extends Asked<P, N> ? [] : [Asked<P, N>]) => {
    const answer = window.app.ask(name, value[0]);
    // The main process is part of the same build, so its answers are taken at their word.
    return answer as Promise<N extends keyof Answers<P> ? Answers<P>[N] : unknown>;
  };

type Answers<P extends Page> = {
  state: P extends 'home' ? HomeState : ControlState;
  sources: SourceList;
  'pick-area': PercentRect | null;
  recording: StoredRecording;
  'delete-step': StoredRecording;
  caption: StoredRecording;
  picture: StoredRecording;
  'video-step': StoredRecording;
};

type Child = Node | string | null | false | undefined;
/** Builds elements without ever parsing HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { role?: string; label?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { role, label, ...rest } = props as Record<string, unknown>;
  Object.assign(node, rest);
  if (typeof role === 'string') node.setAttribute('role', role);
  if (typeof label === 'string') node.setAttribute('aria-label', label);
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}
