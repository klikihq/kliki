'use client';

import { feels, grounds, paces, shapes, type Look } from '@kliki/studio/board';
import { Field, Select } from '@kliki/ui';
import { useT } from '@/components/i18n';

export function LookTab({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('video.look.feel')} hint={t(`video.look.feelHint.${look.feel}`)}>
        {(p) => (
          <Select
            {...p}
            value={look.feel}
            onChange={(e) => onChange({ ...look, feel: feels[e.target.selectedIndex]! })}
          >
            {feels.map((s) => (
              <option key={s} value={s}>
                {t(`video.look.feels.${s}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('video.look.shape')}>
        {(p) => (
          <Select
            {...p}
            value={look.shape}
            onChange={(e) => onChange({ ...look, shape: shapes[e.target.selectedIndex]! })}
          >
            {shapes.map((s) => (
              <option key={s} value={s}>
                {t(`video.look.shapes.${s}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('video.look.ground')} hint={t('video.look.groundHint')}>
        {(p) => (
          <Select
            {...p}
            value={look.ground}
            onChange={(e) => onChange({ ...look, ground: grounds[e.target.selectedIndex]! })}
          >
            {grounds.map((s) => (
              <option key={s} value={s}>
                {t(`video.look.grounds.${s}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('video.look.pace')}>
        {(p) => (
          <Select
            {...p}
            value={look.pace}
            onChange={(e) => onChange({ ...look, pace: paces[e.target.selectedIndex]! })}
          >
            {paces.map((s) => (
              <option key={s} value={s}>
                {t(`video.look.paces.${s}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="size-4"
          checked={look.wall}
          onChange={(e) => onChange({ ...look, wall: e.target.checked })}
        />
        {t('video.look.wall')}
      </label>
      <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="size-4"
          checked={look.subtitles}
          onChange={(e) => onChange({ ...look, subtitles: e.target.checked })}
        />
        {t('video.look.subtitles')}
      </label>
    </div>
  );
}
