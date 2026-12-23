import type { ToBackground } from './types';

type Child = Node | string | null | false | undefined;

/** Builds elements without ever parsing HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { role?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { role, ...rest } = props;
  Object.assign(node, rest);
  if (role) node.setAttribute('role', role);
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

/** Asks the background script to do something; throws its error code if it can't. */
export async function ask<T = void>(message: ToBackground): Promise<T> {
  const reply = await chrome.runtime.sendMessage<
    ToBackground,
    { ok: boolean; value?: T; error?: string }
  >(message);
  if (!reply?.ok) throw new Error(reply?.error || 'failed');
  return reply.value as T;
}
