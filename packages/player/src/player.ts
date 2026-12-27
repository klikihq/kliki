/**
 * The demo player. Builds its own DOM inside `root`; all demo text is set with
 * textContent, never parsed as HTML.
 */
import { buildForm, sentForm, type FormHandle } from './forms';
import { direction, localise, pickLanguage } from './language';
import { fill, isSafeLink, NARROW_WIDTH, placeBubble, withVariables, zoomTo } from './layout';
import {
  HEIGHT_MESSAGE,
  type PlayerData,
  type PlayerForm,
  type PlayerHooks,
  type PlayerImage,
  type PlayerStep,
  type PlayerTarget,
} from './types';
import { openWebPage, type Place, type WebPageView } from './web-page';

export type PlayerHandle = {
  readonly index: number;
  go(index: number): void;
  next(): void;
  back(): void;
  restart(): void;
  destroy(): void;
};

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  restart: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4.5H9',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  exit: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  pause: 'M9 5v14M15 5v14',
  play: 'M8 5l11 7-11 7z',
  chapters: 'M5 6h14M5 12h14M5 18h9',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  again: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15M10.5 9.5v5l4-2.5z',
  mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  words: 'M3.5 6h17v12h-17zM7 11h4M13.5 11H17M7 14.5h7',
} as const;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function iconButton(name: keyof typeof ICONS, label: string): HTMLButtonElement {
  const button = el('button', 'kp-icon');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(icon(name));
  return button;
}

function setImage(img: HTMLImageElement, image: PlayerImage, sizes: string) {
  if (image.srcset) {
    img.srcset = image.srcset;
    img.sizes = sizes;
  } else {
    img.removeAttribute('srcset');
  }
  img.src = image.src;
  img.width = image.width;
  img.height = image.height;
}

/** What is kept when the viewer changes the language. */
type Kept = {
  index: number;
  trail: number[];
  variables: Record<string, string>;
  sent: string[];
  playing: boolean;
  sound: boolean;
  words: boolean;
};

/** Plays a demo, in the viewer's language if the demo has it. */
export function mount(root: HTMLElement, data: PlayerData, hooks: PlayerHooks = {}): PlayerHandle {
  const languages = data.languages ?? [];
  const start = (code: string, kept?: Kept) => {
    if (code) {
      root.lang = code;
      root.dir = direction(code);
    }
    return play(
      root,
      localise(
        data,
        languages.find((l) => l.code === code),
      ),
      hooks,
      code,
      (next, state) => {
        player.destroy();
        player = start(next, state);
        root.querySelector<HTMLElement>('.kp-language')?.focus();
      },
      kept,
    );
  };
  let player = start(
    languages.length
      ? pickLanguage(
          languages.map((l) => l.code),
          new URLSearchParams(location.search).get('lang'),
          navigator.languages ?? [],
        )
      : '',
  );
  return {
    get index() {
      return player.index;
    },
    go: (i) => player.go(i),
    next: () => player.next(),
    back: () => player.back(),
    restart: () => player.restart(),
    destroy: () => player.destroy(),
  };
}

function play(
  root: HTMLElement,
  data: PlayerData,
  hooks: PlayerHooks,
  code: string,
  onLanguage: (code: string, state: Kept) => void,
  kept?: Kept,
): PlayerHandle {
  const { labels, steps } = data;
  const total = steps.length;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let index = kept?.index ?? 0;
  /** Steps already passed, so Back returns the way the viewer came. */
  let trail: number[] = kept?.trail ?? [];
  const branched = steps.some((s) => s.next || s.choices?.length || s.page?.links.length);
  let playing = kept?.playing ?? (data.settings.autoplay && total > 1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  const variables = { ...data.variables, ...kept?.variables };
  const text = (value: string) => withVariables(value, variables);

  // ---- Forms ---------------------------------------------------------------
  const forms = new Map<string, FormHandle>(kept?.sent.map((place) => [place, sentForm(labels)]));
  function formFor(place: string, form: PlayerForm | null | undefined): FormHandle | null {
    if (!form) return null;
    let handle = forms.get(place);
    if (!handle) {
      handle = buildForm(
        { ...form, title: text(form.title) },
        labels,
        !hooks.submit,
        (answers) => hooks.submit?.(place, answers) ?? Promise.resolve({ ok: true }),
        (given) => {
          Object.assign(variables, given);
          if (place === 'end') {
            showEnd();
            postHeight();
          } else if (steps[index]?.id !== place) return;
          else if (steps[index]?.choices?.length) render(true);
          else next(true);
        },
      );
      forms.set(place, handle);
    }
    return handle;
  }
  /** The form that must be sent before going on, if any. */
  function waitingForm(): FormHandle | null {
    const step = steps[index];
    const handle = step?.form?.required ? formFor(step.id, step.form) : null;
    return handle && !handle.sent ? handle : null;
  }

  // ---- Structure -----------------------------------------------------------
  root.replaceChildren();
  root.className = root.className.replace(/\bkp(--\S+)?(?=\s|$)/g, '').trim();
  root.classList.add('kp');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', fill(labels.region, { title: data.title }));
  root.style.setProperty('--kp-color', data.theme.color);
  root.style.setProperty('--kp-on', data.theme.textOnColor);
  root.style.setProperty('--kp-font', data.theme.font);
  root.style.setProperty('--kp-radius', `${data.theme.radius}px`);
  if (reducedMotion) root.classList.add('kp--still');

  const live = el('div', 'kp-sr');
  live.setAttribute('aria-live', 'polite');

  const frame = el('div', 'kp-frame');
  const stage = el('div', 'kp-stage');
  const zoom = el('div', 'kp-zoom');
  const hot = el('button', 'kp-hot');
  hot.type = 'button';
  hot.append(el('span', 'kp-mark'));
  /** Lights up a part that is only shown. Nothing to click, so nothing for screen readers. */
  const light = el('div', 'kp-spot');
  light.setAttribute('aria-hidden', 'true');
  light.hidden = true;
  /** Holds the saved pages, which come and go. Before the hotspot, so they never cover it. */
  const pages = el('div', 'kp-pages');
  zoom.append(pages, hot, light);

  const error = el('div', 'kp-error');
  error.hidden = true;
  const retry = el('button', 'kp-btn', labels.retry);
  retry.type = 'button';
  error.append(el('p', '', labels.imageFailed), retry);
  stage.append(zoom, error);

  const bubble = el('div', 'kp-bubble');
  const heading = el('h2', 'kp-heading');
  const caption = el('p', 'kp-caption');
  const choices = el('div', 'kp-choices');
  const spoken = el('p', 'kp-words');
  const actions = el('div', 'kp-actions');
  const backText = el('button', 'kp-btn kp-btn--quiet', labels.back);
  backText.type = 'button';
  const nextButton = el('button', 'kp-btn');
  nextButton.type = 'button';
  const formSlot = el('div', 'kp-form-slot');
  bubble.append(heading, caption, formSlot, choices, actions);
  const aiVoice = el('p', 'kp-ai', labels.aiVoice);
  frame.append(stage, bubble, spoken, aiVoice);

  const bar = el('div', 'kp-bar');
  const backIcon = iconButton('back', labels.back);
  const progress = el('div', 'kp-progress');
  progress.setAttribute('aria-hidden', 'true');
  const progressFill = el('div', 'kp-progress-fill');
  progress.append(progressFill);
  const count = el('span', 'kp-count');
  count.hidden = branched; // "3 / 8" would promise steps that this way doesn't pass.
  const restartIcon = iconButton('restart', labels.restart);
  const pauseButton = iconButton('pause', labels.pause);
  pauseButton.hidden = !data.settings.autoplay || total < 2;
  const canFullscreen =
    data.mode !== 'file' && !!root.requestFullscreen && document.fullscreenEnabled;
  const fullButton = iconButton('full', labels.fullscreen);
  fullButton.hidden = !canFullscreen;
  const chapterButton = iconButton('chapters', labels.chapters);
  const chapters = steps.flatMap((s, i) => (s.kind === 'chapter' && s.heading ? [i] : []));
  chapterButton.hidden = !chapters.length;
  chapterButton.setAttribute('aria-expanded', 'false');
  const chapterMenu = el('div', 'kp-chapters');
  chapterMenu.setAttribute('role', 'group');
  chapterMenu.setAttribute('aria-label', labels.chapters);
  chapterMenu.hidden = true;
  // Sound starts only when the viewer asks for it.
  const voiced = steps.some((s) => s.voice || s.video?.sound);
  const clipButton = iconButton('pause', labels.pauseClip);
  clipButton.hidden = true;
  const soundButton = iconButton('mute', labels.soundOn);
  const wordsButton = iconButton('words', labels.captionsOn);
  soundButton.hidden = !voiced;
  wordsButton.hidden = !voiced;
  spoken.setAttribute('role', 'note');
  spoken.setAttribute('aria-label', labels.spoken);

  const picker = el('select', 'kp-language');
  picker.setAttribute('aria-label', labels.language);
  for (const l of data.languages ?? []) {
    const option = el('option', '', l.name);
    option.value = l.code;
    option.selected = l.code === code;
    option.lang = l.code;
    picker.append(option);
  }
  picker.hidden = (data.languages ?? []).length < 2;
  picker.addEventListener('change', () =>
    onLanguage(picker.value, {
      index,
      trail,
      variables,
      sent: [...forms].flatMap(([place, f]) => (f.sent ? [place] : [])),
      playing,
      sound,
      words,
    }),
  );
  const button = data.end.button && isSafeLink(data.end.button.url) ? data.end.button : null;
  // The last screen's button also stands above the demo, where the page has a place for it.
  const offer =
    button && data.mode === 'page'
      ? document.querySelector<HTMLAnchorElement>('a[data-kp-offer]')
      : null;
  if (offer && button) {
    offer.href = button.url;
    offer.rel = 'noopener noreferrer';
    offer.textContent = text(button.text);
    offer.onclick = () => hooks.event?.('button_clicked');
  }
  actions.append(count, backText, nextButton);
  chapterButton.append(el('span', '', labels.chapters));
  chapterButton.classList.add('kp-icon--text');
  bar.append(
    backIcon,
    chapterButton,
    restartIcon,
    el('span', 'kp-gap'),
    pauseButton,
    clipButton,
    soundButton,
    wordsButton,
    picker,
    fullButton,
    chapterMenu,
  );

  const end = el('div', 'kp-end');
  end.hidden = true;
  const endTitle = el('h2', 'kp-end-title', labels.endTitle);
  endTitle.tabIndex = -1;
  const endMessage = el('p', 'kp-end-message');
  const endForm = el('div', 'kp-form-slot');
  const endActions = el('div', 'kp-actions');
  const link = el('a', 'kp-btn');
  if (button) {
    link.addEventListener('click', () => hooks.event?.('button_clicked'));
    link.href = button.url;
    link.rel = 'noopener noreferrer';
    if (data.mode !== 'page') {
      link.target = '_blank';
    }
    endActions.append(link);
  }
  const restartButton = el('button', button ? 'kp-btn kp-btn--quiet' : 'kp-btn', labels.restart);
  restartButton.type = 'button';
  endActions.append(restartButton);
  if (data.theme.logo) {
    const logo = el('img', 'kp-logo');
    logo.alt = '';
    setImage(logo, data.theme.logo, '160px');
    end.append(logo);
  }
  end.append(endTitle, endMessage, endForm, endActions);

  /** Texts of the last screen, which answers given on the way may have changed. */
  function showEnd() {
    endMessage.textContent = text(data.end.message);
    endMessage.hidden = !data.end.message;
    if (button) {
      link.textContent = text(button.text);
      if (data.mode !== 'page')
        link.setAttribute('aria-label', fill(labels.newTab, { text: text(button.text) }));
    }
    const form = formFor('end', data.end.form);
    if (form && !endForm.contains(form.node)) endForm.replaceChildren(form.node);
  }

  root.append(live, progress, frame, end, bar);

  // ---- Voiceover --------------------------------------------------------------
  let sound = kept?.sound ?? false;
  let words = kept?.words ?? false;
  const audio = new Audio();
  audio.preload = 'none';
  const pressed = (
    button: HTMLButtonElement,
    on: boolean,
    name: keyof typeof ICONS,
    label: string,
  ) => {
    button.replaceChildren(icon(name));
    button.classList.toggle('kp-icon--on', on);
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  function showSound() {
    pressed(soundButton, sound, sound ? 'sound' : 'mute', sound ? labels.soundOff : labels.soundOn);
    pressed(wordsButton, words, 'words', words ? labels.captionsOff : labels.captionsOn);
    const step = steps[index];
    const said = step?.voice?.text ?? (step?.video?.sound ? step.video.text : '');
    // While it speaks: the sentence that is being said. Otherwise all of it.
    const cues = !audio.paused && !audio.ended && index === shown ? step?.voice?.cues : undefined;
    const now = cues?.filter((c) => c.at <= audio.currentTime + 0.05).at(-1) ?? cues?.[0];
    const line = now?.text ?? text(said);
    if (spoken.textContent !== line) spoken.textContent = line;
    spoken.hidden = !words || !said;
    aiVoice.hidden = !step?.voice?.ai;
  }
  /** Reads the current step aloud, if the viewer turned the sound on. */
  function speak() {
    audio.pause();
    const voice = steps[index]?.voice;
    if (!sound || !voice?.src || index !== shown) return;
    audio.src = voice.src;
    void audio.play().catch(() => {
      // Refused or unavailable. The words are there to read.
      sound = false;
      words = true;
      showSound();
      schedule();
    });
  }
  for (const event of ['timeupdate', 'playing', 'pause', 'ended'])
    audio.addEventListener(event, () => showSound());
  audio.addEventListener('ended', () => schedule());

  // ---- Clips --------------------------------------------------------------------
  // The step's picture is the last moment of its clip. It is shown when the clip ends,
  // and instead of it wherever the clip can't be played.
  const clips = new Map<number, HTMLVideoElement>();
  let clip: HTMLVideoElement | null = null;
  /** Fetches a clip ahead of time. */
  function loadClip(i: number): HTMLVideoElement | null {
    const video = steps[i]?.video;
    if (!video?.src) return null;
    let node = clips.get(i);
    if (!node) {
      node = el('video', 'kp-clip');
      node.playsInline = true;
      node.preload = 'auto';
      node.muted = true;
      node.src = video.src;
      node.tabIndex = -1;
      clips.set(i, node);
    }
    return node;
  }
  function forgetClip(i: number) {
    const node = clips.get(i);
    node?.pause();
    node?.removeAttribute('src');
    node?.load();
    clips.delete(i);
  }
  const running = () => !!clip && !clip.ended && !clip.paused;
  function showClipButton() {
    clipButton.hidden = !clip;
    const [name, label] = running()
      ? (['pause', labels.pauseClip] as const)
      : root.classList.contains('kp--clip')
        ? (['play', labels.playClip] as const)
        : (['again', labels.replayClip] as const);
    clipButton.replaceChildren(icon(name));
    clipButton.setAttribute('aria-label', label);
    clipButton.title = label;
  }
  function endClip() {
    root.classList.remove('kp--clip');
    showClipButton();
    layout();
    schedule();
  }
  function playClip() {
    const node = clip;
    if (!node) return;
    if (node.ended) node.currentTime = 0;
    root.classList.add('kp--clip');
    const step = steps[index];
    node.muted = !sound || !step?.video?.sound || !!step.voice;
    layout();
    node.play().then(showClipButton, () => {
      // Paused again before it began, by the viewer going on.
      if (node !== clip || node.paused === false) return;
      endClip();
    });
  }
  /** Puts the current step's clip over its picture. */
  function startClip() {
    clip?.pause();
    clip?.remove();
    root.classList.remove('kp--clip');
    clip = loadClip(index);
    if (clip) {
      const node = clip;
      node.onended = () => node === clip && endClip();
      node.onerror = () => {
        if (node !== clip) return;
        clip = null;
        node.remove();
        endClip();
      };
      node.onpause = node.onplay = () => node === clip && showClipButton();
      if (node.readyState) node.currentTime = 0;
      hot.before(node);
      // Nothing moves by itself for people who asked for that.
      if (!reducedMotion) playClip();
    }
    showClipButton();
  }
  clipButton.addEventListener('click', () => {
    if (running()) clip?.pause();
    else playClip();
    schedule();
  });
  soundButton.addEventListener('click', () => {
    sound = !sound;
    if (sound) words = true;
    showSound();
    speak();
    if (clip) clip.muted = !sound || !steps[index]?.video?.sound || !!steps[index]?.voice;
    schedule();
    postHeight();
  });
  wordsButton.addEventListener('click', () => {
    words = !words;
    showSound();
    postHeight();
  });

  // ---- Behaviour ------------------------------------------------------------
  const nameOf = (step: PlayerStep) =>
    [step.heading, step.caption]
      .filter(Boolean)
      .map((x) => text(x!))
      .join('. ') || labels.untitledStep;

  function announce(step: PlayerStep) {
    live.textContent = `${branched ? '' : `${fill(labels.stepOf, { n: index + 1, total })}. `}${nameOf(step)}`;
  }

  function schedule() {
    clearTimeout(timer);
    const step = steps[index];
    // Autoplay waits while there is something to fill in.
    if (step?.form && !formFor(step.id, step.form)?.sent) return;
    // Nor does it choose for the viewer, or take them to another page.
    if (step?.choices?.length || step?.next?.to === 'url') return;
    if (!playing || index >= total) return;
    if (running()) return;
    // While a step is read aloud, going on waits for the end of it.
    if (sound && step?.voice?.src && !audio.ended && !audio.paused) return;
    // Someone reading the words needs about as long as saying them takes.
    const reading = words && !sound ? (step?.voice?.seconds ?? 0) : 0;
    const wait = sound && step?.voice?.src ? 1 : Math.max(data.settings.autoplaySeconds, reading);
    timer = setTimeout(() => next(), wait * 1000);
  }

  type Loaded = {
    node: HTMLElement;
    web: WebPageView | null;
    width: number;
    ready: boolean;
    done: Promise<boolean>;
  };
  /** Frames have no address of their own, so ours must be a whole one. */
  const script = () => {
    const given = data.pageScript ?? { src: '' };
    return 'src' in given ? { src: new URL(given.src, location.href).href } : given;
  };
  /** What a step shows, and how large it is. */
  const sizeOf = (step: PlayerStep) => step.page ?? step.image;
  const loaded = new Map<number, Loaded>();

  /** Loads and decodes a step's image off screen, so showing it later never flashes. */
  function load(i: number): Loaded | null {
    const { image, page } = steps[i]!;
    const width = stage.clientWidth || root.clientWidth;
    const existing = loaded.get(i);
    // Reuse it unless the player has grown a lot since, such as in full screen.
    if (existing && (existing.web || width <= existing.width * 1.3)) return existing;
    if (page) {
      const web = openWebPage(
        pages,
        page,
        data.files ?? {},
        script(),
        [...page.links.map((l) => l.k), steps[i]!.hotspot?.k].filter((k) => typeof k === 'number'),
      );
      const entry: Loaded = { node: web.node, web, width, ready: false, done: web.done };
      entry.done = web.done.then((ok) => {
        entry.ready = ok;
        if (!ok && loaded.get(i) === entry) forget(i);
        return ok;
      });
      loaded.set(i, entry);
      return entry;
    }
    if (!image) return null;
    const node = el('img', 'kp-img');
    node.alt = '';
    node.decoding = 'sync';
    setImage(node, image, sizes());
    const entry: Loaded = {
      node,
      web: null,
      width,
      ready: false,
      done: Promise.resolve(false),
    };
    entry.done = node.decode().then(
      () => (entry.ready = true),
      () => {
        if (loaded.get(i) === entry) loaded.delete(i); // try again next time
        return false;
      },
    );
    loaded.set(i, entry);
    return entry;
  }

  /** A page lives in the stage while it is loaded, because moving a frame empties it. */
  function forget(i: number) {
    const entry = loaded.get(i);
    if (entry?.web) entry.node.remove();
    loaded.delete(i);
  }

  /** Keeps only the steps next to the current one in memory. */
  function preload() {
    for (const i of loaded.keys())
      if (Math.abs(i - index) > 1 && i !== trail[trail.length - 1]) forget(i);
    const step = steps[index];
    const target = step?.next ?? step?.choices?.[0]?.target;
    for (const i of clips.keys()) if (Math.abs(i - index) > 1) forgetClip(i);
    const ahead = target?.to === 'step' ? indexOf(target.step) : index + 1;
    if (ahead < total) {
      load(ahead);
      loadClip(ahead);
    }
  }

  function sizes() {
    return `${Math.round(stage.clientWidth || root.clientWidth || 800)}px`;
  }

  function layout() {
    const step = steps[shown];
    const size = step && sizeOf(step);
    if (!step || index >= total) return postHeight();
    const width = stage.clientWidth || root.clientWidth;
    const phone = root.classList.contains('kp--phone');
    const room = phone ? root.clientWidth : width;
    const narrow = room > 0 && room < NARROW_WIDTH;
    root.classList.toggle('kp--narrow', narrow);
    if (step.kind === 'chapter' || !size) {
      zoom.style.transform = '';
      bubble.style.left = '';
      bubble.style.top = '';
      bubble.removeAttribute('data-side');
      return postHeight();
    }
    if (!width) return;
    const height = (width * size.height) / size.width;
    const place = placeSpots(step, width);
    const spot = place && {
      x: (place.x / 100) * width,
      y: (place.y / 100) * height,
      w: (place.w / 100) * width,
      h: (place.h / 100) * height,
    };
    const z = zoomTo(
      { w: width, h: height },
      { w: size.width, h: size.height },
      phone || root.classList.contains('kp--clip') ? null : spot,
    );
    zoom.style.transform = z.scale === 1 ? '' : `translate(${z.x}px, ${z.y}px) scale(${z.scale})`;
    if (narrow || phone) {
      bubble.style.left = '';
      bubble.style.top = '';
      bubble.removeAttribute('data-side');
    } else {
      const placed = placeBubble(
        { w: width, h: height },
        root.classList.contains('kp--clip') ? null : spot,
        { w: bubble.offsetWidth, h: bubble.offsetHeight },
        step.hotspot?.side ?? 'auto',
      );
      bubble.style.left = `${placed.left}px`;
      bubble.style.top = `${placed.top}px`;
      bubble.dataset['side'] = placed.side;
    }
    postHeight();
  }

  const links = el('div', 'kp-links');
  zoom.append(links);
  /** Without a guide, the page's own links are the way on. */
  const explores = (step: PlayerStep | undefined) =>
    !!step?.page && !step.page.guide && step.page.links.length > 0;

  const shines = (step: PlayerStep | undefined) => step?.hotspot?.style === 'spotlight';

  /** Puts the hotspot and the links where their elements are. Returns the hotspot's place. */
  function placeSpots(step: PlayerStep, width: number) {
    const web = loaded.get(shown)?.web;
    web?.fit(width);
    const put = (node: HTMLElement, p: Place) => {
      node.style.left = `${p.x}%`;
      node.style.top = `${p.y}%`;
      node.style.width = `${p.w}%`;
      node.style.height = `${p.h}%`;
    };
    for (const [i, { k }] of (step.page?.links ?? []).entries()) {
      const node = links.children[i] as HTMLElement | undefined;
      const at = web?.place(k);
      if (!node) continue;
      node.hidden = !at;
      if (at) put(node, at);
    }
    if (!step.hotspot || explores(step)) return null;
    const { k } = step.hotspot;
    const place = (typeof k === 'number' && web?.place(k)) || step.hotspot;
    put(shines(step) ? light : hot, place);
    return place;
  }

  let shown = -1; // the step on screen; differs from `index` while its image loads
  let waiting = 0; // identifies the latest image being waited for
  let busyTimer: ReturnType<typeof setTimeout> | undefined;

  function setBusy(on: boolean) {
    clearTimeout(busyTimer);
    root.classList.remove('kp--loading');
    if (on) {
      root.setAttribute('aria-busy', 'true');
      busyTimer = setTimeout(() => root.classList.add('kp--loading'), 250);
    } else root.removeAttribute('aria-busy');
  }

  let lastHeight = 0;
  function postHeight() {
    if (data.mode !== 'embed' || window.parent === window) return;
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height === lastHeight) return;
    lastHeight = height;
    window.parent.postMessage({ type: HEIGHT_MESSAGE, height }, '*');
  }

  function render(focus: boolean) {
    const atEnd = index >= total;
    const ticket = ++waiting;
    clearTimeout(timer);
    clip?.pause();
    audio.pause(); // Never read a step aloud after the viewer left it.
    setBusy(false);
    progressFill.style.width = `${total ? (Math.min(index + 1, total) / total) * 100 : 100}%`;
    count.textContent = `${Math.min(index + 1, total)} / ${total}`;
    backIcon.disabled = index === 0 && !trail.length;
    closeChapters();
    // On the way, Back stands beside Next. On the last screen it has only this place.
    backIcon.hidden = !atEnd;
    restartIcon.hidden = atEnd || (index === 0 && !trail.length);
    if (offer) offer.hidden = atEnd;
    if (atEnd) {
      showEnd();
      hooks.event?.('finished');
      frame.hidden = true;
      end.hidden = false;
      live.textContent = labels.endTitle;
      if (focus) endTitle.focus();
      postHeight();
      return;
    }
    const entry = load(index);
    // The first step has nothing to keep on screen, so it appears at once.
    if (!entry || entry.ready || (shown < 0 && !entry.web)) show(entry, focus);
    else {
      setBusy(true);
      void entry.done.then(() => {
        if (ticket === waiting) show(entry, focus);
      });
    }
  }

  /** Changes the picture, hotspot and caption together. */
  function show(entry: Loaded | null, focus: boolean) {
    const step = steps[index]!;
    const ticket = waiting;
    shown = index;
    setBusy(false);
    clearTimeout(hintTimer);
    hot.classList.remove('kp-hint');
    frame.hidden = false;
    end.hidden = true;
    error.hidden = true;
    const chapter = step.kind === 'chapter';
    root.classList.toggle('kp--chapter', chapter);
    zoom.querySelector('.kp-img')?.remove();
    zoom.querySelector('.kp-web--on')?.classList.remove('kp-web--on');
    stage.hidden = !entry;
    const size = sizeOf(step);
    // Only around what comes from a phone. Other pictures of the demo stay as they are.
    root.classList.toggle(
      'kp--phone',
      data.settings.frame === 'phone' && !chapter && !!size && size.height > size.width,
    );
    if (entry && size) {
      void entry.done.then((ok) => {
        if (ticket === waiting) error.hidden = ok;
      });
      stage.style.aspectRatio = `${size.width} / ${size.height}`;
      if (entry.web) entry.node.classList.add('kp-web--on');
      else zoom.prepend(entry.node);
    }
    heading.textContent = text(step.heading ?? '');
    heading.hidden = !step.heading;
    caption.textContent = text(step.caption);
    caption.hidden = !step.caption;
    const form = formFor(step.id, step.form);
    formSlot.replaceChildren(...(form ? [form.node] : []));
    bubble.classList.toggle('kp-bubble--form', !!form);
    const nextText = text(step.buttonText || (form && !form.sent ? labels.skip : labels.next));
    nextButton.textContent = nextText;
    const alone = explores(step);
    nextButton.hidden = !!waitingForm() || !!step.choices?.length || alone;
    links.replaceChildren(
      ...(step.page?.links ?? []).map((l) => {
        const node = el('button', 'kp-link');
        node.type = 'button';
        node.setAttribute('aria-label', entry?.web?.nameOf(l.k) || nextText);
        node.addEventListener(
          'click',
          user(() => {
            if (root.hasAttribute('aria-busy')) return;
            const form = waitingForm();
            if (form) form.focus();
            else follow(l.target, true);
          }),
        );
        return node;
      }),
    );
    choices.replaceChildren(
      ...(waitingForm() ? [] : (step.choices ?? [])).map((choice) => {
        const node = el('button', 'kp-btn', text(choice.text));
        node.type = 'button';
        node.addEventListener(
          'click',
          user(() => {
            if (root.hasAttribute('aria-busy')) return;
            hooks.event?.('choice_made', step.id, choice.id);
            follow(choice.target, true);
          }),
        );
        return node;
      }),
    );
    choices.hidden = !choices.childElementCount;
    nextButton.classList.toggle('kp-btn--quiet', !!form && !form.sent);
    backText.hidden = index === 0 && !trail.length;
    light.hidden = alone || !shines(step);
    if (step.hotspot && !alone && !shines(step)) {
      hot.hidden = false;
      hot.className = `kp-hot kp-hot--${step.hotspot.style}`;
      hot.setAttribute('aria-label', `${nextText}: ${nameOf(step)}`.slice(0, 160));
    } else {
      hot.hidden = true;
    }
    announce(step);
    if (kept)
      kept = undefined; // The same step in another language was seen already.
    else hooks.event?.('step_seen', step.id);
    startClip();
    showSound();
    speak();
    layout();
    // Fonts that come late move things.
    if (entry?.web) void entry.done.then(() => ticket === waiting && layout());
    preload();
    schedule();
    if (!focus) return;
    if (form && !form.sent) form.focus();
    else
      (hot.hidden
        ? (choices.querySelector('button') ??
          (alone ? links.querySelector<HTMLElement>('button:not([hidden])') : null) ??
          nextButton)
        : hot
      ).focus({
        preventScroll: true,
      });
  }

  function go(target: number, focus = false) {
    index = Math.max(0, Math.min(total, target));
    render(focus);
  }
  /** A step that no longer exists leads on to the one below, never nowhere. */
  const indexOf = (id: string) => {
    const found = steps.findIndex((s) => s.id === id);
    return found < 0 ? index + 1 : found;
  };
  /** Choices are the only way on: there is no hotspot beside them. */
  const onlyChoices = () =>
    explores(steps[index]) ||
    (!!steps[index]?.choices?.length && (!steps[index]?.hotspot || shines(steps[index])));

  function jump(target: number, focus: boolean) {
    trail = [...trail, index].slice(-500);
    go(target, focus);
  }
  function follow(target: PlayerTarget | null | undefined, focus: boolean) {
    const step = steps[index];
    if (step) hooks.event?.('step_completed', step.id);
    if (target?.to === 'url') return leave(target);
    jump(target ? (target.to === 'end' ? total : indexOf(target.step)) : index + 1, focus);
  }
  function leave(target: { url: string; here?: boolean }) {
    // Our own demos stay in place; other sites open beside an embedded demo, not inside it.
    const own = target.here && new URL(target.url, location.href).origin === location.origin;
    if (!own && !isSafeLink(target.url)) return jump(index + 1, true);
    if (data.mode === 'page' || (own && data.mode === 'embed')) location.assign(target.url);
    else window.open(target.url, '_blank', 'noopener');
  }
  const next = (focus = false) => {
    if (index < total) follow(steps[index]!.next, focus);
  };
  const back = (focus = false) => go(trail.pop() ?? index - 1, focus);
  const restart = (focus = false) => {
    trail = [];
    go(0, focus);
  };

  // ---- Chapters --------------------------------------------------------------
  function closeChapters() {
    chapterMenu.hidden = true;
    chapterButton.setAttribute('aria-expanded', 'false');
  }
  function openChapters() {
    // A form that must be sent can't be skipped by jumping past it.
    const gate = steps.findIndex(
      (s, i) => i >= index && s.form?.required && !formFor(s.id, s.form)?.sent,
    );
    const current = chapters.filter((c) => c <= index).pop();
    chapterMenu.replaceChildren(
      ...chapters.map((i) => {
        const item = el('button', 'kp-chapter', text(steps[i]!.heading!));
        item.type = 'button';
        item.disabled = gate >= 0 && i > gate;
        if (i === current) item.setAttribute('aria-current', 'step');
        item.addEventListener(
          'click',
          user(() => jump(i, true)),
        );
        return item;
      }),
    );
    chapterMenu.hidden = false;
    chapterButton.setAttribute('aria-expanded', 'true');
    chapterMenu.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }
  chapterButton.addEventListener('click', () =>
    chapterMenu.hidden ? openChapters() : closeChapters(),
  );

  function togglePlay() {
    playing = !playing;
    const label = playing ? labels.pause : labels.play;
    pauseButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    pauseButton.setAttribute('aria-label', label);
    pauseButton.title = label;
    if (!playing && running()) clip?.pause();
    else if (playing && root.classList.contains('kp--clip')) playClip();
    schedule();
  }

  // User actions stop autoplay from jumping ahead of them.
  const user = (fn: () => void) => () => {
    if (playing) togglePlay();
    fn();
  };
  // Clicks while the next image loads must not skip a step nobody has seen.
  const forward = (focus: boolean) =>
    user(() => {
      if (root.hasAttribute('aria-busy')) return;
      const form = waitingForm();
      if (form) form.focus();
      else if (onlyChoices())
        (choices.querySelector('button') ?? links.querySelector('button'))?.focus();
      else next(focus);
    });

  hot.addEventListener('click', forward(true));
  nextButton.addEventListener('click', forward(true));
  backText.addEventListener(
    'click',
    user(() => back(true)),
  );
  backIcon.addEventListener(
    'click',
    user(() => back(false)),
  );
  restartIcon.addEventListener(
    'click',
    user(() => restart(false)),
  );
  restartButton.addEventListener(
    'click',
    user(() => restart(true)),
  );
  pauseButton.addEventListener('click', togglePlay);
  retry.addEventListener('click', () => {
    forget(index);
    render(true);
  });
  // A click beside the hotspot shows where to click instead of doing nothing.
  zoom.addEventListener('click', (event) => {
    const target = event.target as Node;
    if (hot.contains(target) || links.contains(target)) return;
    if (hot.hidden) {
      links.classList.remove('kp-hint');
      void links.offsetWidth;
      links.classList.add('kp-hint');
      return;
    }
    hot.classList.remove('kp-hint');
    void hot.offsetWidth;
    hot.classList.add('kp-hint');
    hintTimer = setTimeout(() => hot.classList.remove('kp-hint'), 1200);
  });
  // Without a guide the page can be scrolled like the real one.
  /** The way in which there was nothing left to scroll: that is for the page around us. */
  let edge: string | null = null;
  const scrollAt = (x: number, y: number, dx: number, dy: number): boolean => {
    const step = steps[shown];
    const web = loaded.get(shown)?.web;
    if (!web || !step?.page || step.page.guide) return false;
    const box = zoom.getBoundingClientRect();
    const scale = box.width / step.page.width;
    const way = `${shown} ${Math.sign(dx)} ${Math.sign(dy)}`;
    if (edge === way) return false;
    void web
      .scroll(
        ((x - box.left) / box.width) * 100,
        ((y - box.top) / box.height) * 100,
        dx / scale,
        dy / scale,
      )
      .then((moved) => {
        edge = moved ? null : way;
        if (moved) layout();
      });
    return true;
  };
  zoom.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && scrollAt(e.clientX, e.clientY, e.deltaX, e.deltaY)) e.preventDefault();
    },
    { passive: false },
  );
  let finger: { x: number; y: number } | null = null;
  zoom.addEventListener(
    'touchstart',
    (e) => {
      const [t] = e.touches;
      finger = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
    },
    { passive: true },
  );
  zoom.addEventListener(
    'touchmove',
    (e) => {
      const [t] = e.touches;
      if (!finger || !t) return;
      if (scrollAt(t.clientX, t.clientY, finger.x - t.clientX, finger.y - t.clientY))
        e.preventDefault();
      finger = { x: t.clientX, y: t.clientY };
    },
    { passive: false },
  );
  root.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape' && !chapterMenu.hidden) {
      closeChapters();
      chapterButton.focus();
    } else if (event.key === 'ArrowRight' && index < total) {
      event.preventDefault();
      forward(true)();
    } else if (event.key === 'ArrowLeft' && !backIcon.disabled) {
      event.preventDefault();
      user(() => back(true))();
    }
  });
  fullButton.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.requestFullscreen?.().catch(() => undefined);
  });
  const onFullscreen = () => {
    const on = document.fullscreenElement === root;
    root.classList.toggle('kp--full', on);
    const label = on ? labels.exitFullscreen : labels.fullscreen;
    fullButton.replaceChildren(icon(on ? 'exit' : 'full'));
    fullButton.setAttribute('aria-label', label);
    fullButton.title = label;
  };
  document.addEventListener('fullscreenchange', onFullscreen);

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null;
  observer?.observe(root);
  window.addEventListener('resize', layout);

  render(false);

  return {
    get index() {
      return index;
    },
    go: (i) => go(i),
    next: () => next(),
    back: () => back(),
    restart: () => restart(),
    destroy() {
      clearTimeout(timer);
      clearTimeout(hintTimer);
      clearTimeout(busyTimer);
      waiting += 1;
      audio.pause();
      audio.removeAttribute('src');
      clip = null;
      for (const i of [...clips.keys()]) forgetClip(i);
      observer?.disconnect();
      window.removeEventListener('resize', layout);
      document.removeEventListener('fullscreenchange', onFullscreen);
      root.replaceChildren();
    },
  };
}
