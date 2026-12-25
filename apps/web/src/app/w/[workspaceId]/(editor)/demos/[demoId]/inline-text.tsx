'use client';

import { Button } from '@kliki/ui';
import { useEffect, useRef } from 'react';
import { useT } from '@/components/i18n';
import type { Spot } from './web-page';

/**
 * A field right by a text on the canvas. The text itself changes as someone types, so the
 * field stands below it, or above it near the bottom edge.
 */
export function InlineText(props: {
  place: Spot;
  value: string;
  maxLength: number;
  busy?: boolean;
  onChange: (text: string) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { place, onDone, onCancel } = props;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const bottom = place.y + place.h;
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return (
    <form
      className="absolute z-10 flex w-80 max-w-full items-center gap-1 rounded-lg border border-line bg-paper p-1 shadow-lg"
      style={{
        left: `clamp(0px, ${place.x}%, max(0px, 100% - 20rem))`,
        ...(bottom > 70
          ? { bottom: `calc(${100 - Math.min(place.y, 100)}% + 8px)` }
          : { top: `calc(${bottom}% + 8px)` }),
      }}
      onPointerDown={stop}
      onPointerUp={stop}
      onPointerMove={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        onDone();
      }}
    >
      <input
        ref={field}
        aria-label={t('pictureText.newText')}
        value={props.value}
        maxLength={props.maxLength}
        disabled={props.busy}
        onChange={(event) => props.onChange(event.target.value)}
        className="h-9 min-w-0 flex-1 rounded-md bg-transparent px-2 text-base select-text sm:text-sm pointer-coarse:h-11"
      />
      <Button type="submit" size="sm" disabled={props.busy}>
        {t(props.busy ? 'common.working' : 'common.save')}
      </Button>
      <Button variant="ghost" size="sm" disabled={props.busy} onClick={onCancel}>
        {t('common.cancel')}
      </Button>
    </form>
  );
}
