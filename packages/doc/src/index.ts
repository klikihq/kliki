/**
 * The editor's data model: one Yjs document per demo.
 *
 * Layout (version 1)
 *   meta:  Y.Map   title (Y.Text), endMessage (Y.Text), endButtonText, endButtonUrl,
 *                  autoplay, autoplaySeconds, frame, version,
 *                  endForm (plain object or null), variables (plain object: name -> fallback)
 *   steps: Y.Map   step id -> Y.Map { id, order, kind, assetId, caption (Y.Text),
 *                                     hotspot, form (plain objects or null), buttonText,
 *                                     heading (Y.Text), next, choices, voice, video (plain objects),
 *                                     page { assetId, guide } or null, and with it
 *                                     pageEdits: Y.Map  see editKey and linkKey -> edit or link,
 *                                     pageAside { assetId, guide, spot }: the page while the
 *                                     picture is shown instead; pageEdits are its own then }
 *   translations: Y.Map "<lang>" -> true, "<lang>|<text key>" -> { text, from }
 *
 * Steps are keyed by id and sorted by `order` (see ./order.ts), so moving one
 * never recreates it. Text that people type is Y.Text, so it merges letter by
 * letter once live co-editing arrives. Images are only referenced by asset id.
 *
 * Every change goes through the functions below, each in one transaction,
 * so one undo step undoes one action.
 */
import {
  DEMO_LIMITS,
  DemoContent,
  defaultSettings,
  deviceFrames,
  FORM_LIMITS,
  isAllowedLink,
  editKey,
  linkKey,
  pageAndPictures,
  PAGE_EDIT_LIMITS,
  fingerprint,
  plainStep,
  playerWords,
  textFields,
  TRANSLATION_LIMITS,
  usedVariables,
  type Choice,
  type DemoLanguage,
  type Target,
  type TextField,
  type Translation,
  type Video,
  type Voice,
  type VoiceInput,
  type DemoForm,
  type DemoSettings,
  type Hotspot,
  type PageAside,
  type PageEdit,
  type PageLink,
  type StepPage,
  type Step,
  voiceSounds,
} from '@kliki/schema';
import * as Y from 'yjs';
import { compareOrder, keysBetween } from './order';

export { Y };
export { keyBetween, keysBetween, compareOrder } from './order';

export const DOC_VERSION = 1;

type StepMap = Y.Map<unknown>;

export function metaMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('meta');
}

/** Flat, so two people translating different texts never overwrite each other. */
function translationsMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('translations');
}

export function stepsMap(doc: Y.Doc): Y.Map<StepMap> {
  return doc.getMap('steps') as Y.Map<StepMap>;
}

function textIn(map: Y.Map<unknown>, key: string): Y.Text {
  const value = map.get(key);
  if (value instanceof Y.Text) return value;
  const text = new Y.Text(typeof value === 'string' ? value : '');
  map.set(key, text);
  return text;
}

export function titleText(doc: Y.Doc): Y.Text {
  return textIn(metaMap(doc), 'title');
}

export function endMessageText(doc: Y.Doc): Y.Text {
  return textIn(metaMap(doc), 'endMessage');
}

export function captionText(doc: Y.Doc, stepId: string): Y.Text | null {
  const step = stepsMap(doc).get(stepId);
  return step ? textIn(step, 'caption') : null;
}

export function headingText(doc: Y.Doc, stepId: string): Y.Text | null {
  const step = stepsMap(doc).get(stepId);
  return step ? textIn(step, 'heading') : null;
}

/** Creates the top-level structure. Call once, when the demo is created. */
export function initDemoDoc(
  doc: Y.Doc,
  content?: DemoContent,
  newId: () => string = randomId,
): void {
  doc.transact(() => {
    const meta = metaMap(doc);
    meta.set('version', DOC_VERSION);
    meta.set('title', new Y.Text(content?.title ?? ''));
    meta.set('endMessage', new Y.Text(content?.end.message ?? ''));
    meta.set('endButtonText', content?.end.button?.text ?? '');
    meta.set('endButtonUrl', content?.end.button?.url ?? '');
    meta.set('autoplay', content?.settings.autoplay ?? defaultSettings.autoplay);
    meta.set(
      'autoplaySeconds',
      content?.settings.autoplaySeconds ?? defaultSettings.autoplaySeconds,
    );
    meta.set('frame', content?.settings.frame ?? defaultSettings.frame);
    meta.set('endForm', content?.end.form ?? null);
    meta.set('variables', fallbacksOf(content));
    meta.set('language', content?.language ?? 'en');
    writeTranslations(doc, content?.translations ?? []);
    if (content?.steps.length) insertSteps(doc, content.steps, null, null, newId, true);
  });
}

const fallbacksOf = (content?: DemoContent): Record<string, string> =>
  Object.fromEntries((content?.variables ?? []).map((v) => [v.name, v.fallback]));

export type DraftStep = Step & { order: string };

/** Two people typing at once can go past the limit together. What is over it isn't shown or saved. */
const plain = (text: unknown, max: number) =>
  text instanceof Y.Text ? text.toString().slice(0, max) : '';

type PageFields = Pick<StepPage, 'assetId' | 'guide'>;
type AsideFields = PageFields & Pick<PageAside, 'spot'>;
const readPage = (map: StepMap): StepPage | null =>
  withEntries(map, map.get('page') as PageFields | null | undefined);
const readAside = (map: StepMap): PageAside | null =>
  map.get('page') ? null : withEntries(map, map.get('pageAside') as AsideFields | null | undefined);

function withEntries<T extends PageFields>(map: StepMap, page: T | null | undefined) {
  if (!page) return null;
  const all = map.get('pageEdits');
  const entries =
    all instanceof Y.Map ? [...all.entries()].sort(([a], [b]) => (a < b ? -1 : 1)) : [];
  return {
    ...page,
    edits: entries
      .flatMap(([key, value]) => (key.startsWith('link|') ? [] : [value as PageEdit]))
      .slice(0, PAGE_EDIT_LIMITS.edits),
    links: entries
      .flatMap(([key, value]) => (key.startsWith('link|') ? [value as PageLink] : []))
      .slice(0, PAGE_EDIT_LIMITS.links),
  };
}

/** Each change is an entry of its own, so two people changing different things both keep theirs. */
const pageEntries = (page: StepPage | null | undefined) =>
  new Y.Map<unknown>([
    ...(page?.edits ?? []).map((e): [string, unknown] => [editKey(e), e]),
    ...(page?.links ?? []).map((l): [string, unknown] => [linkKey(l.k), l]),
  ]);
const pageFields = (page: StepPage | null | undefined) =>
  page ? { assetId: page.assetId, guide: page.guide } : null;
/** What a step holds about its page, shown or put away. */
const pageParts = (step: Pick<NewStep, 'page' | 'pageAside'>): [string, unknown][] => {
  const aside = step.page ? null : step.pageAside;
  const page = step.page ?? aside;
  return [
    ['page', pageFields(step.page)],
    ['pageAside', aside ? { ...pageFields(aside), spot: aside.spot } : null],
    ...(page ? [['pageEdits', pageEntries(page)] as [string, unknown]] : []),
  ];
};

function readStep(map: StepMap): DraftStep {
  const caption = map.get('caption');
  const heading = map.get('heading');
  const assetId = map.get('assetId');
  const aside = readAside(map);
  return {
    id: String(map.get('id')),
    order: String(map.get('order')),
    kind: map.get('kind') === 'chapter' ? 'chapter' : 'image',
    assetId: typeof assetId === 'string' ? assetId : null,
    heading: plain(heading, DEMO_LIMITS.heading),
    caption: plain(caption, DEMO_LIMITS.caption),
    hotspot: (map.get('hotspot') as Hotspot | null | undefined) ?? null,
    buttonText: (map.get('buttonText') as string | null | undefined) ?? null,
    form: (map.get('form') as DemoForm | null | undefined) ?? null,
    next: (map.get('next') as Target | null | undefined) ?? null,
    choices: (map.get('choices') as Choice[] | undefined) ?? [],
    voice: readVoice(map.get('voice') as Voice | null | undefined),
    page: readPage(map),
    ...(aside ? { pageAside: aside } : {}),
    video: (map.get('video') as Video | null | undefined) ?? null,
  };
}

export function readSteps(doc: Y.Doc): DraftStep[] {
  const steps: DraftStep[] = [];
  stepsMap(doc).forEach((map) => steps.push(readStep(map)));
  return steps.sort(compareOrder);
}

/** What someone typed for the end screen button, valid or not. */
export function readEndButton(doc: Y.Doc): { text: string; url: string } {
  const meta = metaMap(doc);
  return {
    text: String(meta.get('endButtonText') ?? ''),
    url: String(meta.get('endButtonUrl') ?? ''),
  };
}

/** True when the end screen button is half filled in or has a link that isn't allowed. */
export function endButtonProblem(doc: Y.Doc): 'incomplete' | 'bad_link' | null {
  const { text, url } = readEndButton(doc);
  if (!text.trim() && !url.trim()) return null;
  if (!text.trim() || !url.trim()) return 'incomplete';
  return isAllowedLink(url.trim()) ? null : 'bad_link';
}

export function readSettings(doc: Y.Doc): DemoSettings {
  const meta = metaMap(doc);
  const seconds = Number(meta.get('autoplaySeconds'));
  return {
    autoplay: meta.get('autoplay') === true,
    autoplaySeconds: Number.isInteger(seconds) ? seconds : defaultSettings.autoplaySeconds,
    frame: deviceFrames.find((f) => f === meta.get('frame')) ?? defaultSettings.frame,
  };
}

/** The demo as plain data. An unfinished end-screen button is left out. */
export function readDemo(doc: Y.Doc): DemoContent {
  const meta = metaMap(doc);
  const button = readEndButton(doc);
  const title = meta.get('title');
  const message = meta.get('endMessage');
  const fallbacks = (meta.get('variables') as Record<string, string> | undefined) ?? {};
  const base = {
    title: plain(title, DEMO_LIMITS.title),
    steps: readSteps(doc).map(({ order: _order, ...step }) => step),
    end: {
      message: plain(message, DEMO_LIMITS.endMessage),
      button:
        endButtonProblem(doc) === null && button.text.trim()
          ? { text: button.text.trim(), url: button.url.trim() }
          : null,
      form: readEndForm(doc),
    },
    settings: readSettings(doc),
  };
  const content = { ...base, translations: readTranslations(doc, base) };
  return {
    ...content,
    language: readLanguage(doc),
    variables: usedVariables(content).map((name) => ({
      name,
      fallback: String(fallbacks[name] ?? ''),
    })),
  };
}

export function readLanguage(doc: Y.Doc): string {
  return String(metaMap(doc).get('language') ?? 'en');
}

/**
 * The translations of texts that are still there. Those of deleted steps stay
 * in the document, so undoing the deletion brings them back too.
 */
function readTranslations(
  doc: Y.Doc,
  content: Pick<DemoContent, 'title' | 'steps' | 'end'>,
): DemoLanguage[] {
  const map = translationsMap(doc);
  const codes = [...map.keys()].filter((key) => !key.includes('|')).sort();
  if (!codes.length) return [];
  const keys = [...textFields(content).map((f) => f.key), ...playerWords.map((w) => `ui.${w}`)];
  return codes.map((lang) => ({
    lang,
    texts: Object.fromEntries(
      keys.flatMap((key) => {
        const found = map.get(`${lang}|${key}`) as Translation | undefined;
        return found?.text.trim() ? [[key, found]] : [];
      }),
    ),
  }));
}

function writeTranslations(doc: Y.Doc, list: DemoLanguage[]) {
  const map = translationsMap(doc);
  for (const { lang, texts } of list) {
    map.set(lang, true);
    for (const [key, value] of Object.entries(texts)) map.set(`${lang}|${key}`, value);
  }
}

export function setLanguage(doc: Y.Doc, lang: string): void {
  doc.transact(() => {
    metaMap(doc).set('language', lang);
    removeLanguage(doc, lang);
  });
}

export function addLanguage(doc: Y.Doc, lang: string): void {
  doc.transact(() => translationsMap(doc).set(lang, true));
}

export function removeLanguage(doc: Y.Doc, lang: string): void {
  doc.transact(() => {
    const map = translationsMap(doc);
    for (const key of [...map.keys()])
      if (key === lang || key.startsWith(`${lang}|`)) map.delete(key);
  });
}

/** Stores a translation together with a fingerprint of the original it belongs to. */
export function setTranslation(
  doc: Y.Doc,
  lang: string,
  field: Pick<TextField, 'key' | 'text'>,
  text: string,
): void {
  doc.transact(() => {
    const key = `${lang}|${field.key}`;
    if (text)
      translationsMap(doc).set(key, {
        text: text.slice(0, TRANSLATION_LIMITS.text),
        from: fingerprint(field.text),
      });
    else translationsMap(doc).delete(key);
  });
}

export function readEndForm(doc: Y.Doc): DemoForm | null {
  return (metaMap(doc).get('endForm') as DemoForm | null | undefined) ?? null;
}

/** Reads and validates. Returns null if the document breaks the format's rules. */
export function readValidDemo(doc: Y.Doc): DemoContent | null {
  const parsed = DemoContent.safeParse(readDemo(doc));
  return parsed.success ? parsed.data : null;
}

export function docAssetIds(doc: Y.Doc): string[] {
  const ids = new Set<string>();
  stepsMap(doc).forEach((map) => {
    const id = map.get('assetId');
    if (typeof id === 'string') ids.add(id);
    const voice = map.get('voice') as Voice | null | undefined;
    for (const sound of voiceSounds(voice ?? null)) ids.add(sound.assetId);
    const video = map.get('video') as Video | null | undefined;
    if (video) ids.add(video.assetId);
    const page = readPage(map) ?? readAside(map);
    for (const id of page ? pageAndPictures(page) : []) ids.add(id);
  });
  return [...ids];
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export type NewStep = Pick<Step, 'assetId'> & Partial<Omit<Step, 'id' | 'assetId'>>;

function randomId(): string {
  return globalThis.crypto.randomUUID();
}

/** The order keys around a position: after `afterId`, or at the start if null, or the end if 'end'. */
function neighbours(doc: Y.Doc, afterId: string | null | 'end', skip: Set<string> = new Set()) {
  const steps = readSteps(doc).filter((s) => !skip.has(s.id));
  if (afterId === 'end') return { before: steps.at(-1)?.order ?? null, after: null };
  if (afterId === null) return { before: null, after: steps[0]?.order ?? null };
  const index = steps.findIndex((s) => s.id === afterId);
  if (index < 0) return { before: steps.at(-1)?.order ?? null, after: null };
  return { before: steps[index]?.order ?? null, after: steps[index + 1]?.order ?? null };
}

function insertSteps(
  doc: Y.Doc,
  steps: NewStep[],
  before: string | null,
  after: string | null,
  newId: () => string,
  keepIds = false,
): string[] {
  const keys = keysBetween(before, after, steps.length);
  const map = stepsMap(doc);
  return steps.map((step, i) => {
    const id = keepIds && 'id' in step && typeof step.id === 'string' ? step.id : newId();
    map.set(
      id,
      new Y.Map<unknown>([
        ['id', id],
        ['order', keys[i]],
        ['kind', step.kind ?? 'image'],
        ['assetId', step.assetId],
        ['heading', new Y.Text((step.heading ?? '').slice(0, DEMO_LIMITS.heading))],
        ['caption', new Y.Text((step.caption ?? '').slice(0, DEMO_LIMITS.caption))],
        ['hotspot', step.hotspot ? clampHotspot(step.hotspot) : null],
        ['buttonText', step.buttonText ?? null],
        ['form', step.form ?? null],
        ['next', step.next ?? null],
        ['choices', step.choices ?? []],
        ['voice', step.voice ?? null],
        ['video', step.video ?? null],
        ...pageParts(step),
      ]),
    );
    return id;
  });
}

/** Adds steps after `afterId` (null = at the start, 'end' = at the end). Returns their ids. */
export function addSteps(
  doc: Y.Doc,
  steps: NewStep[],
  afterId: string | null | 'end' = 'end',
  newId: () => string = randomId,
): string[] {
  let ids: string[] = [];
  doc.transact(() => {
    const { before, after } = neighbours(doc, afterId);
    ids = insertSteps(doc, steps, before, after, newId);
  });
  return ids;
}

/** Moves steps (kept in their current relative order) to sit after `afterId`. */
export function moveSteps(doc: Y.Doc, ids: string[], afterId: string | null | 'end'): void {
  const moving = new Set(ids);
  doc.transact(() => {
    const ordered = readSteps(doc).filter((s) => moving.has(s.id));
    if (!ordered.length) return;
    const { before, after } = neighbours(doc, afterId, moving);
    const keys = keysBetween(before, after, ordered.length);
    const map = stepsMap(doc);
    ordered.forEach((step, i) => map.get(step.id)?.set('order', keys[i]));
  });
}

/** Moves one step up or down by one place. */
export function nudgeSteps(doc: Y.Doc, ids: string[], direction: -1 | 1): void {
  const steps = readSteps(doc);
  const selected = new Set(ids);
  const indexes = steps.flatMap((s, i) => (selected.has(s.id) ? [i] : []));
  if (!indexes.length) return;
  if (direction === -1) {
    const first = indexes[0]!;
    if (first === 0) return;
    const target = steps[first - 2]?.id ?? null;
    moveSteps(doc, ids, target);
  } else {
    const last = indexes.at(-1)!;
    if (last === steps.length - 1) return;
    moveSteps(doc, ids, steps[last + 1]!.id);
  }
}

/** Copies steps; each copy goes right after the last selected step. Returns the new ids. */
export function duplicateSteps(
  doc: Y.Doc,
  ids: string[],
  newId: () => string = randomId,
): string[] {
  const selected = new Set(ids);
  const copies = readSteps(doc).filter((s) => selected.has(s.id));
  if (!copies.length) return [];
  return addCopies(doc, copies, copies.at(-1)!.id, newId);
}

/** Pastes steps copied from this or another demo in the same workspace. */
export function pasteSteps(
  doc: Y.Doc,
  steps: Step[],
  afterId: string | null | 'end',
  newId: () => string = randomId,
): string[] {
  return addCopies(doc, steps, afterId, newId);
}

/** Changes the steps that targets point at. Undefined = that step isn't here: go on as usual. */
function retarget(step: NewStep, to: (id: string) => string | undefined): NewStep {
  const change = (target: Target | null | undefined): Target | null => {
    if (target?.to !== 'step') return target ?? null;
    const id = to(target.step);
    return id === undefined ? null : { to: 'step', step: id };
  };
  // A link to a step that isn't here would lead nowhere.
  const links = (page: StepPage) =>
    page.links.flatMap((l) => {
      const target = change(l.target);
      return target ? [{ ...l, target }] : [];
    });
  return {
    ...step,
    next: change(step.next),
    choices: (step.choices ?? []).map((c) => ({ ...c, target: change(c.target) })),
    page: step.page ? { ...step.page, links: links(step.page) } : null,
    ...(step.pageAside ? { pageAside: { ...step.pageAside, links: links(step.pageAside) } } : {}),
  };
}

/** Copies lead to each other where the originals did. */
function addCopies(
  doc: Y.Doc,
  steps: Step[],
  afterId: string | null | 'end',
  newId: () => string,
): string[] {
  const ids = new Map(steps.map((s) => [s.id, newId()]));
  const here = stepsMap(doc);
  const to = (id: string) => ids.get(id) ?? (here.has(id) ? id : undefined);
  const queue = steps.map((s) => ids.get(s.id)!);
  return doc.transact(() => {
    // Copies made in the same demo keep their translations.
    const map = translationsMap(doc);
    for (const [key, value] of [...map.entries()]) {
      const [, lang, id, rest] = /^([^|]+)\|s\.([^.]+)\.(.+)$/.exec(key) ?? [];
      const copy = id && here.has(id) ? ids.get(id) : undefined;
      if (copy) map.set(`${lang}|s.${copy}.${rest}`, value);
    }
    return addSteps(
      doc,
      steps.map((s) => retarget(s, to)),
      afterId,
      () => queue.shift()!,
    );
  });
}

/** Brings back a step that someone else deleted, as it was, unless it is already back. */
export function restoreStep(doc: Y.Doc, step: DraftStep): void {
  doc.transact(() => {
    const map = stepsMap(doc);
    if (map.has(step.id)) return;
    insertSteps(doc, [step], null, null, () => step.id, true);
    map.get(step.id)?.set('order', step.order);
  });
}

export function deleteSteps(doc: Y.Doc, ids: string[]): void {
  doc.transact(() => {
    for (const id of ids) stepsMap(doc).delete(id);
  });
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Keeps a hotspot inside the image and above the minimum size. */
export function clampHotspot(h: Hotspot): Hotspot {
  const w = round(Math.min(100, Math.max(0.5, h.w)));
  const hh = round(Math.min(100, Math.max(0.5, h.h)));
  return {
    x: round(Math.min(100 - w, Math.max(0, h.x))),
    y: round(Math.min(100 - hh, Math.max(0, h.y))),
    w,
    h: hh,
    style: h.style,
    side: h.side,
    ...(typeof h.k === 'number' ? { k: h.k } : {}),
  };
}

export function setHotspot(doc: Y.Doc, stepId: string, hotspot: Hotspot | null): void {
  doc.transact(() =>
    stepsMap(doc)
      .get(stepId)
      ?.set('hotspot', hotspot ? clampHotspot(hotspot) : null),
  );
}

/** Where the next button and the hotspot lead. null = the step below. */
export function setNext(doc: Y.Doc, stepId: string, target: Target | null): void {
  doc.transact(() => stepsMap(doc).get(stepId)?.set('next', target));
}

export function setChoices(doc: Y.Doc, stepId: string, choices: Choice[]): void {
  doc.transact(() =>
    stepsMap(doc).get(stepId)?.set('choices', choices.slice(0, DEMO_LIMITS.choices)),
  );
}

/** Voiceovers from before spoken text have only a file, a length and words. */
const readVoice = (voice: VoiceInput | null | undefined): Voice | null =>
  voice
    ? {
        ...voice,
        cues: voice.cues ?? [],
        from: voice.from ?? null,
        langs: (voice.langs ?? {}) as Voice['langs'],
      }
    : null;

export function setVoice(doc: Y.Doc, stepId: string, voice: VoiceInput | null): void {
  doc.transact(() => stepsMap(doc).get(stepId)?.set('voice', readVoice(voice)));
}

/** The picture belongs to the clip, so both change together. */
export function setVideo(doc: Y.Doc, stepId: string, video: Video | null, assetId?: string): void {
  doc.transact(() => {
    const map = stepsMap(doc).get(stepId);
    map?.set('video', video);
    if (assetId) map?.set('assetId', assetId);
  });
}

/** Adds a title screen that opens a chapter. */
export function addChapter(
  doc: Y.Doc,
  afterId: string | null | 'end',
  newId: () => string = randomId,
): string {
  return addSteps(doc, [{ ...plainStep, kind: 'chapter', assetId: null }], afterId, newId)[0]!;
}

/** Swaps a step's picture and leaves everything else as it is. Only a chapter can be without. */
export function setStepImage(doc: Y.Doc, stepId: string, assetId: string | null): void {
  doc.transact(() => stepsMap(doc).get(stepId)?.set('assetId', assetId));
}

/** Changes something in a step's saved page. */
export function setPageEdits(doc: Y.Doc, stepId: string, edits: PageEdit[]): void {
  doc.transact(() => {
    const map = stepsMap(doc).get(stepId)?.get('pageEdits');
    if (map instanceof Y.Map) for (const e of edits) map.set(editKey(e), e);
  });
}

/** Brings back what the page showed. */
export function removePageEdits(doc: Y.Doc, stepId: string, keys: string[]): void {
  doc.transact(() => {
    const map = stepsMap(doc).get(stepId)?.get('pageEdits');
    if (map instanceof Y.Map) for (const key of keys) map.delete(key);
  });
}

export function setPageLink(doc: Y.Doc, stepId: string, k: number, target: Target | null): void {
  doc.transact(() => {
    const map = stepsMap(doc).get(stepId)?.get('pageEdits');
    if (!(map instanceof Y.Map)) return;
    if (target) map.set(linkKey(k), { k, target });
    else map.delete(linkKey(k));
  });
}

export function setPageGuide(doc: Y.Doc, stepId: string, guide: boolean): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    const page = step?.get('page') as { assetId: string } | null | undefined;
    if (page) step!.set('page', { ...page, guide });
  });
}

/** Shows another saved page, with changes and links of its own. */
export function setStepPage(doc: Y.Doc, stepId: string, page: StepPage | null): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    for (const [key, value] of pageParts({ page })) step?.set(key, value);
  });
}

/** Keeps another saved page for the way back, while the picture is shown. */
export function setPageAside(doc: Y.Doc, stepId: string, pageAside: PageAside): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    for (const [key, value] of pageParts({ page: null, pageAside })) step?.set(key, value);
  });
}

/** Uses a copy of the page that has the changes in it. The picture showed what was changed. */
export function bakePage(doc: Y.Doc, stepId: string, assetId: string, keys: string[]): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    const page = step?.get('page') as { assetId: string } | null | undefined;
    if (!page) return;
    step!.set('page', { ...page, assetId });
    step!.set('assetId', null);
    removePageEdits(doc, stepId, keys);
  });
}

const onPicture = (spot: Hotspot) => clampHotspot({ ...spot, k: null });

/** Shows the picture instead of the saved page, which is kept for the way back. */
export function putPageAside(doc: Y.Doc, stepId: string): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    const page = step?.get('page') as PageFields | null | undefined;
    if (!page) return;
    const spot = (step!.get('hotspot') as Hotspot | null | undefined) ?? null;
    step!.set('pageAside', { ...page, spot });
    step!.set('page', null);
    if (spot) step!.set('hotspot', onPicture(spot));
  });
}

/** Shows the saved page again, with the changes it had. */
export function bringPageBack(doc: Y.Doc, stepId: string): void {
  doc.transact(() => {
    const step = stepsMap(doc).get(stepId);
    const aside = step?.get('pageAside') as AsideFields | null | undefined;
    if (!aside || step!.get('page')) return;
    const { spot, ...page } = aside;
    step!.set('page', page);
    step!.set('pageAside', null);
    const now = step!.get('hotspot') as Hotspot | null | undefined;
    // It belongs to the same element again, unless it was moved on the picture.
    const places = ['x', 'y', 'w', 'h'] as const;
    if (now && spot && places.every((p) => now[p] === onPicture(spot)[p]))
      step!.set('hotspot', { ...now, k: spot.k ?? null });
  });
}

export function setButtonText(doc: Y.Doc, stepId: string, text: string | null): void {
  const value = text === null || text.trim() === '' ? null : text.slice(0, DEMO_LIMITS.buttonText);
  doc.transact(() => stepsMap(doc).get(stepId)?.set('buttonText', value));
}

/** Sets or removes the form of a step, or of the end screen. */
export function setForm(doc: Y.Doc, place: string | 'end', form: DemoForm | null): void {
  doc.transact(() => {
    if (place === 'end') metaMap(doc).set('endForm', form);
    else stepsMap(doc).get(place)?.set('form', form);
  });
}

export function setFallback(doc: Y.Doc, name: string, fallback: string): void {
  doc.transact(() => {
    const meta = metaMap(doc);
    const current = (meta.get('variables') as Record<string, string> | undefined) ?? {};
    meta.set('variables', { ...current, [name]: fallback.slice(0, FORM_LIMITS.fallback) });
  });
}

export function setEndButton(doc: Y.Doc, button: { text?: string; url?: string }): void {
  doc.transact(() => {
    const meta = metaMap(doc);
    if (button.text !== undefined)
      meta.set('endButtonText', button.text.slice(0, DEMO_LIMITS.buttonText));
    if (button.url !== undefined) meta.set('endButtonUrl', button.url.slice(0, DEMO_LIMITS.url));
  });
}

export function setSettings(doc: Y.Doc, settings: Partial<DemoSettings>): void {
  doc.transact(() => {
    const meta = metaMap(doc);
    if (settings.frame !== undefined) meta.set('frame', settings.frame);
    if (settings.autoplay !== undefined) meta.set('autoplay', settings.autoplay);
    if (settings.autoplaySeconds !== undefined) {
      const s = Math.round(settings.autoplaySeconds);
      meta.set(
        'autoplaySeconds',
        Math.min(DEMO_LIMITS.autoplayMax, Math.max(DEMO_LIMITS.autoplayMin, s)),
      );
    }
  });
}

/**
 * Makes `text` read `value` by changing only what differs, so the cursor of
 * anyone else typing in it stays where it is.
 */
export function updateText(text: Y.Text, value: string, max = Infinity): void {
  const next = value.slice(0, max);
  const current = text.toString();
  if (current === next) return;
  let start = 0;
  while (start < current.length && start < next.length && current[start] === next[start]) start++;
  let endCurrent = current.length;
  let endNext = next.length;
  while (endCurrent > start && endNext > start && current[endCurrent - 1] === next[endNext - 1]) {
    endCurrent--;
    endNext--;
  }
  text.doc!.transact(() => {
    if (endCurrent > start) text.delete(start, endCurrent - start);
    if (endNext > start) text.insert(start, next.slice(start, endNext));
  });
}

/** Where a place in a text ends up after someone else's change to it. */
export function shiftIndex(delta: Y.YTextEvent['delta'], index: number): number {
  let at = 0;
  let result = index;
  for (const op of delta) {
    if (at > result) break;
    if (op.retain) at += op.retain;
    else if (op.delete) result -= Math.min(op.delete, Math.max(0, result - at));
    else if (typeof op.insert === 'string') {
      // Text put in exactly at the cursor goes after it, so the cursor stays with what was typed.
      if (at < result) result += op.insert.length;
      at += op.insert.length;
    }
  }
  return result;
}

/**
 * Replaces the whole demo with `content`, such as an earlier version.
 * Steps that exist in both keep their id; one undo brings the old draft back.
 */
export function replaceContent(
  doc: Y.Doc,
  content: DemoContent,
  newId: () => string = randomId,
): void {
  doc.transact(() => {
    updateText(titleText(doc), content.title);
    updateText(endMessageText(doc), content.end.message);
    setEndButton(doc, { text: content.end.button?.text ?? '', url: content.end.button?.url ?? '' });
    setSettings(doc, content.settings);
    setForm(doc, 'end', content.end.form);
    metaMap(doc).set('variables', fallbacksOf(content));
    const map = stepsMap(doc);
    const keep = new Set(content.steps.map((s) => s.id));
    for (const id of [...map.keys()]) if (!keep.has(id)) map.delete(id);
    const keys = keysBetween(null, null, content.steps.length);
    // A step whose picture changed becomes a new one; ways that led to it follow.
    const ids = new Map(
      content.steps.map((step) => {
        const existing = map.get(step.id);
        return [step.id, existing && !sameShown(existing, step) ? newId() : step.id];
      }),
    );
    metaMap(doc).set('language', content.language);
    translationsMap(doc).clear();
    writeTranslations(
      doc,
      content.translations.map(({ lang, texts }) => ({
        lang,
        texts: Object.fromEntries(
          Object.entries(texts).map(([key, value]) => {
            const [, id, rest] = /^s\.([^.]+)\.(.+)$/.exec(key) ?? [];
            return [id ? `s.${ids.get(id) ?? id}.${rest}` : key, value];
          }),
        ),
      })),
    );
    content.steps.forEach((original, i) => {
      const step = { ...original, ...retarget(original, (id) => ids.get(id)) } as Step;
      const existing = map.get(step.id);
      if (existing && sameShown(existing, step)) {
        existing.set('order', keys[i]);
        updateText(textIn(existing, 'caption'), step.caption);
        existing.set('hotspot', step.hotspot);
        existing.set('buttonText', step.buttonText);
        existing.set('form', step.form);
        existing.set('kind', step.kind);
        updateText(textIn(existing, 'heading'), step.heading);
        existing.set('next', step.next);
        existing.set('choices', step.choices);
        existing.set('voice', step.voice);
        existing.set('video', step.video);
        // Versions don't have what was put away, so it stays.
        if (step.page || step.pageAside)
          for (const [key, value] of pageParts(step)) existing.set(key, value);
      } else {
        if (existing) map.delete(step.id);
        const id = ids.get(step.id)!;
        insertSteps(doc, [{ ...step, id } as NewStep & { id: string }], null, null, () => id, true);
        map.get(id)?.set('order', keys[i]);
      }
    });
  });
}

/** Whether a step in the document shows the same picture and page. */
const sameShown = (map: StepMap, step: Step) =>
  map.get('assetId') === step.assetId &&
  ((map.get('page') as { assetId: string } | null | undefined)?.assetId ?? null) ===
    (step.page?.assetId ?? null);

/** Encodes the whole document, for storage. */
export function encodeDoc(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}

export function docFromUpdate(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  if (update.byteLength) Y.applyUpdate(doc, update);
  return doc;
}

/** A new document holding `content`, encoded. */
export function encodeNewDemo(content: DemoContent, newId: () => string = randomId): Uint8Array {
  const doc = new Y.Doc();
  initDemoDoc(doc, content, newId);
  return encodeDoc(doc);
}

/** Undo for one person's own changes only (remote changes use another origin). */
export function createUndoManager(doc: Y.Doc): Y.UndoManager {
  return new Y.UndoManager([metaMap(doc), stepsMap(doc), translationsMap(doc)], {
    captureTimeout: 400,
  });
}

export const REMOTE = 'remote';
export { applyChanges, textLimit, type Change } from './changes';
