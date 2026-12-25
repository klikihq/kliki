'use client';

import type { Ask, Reply } from '@kliki/autopilot';
import { screens, type RecordingRequest } from '@kliki/autopilot/plan';
import type { MessageKey, Vars } from '@kliki/i18n';
import { Alert, Button, CheckIcon, cn, Field, Input, Section } from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useT } from '@/components/i18n';
import { dollars, type RunState } from '@/lib/recording-view';
import { RunLog } from './run-log';

type Props = {
  runId: string;
  first: RunState;
  /** null while it looks around and there is no plan yet. */
  steps: string[] | null;
  site: string;
  screen: RecordingRequest['screen'];
  sessionDays: number;
};

/** Watches a recording and sends the person's answers, clicks and keys. */
export function LiveView({ runId, first, steps, site, screen, sessionDays }: Props) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState(first);
  const [offline, setOffline] = useState(false);
  const [asked, setAsked] = useState<'pause' | 'take_over' | 'stop' | null>(null);
  /** The question that was just answered, until the server moves on. */
  const [answered, setAnswered] = useState<number | null>(null);
  const api = `/api/recordings/${runId}`;
  const { mode, ask } = state;
  const control = mode === 'takeover';

  useEffect(() => {
    let timer: number;
    const leave = new AbortController();
    let over = false;
    let seen = -1;
    let mode: RunState['mode'] = null;
    // The server answers when there is news, so the next question can follow at once.
    const look = async () => {
      let wait = 0;
      try {
        const response = await fetch(`${api}?after=${seen}`, {
          cache: 'no-store',
          signal: leave.signal,
        });
        if (response.status === 401 || response.status === 404) return router.refresh();
        if (!response.ok) throw new Error();
        const next = (await response.json()) as RunState;
        if (over) return;
        setOffline(false);
        seen = next.version;
        setState(next);
        if (next.mode !== mode) setAsked((was) => (was === 'stop' ? was : null));
        mode = next.mode;
        if (next.status !== first.status) return router.refresh();
      } catch {
        if (!over) setOffline(true);
        wait = 1000;
      }
      if (!over) timer = window.setTimeout(() => void look(), wait);
    };
    void look();
    return () => {
      over = true;
      leave.abort();
      window.clearTimeout(timer);
    };
  }, [api, router, first.status]);

  // One at a time, so clicks and letters arrive in the order they were made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const send = (body: unknown): Promise<boolean> => {
    const sent = queue.current.then(async () => {
      const ok = await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typeof body === 'function' ? (body as () => unknown)() : body),
      }).then(
        (r) => r.ok,
        () => false,
      );
      setOffline(!ok);
      return ok;
    });
    queue.current = sent;
    return sent;
  };
  /** Letters typed while an earlier request is on its way go together in the next one. */
  const letters = useRef<{ text: string } | null>(null);
  const input = (event: ScreenInput) => {
    if (event.type !== 'text') {
      letters.current = null;
      return void send({ type: 'input', input: event });
    }
    if (letters.current && letters.current.text.length + event.text.length <= 5000) {
      letters.current.text += event.text;
      return;
    }
    const group = { text: event.text };
    letters.current = group;
    void send(() => {
      if (letters.current === group) letters.current = null;
      return { type: 'input', input: { type: 'text', text: group.text } };
    });
  };
  const press = (type: 'pause' | 'take_over' | 'resume' | 'stop') => {
    setAsked(type === 'resume' ? null : type);
    void send({ type }).then((ok) => {
      if (!ok) setAsked(null);
    });
  };

  const carryingOn = !!ask && answered === state.askId;

  const status =
    !steps && (mode === 'running' || mode === 'ended')
      ? t(mode === 'running' ? 'recordings.mode.exploring' : 'recordings.planning')
      : t(`recordings.mode.${mode ?? 'starting'}`, {
          n: Math.min(state.current + 1, steps?.length ?? 0),
          total: steps?.length ?? 0,
        });

  return (
    <div className="mt-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto" role="status">
          <span className="font-medium">
            {carryingOn ? t('recordings.carryingOn') : status}
            {state.thinking && mode === 'running' ? ` · ${t('recordings.thinking')}` : ''}
          </span>
          <span className="block text-sm text-muted">
            {steps
              ? t('recordings.recorded', { n: state.recorded })
              : t('recordings.pagesSeen', { n: state.seen })}{' '}
            · {t('recordings.spent', { cost: dollars(state.spent) })}
          </span>
        </p>
        {mode === 'running' ? (
          <Button variant="secondary" disabled={asked === 'pause'} onClick={() => press('pause')}>
            {t('recordings.pause')}
          </Button>
        ) : null}
        {mode === 'running' || mode === 'paused' ? (
          <Button
            variant="secondary"
            disabled={asked === 'take_over'}
            onClick={() => press('take_over')}
          >
            {t('recordings.takeOver')}
          </Button>
        ) : null}
        {mode === 'paused' || (control && !ask) ? (
          <Button onClick={() => press('resume')}>
            {t(control ? 'recordings.giveBack' : 'recordings.resume')}
          </Button>
        ) : null}
        <Button variant="danger" disabled={asked === 'stop'} onClick={() => press('stop')}>
          {t(asked === 'stop' ? 'recordings.stopping' : 'recordings.stop')}
        </Button>
      </div>
      {(asked === 'pause' || asked === 'take_over') && mode === 'running' ? (
        <p className="text-sm text-muted">
          {t(asked === 'pause' ? 'recordings.pauseSoon' : 'recordings.takeOverSoon')}
        </p>
      ) : null}
      {offline ? <Alert tone="error">{t('common.errorOffline')}</Alert> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        {ask && !carryingOn ? (
          <div className="min-w-0 lg:col-start-2 lg:row-start-1">
            <AskPanel
              // A new question starts with an empty panel.
              key={state.askId}
              ask={ask}
              site={site}
              control={control}
              exploring={!steps}
              sessionDays={sessionDays}
              onTakeOver={() => press('take_over')}
              takingOver={asked === 'take_over'}
              onReply={(reply, remember) => {
                const { askId } = state;
                setAnswered(askId);
                void send({ type: 'reply', askId, reply, remember }).then((ok) => {
                  // Not received: show the question again.
                  if (!ok) setAnswered(null);
                });
              }}
            />
          </div>
        ) : null}
        <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <Screen src={`${api}/screen`} size={screens[screen]} control={control} onInput={input} />
        </div>
        <div
          className={cn(
            'flex min-w-0 flex-col gap-6 lg:col-start-2',
            ask && !carryingOn ? 'lg:row-start-2' : 'lg:row-span-2 lg:row-start-1',
          )}
        >
          {steps ? (
            <Section title={t('home.steps', { count: steps.length })}>
              <ol className="flex flex-col gap-2 text-sm">
                {steps.map((step, i) => (
                  <li
                    key={i}
                    aria-current={i === state.current ? 'step' : undefined}
                    className={cn(
                      'flex gap-2',
                      i === state.current ? 'font-medium' : i < state.current && 'text-muted',
                    )}
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center text-[13px]">
                      {i < state.current ? (
                        <CheckIcon size={16} className="text-success" />
                      ) : (
                        `${i + 1}`
                      )}
                    </span>
                    <span className="min-w-0 break-words">{step}</span>
                  </li>
                ))}
              </ol>
            </Section>
          ) : (
            <Section title={t('recordings.exploreWhat')}>
              <p className="text-sm text-muted">{t('recordings.exploreHint')}</p>
            </Section>
          )}
          <Section title={t('recordings.log')}>
            <div className="max-h-72 overflow-y-auto">
              <RunLog log={state.log} />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

function AskPanel({
  ask,
  site,
  control,
  exploring,
  sessionDays,
  takingOver,
  onReply,
  onTakeOver,
}: {
  ask: Ask;
  site: string;
  control: boolean;
  exploring: boolean;
  sessionDays: number;
  takingOver: boolean;
  onReply: (reply: Reply, remember?: boolean) => void;
  onTakeOver: () => void;
}) {
  const t = useT();
  const [remember, setRemember] = useState(false);
  const [text, setText] = useState(ask.kind === 'stuck' ? ask.step : '');
  const button = (label: MessageKey, value: Reply, main = false) => (
    <Button
      variant={main ? 'primary' : 'secondary'}
      disabled={takingOver}
      onClick={() => onReply(value, remember)}
    >
      {t(label)}
    </Button>
  );
  const vars: Vars =
    ask.kind === 'risk'
      ? { risk: t(`recordings.risk.${ask.risk}`), label: ask.label }
      : ask.kind === 'site'
        ? { host: ask.host, site }
        : {};
  return (
    <section
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-accent/50 bg-accent/5 p-5"
      aria-labelledby="ask-title"
    >
      <h2 id="ask-title" className="font-semibold break-words">
        {t(`recordings.ask.${ask.kind}`, vars)}
      </h2>
      {ask.kind === 'dialog' ? (
        <p className="break-words">“{ask.message}”</p>
      ) : ask.kind === 'stuck' ? (
        <div className="text-sm break-words">
          <p className="font-medium">{ask.step}</p>
          <p>{t('recordings.ask.stuckExpected', { text: ask.expected })}</p>
          <p>{t('recordings.ask.stuckFound', { text: ask.found })}</p>
        </div>
      ) : (
        <p className="break-words">{t(`recordings.ask.${ask.kind}Body`, vars)}</p>
      )}
      {ask.kind === 'sign_in' ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>
            <span className="font-medium">{t('recordings.remember', { days: sessionDays })}</span>{' '}
            {t('recordings.rememberHint', { site })}
          </span>
        </label>
      ) : null}
      {ask.kind === 'stuck' && !control ? (
        <Field label={t('recordings.rewrite')}>
          {(p) => (
            <Input {...p} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
          )}
        </Field>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {ask.kind === 'sign_in' ? (
          <>
            {button('recordings.signedIn', { do: 'continue' }, true)}
            {button(exploring ? 'recordings.withoutSignIn' : 'recordings.skip', { do: 'skip' })}
          </>
        ) : null}
        {ask.kind === 'captcha' || ask.kind === 'payment' ? (
          <>
            {button('recordings.done', { do: 'continue' }, true)}
            {button('recordings.skip', { do: 'skip' })}
          </>
        ) : null}
        {ask.kind === 'risk' ? (
          <>
            {button('recordings.allowOnce', { do: 'allow' }, true)}
            {button('recordings.skip', { do: 'skip' })}
          </>
        ) : null}
        {ask.kind === 'site' ? (
          <>
            {button('recordings.allowSite', { do: 'allow' })}
            {button('recordings.stay', { do: 'deny' }, true)}
          </>
        ) : null}
        {ask.kind === 'dialog' ? (
          <>
            {button('recordings.yes', { do: 'allow' })}
            {button('recordings.no', { do: 'deny' }, true)}
          </>
        ) : null}
        {ask.kind === 'stuck' && control
          ? button('recordings.continueHere', { do: 'continue' }, true)
          : null}
        {ask.kind === 'stuck' && !control ? (
          <>
            {button('recordings.retry', { do: 'retry', text }, true)}
            <Button variant="secondary" disabled={takingOver} onClick={onTakeOver}>
              {t('recordings.byHand')}
            </Button>
            {button('recordings.skip', { do: 'skip' })}
          </>
        ) : null}
      </div>
    </section>
  );
}

type ScreenInput =
  | { type: 'click' | 'hide'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { type: 'text'; text: string }
  | { type: 'key'; key: string }
  | { type: 'back' };

/** Keys passed on. Tab stays with this page, so nobody gets trapped; it has its own button. */
const PASSED = new Set([
  'Enter',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

function Screen({
  src,
  size,
  control,
  onInput,
}: {
  src: string;
  size: { width: number; height: number };
  control: boolean;
  onInput: (input: ScreenInput) => void;
}) {
  const t = useT();
  const [image, setImage] = useState<string | null>(null);
  const [hiding, setHiding] = useState(false);
  const [text, setText] = useState('');
  const [mark, setMark] = useState<{ x: number; y: number; n: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: number;
    let over = false;
    let shown: string | null = null;
    let seen = 0;
    const leave = new AbortController();
    // Always the newest picture: a slow connection gets fewer of them, not older ones.
    const load = async () => {
      let wait = 0;
      try {
        const response = await fetch(`${src}?after=${seen}`, {
          cache: 'no-store',
          signal: leave.signal,
        });
        if (!response.ok) wait = 1000;
        if (response.status === 200) {
          seen = Number(response.headers.get('X-Picture'));
          const next = URL.createObjectURL(await response.blob());
          if (over) return URL.revokeObjectURL(next);
          setImage(next);
          if (shown) URL.revokeObjectURL(shown);
          shown = next;
        }
      } catch {
        // The state above already tells the person that the server is away.
        wait = 1000;
      }
      if (!over) timer = window.setTimeout(() => void load(), wait);
    };
    void load();
    return () => {
      over = true;
      leave.abort();
      window.clearTimeout(timer);
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [src]);

  // React's own wheel handler can't stop the page behind from scrolling too.
  const wheel = useRef(onInput);
  useEffect(() => {
    wheel.current = onInput;
  });
  useEffect(() => {
    const element = area.current;
    if (!element || !control) return;
    let waiting: { dx: number; dy: number } | null = null;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = place(element, e);
      if (waiting) {
        waiting.dx += e.deltaX;
        waiting.dy += e.deltaY;
        return;
      }
      waiting = { dx: e.deltaX, dy: e.deltaY };
      window.setTimeout(() => {
        const cut = (n: number) => Math.max(-5000, Math.min(5000, n));
        if (waiting)
          wheel.current({ type: 'scroll', ...at, dx: cut(waiting.dx), dy: cut(waiting.dy) });
        waiting = null;
      }, 120);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [control]);

  function onClick(e: MouseEvent<HTMLDivElement>) {
    if (!control) return;
    const at = place(e.currentTarget, e);
    onInput({ type: hiding ? 'hide' : 'click', ...at });
    setMark((was) => ({ ...at, n: (was?.n ?? 0) + 1 }));
    setHiding(false);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (!control || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1) onInput({ type: 'text', text: e.key });
    else if (PASSED.has(e.key)) onInput({ type: 'key', key: e.key });
    else return;
    e.preventDefault();
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={area}
        {...(control
          ? {
              role: 'application',
              tabIndex: 0,
              'aria-label': t('recordings.screenControl'),
              onKeyDown,
              onClick,
              onPaste: (e: React.ClipboardEvent) => {
                const pasted = e.clipboardData.getData('text').slice(0, 5000);
                if (pasted) onInput({ type: 'text', text: pasted });
              },
            }
          : {})}
        className={cn(
          'relative mx-auto w-full overflow-hidden rounded-xl border bg-surface',
          control
            ? 'border-2 border-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus'
            : 'border-line',
          control && (hiding ? 'cursor-cell' : 'cursor-pointer'),
        )}
        style={{ aspectRatio: `${size.width} / ${size.height}`, maxWidth: size.width }}
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={control ? '' : t('recordings.screenAlt')}
            draggable={false}
            className="size-full select-none"
          />
        ) : null}
        {control && mark ? (
          // Shows at once where the click went. The page itself answers a moment later.
          <span
            key={mark.n}
            aria-hidden
            className="pointer-events-none absolute -mt-4 -ml-4 size-8 animate-ping rounded-full bg-ink/40 [animation-iteration-count:1] [animation-fill-mode:forwards]"
            style={{ left: `${mark.x}%`, top: `${mark.y}%` }}
          />
        ) : null}
      </div>
      {control ? (
        <div className="flex flex-wrap items-end gap-2">
          <form
            className="flex min-w-60 flex-1 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (text) onInput({ type: 'text', text });
              setText('');
            }}
          >
            <Field label={t('recordings.control.type')} className="flex-1">
              {(p) => (
                <Input
                  {...p}
                  value={text}
                  autoComplete="off"
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" variant="secondary">
              {t('recordings.control.send')}
            </Button>
          </form>
          {(['Enter', 'Tab', 'Backspace'] as const).map((key) => (
            <Button key={key} variant="secondary" onClick={() => onInput({ type: 'key', key })}>
              {t(`recordings.control.${key.toLowerCase() as 'enter' | 'tab' | 'backspace'}`)}
            </Button>
          ))}
          <Button variant="secondary" onClick={() => onInput({ type: 'back' })}>
            {t('recordings.control.back')}
          </Button>
          <Button
            variant={hiding ? 'primary' : 'secondary'}
            aria-pressed={hiding}
            onClick={() => setHiding(!hiding)}
          >
            {t(hiding ? 'recordings.control.hideOn' : 'recordings.control.hide')}
          </Button>
          <p className="w-full text-sm text-muted">{t('recordings.control.hideHint')}</p>
        </div>
      ) : null}
    </div>
  );
}

/** Where on the picture, in percent. */
function place(element: HTMLElement, e: { clientX: number; clientY: number }) {
  const box = element.getBoundingClientRect();
  const percent = (n: number, of: number) => Math.max(0, Math.min(100, (n / of) * 100));
  return {
    x: percent(e.clientX - box.left - element.clientLeft, element.clientWidth),
    y: percent(e.clientY - box.top - element.clientTop, element.clientHeight),
  };
}
