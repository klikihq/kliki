'use client';

import {
  BOARD_LIMITS,
  newScene,
  shots,
  type Board,
  type Plan,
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
  Textarea,
  TrashIcon,
} from '@kliki/ui';
import { useState } from 'react';
import { useT } from '@/components/i18n';
import type { DemoFacts } from './material';
import { PickDialog, type Picture } from './pick';

type Props = {
  board: Board;
  plan: Plan | null;
  steps: StepAbout[];
  chosen: string | null;
  facts: DemoFacts;
  picture: Picture | null;
  onChoose: (id: string | null) => void;
  /** `of` names what is changed, so typing is undone as one. */
  onChange: (board: Board, of: string) => void;
};

export function Scenes({ board, plan, steps, chosen, facts, picture, onChoose, onChange }: Props) {
  const t = useT();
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
            shot: step!.clicked ? 'click' : step!.cards?.length ? 'cards' : 'whole',
          })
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
                  steps={steps}
                  facts={facts}
                  picture={picture}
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
          {(['screen', 'title', 'end'] as const).map((kind) => (
            <MenuItem
              key={kind}
              disabled={kind === 'screen' && !screens.length}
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

function SceneForm({
  scene,
  steps,
  facts,
  picture,
  onEdit,
  onUp,
  onDown,
  onRemove,
}: {
  scene: Scene;
  steps: StepAbout[];
  facts: DemoFacts;
  picture: Picture | null;
  onEdit: (more: Partial<Scene>, of: string) => void;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onRemove: (() => void) | null;
}) {
  const t = useT();
  const step = steps.find((s) => s.id === scene.step);
  const possible = shots.filter((s) => s !== 'build' || step?.page);
  const [picking, setPicking] = useState(false);
  const found = scene.step ? facts.found(scene.step) : undefined;
  /** What steps out when nobody chose. */
  const best = found?.groups[0] ?? [];
  const cards = scene.cards.length ? scene.cards : best;
  const pickable = scene.shot !== 'whole' && scene.shot !== 'build';
  const missing = scene.shot === 'cards' ? cards.length < 2 : !scene.focus && !step?.spot;
  // Typed freely; only a usable number changes the video.
  const [seconds, setSeconds] = useState(scene.seconds === null ? '' : String(scene.seconds));
  return (
    <div className="flex flex-col gap-4 border-t border-line p-3">
      <Field label={t('video.scenes.text')} hint={t('video.scenes.textHint')}>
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
      {scene.kind !== 'end' ? (
        <Field label={t('video.scenes.step')}>
          {(p) => (
            <Select
              {...p}
              value={scene.step ?? ''}
              onChange={(e) => {
                const next = steps.find((s) => s.id === e.target.value);
                const shot = scene.shot === 'build' && !next?.page ? 'whole' : scene.shot;
                // What was chosen on the other screen isn't on this one.
                onEdit({ step: next?.id ?? null, shot, focus: null, cards: [] }, 'step');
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
        <Field label={t('video.scenes.note')}>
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
                setSeconds(e.target.value);
                const n = e.target.valueAsNumber;
                if (Number.isNaN(n)) onEdit({ seconds: null }, 'seconds');
                else if (n >= 1 && n <= BOARD_LIMITS.seconds) onEdit({ seconds: n }, 'seconds');
              }}
            />
          )}
        </Field>
      </div>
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
