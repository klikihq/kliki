'use client';

import { shiftIndex, updateText, type Y } from '@kliki/doc';
import { useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react';

type Common = { text: () => Y.Text | null; value: string; maxLength: number };

/**
 * Keeps the cursor of whoever types here in place when someone else changes
 * the same text. Without this it would jump to the end.
 */
function useShared<E extends HTMLInputElement | HTMLTextAreaElement>({
  text,
  value,
  maxLength,
}: Common) {
  const ref = useRef<E>(null);
  const caret = useRef<[number, number] | null>(null);
  const get = useRef(text);
  useEffect(() => {
    get.current = text;
  });
  useEffect(() => {
    const shared = get.current();
    if (!shared) return;
    const onChange = (event: Y.YTextEvent, transaction: Y.Transaction) => {
      const el = ref.current;
      if (transaction.local || !el || document.activeElement !== el) return;
      const [start, end] = caret.current ?? [el.selectionStart ?? 0, el.selectionEnd ?? 0];
      caret.current = [shiftIndex(event.delta, start), shiftIndex(event.delta, end)];
    };
    shared.observe(onChange);
    return () => shared.unobserve(onChange);
  }, []);
  useLayoutEffect(() => {
    if (caret.current) ref.current?.setSelectionRange(...caret.current);
    caret.current = null;
  }, [value]);
  return {
    ref,
    value,
    maxLength,
    onChange: (event: { target: { value: string } }) => {
      const shared = text();
      if (shared) updateText(shared, event.target.value, maxLength);
    },
  };
}

/** Give these a `key` that changes with the text they belong to. */
export function SharedInput({
  text,
  value,
  maxLength,
  as: As,
  ...props
}: Common & { as: React.ComponentType<ComponentProps<'input'>> } & Omit<
    ComponentProps<'input'>,
    keyof Common
  >) {
  return <As {...props} {...useShared<HTMLInputElement>({ text, value, maxLength })} />;
}

export function SharedTextarea({
  text,
  value,
  maxLength,
  as: As,
  ...props
}: Common & { as: React.ComponentType<ComponentProps<'textarea'>> } & Omit<
    ComponentProps<'textarea'>,
    keyof Common
  >) {
  return <As {...props} {...useShared<HTMLTextAreaElement>({ text, value, maxLength })} />;
}
