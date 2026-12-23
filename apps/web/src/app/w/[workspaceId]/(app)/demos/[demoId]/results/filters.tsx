'use client';

import type { MessageKey } from '@kliki/i18n';
import { Button, Field, Input, Select } from '@kliki/ui';
import { useState, useSyncExternalStore } from 'react';
import { useT } from '@/components/i18n';

const periods = ['7', '30', '90', 'all', 'custom'] as const;

const never = () => () => {};

/** An ordinary GET form: the filters are in the address, so a view can be shared. */
export function Filters(props: {
  period: string;
  from: string;
  to: string;
  linkId: string | null;
  links: { id: string; name: string }[];
}) {
  const t = useT();
  const [period, setPeriod] = useState(props.period);
  // Only the browser knows the time zone that "a day" means here.
  const zone = useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => 'UTC',
  );
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <Field label={t('results.period')} className="w-44">
        {(p) => (
          <Select {...p} name="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((v) => (
              <option key={v} value={v}>
                {t(`results.periods.${v}` as MessageKey)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {period === 'custom' ? (
        <>
          <Field label={t('results.from')}>
            {(p) => <Input {...p} type="date" name="from" defaultValue={props.from} />}
          </Field>
          <Field label={t('results.to')}>
            {(p) => <Input {...p} type="date" name="to" defaultValue={props.to} />}
          </Field>
          <input type="hidden" name="tz" value={zone} />
        </>
      ) : null}
      {props.links.length ? (
        <Field label={t('results.link')} className="w-52">
          {(p) => (
            <Select {...p} name="link" defaultValue={props.linkId ?? ''}>
              <option value="">{t('results.anyLink')}</option>
              {props.links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      <Button type="submit" variant="secondary">
        {t('results.apply')}
      </Button>
    </form>
  );
}
