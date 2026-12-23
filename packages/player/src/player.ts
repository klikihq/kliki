/**
 * The demo player. Builds its own DOM inside `root`; all demo text is set with
 * textContent, never parsed as HTML.
 */
import { fill, isSafeLink, NARROW_WIDTH, placeBubble, zoomTo } from './layout';
import { HEIGHT_MESSAGE, type PlayerData, type PlayerImage, type PlayerStep } from './types';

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
  next: 'M9 5l7 7-7 7',
  restart: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4.5H9',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  exit: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  pause: 'M9 5v14M15 5v14',
  play: 'M8 5l11 7-11 7z',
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

export function mount(root: HTMLElement, data: PlayerData): PlayerHandle {
  const { labels, steps } = data;
  const total = steps.length;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let index = 0;
  let playing = data.settings.autoplay && total > 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  // ---- Structure -----------------------------------------------------------
  root.replaceChildren();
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
  const img = el('img', 'kp-img');
  img.alt = '';
  img.decoding = 'async';
  const hot = el('button', 'kp-hot');
  hot.type = 'button';
  hot.append(el('span', 'kp-mark'));
  zoom.append(img, hot);

  const error = el('div', 'kp-error');
  error.hidden = true;
  const retry = el('button', 'kp-btn', labels.retry);
  retry.type = 'button';
  error.append(el('p', '', labels.imageFailed), retry);
  stage.append(zoom, error);

  const bubble = el('div', 'kp-bubble');
  const caption = el('p', 'kp-caption');
  const actions = el('div', 'kp-actions');
  const backText = el('button', 'kp-btn kp-btn--quiet', labels.back);
  backText.type = 'button';
  const nextButton = el('button', 'kp-btn');
  nextButton.type = 'button';
  actions.append(backText, nextButton);
  bubble.append(caption, actions);
  frame.append(stage, bubble);

  const bar = el('div', 'kp-bar');
  const backIcon = iconButton('back', labels.back);
  const progress = el('div', 'kp-progress');
  progress.setAttribute('aria-hidden', 'true');
  const progressFill = el('div', 'kp-progress-fill');
  progress.append(progressFill);
  const count = el('span', 'kp-count');
  const nextIcon = iconButton('next', labels.next);
  const restartIcon = iconButton('restart', labels.restart);
  const pauseButton = iconButton('pause', labels.pause);
  pauseButton.hidden = !data.settings.autoplay || total < 2;
  const canFullscreen =
    data.mode !== 'file' && !!root.requestFullscreen && document.fullscreenEnabled;
  const fullButton = iconButton('full', labels.fullscreen);
  fullButton.hidden = !canFullscreen;
  bar.append(backIcon, progress, count, nextIcon, pauseButton, restartIcon, fullButton);

  const end = el('div', 'kp-end');
  end.hidden = true;
  const endTitle = el('h2', 'kp-end-title', labels.endTitle);
  endTitle.tabIndex = -1;
  const endMessage = el('p', 'kp-end-message', data.end.message);
  endMessage.hidden = !data.end.message;
  const endActions = el('div', 'kp-actions');
  const button = data.end.button && isSafeLink(data.end.button.url) ? data.end.button : null;
  if (button) {
    const link = el('a', 'kp-btn', button.text);
    link.href = button.url;
    link.rel = 'noopener noreferrer';
    if (data.mode !== 'page') {
      link.target = '_blank';
      link.setAttribute('aria-label', fill(labels.newTab, { text: button.text }));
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
  end.append(endTitle, endMessage, endActions);

  root.append(live, frame, end, bar);

  // ---- Behaviour ------------------------------------------------------------
  const current = (): PlayerStep | undefined => steps[index];

  function announce(step: PlayerStep) {
    live.textContent = `${fill(labels.stepOf, { n: index + 1, total })}. ${step.caption || labels.untitledStep}`;
  }

  function schedule() {
    clearTimeout(timer);
    if (playing && index < total)
      timer = setTimeout(() => next(), data.settings.autoplaySeconds * 1000);
  }

  function preload(step: PlayerStep | undefined) {
    if (!step) return;
    const image = new Image();
    if (step.image.srcset) {
      image.srcset = step.image.srcset;
      image.sizes = sizes();
    }
    image.src = step.image.src;
  }

  function sizes() {
    return `${Math.round(stage.clientWidth || root.clientWidth || 800)}px`;
  }

  function layout() {
    const step = current();
    if (!step) return postHeight();
    const width = stage.clientWidth;
    if (!width) return;
    const height = (width * step.image.height) / step.image.width;
    const narrow = width < NARROW_WIDTH;
    root.classList.toggle('kp--narrow', narrow);
    const spot = step.hotspot
      ? {
          x: (step.hotspot.x / 100) * width,
          y: (step.hotspot.y / 100) * height,
          w: (step.hotspot.w / 100) * width,
          h: (step.hotspot.h / 100) * height,
        }
      : null;
    const z = zoomTo({ w: width, h: height }, { w: step.image.width, h: step.image.height }, spot);
    zoom.style.transform = z.scale === 1 ? '' : `translate(${z.x}px, ${z.y}px) scale(${z.scale})`;
    if (narrow) {
      bubble.style.left = '';
      bubble.style.top = '';
      bubble.removeAttribute('data-side');
    } else {
      const placed = placeBubble(
        { w: width, h: height },
        spot,
        { w: bubble.offsetWidth, h: bubble.offsetHeight },
        step.hotspot?.side ?? 'auto',
      );
      bubble.style.left = `${placed.left}px`;
      bubble.style.top = `${placed.top}px`;
      bubble.dataset['side'] = placed.side;
    }
    postHeight();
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
    clearTimeout(hintTimer);
    hot.classList.remove('kp-hint');
    const atEnd = index >= total;
    frame.hidden = atEnd;
    end.hidden = !atEnd;
    progressFill.style.width = `${total ? (Math.min(index + 1, total) / total) * 100 : 100}%`;
    count.textContent = `${Math.min(index + 1, total)} / ${total}`;
    backIcon.disabled = index === 0;
    nextIcon.disabled = atEnd;
    if (atEnd) {
      live.textContent = labels.endTitle;
      clearTimeout(timer);
      if (focus) endTitle.focus();
      postHeight();
      return;
    }
    const step = steps[index]!;
    error.hidden = true;
    stage.style.aspectRatio = `${step.image.width} / ${step.image.height}`;
    setImage(img, step.image, sizes());
    caption.textContent = step.caption;
    caption.hidden = !step.caption;
    nextButton.textContent = step.buttonText || labels.next;
    backText.hidden = index === 0;
    if (step.hotspot) {
      hot.hidden = false;
      hot.className = `kp-hot kp-hot--${step.hotspot.style}`;
      hot.style.left = `${step.hotspot.x}%`;
      hot.style.top = `${step.hotspot.y}%`;
      hot.style.width = `${step.hotspot.w}%`;
      hot.style.height = `${step.hotspot.h}%`;
      hot.setAttribute(
        'aria-label',
        `${step.buttonText || labels.next}: ${step.caption || labels.untitledStep}`.slice(0, 160),
      );
    } else {
      hot.hidden = true;
    }
    announce(step);
    layout();
    preload(steps[index + 1]);
    schedule();
    if (focus) (step.hotspot ? hot : nextButton).focus({ preventScroll: true });
  }

  function go(target: number, focus = false) {
    index = Math.max(0, Math.min(total, target));
    render(focus);
  }
  const next = (focus = false) => go(index + 1, focus);
  const back = (focus = false) => go(index - 1, focus);
  const restart = (focus = false) => go(0, focus);

  function togglePlay() {
    playing = !playing;
    const label = playing ? labels.pause : labels.play;
    pauseButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    pauseButton.setAttribute('aria-label', label);
    pauseButton.title = label;
    schedule();
  }

  // User actions stop autoplay from jumping ahead of them.
  const user = (fn: () => void) => () => {
    if (playing) togglePlay();
    fn();
  };

  hot.addEventListener(
    'click',
    user(() => next(true)),
  );
  nextButton.addEventListener(
    'click',
    user(() => next(true)),
  );
  nextIcon.addEventListener(
    'click',
    user(() => next(false)),
  );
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
    const step = current();
    if (step) setImage(img, step.image, sizes());
  });
  img.addEventListener('load', () => {
    error.hidden = true;
    layout();
  });
  img.addEventListener('error', () => {
    error.hidden = false;
  });
  // A click beside the hotspot shows where to click instead of doing nothing.
  zoom.addEventListener('click', (event) => {
    if (event.target === hot || hot.contains(event.target as Node) || hot.hidden) return;
    hot.classList.remove('kp-hint');
    void hot.offsetWidth;
    hot.classList.add('kp-hint');
    hintTimer = setTimeout(() => hot.classList.remove('kp-hint'), 1200);
  });
  root.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'ArrowRight' && index < total) {
      event.preventDefault();
      user(() => next(true))();
    } else if (event.key === 'ArrowLeft' && index > 0) {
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
      observer?.disconnect();
      window.removeEventListener('resize', layout);
      document.removeEventListener('fullscreenchange', onFullscreen);
      root.replaceChildren();
    },
  };
}
