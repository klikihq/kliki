'use client';

import {
  BOARD_LIMITS,
  isPair,
  kinds,
  newScene,
  shots,
  type Board,
  type Plan,
  type Samples,
  type Scene,
  type StepAbout,
} from '@kliki/studio';
import {
  Button,
  ChevronDownIcon,
  ChevronRightIcon,
  cn,
  Field,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  PlusIcon,
  Select,
  SparkIcon,
  Textarea,
  TrashIcon,
} from '@kliki/ui';
import { useState } from 'react';
import { useT } from '@/components/i18n';
import type { Demo } from '../exports/source';
import { AskBox, type Ask } from './ask';
import type { DemoFacts } from './material';
import { PickDialog, type Picture } from './pick';
import { Pictures } from './pictures';
import { SamplesDialog } from './samples-dialog';

/** What the scene forms need to know about the demo, whatever the scene. */
type About = {
  steps: StepAbout[];
  facts: DemoFacts;
  picture: Picture | null;
  /** The demo as it was recorded, without invented data. */
  demo: Demo;
  demoId: string;
  language: string;
  marks: Record<string, string>;
  samples: Board['samples'];
  onSamples: (step: string, samples: Samples | null) => void;
  /** Who AI requests go to; null = there is no AI. */
  recipient: string | null;
  onAsk: Ask;
};
type Props = About & {
  board: Board;
  plan: Plan | null;
  chosen: string | null;
  onChoose: (id: string | null) => void;
  /** `of` names what is changed, so typing is undone as one. */
  onChange: (board: Board, of: string) => void;
};

export function Scenes({ board, plan, chosen, onChoose, onChange, ...about }: Props) {
  const t = useT();
  const { steps, recipient, onAsk } = about;
  const { scenes } = board;
  const screens = steps.filter((s) => s.screen);
  const nameOf = (scene: Scene) => {
    const words = [scene.number, scene.text].filter(Boolean).join(' ').replaceAll('*', '');
    return words || t('video.scenes.noText');
  };
  const set = (next: Scene[], of = '') => onChange({ ...board, scenes: next }, of);
  const edit = (id: string, more: Partial<Scene>, of: string) =>
    set(
      scenes.map((s) => (s.id === id ? { ...s, ...more } : s)),
      `${id}.${of}`,
    );
  function move(i: number, by: -1 | 1) {
    const next = [...scenes];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    set(next);
  }
  function add(kind: Scene['kind']) {
    const at = chosen ? scenes.findIndex((s) => s.id === chosen) : -1;
    const used = new Set(scenes.map((s) => s.step));
    const step = screens.find((s) => !used.has(s.id)) ?? screens[0];
    const scene =
      kind === 'screen'
        ? newScene('screen', {
            step: step!.id,
            text: step!.caption.slice(0, BOARD_LIMITS.text),
            shot: step!.types?.known
              ? 'type'
              : step!.clicked
                ? 'click'
                : step!.cards?.length
                  ? 'cards'
                  : 'whole',
          })
        : isPair(kind)
          ? newScene(kind, {
              step: screens[0]!.id,
              other: screens.at(-1)!.id,
              items:
                kind === 'compare'
                  ? [
                      { name: t('video.scenes.before'), text: '' },
                      { name: t('video.scenes.after'), text: '' },
                    ]
                  : [],
            })
          : kind === 'features'
            ? newScene(kind, { items: Array.from({ length: 3 }, () => ({ name: '', text: '' })) })
            : newScene(kind);
    const before =
      scenes.at(-1)?.kind === 'end' && kind !== 'end' ? scenes.length - 1 : scenes.length;
    const place = at < 0 ? before : Math.min(at + 1, before);
    set([...scenes.slice(0, place), scene, ...scenes.slice(place)]);
    onChoose(scene.id);
  }
  const full = scenes.length >= BOARD_LIMITS.scenes;

  return (
    <div className="flex flex-col gap-3">
      {recipient ? <AskBox recipient={recipient} onAsk={onAsk} /> : null}
      <ol aria-label={t('video.scenes.list')} className="flex flex-col gap-1.5">
        {scenes.map((scene, i) => {
          const open = scene.id === chosen;
          const part = plan?.parts.find((p) => p.scene.id === scene.id);
          return (
            <li
              key={scene.id}
              className={cn('rounded-lg border', open ? 'border-ink' : 'border-line')}
            >
              <button
                type="button"
                aria-expanded={open}
                onClick={() => onChoose(open ? null : scene.id)}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface"
              >
                {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
                <span className="w-5 shrink-0 text-muted tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{nameOf(scene)}</span>
                  <span className="block truncate text-xs text-muted">
                    {t(`video.scenes.kinds.${scene.kind}`)}
                    {scene.kind === 'screen' ? ` · ${t(`video.scenes.shots.${scene.shot}`)}` : ''}
                  </span>
                </span>
                {part ? (
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {t('video.scenes.length', { n: part.length.toFixed(1) })}
                  </span>
                ) : null}
              </button>
              {open ? (
                <SceneForm
                  scene={scene}
                  {...about}
                  onEdit={(more, of) => edit(scene.id, more, of)}
                  onUp={i ? () => move(i, -1) : null}
                  onDown={i < scenes.length - 1 ? () => move(i, 1) : null}
                  onRemove={
                    scenes.length > 1
                      ? () => {
                          set(scenes.filter((s) => s.id !== scene.id));
                          onChoose(null);
                        }
                      : null
                  }
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary" size="sm" className="self-start" disabled={full}>
            <PlusIcon />
            {t('video.scenes.add')}
          </Button>
        </MenuTrigger>
        <MenuContent align="start">
          {kinds.map((kind) => (
            <MenuItem
              key={kind}
              disabled={
                (kind === 'screen' && !screens.length) || (isPair(kind) && screens.length < 2)
              }
              onSelect={() => add(kind)}
            >
              {t(`video.scenes.kinds.${kind}`)}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </div>
  );
}

/** Features with a line each, or the names of the two screens of a comparison. */
function Items({
  scene,
  onEdit,
}: {
  scene: Scene;
  onEdit: (more: Partial<Scene>, of: string) => void;
}) {
  const t = useT();
  const pair = scene.kind === 'compare';
  const items = pair ? [0, 1].map((i) => scene.items[i] ?? { name: '', text: '' }) : scene.items;
  const set = (i: number, more: Partial<Scene['items'][number]>) =>
    onEdit({ items: items.map((x, n) => (n === i ? { ...x, ...more } : x)) }, `item ${i}`);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">
        {t(pair ? 'video.scenes.names' : 'video.scenes.features')}
      </legend>
      {items.map((item, i) => (
        <div key={i} className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <Field
              className="flex-1"
              label={t(
                pair
                  ? i
                    ? 'video.scenes.nameAfter'
                    : 'video.scenes.nameBefore'
                  : 'video.scenes.feature',
                { n: i + 1 },
              )}
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={BOARD_LIMITS.name}
                  value={item.name}
                  onChange={(e) => set(i, { name: e.target.value })}
                />
              )}
            </Field>
            {pair ? null : (
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-label={t('video.scenes.removeFeature', { n: i + 1 })}
                onClick={() => onEdit({ items: items.filter((_, n) => n !== i) }, '')}
              >
                <TrashIcon />
              </Button>
            )}
          </div>
          {pair ? null : (
            <Input
              aria-label={t('video.scenes.featureText', { n: i + 1 })}
              placeholder={t('video.scenes.featureText', { n: i + 1 })}
              maxLength={BOARD_LIMITS.itemText}
              value={item.text}
              onChange={(e) => set(i, { text: e.target.value })}
            />
          )}
        </div>
      ))}
      {!pair && items.length < BOARD_LIMITS.items ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => onEdit({ items: [...items, { name: '', text: '' }] }, '')}
        >
          <PlusIcon />
          {t('video.scenes.addFeature')}
        </Button>
      ) : null}
    </fieldset>
  );
}

function SceneForm({
  scene,
  steps,
  facts,
  picture,
  demo,
  demoId,
  language,
  marks,
  samples,
  onSamples,
  recipient,
  onAsk,
  onEdit,
  onUp,
  onDown,
  onRemove,
}: {
  scene: Scene;
  onEdit: (more: Partial<Scene>, of: string) => void;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onRemove: (() => void) | null;
} & About) {
  const t = useT();
  const step = steps.find((s) => s.id === scene.step);
  const possible = shots.filter(
    (s) => (s !== 'build' || step?.page) && (s !== 'type' || step?.types),
  );
  const [picking, setPicking] = useState(false);
  const [filling, setFilling] = useState(false);
  const pair = scene.kind === 'compare' || scene.kind === 'devices' ? scene.kind : null;
  const shows = scene.kind === 'screen' || scene.kind === 'title' || !!pair;
  const found = scene.step ? facts.found(scene.step) : undefined;
  /** What steps out when nobody chose. */
  const best = found?.groups[0] ?? [];
  const cards = scene.cards.length ? scene.cards : best;
  const pickable = !['whole', 'build', 'type'].includes(scene.shot);
  const missing = scene.shot === 'cards' ? cards.length < 2 : !scene.focus && !step?.spot;
  // Typed freely; only a usable number changes the video. The timeline can change it as well.
  const [typed, setTyped] = useState<{ text: string; of: number | null } | null>(null);
  const seconds =
    typed && typed.of === scene.seconds
      ? typed.text
      : scene.seconds === null
        ? ''
        : String(scene.seconds);
  return (
    <div className="flex flex-col gap-4 border-t border-line p-3">
      {recipient ? <AskBox scene={scene.id} recipient={recipient} onAsk={onAsk} /> : null}
      <Field
        label={t(scene.kind === 'quote' ? 'video.scenes.quote' : 'video.scenes.text')}
        hint={t(scene.kind === 'quote' ? 'video.scenes.quoteHint' : 'video.scenes.textHint')}
      >
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            maxLength={BOARD_LIMITS.text}
            value={scene.text}
            onChange={(e) => onEdit({ text: e.target.value }, 'text')}
          />
        )}
      </Field>
      {shows ? (
        <Field label={t(pair ? `video.scenes.${pair}First` : 'video.scenes.step')}>
          {(p) => (
            <Select
              {...p}
              value={scene.step ?? ''}
              onChange={(e) => {
                const next = steps.find((s) => s.id === e.target.value);
                const shot = scene.shot === 'build' && !next?.page ? 'whole' : scene.shot;
                // What was chosen on the other screen isn't on this one.
                onEdit({ step: next?.id ?? null, shot, focus: null, cards: [], typed: '' }, 'step');
              }}
            >
              {scene.kind === 'title' ? <option value="">{t('video.scenes.noStep')}</option> : null}
              {steps.map((s, i) =>
                s.screen ? (
                  <option key={s.id} value={s.id}>
                    {t('video.scenes.stepN', { n: i + 1, text: s.caption.slice(0, 60) })}
                  </option>
                ) : null,
              )}
            </Select>
          )}
        </Field>
      ) : null}
      {pair ? (
        <Field label={t(`video.scenes.${pair}Second`)}>
          {(p) => (
            <Select
              {...p}
              value={scene.other ?? ''}
              onChange={(e) => onEdit({ other: e.target.value }, 'other')}
            >
              {scene.other ? null : <option value="">{t('video.pick.choose')}</option>}
              {steps.map((s, i) =>
                s.screen ? (
                  <option key={s.id} value={s.id}>
                    {t('video.scenes.stepN', { n: i + 1, text: s.caption.slice(0, 60) })}
                  </option>
                ) : null,
              )}
            </Select>
          )}
        </Field>
      ) : null}
      {scene.kind === 'compare' || scene.kind === 'features' ? (
        <Items scene={scene} onEdit={onEdit} />
      ) : null}
      {scene.kind === 'logos' || scene.kind === 'quote' ? (
        <Pictures
          demoId={demoId}
          kind={scene.kind === 'quote' ? 'photo' : 'logos'}
          images={scene.images}
          onChange={(images) => onEdit({ images }, '')}
        />
      ) : null}
      {scene.kind === 'screen' && scene.step && step?.page && recipient ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <Button variant="secondary" size="sm" onClick={() => setFilling(true)}>
            <SparkIcon />
            {t(samples?.[scene.step] ? 'video.samples.change' : 'video.samples.open')}
          </Button>
          <SamplesDialog
            open={filling}
            onOpenChange={setFilling}
            demo={demo}
            demoId={demoId}
            language={language}
            step={scene.step}
            mark={marks[scene.step] ?? ''}
            now={samples?.[scene.step]}
            recipient={recipient}
            onUse={(next) => onSamples(scene.step!, next)}
          />
        </div>
      ) : null}
      {scene.kind === 'screen' ? (
        <Field label={t('video.scenes.shot')} hint={t(`video.scenes.shotHint.${scene.shot}`)}>
          {(p) => (
            <Select
              {...p}
              value={scene.shot}
              onChange={(e) =>
                onEdit({ shot: possible.find((s) => s === e.target.value) ?? 'whole' }, 'shot')
              }
            >
              {possible.map((s) => (
                <option key={s} value={s}>
                  {t(`video.scenes.shots.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {scene.kind === 'screen' && scene.shot === 'type' && step?.types ? (
        step.page ? (
          <Field
            label={t('video.scenes.typed')}
            hint={t(step.types.known ? 'video.scenes.typedHint' : 'video.scenes.typedUnknown')}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={BOARD_LIMITS.typed}
                value={scene.typed}
                onChange={(e) => onEdit({ typed: e.target.value }, 'typed')}
              />
            )}
          </Field>
        ) : (
          <p className="text-sm text-muted">{t('video.scenes.typedPicture')}</p>
        )
      ) : null}
      {scene.kind === 'screen' && scene.step && pickable ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className={missing ? 'text-danger-ink' : 'text-muted'}>
            {scene.shot === 'cards'
              ? cards.length > 1
                ? t('video.pick.cardsNow', { names: cards.map((c) => c.name).join(', ') })
                : t('video.pick.noCards')
              : scene.focus
                ? t('video.pick.focusNow')
                : t(step?.spot ? 'video.pick.hotspotNow' : 'video.pick.noFocus')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!picture}
              onClick={() => setPicking(true)}
            >
              {t('video.pick.open')}
            </Button>
            {scene.shot === 'cards' && cards.length > 1 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onEdit(
                    {
                      text: cards
                        .map((c) => `${c.name}.`)
                        .join(' ')
                        .slice(0, BOARD_LIMITS.text),
                    },
                    'names',
                  )
                }
              >
                {t('video.pick.asWords')}
              </Button>
            ) : null}
          </div>
          {picture ? (
            <PickDialog
              open={picking}
              onOpenChange={setPicking}
              step={scene.step}
              picture={picture}
              found={found}
              kind={scene.shot === 'cards' ? 'cards' : 'focus'}
              cards={cards}
              focus={scene.focus}
              hotspot={!!step?.spot}
              onCards={(next) => onEdit({ cards: next }, 'cards')}
              onFocus={(next) => onEdit({ focus: next }, 'focus')}
            />
          ) : null}
        </div>
      ) : null}
      {scene.kind === 'end' ? (
        <Field label={t('video.scenes.button')}>
          {(p) => (
            <Input
              {...p}
              maxLength={BOARD_LIMITS.button}
              value={scene.button}
              onChange={(e) => onEdit({ button: e.target.value }, 'button')}
            />
          )}
        </Field>
      ) : null}
      <Field label={t('video.scenes.voice')} hint={t('video.scenes.voiceHint')}>
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            maxLength={BOARD_LIMITS.voiceText}
            value={scene.voice?.text ?? ''}
            onChange={(e) => {
              const text = e.target.value;
              const had = scene.voice ?? { assetId: null, seconds: 0, from: '' };
              onEdit({ voice: text ? { ...had, text } : null }, 'voice');
            }}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t(scene.kind === 'quote' ? 'video.scenes.who' : 'video.scenes.note')}>
          {(p) => (
            <Input
              {...p}
              maxLength={BOARD_LIMITS.note}
              value={scene.note}
              onChange={(e) => onEdit({ note: e.target.value }, 'note')}
            />
          )}
        </Field>
        <Field label={t('video.scenes.seconds')}>
          {(p) => (
            <Input
              {...p}
              type="number"
              min={1}
              max={BOARD_LIMITS.seconds}
              step={0.5}
              placeholder={t('video.scenes.auto')}
              value={seconds}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                const usable = n >= 1 && n <= BOARD_LIMITS.seconds;
                const next = Number.isNaN(n) ? null : usable ? n : scene.seconds;
                setTyped({ text: e.target.value, of: next });
                if (next !== scene.seconds) onEdit({ seconds: next }, 'seconds');
              }}
            />
          )}
        </Field>
      </div>
      {scene.kind === 'screen' || scene.kind === 'title' ? (
        <Field label={t('video.scenes.number')} hint={t('video.scenes.numberHint')}>
          {(p) => (
            <Input
              {...p}
              maxLength={BOARD_LIMITS.number}
              value={scene.number}
              onChange={(e) => onEdit({ number: e.target.value }, 'number')}
            />
          )}
        </Field>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={!onUp} onClick={() => onUp?.()}>
          {t('video.scenes.up')}
        </Button>
        <Button variant="secondary" size="sm" disabled={!onDown} onClick={() => onDown?.()}>
          {t('video.scenes.down')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto text-danger"
          disabled={!onRemove}
          onClick={() => onRemove?.()}
        >
          <TrashIcon />
          {t('video.scenes.remove')}
        </Button>
      </div>
    </div>
  );
}
