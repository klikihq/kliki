import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeBubble, zoomTo } from './layout';
import { mount } from './player';
import type { PlayerData } from './types';

const labels = {
  next: 'Next',
  back: 'Back',
  restart: 'Restart',
  stepOf: 'Step {n} of {total}',
  fullscreen: 'Full screen',
  exitFullscreen: 'Exit full screen',
  pause: 'Pause',
  play: 'Play',
  endTitle: "That's the end",
  imageFailed: "This image couldn't load.",
  retry: 'Try again',
  untitledStep: 'Continue',
  chapters: 'Chapters',
  playClip: 'Play the clip',
  pauseClip: 'Pause the clip',
  replayClip: 'Play the clip again',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  captionsOn: 'Show words',
  captionsOff: 'Hide words',
  aiVoice: 'AI-generated voice',
  spoken: 'Spoken words',
  language: 'Language',
  newTab: '{text} (opens in a new tab)',
  region: 'Interactive demo: {title}',
  form: 'Questions',
  optional: '{label} (optional)',
  choose: 'Choose',
  send: 'Send',
  sending: 'Sending',
  sent: 'Thanks',
  sendFailed: "Couldn't send",
  skip: 'Skip',
  previewForm: 'Not sent in previews',
  problems: {
    required: 'Fill this in',
    email: 'Bad email',
    phone: 'Bad phone',
    choice: 'Choose one',
    tooLong: 'Too long',
  },
  ask: 'May we?',
  askYes: 'Yes',
  askNo: 'No',
};

function demo(overrides: Partial<PlayerData> = {}): PlayerData {
  return {
    title: 'Tour',
    steps: [1, 2, 3].map((n) => ({
      id: `s${n}`,
      image: { src: `https://img.example/${n}.webp`, width: 1600, height: 1000 },
      caption: `Caption ${n}`,
      hotspot:
        n === 3
          ? null
          : { x: 10, y: 10, w: 10, h: 5, style: 'pulse' as const, side: 'auto' as const },
      buttonText: null,
    })),
    end: { message: 'Thanks!', button: { text: 'Book a call', url: 'https://example.com/book' } },
    settings: { autoplay: false, autoplaySeconds: 5 },
    theme: { color: '#ff5a1f', textOnColor: '#000000', font: 'system-ui', radius: 12, logo: null },
    labels,
    mode: 'page',
    ...overrides,
  };
}

let root: HTMLElement;
let finishLoading: (() => void)[];
let holdImages: boolean;
/** Lets images that finished loading reach the player. */
const settle = () => new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

beforeEach(() => {
  holdImages = false;
  finishLoading = [];
  HTMLImageElement.prototype.decode = () =>
    holdImages ? new Promise((resolve) => finishLoading.push(resolve)) : Promise.resolve();
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById('root')!;
});

const q = (s: string) => root.querySelector<HTMLElement>(s)!;

describe('player', () => {
  it('walks through every step to the end screen', async () => {
    const player = mount(root, demo());
    expect(q('.kp-caption').textContent).toBe('Caption 1');
    expect(q('.kp-count').textContent).toBe('1 / 3');
    await settle();
    q('.kp-hot').click();
    expect(q('.kp-caption').textContent).toBe('Caption 2');
    await settle();
    q('.kp-hot').click();
    expect(q('.kp-hot').hidden).toBe(true); // step 3 has no hotspot
    q('.kp-bubble .kp-btn:not(.kp-btn--quiet)').click();
    expect(player.index).toBe(3);
    expect(q('.kp-end').hidden).toBe(false);
    expect(q('.kp-end a').getAttribute('href')).toBe('https://example.com/book');
    q('.kp-end button').click();
    expect(player.index).toBe(0);
  });

  it('shows a spotlight that is no button, and goes on with Next', async () => {
    const data = demo();
    data.steps[0]!.hotspot!.style = 'spotlight';
    const player = mount(root, data);
    await settle();
    expect(q('.kp-hot').hidden).toBe(true);
    expect(q('.kp-spot').hidden).toBe(false);
    q('.kp-zoom').click();
    expect(player.index).toBe(0);
    q('.kp-bubble .kp-btn:not(.kp-btn--quiet)').click();
    expect(player.index).toBe(1);
    await settle();
    expect(q('.kp-spot').hidden).toBe(true);
    expect(q('.kp-hot').hidden).toBe(false);
  });

  it('leaves the choices as the only way on beside a spotlight', async () => {
    const data = demo();
    data.steps[0]!.hotspot!.style = 'spotlight';
    data.steps[0]!.choices = [{ id: 'c', text: 'This way', target: null }];
    const player = mount(root, data);
    await settle();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(player.index).toBe(0);
    expect(document.activeElement?.textContent).toBe('This way');
  });

  it('never parses demo text as HTML', () => {
    const data = demo();
    data.steps[0]!.caption = '<img src=x onerror="window.hacked=1">';
    data.end.message = '<b>bold</b>';
    mount(root, data);
    expect(root.querySelector('.kp-caption img')).toBeNull();
    expect(q('.kp-caption').textContent).toContain('<img');
  });

  it('refuses unsafe end links', () => {
    mount(root, demo({ end: { message: '', button: { text: 'Go', url: 'javascript:alert(1)' } } }));
    expect(root.querySelector('.kp-end a')).toBeNull();
  });

  it('works with the keyboard and announces each step', async () => {
    mount(root, demo());
    await settle();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(q('.kp-sr').textContent).toBe('Step 2 of 3. Caption 2');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(q('.kp-sr').textContent).toBe('Step 1 of 3. Caption 1');
  });

  it('keeps the current step on screen until the next image is ready', async () => {
    holdImages = true;
    const player = mount(root, demo());
    const picture = () => q('.kp-img').getAttribute('src');
    q('.kp-hot').click();
    q('.kp-hot').click(); // an impatient second click must not skip step 2
    expect(player.index).toBe(1);
    expect(q('.kp-caption').textContent).toBe('Caption 1');
    expect(picture()).toContain('/1.webp');
    expect(root.getAttribute('aria-busy')).toBe('true');
    finishLoading.forEach((done) => done());
    await settle();
    expect(q('.kp-caption').textContent).toBe('Caption 2');
    expect(picture()).toContain('/2.webp');
    expect(root.querySelectorAll('.kp-img')).toHaveLength(1);
    expect(root.hasAttribute('aria-busy')).toBe(false);
  });

  it('shows an error with a retry when an image cannot load', async () => {
    HTMLImageElement.prototype.decode = () => Promise.reject(new Error('offline'));
    mount(root, demo());
    await settle();
    expect(q('.kp-error').hidden).toBe(false);
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    q('.kp-error button').click();
    await settle();
    expect(q('.kp-error').hidden).toBe(true);
  });

  it('autoplays with a pause control', () => {
    vi.useFakeTimers();
    const player = mount(root, demo({ settings: { autoplay: true, autoplaySeconds: 2 } }));
    expect(q('.kp-bar [aria-label="Pause"]').hidden).toBe(false);
    vi.advanceTimersByTime(2100);
    expect(player.index).toBe(1);
    q('.kp-bar [aria-label="Pause"]').click();
    vi.advanceTimersByTime(10000);
    expect(player.index).toBe(1);
    vi.useRealTimers();
  });
});

describe('layout', () => {
  it('puts the caption where there is room', () => {
    const stage = { w: 1000, h: 600 };
    expect(
      placeBubble(stage, { x: 100, y: 100, w: 50, h: 20 }, { w: 300, h: 120 }, 'auto').side,
    ).toBe('bottom');
    expect(
      placeBubble(stage, { x: 100, y: 550, w: 50, h: 20 }, { w: 300, h: 120 }, 'auto').side,
    ).toBe('top');
    const placed = placeBubble(
      stage,
      { x: 980, y: 300, w: 10, h: 10 },
      { w: 300, h: 120 },
      'right',
    );
    expect(placed.left + 300).toBeLessThanOrEqual(1000);
  });

  it('zooms to the hotspot on narrow screens only', () => {
    expect(
      zoomTo({ w: 1000, h: 625 }, { w: 1600, h: 1000 }, { x: 10, y: 10, w: 50, h: 20 }).scale,
    ).toBe(1);
    const z = zoomTo({ w: 360, h: 225 }, { w: 1600, h: 1000 }, { x: 300, y: 150, w: 20, h: 10 });
    expect(z.scale).toBeGreaterThan(1);
    expect(z.x).toBeLessThanOrEqual(0);
    expect(z.x).toBeGreaterThanOrEqual(360 - 360 * z.scale);
  });
});

describe('forms, variables and events', () => {
  const field = (id: string, more: object = {}) => ({
    id,
    type: 'text' as const,
    label: id,
    required: true,
    options: [],
    variable: null,
    ...more,
  });
  const withForm = (required: boolean) => {
    const data = demo({ variables: { first_name: 'there' } });
    data.steps[1]!.form = {
      title: 'About you',
      submitText: null,
      required,
      fields: [field('Name', { variable: 'first_name' }), field('Note', { required: false })],
    };
    data.steps[0]!.caption = 'Hi {{first_name}}';
    data.steps[2]!.caption = 'Done, {{ first_name }}. {{unknown}}';
    data.end.message = 'Bye {{first_name}}';
    return data;
  };
  const type = (name: string, value: string) => {
    const label = [...root.querySelectorAll('label')].find((l) => l.textContent!.startsWith(name))!;
    (document.getElementById(label.htmlFor) as HTMLInputElement).value = value;
  };
  const send = () =>
    q('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const wait = () => new Promise((r) => setTimeout(r, 5));

  it('holds the viewer at a required form, then uses the answer in later texts', async () => {
    const events: string[] = [];
    const sent: unknown[] = [];
    mount(root, withForm(true), {
      event: (t, s) => void events.push(s ? `${t}:${s}` : t),
      submit: async (place, answers) => {
        sent.push([place, answers]);
        return { ok: true };
      },
    });
    expect(q('.kp-caption').textContent).toBe('Hi there');
    q('.kp-hot').click();
    await wait();
    q('.kp-hot').click(); // Blocked: the form comes first.
    await wait();
    expect(q('.kp-count').textContent).toBe('2 / 3');
    send();
    expect(q('.kp-field-error').textContent).toBe('Fill this in');
    expect(sent).toEqual([]);
    type('Name', '<b>Maya</b>');
    send();
    await wait();
    expect(sent).toEqual([['s2', { Name: '<b>Maya</b>', Note: '' }]]);
    expect(q('.kp-caption').textContent).toBe('Done, <b>Maya</b>. {{unknown}}');
    expect(root.querySelector('b')).toBeNull();
    q('.kp-actions .kp-btn:not(.kp-btn--quiet)').click();
    await wait();
    expect(q('.kp-end-message').textContent).toBe('Bye <b>Maya</b>');
    expect(events).toEqual([
      'step_seen:s1',
      'step_completed:s1',
      'step_seen:s2',
      'step_completed:s2',
      'step_seen:s3',
      'step_completed:s3',
      'finished',
    ]);
  });

  it('lets people skip an optional form, and shows what the server refused', async () => {
    let answer: { ok: boolean; problems?: Record<string, 'email'> } = {
      ok: false,
      problems: { Name: 'email' },
    };
    mount(root, withForm(false), { submit: () => Promise.resolve(answer) });
    q('.kp-hot').click();
    await wait();
    type('Name', 'x');
    send();
    await wait();
    expect(q('.kp-field-error').textContent).toBe('Bad email');
    answer = { ok: false };
    send();
    await wait();
    expect(q('[role="alert"]').textContent).toBe("Couldn't send");
    const skip = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Skip')!;
    skip.click();
    await wait();
    expect(q('.kp-count').textContent).toBe('3 / 3');
  });
});

describe('branches and chapters', () => {
  const branching = () => {
    const base = demo();
    const [a, b, c] = base.steps as [
      (typeof base.steps)[0],
      (typeof base.steps)[0],
      (typeof base.steps)[0],
    ];
    return demo({
      steps: [
        {
          ...a,
          hotspot: null,
          choices: [
            { id: 'x', text: 'Skip ahead', target: { to: 'step', step: 's3' } },
            { id: 'y', text: 'Finish', target: { to: 'end' } },
            { id: 'z', text: 'Go on', target: null },
          ],
        },
        b,
        { ...c, next: { to: 'step', step: 's2' } },
      ],
    });
  };
  const button = (name: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === name)!;

  it('follows a choice, reports it, and goes back the way the viewer came', async () => {
    const event = vi.fn();
    const player = mount(root, branching(), { event });
    expect(button('Next').hidden).toBe(true);
    expect(q('.kp-count').hidden).toBe(true);
    button('Skip ahead').click();
    await settle();
    expect(player.index).toBe(2);
    expect(event).toHaveBeenCalledWith('choice_made', 's1', 'x');
    player.next(); // loops to step 2
    await settle();
    expect(player.index).toBe(1);
    player.back();
    await settle();
    expect(player.index).toBe(2);
    player.back();
    expect(player.index).toBe(0);
  });

  it('never chooses by itself: arrow keys and autoplay wait at a choice', () => {
    vi.useFakeTimers();
    const player = mount(root, {
      ...branching(),
      settings: { autoplay: true, autoplaySeconds: 2 },
    });
    vi.advanceTimersByTime(10_000);
    expect(player.index).toBe(0);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(player.index).toBe(0);
    expect(document.activeElement?.textContent).toBe('Skip ahead');
    vi.useRealTimers();
  });

  it('goes to the end by choice, and on to the next step when a target is gone', async () => {
    const player = mount(root, branching());
    button('Finish').click();
    expect(player.index).toBe(3);
    player.restart();
    await settle();
    const lost = demo();
    lost.steps[0]!.next = { to: 'step', step: 'deleted' };
    const other = mount(root, lost);
    other.next();
    expect(other.index).toBe(1);
  });

  it('refuses unsafe addresses and opens others beside a preview', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const data = demo({ mode: 'preview' });
    data.steps[0]!.next = { to: 'url', url: 'javascript:alert(1)' };
    const player = mount(root, data);
    player.next();
    expect(open).not.toHaveBeenCalled();
    expect(player.index).toBe(1);
    data.steps[0]!.next = { to: 'url', url: 'https://example.com/more' };
    mount(root, data).next();
    expect(open).toHaveBeenCalledWith('https://example.com/more', '_blank', 'noopener');
    open.mockRestore();
  });

  it('shows a chapter without a picture and jumps between chapters', async () => {
    const chapter = (id: string, heading: string) => ({
      id,
      kind: 'chapter' as const,
      image: null,
      heading,
      caption: '',
      hotspot: null,
      buttonText: null,
    });
    const steps = demo().steps;
    const gate = {
      title: '',
      submitText: null,
      required: true,
      fields: [
        {
          id: 'f',
          type: 'text' as const,
          label: 'Name',
          required: true,
          options: [],
          variable: null,
        },
      ],
    };
    const player = mount(
      root,
      demo({
        steps: [
          chapter('c1', 'Start'),
          steps[0]!,
          chapter('c2', 'Setup'),
          { ...steps[1]!, form: gate },
          chapter('c3', 'Advanced'),
        ],
      }),
    );
    expect(q('.kp-heading').textContent).toBe('Start');
    expect(q('.kp-stage').hidden).toBe(true);
    q('[aria-label="Chapters"]').click();
    const items = [...root.querySelectorAll<HTMLButtonElement>('.kp-chapter')];
    expect(items.map((i) => [i.textContent, i.disabled])).toEqual([
      ['Start', false],
      ['Setup', false],
      ['Advanced', true], // behind a form that must be sent
    ]);
    items[1]!.click();
    await settle();
    expect(player.index).toBe(2);
    expect(q('.kp-chapters').hidden).toBe(true);
  });
});

describe('clips', () => {
  const play = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    play.mockClear();
    HTMLMediaElement.prototype.play = play;
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = vi.fn();
  });
  const film = (sound = true) => {
    const data = demo();
    data.steps[0]!.video = {
      src: 'https://a.example/1.mp4',
      seconds: 3,
      sound,
      text: 'Look at this.',
    };
    return data;
  };
  const clip = () => root.querySelector<HTMLVideoElement>('.kp-clip');

  it('plays without sound, and points at the hotspot when it ends', async () => {
    mount(root, film());
    await settle();
    expect(play).toHaveBeenCalledTimes(1);
    expect(clip()!.muted).toBe(true);
    expect(root.classList.contains('kp--clip')).toBe(true);
    clip()!.dispatchEvent(new Event('ended'));
    expect(root.classList.contains('kp--clip')).toBe(false);
    expect(q('[aria-label="Play the clip again"]').hidden).toBe(false);
  });

  it('shows the picture when the clip fails, and goes away with its step', async () => {
    const player = mount(root, film());
    await settle();
    clip()!.dispatchEvent(new Event('error'));
    expect(clip()).toBeNull();
    expect(root.classList.contains('kp--clip')).toBe(false);
    player.restart();
    player.next();
    await settle();
    expect(clip()).toBeNull();
    expect(
      root.querySelector<HTMLElement>('[aria-label$="clip"], [aria-label$="again"]')!.hidden,
    ).toBe(true);
  });

  it('offers words and sound only for clips that have sound', async () => {
    mount(root, film(false));
    await settle();
    expect(q('[aria-label="Sound on"]').hidden).toBe(true);
  });
});

describe('voiceover and languages', () => {
  const play = vi.fn(() => Promise.resolve());
  const pause = vi.fn();
  beforeEach(() => {
    play.mockClear();
    HTMLMediaElement.prototype.play = play;
    HTMLMediaElement.prototype.pause = pause;
    // The test browser has no Option constructor.
    vi.stubGlobal('Option', function (text: string, value: string) {
      const option = document.createElement('option');
      option.textContent = text;
      option.value = value;
      return option;
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const spoken = (more: Partial<PlayerData> = {}) => {
    const data = demo(more);
    data.steps[0]!.voice = { src: 'https://a.example/1.wav', seconds: 9, text: 'Welcome aboard.' };
    return data;
  };

  it('never plays sound by itself, and always offers the words', async () => {
    const player = mount(root, spoken({ settings: { autoplay: true, autoplaySeconds: 2 } }));
    await settle();
    expect(play).not.toHaveBeenCalled();
    expect(q('.kp-words').hidden).toBe(true);
    q('[aria-label="Show words"]').click();
    expect(q('.kp-words').textContent).toBe('Welcome aboard.');
    expect(play).not.toHaveBeenCalled();
    q('[aria-label="Sound on"]').click();
    expect(play).toHaveBeenCalledTimes(1);
    pause.mockClear();
    player.next();
    expect(pause).toHaveBeenCalled();
    await settle();
    expect(play).toHaveBeenCalledTimes(1); // step 2 has no recording
    expect(q('.kp-words').hidden).toBe(true);
  });

  it('shows no sound buttons on a demo without voiceover', () => {
    mount(root, demo());
    expect(q('[aria-label="Sound on"]').hidden).toBe(true);
    expect(q('.kp-language').hidden).toBe(true);
  });

  it('switches language in place and sends answers in the original wording', async () => {
    const data = demo({
      languages: [
        { code: 'en', name: 'English', texts: {} },
        {
          code: 'de',
          name: 'Deutsch',
          texts: {
            's.s2.caption': 'Beschriftung 2',
            's.s2.f.size': 'Teamgröße',
            's.s2.f.size.0': 'Klein',
            'ui.next': 'Weiter',
          },
        },
      ],
    });
    data.steps[1]!.form = {
      title: '',
      submitText: null,
      required: false,
      fields: [
        {
          id: 'size',
          type: 'choice',
          label: 'Team size',
          required: true,
          options: ['Small', 'Large'],
          variable: null,
        },
      ],
    };
    const submit = vi.fn(() => Promise.resolve({ ok: true as const }));
    const event = vi.fn();
    const player = mount(root, data, { submit, event });
    player.next();
    await settle();
    const seen = event.mock.calls.length;
    const picker = q('.kp-language') as HTMLSelectElement;
    picker.value = 'de';
    picker.dispatchEvent(new Event('change'));
    await settle();
    expect(player.index).toBe(1);
    expect(root.lang).toBe('de');
    expect(q('.kp-caption').textContent).toBe('Beschriftung 2');
    expect(event.mock.calls.length).toBe(seen); // the same step isn't counted twice
    const select = q('.kp-form-slot select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toContain('Klein');
    select.selectedIndex = [...select.options].findIndex((o) => o.textContent === 'Klein');
    q('.kp-form-slot form').dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(submit).toHaveBeenCalledWith('s2', { size: 'Small' });
  });
});
