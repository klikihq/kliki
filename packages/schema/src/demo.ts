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
import { Choice, flowProblems, isAllowedLink, Target } from './flow';
import { DemoForm, FORM_LIMITS, formProblem, Variable, variablesIn } from './forms';
import { StepPage } from './page';
import { DemoLanguage, LanguageCode, TRANSLATION_LIMITS } from './translation';

export const DEMO_FORMAT_VERSION = 7;

export const DEMO_LIMITS = {
  steps: 300,
  title: 120,
  caption: 1000,
  buttonText: 40,
  heading: 120,
  choices: 6,
  /** Seconds of voiceover for one step. */
  voiceSeconds: 120,
  voiceText: 2000,
  /** Seconds of film in one step. */
  videoSeconds: 300,
  videoBytes: 64 * 1024 * 1024,
  endMessage: 500,
  url: 2000,
  autoplayMin: 2,
  autoplayMax: 30,
} as const;

const Percent = z.number().min(0).max(100);
const Id = z.string().min(1).max(64);
export const AssetId = z.uuid();

/** The ways to say "click here". */
export const clickStyles = ['pulse', 'ring', 'box'] as const;
/** A spotlight only shows something: the rest is dimmed, and the Next button leads on. */
export const hotspotStyles = [...clickStyles, 'spotlight'] as const;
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
    /** On a saved page: the element it belongs to, wherever that ends up. */
    k: z.number().int().min(0).nullable().optional(),
  })
  .refine((h) => h.x + h.w <= 100.001 && h.y + h.h <= 100.001, 'demo.hotspotOutside');
export type Hotspot = z.infer<typeof Hotspot>;

export const Link = z.string().trim().max(DEMO_LIMITS.url).refine(isAllowedLink, 'demo.badLink');

const Sound = z.object({
  assetId: AssetId,
  seconds: z
    .number()
    .positive()
    .max(DEMO_LIMITS.voiceSeconds + 1),
  /** When each sentence is said, in seconds. Empty for a recording. */
  cues: z
    .array(
      z.object({ at: z.number().min(0).max(1000), text: z.string().max(DEMO_LIMITS.voiceText) }),
    )
    .max(300)
    .default([]),
  /** For speech made from text: fingerprint of the words that are said. */
  from: z.string().max(16).nullable().default(null),
});
export type Sound = z.infer<typeof Sound>;

/** What explains a step aloud. Its words are always there to read as well. */
export const Voice = Sound.extend({
  text: z.string().max(DEMO_LIMITS.voiceText, 'validation.tooLong'),
  /** The same in other languages, by language code. Their words are in the translations. */
  langs: z.record(LanguageCode, Sound).default({}),
});
export type Voice = z.infer<typeof Voice>;
export type VoiceInput = z.input<typeof Voice>;

/**
 * A clip that plays in a step. The step's picture is its last moment: it stands in for the
 * clip in lists and wherever nothing moves.
 */
export const Video = z.object({
  assetId: AssetId,
  seconds: z
    .number()
    .positive()
    .max(DEMO_LIMITS.videoSeconds + 1),
  width: z.number().int().min(16).max(4096),
  height: z.number().int().min(16).max(4096),
  sound: z.boolean(),
  /** What is said in it, to read. */
  text: z.string().max(DEMO_LIMITS.voiceText, 'validation.tooLong').default(''),
});
export type Video = z.infer<typeof Video>;

/** A saved page that was put away, with the hotspot it had. */
export const PageAside = StepPage.extend({ spot: Hotspot.nullable().default(null) });
export type PageAside = z.infer<typeof PageAside>;

export const stepKinds = ['image', 'chapter'] as const;
export type StepKind = (typeof stepKinds)[number];

export const Step = z
  .object({
    id: Id,
    /** A screenshot, or a title screen that opens a chapter. */
    kind: z.enum(stepKinds),
    /** Only a chapter may do without a picture. */
    assetId: AssetId.nullable(),
    /** The title of a chapter. */
    heading: z.string().max(DEMO_LIMITS.heading, 'validation.tooLong').default(''),
    caption: z.string().max(DEMO_LIMITS.caption, 'validation.tooLong'),
    hotspot: Hotspot.nullable(),
    /** Text of the "next" button. null = the default wording. */
    buttonText: z.string().max(DEMO_LIMITS.buttonText, 'validation.tooLong').nullable(),
    /** Questions shown with this step. The defaults also read older content. */
    form: DemoForm.nullable().default(null),
    /** Where the next button and the hotspot lead. null = the step below. */
    next: Target.nullable().default(null),
    /** Buttons shown instead of the next button, each with its own way on. */
    choices: z.array(Choice).max(DEMO_LIMITS.choices).default([]),
    voice: Voice.nullable().default(null),
    /** A saved web page, shown instead of the picture. The picture stays for lists and previews. */
    page: StepPage.nullable().default(null),
    /**
     * The saved page while the picture is shown by choice, so there is a way back to it.
     * Only for the editor: it is in nothing that viewers get. Left out where there is none.
     */
    pageAside: PageAside.optional(),
    video: Video.nullable().default(null),
  })
  .refine((s) => !s.video || s.assetId !== null, 'demo.noImage')
  .refine((s) => s.kind === 'chapter' || s.assetId !== null || s.page !== null, 'demo.noImage');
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

/** Drawn around every picture. A phone that is no particular one. */
export const deviceFrames = ['none', 'phone'] as const;
export type DeviceFrame = (typeof deviceFrames)[number];

export const DemoSettings = z.object({
  autoplay: z.boolean(),
  autoplaySeconds: z.number().int().min(DEMO_LIMITS.autoplayMin).max(DEMO_LIMITS.autoplayMax),
  frame: z.enum(deviceFrames).default('none'),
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
  /** The language the texts above are written in. */
  language: LanguageCode.default('en'),
  translations: z
    .array(DemoLanguage)
    .max(TRANSLATION_LIMITS.languages)
    .refine((list) => new Set(list.map((l) => l.lang)).size === list.length)
    .default([]),
});
export type DemoContent = z.infer<typeof DemoContent>;

/** Names used as {{name}} in the demo's texts, or filled by its forms. */
export function usedVariables(
  content: Pick<DemoContent, 'steps' | 'end'> & Partial<Pick<DemoContent, 'translations'>>,
): string[] {
  const forms = [...content.steps.map((s) => s.form), content.end.form];
  const names = variablesIn([
    ...content.steps.flatMap((s) => [
      s.heading,
      s.caption,
      s.buttonText,
      s.form?.title,
      s.voice?.text,
      s.video?.text,
      ...s.choices.map((c) => c.text),
    ]),
    content.end.message,
    content.end.button?.text,
    content.end.form?.title,
    ...(content.translations ?? []).flatMap((l) => Object.values(l.texts).map((x) => x.text)),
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
  }, 'demo.variableFallback')
  .refine((c) => !flowProblems(c).some((p) => p.stops), 'demo.brokenPath')
  // People who can't hear it, or keep the sound off, must be able to read it.
  .refine((c) => c.steps.every((s) => !s.voice || s.voice.text.trim()), 'demo.voiceText')
  .refine(
    (c) => c.steps.every((s) => !s.video?.sound || s.voice || s.video.text.trim()),
    'demo.voiceText',
  );

export const defaultSettings: DemoSettings = { autoplay: false, autoplaySeconds: 5, frame: 'none' };
export const defaultEnd: EndScreen = { message: '', button: null, form: null };

export function emptyContent(title = ''): DemoContent {
  return {
    title,
    steps: [],
    end: { ...defaultEnd },
    settings: { ...defaultSettings },
    variables: [],
    language: 'en',
    translations: [],
  };
}

/** Every file a demo refers to (pictures and recordings), in step order, without repeats. */
export function contentAssetIds(content: Pick<DemoContent, 'steps'>): string[] {
  return [
    ...new Set([
      ...imageAssetIds(content),
      ...voiceAssetIds(content),
      ...pageAssetIds(content),
      ...videoAssetIds(content),
      ...content.steps.flatMap((s) => (s.pageAside ? pageAndPictures(s.pageAside) : [])),
    ]),
  ];
}

/** A saved page and the pictures that were put into it. */
export const pageAndPictures = (page: StepPage): string[] => [
  page.assetId,
  ...page.edits.flatMap((e) => (e.type === 'image' ? [e.assetId] : [])),
];

export const imageAssetIds = (content: Pick<DemoContent, 'steps'>): string[] =>
  content.steps.flatMap((s) => [
    ...(s.assetId ? [s.assetId] : []),
    ...(s.page?.edits.flatMap((e) => (e.type === 'image' ? [e.assetId] : [])) ?? []),
  ]);

export const pageAssetIds = (content: Pick<DemoContent, 'steps'>): string[] =>
  content.steps.flatMap((s) => (s.page ? [s.page.assetId] : []));

/** The audio of a step in every language it has. */
export const voiceSounds = (voice: Voice | null): Sound[] =>
  voice ? [voice, ...Object.values(voice.langs ?? {})] : [];

export const voiceAssetIds = (content: Pick<DemoContent, 'steps'>): string[] =>
  content.steps.flatMap((s) => voiceSounds(s.voice).map((sound) => sound.assetId));

export const videoAssetIds = (content: Pick<DemoContent, 'steps'>): string[] =>
  content.steps.flatMap((s) => (s.video ? [s.video.assetId] : []));
