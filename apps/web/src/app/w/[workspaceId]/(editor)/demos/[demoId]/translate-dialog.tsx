'use client';

import {
  addLanguage,
  readDemo,
  readLanguage,
  removeLanguage,
  setLanguage,
  setTranslation,
  type Y,
} from '@kliki/doc';
import {
  languageName,
  languages,
  playerWords,
  textFields,
  TRANSLATION_LIMITS,
  translationState,
  type PlayerWord,
  type TextField,
  type Translation,
} from '@kliki/schema';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  Field,
  PlusIcon,
  Select,
  SparkIcon,
  TrashIcon,
} from '@kliki/ui';
import { useMemo, useState } from 'react';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';

/** Every text of the demo beside its translation. */
export function TranslateDialog({
  open,
  onOpenChange,
  doc,
  version,
  onAi,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: Y.Doc;
  /** Changes with every edit. */
  version: number;
  /** Opens the AI for this language. */
  onAi: (lang: string) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('translate.title')}
        description={t('translate.intro')}
        closeLabel={t('common.close')}
        className="max-w-5xl"
      >
        <Translations doc={doc} version={version} onAi={onAi} />
      </DialogContent>
    </Dialog>
  );
}

function Translations({
  doc,
  version,
  onAi,
}: {
  doc: Y.Doc;
  version: number;
  onAi: (lang: string) => void;
}) {
  const t = useT();
  const { demo, original, fields } = useMemo(() => {
    void version;
    const demo = readDemo(doc);
    const words = Object.fromEntries(playerWords.map((w) => [w, t(`player.${w}`)])) as Record<
      PlayerWord,
      string
    >;
    return { demo, original: readLanguage(doc), fields: textFields(demo, words) };
  }, [doc, version, t]);
  const used = demo.translations.map((l) => l.lang);
  const free = languages.filter((l) => l !== original && !used.includes(l));
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [removing, setRemoving] = useState(false);
  /** Fixed when chosen, so a text doesn't vanish while someone is typing it. */
  const [only, setOnly] = useState<Set<string> | null>(null);
  const lang = chosen && used.includes(chosen) ? chosen : (used[0] ?? null);
  const textsOf = (code: string | null): Record<string, Translation> =>
    demo.translations.find((l) => l.lang === code)?.texts ?? {};
  const texts = textsOf(lang);
  const openKeys = (code: string | null) => {
    const own = textsOf(code);
    return new Set(
      fields.filter((f) => translationState(f, own[f.key]) !== 'done').map((f) => f.key),
    );
  };
  const done = fields.length - openKeys(lang).size;
  const shown = only ? fields.filter((f) => only.has(f.key)) : fields;
  const numbers = new Map(demo.steps.map((s, i) => [s.id, i + 1]));
  const placeName = (place: string) =>
    place === 'demo'
      ? t('translate.demo')
      : place === 'end'
        ? t('editor.endScreen')
        : place === 'player'
          ? t('translate.player')
          : t('flow.stepN', { n: numbers.get(place) ?? 0 });

  function choose(code: string) {
    setChosen(code);
    setRemoving(false);
    if (only) setOnly(openKeys(code));
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <Field label={t('translate.original')} className="w-48">
          {(p) => (
            <Select {...p} value={original} onChange={(e) => setLanguage(doc, e.target.value)}>
              {(languages as readonly string[]).includes(original) ? null : (
                <option value={original}>{languageName(original)}</option>
              )}
              {languages
                .filter((l) => l === original || !used.includes(l))
                .map((l) => (
                  <option key={l} value={l} lang={l}>
                    {languageName(l)}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {used.length < TRANSLATION_LIMITS.languages ? (
          <div className="flex items-end gap-2">
            <Field label={t('translate.add')} className="w-48">
              {(p) => (
                <Select {...p} value={adding} onChange={(e) => setAdding(e.target.value)}>
                  <option value="">{t('player.choose')}</option>
                  {free.map((l) => (
                    <option key={l} value={l} lang={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              variant="secondary"
              disabled={!adding}
              onClick={() => {
                addLanguage(doc, adding);
                setChosen(adding);
                setOnly(null);
                setAdding('');
              }}
            >
              <PlusIcon />
              {t('translate.addButton')}
            </Button>
          </div>
        ) : null}
      </div>

      {lang === null ? (
        <div className="rounded-xl border border-dashed border-line p-8 text-center">
          <h3 className="font-semibold">{t('translate.none')}</h3>
          <p className="mt-1 text-sm text-muted">{t('translate.noneBody')}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-4 border-t border-line pt-4">
            <Field label={t('translate.language')} className="w-48">
              {(p) => (
                <Select {...p} value={lang} onChange={(e) => choose(e.target.value)}>
                  {used.map((l) => (
                    <option key={l} value={l} lang={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('translate.filter')} className="w-48">
              {(p) => (
                <Select
                  {...p}
                  value={only ? 'open' : 'all'}
                  onChange={(e) => setOnly(e.target.value === 'open' ? openKeys(lang) : null)}
                >
                  <option value="all">{t('translate.all')}</option>
                  <option value="open">{t('translate.open')}</option>
                </Select>
              )}
            </Field>
            <p className="flex h-11 items-center text-sm text-muted" role="status">
              {t('translate.progress', { done, total: fields.length })}
            </p>
            {done < fields.length ? (
              <Button variant="secondary" onClick={() => onAi(lang)}>
                <SparkIcon />
                {t('writing.translate')}
              </Button>
            ) : null}
            {removing ? null : (
              <Button variant="ghost" className="ml-auto" onClick={() => setRemoving(true)}>
                <TrashIcon />
                {t('translate.remove', { language: languageName(lang) })}
              </Button>
            )}
          </div>
          {removing ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
              <p className="min-w-0 flex-1 text-sm">{t('translate.removeBody')}</p>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  removeLanguage(doc, lang);
                  setRemoving(false);
                  setOnly(null);
                }}
              >
                {t('translate.removeConfirm', { language: languageName(lang) })}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setRemoving(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : null}
          {demo.steps.some((s) => s.voice) ? (
            <p className="text-sm text-muted">{t('translate.voiceNote')}</p>
          ) : null}
          {shown.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {shown.map((field) => (
                <Row
                  key={field.key}
                  field={field}
                  name={t('translate.field', {
                    kind: t(`translate.kinds.${field.kind}`),
                    place: placeName(field.place),
                  })}
                  lang={lang}
                  translation={texts[field.key]}
                  onChange={(text) => setTranslation(doc, lang, field, text)}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              {t(fields.length ? 'translate.allDone' : 'translate.noTexts')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Row({
  field,
  name,
  lang,
  translation,
  onChange,
}: {
  field: TextField;
  name: string;
  lang: string;
  translation: Translation | undefined;
  onChange: (text: string) => void;
}) {
  const t = useT();
  const state = translationState(field, translation);
  return (
    <li className="grid gap-3 py-4 md:grid-cols-2">
      <div>
        <p className="text-sm text-muted">{name}</p>
        <p className="mt-1.5 text-sm break-words whitespace-pre-wrap">{field.text}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Textarea
          aria-label={`${languageName(lang)}: ${name}`}
          lang={lang}
          dir="auto"
          rows={field.text.length > 80 ? 4 : 1}
          className="min-h-11"
          value={translation?.text ?? ''}
          maxLength={TRANSLATION_LIMITS.text}
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="flex min-h-9 items-center gap-3 text-sm">
          <span className={cn(state === 'outdated' ? 'font-medium text-danger' : 'text-muted')}>
            {t(`translate.${state}`)}
          </span>
          {state === 'outdated' ? (
            <Button size="sm" variant="secondary" onClick={() => onChange(translation!.text)}>
              {t('translate.stillGood')}
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}
