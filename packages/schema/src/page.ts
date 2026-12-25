/**
 * Steps that show a saved copy of a web page instead of a picture. The copy is a
 * file of its own; a demo only says which one, and what was changed in it.
 * Elements are named by their number in the copy (`k`).
 */
import { z } from 'zod';
import { Target } from './flow';

export const PAGE_EDIT_LIMITS = { edits: 2000, links: 200, text: 5000 } as const;

const Element = z.number().int().min(0).max(1_000_000);
export const pageLabels = ['placeholder', 'value', 'alt', 'title', 'aria-label', 'label'] as const;
export type PageLabel = (typeof pageLabels)[number];

export const PageEdit = z.discriminatedUnion('type', [
  /** New words for the n-th text directly inside an element. */
  z.object({
    type: z.literal('text'),
    k: Element,
    n: z.number().int().min(0).max(100_000),
    text: z.string().max(PAGE_EDIT_LIMITS.text, 'validation.tooLong'),
  }),
  /** New words for something the browser shows or reads out by itself. */
  z.object({
    type: z.literal('label'),
    k: Element,
    name: z.enum(pageLabels),
    text: z.string().max(PAGE_EDIT_LIMITS.text, 'validation.tooLong'),
  }),
  z.object({ type: z.literal('image'), k: Element, assetId: z.uuid() }),
  z.object({ type: z.literal('hide'), k: Element }),
]);
export type PageEdit = z.infer<typeof PageEdit>;

/** Clicking this element leads somewhere. */
export const PageLink = z.object({ k: Element, target: Target });
export type PageLink = z.infer<typeof PageLink>;

export const StepPage = z.object({
  assetId: z.uuid(),
  edits: z.array(PageEdit).max(PAGE_EDIT_LIMITS.edits, 'demo.tooManyEdits').default([]),
  links: z.array(PageLink).max(PAGE_EDIT_LIMITS.links, 'demo.tooManyLinks').default([]),
  /** false = the viewer explores: no spot is pointed out, only links lead on. */
  guide: z.boolean().default(true),
});
export type StepPage = z.infer<typeof StepPage>;

/** One entry per thing that can be changed, so a later change takes the place of an earlier one. */
export const editKey = (e: PageEdit): string =>
  `${e.type}|${e.k}${e.type === 'text' ? `|${e.n}` : e.type === 'label' ? `|${e.name}` : ''}`;
export const linkKey = (k: number) => `link|${k}`;
