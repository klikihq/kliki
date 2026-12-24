'use client';

import type { DraftStep } from '@kliki/doc';
import { flowMap, type FlowProblem, type MapNode } from '@kliki/schema';
import { Button, cn, Dialog, DialogContent } from '@kliki/ui';
import { useMemo } from 'react';
import { useT } from '@/components/i18n';
import type { LinkableDemo } from './flow-section';

/** The gap leaves room for the text of a choice. */
const BOX = { w: 150, h: 60, gapX: 120, gapY: 28 };
const short = (texts: string[]) => {
  const text = texts[0]!.length > 16 ? `${texts[0]!.slice(0, 15).trimEnd()}…` : texts[0]!;
  return texts.length > 1 ? `${text} +${texts.length - 1}` : text;
};
const left = (n: MapNode) => 12 + n.column * (BOX.w + BOX.gapX);
const top = (n: MapNode) => 12 + n.row * (BOX.h + BOX.gapY);

/** From one box to another. Ways back run underneath, so they read as loops. */
function path(from: MapNode, to: MapNode): string {
  if (to.column > from.column) {
    const [x1, y1] = [left(from) + BOX.w, top(from) + BOX.h / 2];
    const [x2, y2] = [left(to) - 6, top(to) + BOX.h / 2];
    const bend = (x2 - x1) / 2;
    return `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
  }
  const [x1, y1] = [left(from) + BOX.w * 0.7, top(from) + BOX.h];
  const [x2, y2] = [left(to) + BOX.w * 0.3, top(to) + BOX.h + 6];
  const low = Math.max(y1, y2) + BOX.gapY;
  return `M${x1} ${y1} C${x1} ${low} ${x2} ${low} ${x2} ${y2}`;
}

/** The ways through a demo, with everything that needs a look. */
export function MapDialog({
  open,
  onOpenChange,
  steps,
  problems,
  demos,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  steps: DraftStep[];
  problems: FlowProblem[];
  demos: LinkableDemo[];
  onSelect: (id: string | 'end') => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('flow.map')}
        description={t('flow.mapIntro')}
        closeLabel={t('common.close')}
        className="max-w-5xl"
      >
        {steps.length ? (
          <MapView
            steps={steps}
            problems={problems}
            demos={demos}
            onSelect={(id) => {
              onOpenChange(false);
              onSelect(id);
            }}
          />
        ) : (
          <p className="text-muted">{t('flow.mapEmpty')}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MapView({
  steps,
  problems,
  demos,
  onSelect,
}: {
  steps: DraftStep[];
  problems: FlowProblem[];
  demos: LinkableDemo[];
  onSelect: (id: string | 'end') => void;
}) {
  const t = useT();
  const map = useMemo(() => flowMap({ steps }), [steps]);
  const number = new Map(steps.map((s, i) => [s.id, i + 1]));
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const width = 24 + map.columns * (BOX.w + BOX.gapX) - BOX.gapX;
  const height = 24 + map.rows * (BOX.h + BOX.gapY);

  const name = (node: MapNode): string => {
    if (node.id === 'end') return t('editor.endScreen');
    if (node.target?.to === 'url') {
      try {
        return new URL(node.target.url).hostname;
      } catch {
        return node.target.url;
      }
    }
    if (node.target?.to === 'demo') {
      const id = node.target.demo;
      return demos.find((d) => d.publicId === id)?.title || t('flow.demo');
    }
    const from = number.get(node.steps[0]!)!;
    return node.steps.length > 1
      ? t('flow.stepsN', { from, to: number.get(node.steps.at(-1)!)! })
      : t('flow.stepN', { n: from });
  };
  const detail = (node: MapNode): string => {
    if (node.target) return t('flow.away');
    const first = steps.find((s) => s.id === node.steps[0]);
    return first ? first.heading || first.caption : '';
  };
  const waysFrom = (node: MapNode) =>
    map.edges
      .filter((e) => e.from === node.id)
      .map((e) => `${e.choices.length ? `${e.choices.join(', ')}: ` : ''}${name(byId.get(e.to)!)}`)
      .join('; ');

  return (
    <div className="flex flex-col gap-5">
      <div
        className="overflow-auto rounded-xl border border-line bg-surface"
        tabIndex={0}
        role="region"
        aria-label={t('flow.map')}
      >
        <div className="relative" style={{ width, height }}>
          <svg
            width={width}
            height={height}
            aria-hidden="true"
            className="absolute inset-0 text-muted"
          >
            <defs>
              <marker
                id="map-arrow"
                viewBox="0 0 8 8"
                refX="6"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0 0L8 4L0 8z" fill="currentColor" />
              </marker>
            </defs>
            {map.edges.map((e) => {
              const [from, to] = [byId.get(e.from)!, byId.get(e.to)!];
              const ahead = to.column > from.column;
              return (
                <g key={`${e.from} ${e.to}`}>
                  <path
                    d={path(from, to)}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    markerEnd="url(#map-arrow)"
                  />
                  {e.choices.length ? (
                    <text
                      x={ahead ? left(to) - 12 : left(to) + BOX.w * 0.3 + 8}
                      y={ahead ? top(to) + BOX.h / 2 - 7 : top(to) + BOX.h + 16}
                      textAnchor={ahead ? 'end' : 'start'}
                      className="fill-ink stroke-surface stroke-[4px] text-xs [paint-order:stroke]"
                    >
                      {short(e.choices)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
          {map.nodes.map((node) => {
            const trouble = node.steps.some((id) => problems.some((p) => p.stepId === id));
            const style = { left: left(node), top: top(node), width: BOX.w, height: BOX.h };
            const box = cn(
              'absolute flex flex-col justify-center overflow-hidden rounded-lg border bg-paper px-3 text-left text-xs',
              trouble ? 'border-2 border-danger' : 'border-line',
              node.unreachable && 'border-dashed',
              !node.steps.length && 'rounded-full px-5',
            );
            const content = (
              <>
                <span className="truncate text-sm font-medium">{name(node)}</span>
                <span className="truncate text-muted">
                  {node.unreachable ? t('flow.unreachable') : detail(node)}
                </span>
                {waysFrom(node) ? (
                  <span className="sr-only">
                    {t('flow.choiceLeads')} {waysFrom(node)}
                  </span>
                ) : null}
              </>
            );
            if (node.target)
              return (
                <div key={node.id} className={box} style={style}>
                  {content}
                </div>
              );
            return (
              <button
                key={node.id}
                type="button"
                className={cn(box, 'hover:border-ink')}
                style={style}
                onClick={() => onSelect(node.steps[0] ?? 'end')}
              >
                {content}
              </button>
            );
          })}
        </div>
      </div>
      <section>
        <h3 className="font-semibold">{t('flow.check')}</h3>
        {problems.length ? (
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {problems.map((p, i) => {
              const n = number.get(p.stepId)!;
              return (
                <li key={i} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">{t(`flow.problems.${p.code}`, { n })}</span>
                  <Button variant="secondary" size="sm" onClick={() => onSelect(p.stepId)}>
                    {t('flow.goTo', { n })}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">{t('flow.allGood')}</p>
        )}
      </section>
    </div>
  );
}
