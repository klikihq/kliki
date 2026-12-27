'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Still } from '@kliki/studio';
import { Alert, Button, Field, Input, Textarea } from '@kliki/ui';
import { useMemo, useState } from 'react';
import { useT } from '@/components/i18n';
import { FilmError } from '../film';
import { stillOf } from './material';
import { logoFor, MOST_PEOPLE, readPeople, type Person } from './people';

export type OnePerson = Person & { logo: Still | null };
type Props = {
  person: OnePerson;
  onPerson: (person: OnePerson) => void;
  /** Whether a scene already uses a name. */
  named: boolean;
  onAddNote: () => void;
  onMany: (people: { person: Person; logo: File | null }[]) => void;
};

const PICTURES = 'image/png,image/jpeg,image/webp,image/svg+xml';

export function PeopleTab({ person, onPerson, named, onAddNote, onMany }: Props) {
  const t = useT();
  const [error, setError] = useState<MessageKey | null>(null);
  const [list, setList] = useState('');
  const [logos, setLogos] = useState<File[]>([]);
  const people = useMemo(
    () => readPeople(list).map((p) => ({ person: p, logo: logoFor(p, logos) })),
    [list, logos],
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('video.people.intro')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {(['name', 'company'] as const).map((key) => (
          <Field key={key} label={t(`video.people.${key}`)}>
            {(p) => (
              <Input
                {...p}
                maxLength={80}
                autoComplete="off"
                value={person[key]}
                onChange={(e) => onPerson({ ...person, [key]: e.target.value })}
              />
            )}
          </Field>
        ))}
      </div>
      <Field label={t('video.people.logo')} hint={t('video.people.logoHint')}>
        {(p) => (
          <Input
            {...p}
            type="file"
            className="py-1.5 pointer-coarse:py-2.5"
            accept={PICTURES}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setError(null);
              stillOf(file).then(
                (logo) => onPerson({ ...person, logo }),
                (e: unknown) => setError(e instanceof FilmError ? e.key : 'video.errors.logo'),
              );
            }}
          />
        )}
      </Field>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      {person.logo ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => onPerson({ ...person, logo: null })}
        >
          {t('video.people.removeLogo')}
        </Button>
      ) : null}
      <p className="text-sm text-muted">{t('video.people.use')}</p>
      {named ? null : (
        <Button variant="secondary" size="sm" className="self-start" onClick={onAddNote}>
          {t('video.people.addNote')}
        </Button>
      )}

      <section className="flex flex-col gap-4 border-t border-line pt-4">
        <div>
          <h3 className="text-sm font-semibold">{t('video.people.many')}</h3>
          <p className="mt-1 text-sm text-muted">{t('video.people.manyHint')}</p>
        </div>
        <Field label={t('video.people.list')}>
          {(p) => (
            <Textarea
              {...p}
              rows={5}
              maxLength={20_000}
              value={list}
              onChange={(e) => setList(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('video.people.logos')}>
          {(p) => (
            <Input
              {...p}
              type="file"
              className="py-1.5 pointer-coarse:py-2.5"
              multiple
              accept={PICTURES}
              onChange={(e) => setLogos([...(e.target.files ?? [])])}
            />
          )}
        </Field>
        {logos.length ? (
          <p role="status" className="text-sm text-muted">
            {t('video.people.logosFound', {
              found: people.filter((p) => p.logo).length,
              total: people.length,
            })}
          </p>
        ) : null}
        {people.length > MOST_PEOPLE ? (
          <Alert tone="error">{t('video.people.tooMany', { max: MOST_PEOPLE })}</Alert>
        ) : null}
        <Button
          size="sm"
          className="self-start"
          disabled={!people.length || people.length > MOST_PEOPLE}
          onClick={() => onMany(people)}
        >
          {t('video.people.makeMany', { count: people.length })}
        </Button>
      </section>
    </div>
  );
}
