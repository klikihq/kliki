/** The last look before anything leaves this computer: delete steps, blur, correct captions. */
import { hotspotFor } from '@kliki/capture';
import { DEMO_LIMITS, RECORDING_LIMITS } from '@kliki/schema';
import type { StoredRecording } from '../shared/ipc';
import { t } from '../shared/text';
import { h } from './common';
import type { AskHome } from './home';

type Parts = {
  ask: AskHome;
  connected: boolean;
  notice: string | null;
  later: () => void;
  upload: () => void;
};
type Box = { x: number; y: number; w: number; h: number };

const load = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('no_picture'));
    image.src = src;
  });
const toPng = async (canvas: HTMLCanvasElement) =>
  new Uint8Array(
    await new Promise<ArrayBuffer>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b.arrayBuffer()) : reject(new Error('no_picture'))),
        'image/png',
      ),
    ),
  );

/** Leaves a handful of colours per box, so nothing of the text can be worked out again. */
function hidePart(canvas: HTMLCanvasElement, box: Box, how: 'blur' | 'cover') {
  const g = canvas.getContext('2d')!;
  const x = Math.floor((box.x / 100) * canvas.width);
  const y = Math.floor((box.y / 100) * canvas.height);
  const w = Math.min(canvas.width - x, Math.ceil((box.w / 100) * canvas.width));
  const hh = Math.min(canvas.height - y, Math.ceil((box.h / 100) * canvas.height));
  if (w < 1 || hh < 1) return;
  if (how === 'cover') {
    g.fillStyle = '#17161c';
    g.fillRect(x, y, w, hh);
    return;
  }
  const cell = Math.max(24, Math.min(w, hh) / 3);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w / cell));
  small.height = Math.max(1, Math.round(hh / cell));
  const s = small.getContext('2d')!;
  s.imageSmoothingQuality = 'high';
  s.drawImage(canvas, x, y, w, hh, 0, 0, small.width, small.height);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, small.width, small.height, x, y, w, hh);
}

export async function showReview(root: HTMLElement, first: StoredRecording, parts: Parts) {
  const { ask } = parts;
  let recording = first;
  let at = 0;
  let boxes: Box[] = [];
  let before: { step: string; png: Uint8Array<ArrayBuffer> } | null = null;
  let problem = '';
  const { id } = first;
  const picture = (s: StoredRecording['steps'][number]) =>
    `/recording/${id}/${s.details.id}.png?${s.picture}`;

  const change = async (work: () => Promise<StoredRecording>) => {
    problem = '';
    try {
      recording = await work();
    } catch {
      problem = t('desktop.diskFailed');
    }
    draw();
  };

  function draw() {
    at = Math.min(at, Math.max(0, recording.steps.length - 1));
    const step = recording.steps[at];
    const keep = root.querySelector('.steps')?.scrollTop ?? 0;
    root.className = 'review';
    root.replaceChildren(
      h(
        'header',
        {},
        h('h1', {}, t('desktop.reviewTitle')),
        h('button', { onclick: parts.later }, t('desktop.later')),
        h(
          'button',
          {
            className: 'main',
            disabled: !recording.steps.length || !parts.connected,
            onclick: parts.upload,
          },
          t('extension.uploadIt'),
        ),
      ),
      h('p', { className: 'muted' }, t('desktop.reviewIntro')),
      ...[parts.notice, parts.connected ? null : t('desktop.connectFirst')]
        .filter((n) => !!n)
        .map((n) => h('p', { className: 'box', role: 'status' }, n)),
      ...(problem ? [h('p', { className: 'error', role: 'alert' }, problem)] : []),
      h(
        'div',
        { className: 'columns' },
        h(
          'ol',
          { className: 'steps', label: t('editor.steps') },
          ...recording.steps.map((s, i) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  ariaCurrent: i === at ? 'step' : null,
                  onclick: () => {
                    at = i;
                    boxes = [];
                    draw();
                  },
                },
                h('img', { src: picture(s), alt: '', loading: 'lazy' }),
                h('span', {}, `${i + 1}. ${s.details.caption || t('player.untitledStep')}`),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'stage' },
          ...(step ? stepView(step) : [h('p', {}, t('desktop.noSteps'))]),
          ...(recording.video ? videoView() : []),
        ),
      ),
    );
    root.querySelector('.steps')!.scrollTop = keep;
  }

  function stepView(step: StoredRecording['steps'][number]) {
    const spot = hotspotFor(step.details.click, step.details.box);
    const place = (el: HTMLElement, b: Box) =>
      Object.assign(el.style, {
        left: `${b.x}%`,
        top: `${b.y}%`,
        width: `${b.w}%`,
        height: `${b.h}%`,
      });
    const canvas = h('div', { className: 'picture', role: 'group', label: t('desktop.drawHint') });
    canvas.append(h('img', { src: picture(step), alt: '', draggable: false }));
    if (spot) {
      const mark = h('span', { className: 'spot' });
      place(mark, spot);
      canvas.append(mark);
    }
    const drawn = boxes.map((b) => {
      const el = h('span', { className: 'part' });
      place(el, b);
      canvas.append(el);
      return el;
    });
    let from: { x: number; y: number } | null = null;
    let live: HTMLElement | null = null;
    const point = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
        y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
      };
    };
    const box = (p: { x: number; y: number }): Box => ({
      x: Math.min(from!.x, p.x),
      y: Math.min(from!.y, p.y),
      w: Math.abs(p.x - from!.x),
      h: Math.abs(p.y - from!.y),
    });
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      from = point(e);
      live = h('span', { className: 'part' });
      canvas.append(live);
    };
    canvas.onpointermove = (e) => {
      if (from && live) place(live, box(point(e)));
    };
    canvas.onpointerup = (e) => {
      if (!from) return;
      const b = box(point(e));
      from = null;
      if (b.w > 0.4 && b.h > 0.4) boxes.push(b);
      draw();
    };

    const hideParts = (how: 'blur' | 'cover') => () =>
      void change(async () => {
        const image = await load(picture(step));
        const c = document.createElement('canvas');
        c.width = image.naturalWidth;
        c.height = image.naturalHeight;
        c.getContext('2d')!.drawImage(image, 0, 0);
        before = { step: step.details.id, png: await toPng(c) };
        for (const b of boxes) hidePart(c, b, how);
        const png = await toPng(c);
        boxes = [];
        return ask('picture', { id, step: step.details.id, png });
      });
    const caption = h('textarea', {
      id: 'caption',
      rows: 2,
      maxLength: DEMO_LIMITS.caption,
      value: step.details.caption,
      onchange: () =>
        void change(() => ask('caption', { id, step: step.details.id, caption: caption.value })),
    });
    return [
      canvas,
      h(
        'div',
        { className: 'row' },
        h('button', { disabled: !drawn.length, onclick: hideParts('blur') }, t('editor.applyBlur')),
        h(
          'button',
          { disabled: !drawn.length, onclick: hideParts('cover') },
          t('editor.applyRedact'),
        ),
        drawn.length
          ? h(
              'button',
              {
                onclick: () => {
                  boxes = [];
                  draw();
                },
              },
              t('desktop.clearParts'),
            )
          : null,
        before?.step === step.details.id
          ? h(
              'button',
              {
                onclick: () =>
                  void change(async () => {
                    const { png } = before!;
                    before = null;
                    return ask('picture', { id, step: step.details.id, png });
                  }),
              },
              t('editor.undo'),
            )
          : null,
        h(
          'button',
          {
            className: 'end',
            onclick: () => {
              boxes = [];
              void change(() => ask('delete-step', { id, step: step.details.id }));
            },
          },
          t('desktop.deleteStep'),
        ),
      ),
      h('p', { className: 'muted' }, t('desktop.drawHint')),
      step.details.uncertain ? h('p', { className: 'box' }, t('desktop.uncertain')) : null,
      h('label', {}, t('editor.caption'), caption),
    ].filter((n) => !!n);
  }

  // Made once, so it doesn't start again whenever something else changes.
  let film: HTMLVideoElement | null = null;
  function videoView() {
    film ??= (() => {
      const v = h('video', { controls: true, preload: 'metadata' });
      v.src = `/recording/${id}/video.webm`;
      // Recorded as it went along, so the file doesn't say how long it is until it was read once.
      v.onloadedmetadata = () => {
        if (v.duration !== Infinity) return;
        v.currentTime = 1e9;
        v.ontimeupdate = () => {
          v.ontimeupdate = null;
          v.currentTime = 0;
        };
      };
      return v;
    })();
    const video = film;
    const full = recording.steps.length >= RECORDING_LIMITS.steps;
    return [
      h('h2', {}, t('desktop.videoTitle')),
      h('p', { className: 'muted' }, t('desktop.videoIntro')),
      video,
      h(
        'div',
        { className: 'row' },
        h(
          'button',
          {
            disabled: full,
            onclick: () =>
              void change(async () => {
                video.pause();
                const c = document.createElement('canvas');
                c.width = video.videoWidth;
                c.height = video.videoHeight;
                c.getContext('2d')!.drawImage(video, 0, 0);
                const time = Math.round(video.currentTime * 1000);
                const next = await ask('video-step', {
                  id,
                  png: await toPng(c),
                  time,
                  width: c.width,
                  height: c.height,
                });
                const known = new Set(recording.steps.map((s) => s.details.id));
                at = Math.max(
                  0,
                  next.steps.findIndex((s) => !known.has(s.details.id)),
                );
                boxes = [];
                return next;
              }),
          },
          t('desktop.videoStep'),
        ),
        h('button', { onclick: () => void ask('save-video', { id }) }, t('desktop.videoSave')),
      ),
    ];
  }

  draw();
}
