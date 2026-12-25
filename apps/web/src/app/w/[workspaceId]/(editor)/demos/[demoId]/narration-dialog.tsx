'use client';

import { readDemo, setTranslation, setVoice, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import {
  DEMO_LIMITS,
  fillVariables,
  fingerprint,
  languageName,
  type DemoContent,
  type Sound,
} from '@kliki/schema';
import {
  Alert,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
} from '@kliki/ui';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { saveWordsAction } from '@/actions/voices';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import { apiErrorMessage } from '@/lib/api-errors';
import type { SpeechOptions } from '@/lib/speech';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: Y.Doc;
  /** Changes with every change of the demo, so this is drawn again. */
  version: number;
  demoId: string;
  workspaceId: string;
  canManage: boolean;
};

type Step = DemoContent['steps'][number];
type State = 'none' | 'recorded' | 'done' | 'changed' | 'removed';

/** Speaks the words of the demo, step by step, in each of its languages. */
export function NarrationDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        title={t('narration.title')}
        closeLabel={t('common.close')}
        className="max-w-3xl"
      >
        <Loader {...props} />
      </DialogContent>
    </Dialog>
  );
}

type Loaded = { options: SpeechOptions | null; silenced: string[] };

async function load(demoId: string): Promise<Loaded> {
  const response = await fetch(`/api/demos/${demoId}/speech`);
  if (!response.ok) throw new Error('speech');
  return (await response.json()) as Loaded;
}

function Loader(props: Props) {
  const t = useT();
  const { demoId } = props;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    load(demoId).then(
      (answer) => live && setLoaded(answer),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [demoId]);

  if (failed) return <Alert tone="error">{t('narration.failed')}</Alert>;
  if (!loaded)
    return (
      <p role="status" className="text-sm">
        {t('narration.loading')}
      </p>
    );
  if (!loaded.options)
    return (
      <div className="flex flex-col items-start gap-4 text-sm">
        <p>{t('speech.errors.notSetUp')}</p>
        {props.canManage ? (
          <Link href={`/w/${props.workspaceId}/settings#speech`} className={buttonVariants()}>
            {t('narration.setUp')}
          </Link>
        ) : (
          <p className="text-muted">{t('narration.askAdmin')}</p>
        )}
      </div>
    );
  return (
    <Narration
      {...props}
      options={loaded.options}
      silenced={loaded.silenced}
      reload={() => load(demoId).then(setLoaded, () => undefined)}
    />
  );
}

/** Remembers the last voice, so a demo doesn't end up with several by accident. */
const remembered = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

function Narration({
  doc,
  demoId,
  workspaceId,
  options,
  silenced,
  reload,
}: Props & { options: SpeechOptions; silenced: string[]; reload: () => Promise<void> }) {
  const t = useT();
  const id = useId();
  const memory = `kliki:voice:${workspaceId}`;
  const [voice, setVoiceId] = useState(() => {
    const last = remembered(memory);
    return options.voices.some((v) => v.id === last) ? last : (options.voices[0]?.id ?? '');
  });
  const [speed, setSpeed] = useState(1);
  const [chosen, setLang] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<{ key: MessageKey; step?: number } | null>(null);
  const [spoken, setSpoken] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const content = readDemo(doc);
  const { language } = content;
  const languages = [language, ...content.translations.map((l) => l.lang)];
  const lang = languages.includes(chosen) ? chosen : language;
  const fallbacks = Object.fromEntries(content.variables.map((v) => [v.name, v.fallback]));
  const numbers = new Map(content.steps.map((s, i) => [s.id, i + 1]));

  /** The words of a step in a language: what is said now, else its text. */
  function wordsOf(step: Step, code: string): string {
    if (code === language) return step.voice?.text || step.caption;
    const texts = content.translations.find((l) => l.lang === code)?.texts ?? {};
    const own = texts[`s.${step.id}.voice`]?.text;
    if (own) return own;
    const same = !step.voice || step.voice.text === step.caption;
    return (same && texts[`s.${step.id}.caption`]?.text) || '';
  }
  const soundOf = (step: Step, code: string): Sound | null =>
    code === language ? step.voice : (step.voice?.langs[code] ?? null);
  const keyOf = (step: Step, code: string) => `${code}|${step.id}`;
  const textOf = (step: Step, code: string) => drafts[keyOf(step, code)] ?? wordsOf(step, code);
  function stateOf(step: Step, code: string): State {
    const sound = soundOf(step, code);
    if (!sound) return 'none';
    if (silenced.includes(sound.assetId)) return 'removed';
    if (sound.from === null) return 'recorded';
    return sound.from === fingerprint(textOf(step, code).trim()) ? 'done' : 'changed';
  }
  /** Own recordings are never replaced on their own. */
  const wants = (step: Step, code: string) =>
    !!textOf(step, code).trim() && !['recorded', 'done'].includes(stateOf(step, code));
  const open = (codes: string[]) =>
    codes.flatMap((code) =>
      content.steps
        .filter((s) => wants(s, code))
        // Other languages belong to a voiceover in the demo's own.
        .filter((s) => code === language || s.voice || wants(s, language))
        .map((s) => ({ step: s.id, code, text: textOf(s, code).trim() })),
    );
  const untranslated =
    lang === language ? 0 : content.steps.filter((s) => s.voice && !textOf(s, lang).trim()).length;

  async function ask(text: string, code: string, signal: AbortSignal) {
    const response = await fetch(`/api/demos/${demoId}/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: fillVariables(text, fallbacks), lang: code, voice, speed }),
      signal,
    });
    const answer = (await response.json()) as Sound & {
      src: string;
      error?: string;
      message?: MessageKey;
    };
    return response.ok ? { answer } : { problem: answer.message ?? apiErrorMessage(answer.error) };
  }

  function put(stepId: string, code: string, text: string, sound: Sound) {
    // Read again: this took a while, and others may have changed the demo meanwhile.
    const step = readDemo(doc).steps.find((s) => s.id === stepId);
    if (!step) return;
    if (code === language)
      setVoice(doc, stepId, { ...sound, text, langs: step.voice?.langs ?? {} });
    else if (step.voice) {
      setVoice(doc, stepId, { ...step.voice, langs: { ...step.voice.langs, [code]: sound } });
      setTranslation(doc, code, { key: `s.${stepId}.voice`, text: step.voice.text }, text);
    }
  }

  async function speak(jobs: ReturnType<typeof open>) {
    if (!jobs.length) return;
    const stop = new AbortController();
    running.current = stop;
    setError(null);
    setSpoken(null);
    setWorking({ done: 0, total: jobs.length });
    let done = 0;
    for (const job of jobs) {
      try {
        const { answer, problem } = await ask(job.text, job.code, stop.signal);
        if (stop.signal.aborted) break;
        if (!answer) {
          setError({
            key: problem,
            ...(numbers.has(job.step) ? { step: numbers.get(job.step)! } : {}),
          });
          break;
        }
        const { src, assetId, seconds, cues } = answer;
        put(job.step, job.code, job.text, {
          assetId,
          seconds,
          cues,
          // Of the words as written, before variables were filled in.
          from: fingerprint(job.text),
        });
        setLinks((all) => ({ ...all, [assetId]: src }));
        setDrafts(({ [`${job.code}|${job.step}`]: _, ...rest }) => rest);
      } catch {
        if (!stop.signal.aborted) setError({ key: 'common.errorOffline' });
        break;
      }
      done += 1;
      setWorking({ done, total: jobs.length });
    }
    running.current = null;
    setWorking(null);
    setSpoken(done);
    void reload();
  }

  async function tryVoice() {
    const step = content.steps.find((s) => textOf(s, lang).trim());
    if (!step) return;
    const words = textOf(step, lang).trim();
    const first = /^.{1,150}(?=\s|$)/su.exec(words)?.[0] ?? words.slice(0, 150);
    const stop = new AbortController();
    running.current = stop;
    setError(null);
    setPreview(null);
    setWorking({ done: 0, total: 1 });
    try {
      const { answer, problem } = await ask(first, lang, stop.signal);
      if (answer) setPreview(answer.src);
      else setError({ key: problem });
    } catch {
      if (!stop.signal.aborted) setError({ key: 'common.errorOffline' });
    } finally {
      running.current = null;
      setWorking(null);
    }
  }

  const here = open([lang]);
  const everywhere = open(languages);
  const cloned = options.voices.filter((v) => v.cloned);
  const standard = options.voices.filter((v) => !v.cloned);
  const busy = !!working;
  const count = (jobs: ReturnType<typeof open>) => jobs.reduce((n, j) => n + j.text.length, 0);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">{t('narration.intro', { recipient: options.recipient })}</p>
      {options.problem ? <Alert tone="error">{t(options.problem)}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('narration.voice')}>
          {(p) => (
            <Select
              {...p}
              value={voice}
              disabled={busy}
              onChange={(e) => {
                setVoiceId(e.target.value);
                setPreview(null);
                try {
                  localStorage.setItem(memory, e.target.value);
                } catch {
                  // Only a convenience.
                }
              }}
            >
              {cloned.length ? (
                <optgroup label={t('narration.cloned')}>
                  {cloned.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {standard.length ? (
                <optgroup label={t('narration.standard')}>
                  {standard.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.about ? `${v.name} (${v.about})` : v.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>
          )}
        </Field>
        <Field label={t('narration.speed')}>
          {(p) => (
            <Select
              {...p}
              value={speed}
              disabled={busy}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {[0.7, 0.8, 0.9, 1, 1.1, 1.2].map((s) => (
                <option key={s} value={s}>
                  {s === 1 ? t('narration.normal') : `${s}×`}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('narration.lang')}>
          {(p) => (
            <Select {...p} value={lang} disabled={busy} onChange={(e) => setLang(e.target.value)}>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {languageName(l)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || !voice || !here.length} onClick={() => void speak(here)}>
          {t('narration.all', { count: here.length })}
        </Button>
        {languages.length > 1 ? (
          <Button
            variant="secondary"
            disabled={busy || !voice || !everywhere.length}
            onClick={() => void speak(everywhere)}
          >
            {t('narration.everywhere', { count: everywhere.length })}
          </Button>
        ) : null}
        <Button variant="ghost" disabled={busy || !voice} onClick={() => void tryVoice()}>
          {t('narration.try')}
        </Button>
      </div>
      {preview ? (
        <audio
          controls
          autoPlay
          src={preview}
          aria-label={t('narration.preview')}
          className="w-full"
        />
      ) : null}
      <p className="text-sm text-muted">
        {t('narration.used', {
          count: count(here).toLocaleString('en'),
          used: options.used.characters.toLocaleString('en'),
          limit: options.monthlyCharacters.toLocaleString('en'),
        })}
      </p>
      {working ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="flex-1 text-sm">
            {t('narration.working', { done: working.done, total: working.total })}
          </p>
          <Button size="sm" variant="secondary" onClick={() => running.current?.abort()}>
            {t('narration.stop')}
          </Button>
        </div>
      ) : null}
      {error ? (
        <Alert tone="error">
          {error.step ? `${t('flow.stepN', { n: error.step })}: ` : ''}
          {t(error.key)}
        </Alert>
      ) : spoken ? (
        <Alert tone="success">{t('narration.done', { count: spoken })}</Alert>
      ) : null}
      {untranslated ? (
        <Alert tone="info">{t('narration.untranslated', { count: untranslated })}</Alert>
      ) : null}

      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {content.steps.map((step) => {
          const state = stateOf(step, lang);
          const sound = soundOf(step, lang);
          const text = textOf(step, lang);
          const n = numbers.get(step.id)!;
          const waits = lang !== language && !step.voice;
          const src = sound && links[sound.assetId];
          return (
            <li key={step.id} className="flex flex-col gap-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`${id}-${step.id}`} className="text-sm font-medium">
                  {t('narration.words', { n })}
                </label>
                <span
                  className={`text-sm ${state === 'changed' || state === 'removed' ? 'text-danger' : 'text-muted'}`}
                >
                  {t(`narration.state.${state}`)}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="ml-auto"
                  disabled={busy || !voice || !text.trim() || waits}
                  aria-label={t(sound ? 'narration.againN' : 'narration.speakN', { n })}
                  onClick={() => void speak([{ step: step.id, code: lang, text: text.trim() }])}
                >
                  {t(sound ? 'narration.again' : 'narration.speak')}
                </Button>
              </div>
              <Textarea
                id={`${id}-${step.id}`}
                lang={lang}
                dir="auto"
                value={text}
                maxLength={DEMO_LIMITS.voiceText}
                disabled={busy}
                onChange={(e) =>
                  setDrafts((all) => ({ ...all, [keyOf(step, lang)]: e.target.value }))
                }
              />
              {waits ? <p className="text-sm text-muted">{t('narration.waits')}</p> : null}
              {src ? (
                <audio
                  controls
                  preload="metadata"
                  src={src}
                  aria-label={t('narration.listenN', { n })}
                  className="w-full"
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      <Words workspaceId={workspaceId} words={options.words} reload={reload} />
    </div>
  );
}

/** How to say names and abbreviations. The same for the whole workspace. */
function Words({
  workspaceId,
  words,
  reload,
}: {
  workspaceId: string;
  words: SpeechOptions['words'];
  reload: () => Promise<void>;
}) {
  const t = useT();
  const [word, setWord] = useState('');
  const [say, setSay] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(next: SpeechOptions['words']) {
    setBusy(true);
    setError(null);
    try {
      const state = await saveWordsAction(workspaceId, next);
      if (state.error) return setError(state.error);
      setWord('');
      setSay('');
      await reload();
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">{t('narration.dictionary')}</summary>
      <div className="mt-3 flex flex-col gap-3">
        <p className="text-sm text-muted">{t('narration.dictionaryHint')}</p>
        {words.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {words.map((w) => (
              <li key={w.word} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 break-words">
                  {t('narration.saidAs', { word: w.word, say: w.say })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={t('narration.removeWord', { word: w.word })}
                  onClick={() => void save(words.filter((x) => x.word !== w.word))}
                >
                  {t('common.remove')}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const rest = words.filter((w) => w.word.toLowerCase() !== word.trim().toLowerCase());
            void save([...rest, { word: word.trim(), say: say.trim() }]);
          }}
        >
          <Field label={t('narration.word')}>
            {(p) => (
              <Input {...p} value={word} maxLength={80} onChange={(e) => setWord(e.target.value)} />
            )}
          </Field>
          <Field label={t('narration.say')}>
            {(p) => (
              <Input {...p} value={say} maxLength={120} onChange={(e) => setSay(e.target.value)} />
            )}
          </Field>
          <Button type="submit" variant="secondary" disabled={busy || !word.trim() || !say.trim()}>
            {t('narration.addWord')}
          </Button>
        </form>
        {error ? <Alert tone="error">{t(error)}</Alert> : null}
      </div>
    </details>
  );
}
