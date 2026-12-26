/**
 * The way through a demo. Without anything set, steps follow each other. A
 * step can lead somewhere else, or offer choices that each lead somewhere.
 *
 * Drafts may be unfinished (a choice without text, a link half typed, a step
 * that was deleted); `flowProblems` says what is wrong, and PublishableContent
 * refuses what would leave a viewer stuck.
 */
import { z } from 'zod';
import type { DemoContent } from './demo';

/**
 * Links in demos: https only, plus http://localhost for local development.
 * The server refuses localhost links when publishing in production.
 */
export function isAllowedLink(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return url.hostname.length > 0;
  return url.protocol === 'http:' && isLocalHostname(url.hostname);
}

export function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** Public ids of demos, as in their links. */
const DemoId = z
  .string()
  .max(32)
  .regex(/^[A-Za-z0-9_-]*$/);

export const Target = z.discriminatedUnion('to', [
  z.object({ to: z.literal('step'), step: z.string().max(64) }),
  z.object({ to: z.literal('end') }),
  /** Another published demo in the same workspace. */
  z.object({ to: z.literal('demo'), demo: DemoId }),
  z.object({ to: z.literal('url'), url: z.string().max(2000) }),
]);
export type Target = z.infer<typeof Target>;

export const Choice = z.object({
  id: z.string().min(1).max(64),
  text: z.string().max(80, 'validation.tooLong'),
  /** null = the step below. */
  target: Target.nullable(),
});
export type Choice = z.infer<typeof Choice>;

export type FlowProblem = {
  stepId: string;
  /** Which choice, if it is one. */
  choiceId?: string;
  code:
    | 'choice_text'
    | 'missing_step'
    | 'missing_demo'
    | 'bad_link'
    /** No way leads to this step. */
    | 'unreachable'
    /** From here the viewer can only go round, never to the end or away. */
    | 'dead_end';
  /** True when the demo can't be published like this. */
  stops: boolean;
};

type Flow = Pick<DemoContent, 'steps'>;
type FlowStep = Flow['steps'][number];

/** Every way on from a step. A step with choices still has its hotspot, if there is one. */
export function waysOn(step: FlowStep): { target: Target | null; choice: Choice | null }[] {
  const links = step.page?.links ?? [];
  // Whoever explores goes on by the page's own links only.
  const alone = step.choices.length > 0 || (step.page && !step.page.guide && links.length > 0);
  const own =
    !alone || (step.hotspot && step.hotspot.style !== 'spotlight' && step.page?.guide !== false)
      ? [{ target: step.next, choice: null }]
      : [];
  return [
    ...own,
    ...links.map(({ target }) => ({ target, choice: null })),
    ...step.choices.map((choice) => ({ target: choice.target, choice })),
  ];
}

/** Whether steps do anything other than follow each other. */
export function hasBranches(content: Flow): boolean {
  return content.steps.some(
    (s) => s.next !== null || s.choices.length > 0 || !!s.page?.links.length,
  );
}

/** Where a way leads: a step's id, 'end', 'away' (another demo or site), or null if it is broken. */
export function destination(
  content: Flow,
  index: number,
  target: Target | null,
): string | 'end' | 'away' | null {
  if (!target) return content.steps[index + 1]?.id ?? 'end';
  if (target.to === 'end') return 'end';
  if (target.to === 'step')
    return content.steps.some((s) => s.id === target.step) ? target.step : null;
  if (target.to === 'demo') return target.demo ? 'away' : null;
  return isAllowedLink(target.url.trim()) ? 'away' : null;
}

export function flowProblems(content: Flow): FlowProblem[] {
  const { steps } = content;
  const problems: FlowProblem[] = [];
  const leadsTo = new Map<string, Set<string>>();
  steps.forEach((step, index) => {
    const to = new Set<string>();
    leadsTo.set(step.id, to);
    for (const { target, choice } of waysOn(step)) {
      const where = { stepId: step.id, ...(choice ? { choiceId: choice.id } : {}) };
      if (choice && !choice.text.trim())
        problems.push({ ...where, code: 'choice_text', stops: true });
      const end = destination(content, index, target);
      if (end) to.add(end);
      else
        problems.push({
          ...where,
          code:
            target!.to === 'step'
              ? 'missing_step'
              : target!.to === 'demo'
                ? 'missing_demo'
                : 'bad_link',
          stops: true,
        });
    }
  });
  if (!steps.length) return problems;

  const reached = new Set<string>([steps[0]!.id]);
  for (const id of reached)
    for (const to of leadsTo.get(id) ?? []) if (leadsTo.has(to)) reached.add(to);

  // Backwards from every way out.
  const canLeave = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, to] of leadsTo)
      if (
        !canLeave.has(id) &&
        [...to].some((t) => t === 'end' || t === 'away' || canLeave.has(t))
      ) {
        canLeave.add(id);
        grew = true;
      }
  }
  const broken = new Set(problems.map((p) => p.stepId));
  for (const { id } of steps) {
    if (!reached.has(id)) problems.push({ stepId: id, code: 'unreachable', stops: false });
    else if (!canLeave.has(id) && !broken.has(id))
      problems.push({ stepId: id, code: 'dead_end', stops: false });
  }
  return problems;
}

/** What a new step has besides its picture and caption. */
export const plainStep = {
  kind: 'image' as const,
  heading: '',
  caption: '',
  hotspot: null,
  video: null,
  buttonText: null,
  form: null,
  next: null,
  choices: [] as Choice[],
  voice: null,
  page: null,
};

// ---------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------

export type MapNode = {
  /** The first step's id, 'end', or 'away:<n>'. */
  id: string;
  /** Steps shown as one box: a stretch without branches in or out. */
  steps: string[];
  target?: Target;
  column: number;
  row: number;
  unreachable: boolean;
};
export type MapEdge = { from: string; to: string; choices: string[] };
export type FlowMap = { nodes: MapNode[]; edges: MapEdge[]; columns: number; rows: number };

/** Lays the demo out from left to right. Stretches of ordinary steps become one box. */
export function flowMap(content: Flow): FlowMap {
  const { steps } = content;
  const ways: { from: string; to: string; choice: string | null }[] = [];
  const away: Target[] = [];
  steps.forEach((step, index) => {
    for (const { target, choice } of waysOn(step)) {
      let to = destination(content, index, target);
      if (!to) continue;
      if (to === 'away') {
        const same = JSON.stringify(target);
        let n = away.findIndex((t) => JSON.stringify(t) === same);
        if (n < 0) n = away.push(target!) - 1;
        to = `away:${n}`;
      }
      ways.push({ from: step.id, to, choice: choice ? choice.text : null });
    }
  });
  const into = new Map<string, number>();
  for (const w of ways) into.set(w.to, (into.get(w.to) ?? 0) + 1);

  // Join a step to the one before it when that is the only way in and out.
  const nodeOf = new Map<string, MapNode>();
  const nodes: MapNode[] = [];
  steps.forEach((step, i) => {
    const before = steps[i - 1];
    const joins =
      before &&
      step.kind !== 'chapter' &&
      into.get(step.id) === 1 &&
      ways.filter((w) => w.from === before.id).length === 1 &&
      ways.some((w) => w.from === before.id && w.to === step.id);
    const node = joins ? nodeOf.get(before.id)! : null;
    if (node) node.steps.push(step.id);
    else nodes.push({ id: step.id, steps: [step.id], column: -1, row: 0, unreachable: false });
    nodeOf.set(step.id, node ?? nodes.at(-1)!);
  });
  const other = (id: string, target?: Target) => {
    const node: MapNode = { id, steps: [], column: -1, row: 0, unreachable: false };
    if (target) node.target = target;
    nodes.push(node);
    nodeOf.set(id, node);
  };
  away.forEach((target, n) => other(`away:${n}`, target));
  if (steps.length) other('end');

  const edges: MapEdge[] = [];
  for (const w of ways) {
    const from = nodeOf.get(w.from)!;
    const to = nodeOf.get(w.to)!;
    if (from === to && from.steps.indexOf(w.to) === from.steps.indexOf(w.from) + 1) continue;
    let edge = edges.find((e) => e.from === from.id && e.to === to.id);
    if (!edge) edges.push((edge = { from: from.id, to: to.id, choices: [] }));
    if (w.choice) edge.choices.push(w.choice);
  }

  // Columns: how few boxes away from the start.
  const queue = nodes.slice(0, 1);
  if (queue[0]) queue[0].column = 0;
  for (const node of queue)
    for (const e of edges)
      if (e.from === node.id) {
        const to = nodeOf.get(e.to)!;
        if (to.column < 0) {
          to.column = node.column + 1;
          queue.push(to);
        }
      }
  const rows = new Map<number, number>();
  const place = (node: MapNode) => {
    node.row = rows.get(node.column) ?? 0;
    rows.set(node.column, node.row + 1);
  };
  for (const node of queue) place(node);
  const lowest = Math.max(0, ...rows.values());
  nodes
    .filter((n) => n.column < 0)
    .forEach((node, i) => {
      node.unreachable = true;
      node.column = i;
      node.row = lowest;
    });
  return {
    nodes,
    edges,
    columns: Math.max(0, ...nodes.map((n) => n.column + 1)),
    rows: Math.max(0, ...nodes.map((n) => n.row + 1)),
  };
}
