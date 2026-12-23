/**
 * The demo format: what a demo contains, independent of how it is stored.
 *
 * The editor keeps drafts in a Yjs document (see @kliki/doc); published
 * versions and exported files store this plain JSON shape. Images are
 * referenced by asset id and never embedded here, except in exported files.
 *
 * Documented in docs/demo-format.md. Changing a shape means a new
 * DEMO_FORMAT_VERSION and a migration in ./demo-file.ts.
 */
import { z } from 'zod';
import { DemoForm, FORM_LIMITS, formProblem, Variable, variablesIn } from './forms';

export const DEMO_FORMAT_VERSION = 2;

export const DEMO_LIMITS = {
  steps: 300,
  title: 120,
  caption: 1000,
  buttonText: 40,
  endMessage: 500,
  url: 2000,
  autoplayMin: 2,
  autoplayMax: 30,
} as const;

const Percent = z.number().min(0).max(100);
const Id = z.string().min(1).max(64);
export const AssetId = z.uuid();

export const hotspotStyles = ['pulse', 'ring', 'box'] as const;
export const HotspotStyle = z.enum(hotspotStyles);
export type HotspotStyle = z.infer<typeof HotspotStyle>;

export const captionSides = ['auto', 'top', 'bottom', 'left', 'right'] as const;
export const CaptionSide = z.enum(captionSides);
export type CaptionSide = z.infer<typeof CaptionSide>;

/** Position and size in percent of the image, so it survives any display size. */
export const Hotspot = z
  .object({
    x: Percent,
    y: Percent,
    w: z.number().min(0.5).max(100),
    h: z.number().min(0.5).max(100),
    /** null = the workspace theme's style. */
    style: HotspotStyle.nullable(),
    side: CaptionSide,
  })
  .refine((h) => h.x + h.w <= 100.001 && h.y + h.h <= 100.001, 'demo.hotspotOutside');
export type Hotspot = z.infer<typeof Hotspot>;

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

export const Link = z.string().trim().max(DEMO_LIMITS.url).refine(isAllowedLink, 'demo.badLink');

export const Step = z.object({
  id: Id,
  kind: z.literal('image'),
  assetId: AssetId,
  caption: z.string().max(DEMO_LIMITS.caption, 'validation.tooLong'),
  hotspot: Hotspot.nullable(),
  /** Text of the "next" button. null = the default wording. */
  buttonText: z.string().max(DEMO_LIMITS.buttonText, 'validation.tooLong').nullable(),
  /** Questions shown with this step. The defaults also read version 1 content. */
  form: DemoForm.nullable().default(null),
});
export type Step = z.infer<typeof Step>;

export const EndScreen = z.object({
  message: z.string().max(DEMO_LIMITS.endMessage, 'validation.tooLong'),
  /** A call to action. null = only "Restart". */
  button: z
    .object({
      text: z.string().trim().min(1).max(DEMO_LIMITS.buttonText, 'validation.tooLong'),
      url: Link,
    })
    .nullable(),
  form: DemoForm.nullable().default(null),
});
export type EndScreen = z.infer<typeof EndScreen>;

export const DemoSettings = z.object({
  autoplay: z.boolean(),
  autoplaySeconds: z.number().int().min(DEMO_LIMITS.autoplayMin).max(DEMO_LIMITS.autoplayMax),
});
export type DemoSettings = z.infer<typeof DemoSettings>;

/** A draft may be empty; anything published needs at least one step. */
export const DemoContent = z.object({
  title: z.string().max(DEMO_LIMITS.title, 'validation.tooLong'),
  steps: z.array(Step).max(DEMO_LIMITS.steps, 'demo.tooManySteps'),
  end: EndScreen,
  settings: DemoSettings,
  /** Every variable used in the demo, with what to show when it has no value. */
  variables: z.array(Variable).max(FORM_LIMITS.variables).default([]),
});
export type DemoContent = z.infer<typeof DemoContent>;

/** Names used as {{name}} in the demo's texts, or filled by its forms. */
export function usedVariables(content: Pick<DemoContent, 'steps' | 'end'>): string[] {
  const forms = [...content.steps.map((s) => s.form), content.end.form];
  const names = variablesIn([
    ...content.steps.flatMap((s) => [s.caption, s.buttonText, s.form?.title]),
    content.end.message,
    content.end.button?.text,
    content.end.form?.title,
  ]);
  const filled = forms.flatMap(
    (f) => f?.fields.flatMap((x) => (x.variable ? [x.variable] : [])) ?? [],
  );
  return [...new Set([...names, ...filled])];
}

export const PublishableContent = DemoContent.extend({
  steps: z.array(Step).min(1, 'demo.noSteps').max(DEMO_LIMITS.steps, 'demo.tooManySteps'),
})
  .refine((c) => new Set(c.steps.map((s) => s.id)).size === c.steps.length, 'demo.duplicateStep')
  .refine(
    (c) => [...c.steps.map((s) => s.form), c.end.form].every((f) => !f || !formProblem(f)),
    'demo.formIncomplete',
  )
  .refine((c) => {
    const ready = new Set(c.variables.filter((v) => v.fallback.trim()).map((v) => v.name));
    return usedVariables(c).every((name) => ready.has(name));
  }, 'demo.variableFallback');

export const defaultSettings: DemoSettings = { autoplay: false, autoplaySeconds: 5 };
export const defaultEnd: EndScreen = { message: '', button: null, form: null };

export function emptyContent(title = ''): DemoContent {
  return {
    title,
    steps: [],
    end: { ...defaultEnd },
    settings: { ...defaultSettings },
    variables: [],
  };
}

/** Every asset a demo refers to, in step order, without repeats. */
export function contentAssetIds(content: Pick<DemoContent, 'steps'>): string[] {
  return [...new Set(content.steps.map((s) => s.assetId))];
}
