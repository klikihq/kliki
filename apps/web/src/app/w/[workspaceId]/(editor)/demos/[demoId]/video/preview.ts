import { Film, NoStage, type Look, type Material, type Plan, type Stereo } from '@kliki/studio';
import { bufferOf } from './make';

type Events = {
  time: (t: number) => void;
  playing: (on: boolean) => void;
  failed: (error: unknown) => void;
};

/** Plays the video while it is being worked on, straight from its storyboard. */
export class Preview {
  private film: Film | null = null;
  private plan: Plan | null = null;
  private at = 0;
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  /** Starts at `since` of the clock, `offset` seconds into the video. */
  private run: { since: number; offset: number } | null = null;
  private wanted = false;
  private busy = false;
  private closed = false;
  private starting = false;
  private sound: { of: Plan; buffer: AudioBuffer | null } | null = null;

  constructor(
    private readonly place: HTMLElement,
    private readonly events: Events,
  ) {}

  get time() {
    return this.at;
  }

  /** Opens it anew: another shape, color or language. */
  open(plan: Plan, look: Look, material: Material) {
    this.pause();
    this.film?.close();
    this.film = null;
    this.plan = plan;
    const wide = this.place.clientWidth * (window.devicePixelRatio || 1);
    const full = { wide: 1920, tall: 1080, square: 1080 }[look.shape];
    const pixels = Math.min(1, Math.max(0.3, wide / full));
    this.film = Film.open(plan, look, material, { pixels });
    const { canvas } = this.film;
    canvas.className = 'block size-full';
    canvas.setAttribute('aria-hidden', 'true');
    this.place.replaceChildren(canvas);
    this.seek(Math.min(this.at, plan.seconds));
  }

  change(plan: Plan) {
    if (!this.film) return;
    this.pause();
    this.plan = plan;
    this.film.replan(plan);
    this.seek(Math.min(this.at, plan.seconds));
  }

  seek(t: number) {
    const going = !!this.run;
    if (going) this.halt();
    this.at = Math.max(0, Math.min(t, (this.plan?.seconds ?? 0) - 0.02));
    this.events.time(this.at);
    if (going) void this.start();
    void this.show();
  }

  /** `sound` is only made when somebody wants to hear it. */
  async play(sound: () => Promise<Stereo | null>) {
    const { plan } = this;
    if (!plan || !this.film || this.run || this.starting) return;
    if (this.at >= plan.seconds - 0.1) this.at = 0;
    // Has to be made during the click, or browsers keep it quiet.
    this.context ??= new AudioContext();
    void this.context.resume();
    this.starting = true;
    try {
      if (this.sound?.of !== plan) {
        const made = await sound();
        if (this.closed || this.plan !== plan) return;
        this.sound = { of: plan, buffer: made && bufferOf(made) };
      }
      await this.film.load(this.at);
      if (this.closed || this.plan !== plan) return;
    } finally {
      this.starting = false;
    }
    this.start();
    this.events.playing(true);
    void this.show();
  }

  private start() {
    const { context, plan } = this;
    if (!context || !plan) return;
    if (this.sound?.of === plan && this.sound.buffer) {
      this.source = context.createBufferSource();
      this.source.buffer = this.sound.buffer;
      this.source.connect(context.destination);
      this.source.start(0, this.at);
    }
    this.run = { since: context.currentTime, offset: this.at };
  }
  private halt() {
    this.source?.stop();
    this.source = null;
    this.run = null;
  }
  pause() {
    if (!this.run) return;
    this.halt();
    this.events.playing(false);
  }

  /** Draws again and again while it plays, and once when it doesn't. */
  private async show() {
    this.wanted = true;
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.wanted && !this.closed) {
        this.wanted = false;
        const { film, plan, run, context } = this;
        if (!film || !plan) break;
        if (film.stage.lost) throw new NoStage();
        if (run && context) {
          this.at = run.offset + (context.currentTime - run.since);
          if (this.at >= plan.seconds) {
            this.at = plan.seconds - 0.02;
            this.pause();
          }
          this.events.time(this.at);
        }
        // The very start is empty. Until somebody plays it, the first words are shown there.
        const [first] = plan.parts;
        const poster = first ? Math.min(first.words[0] + 1.3, first.length * 0.7) : 0;
        const t = run || this.at > 0 ? this.at : poster;
        await film.load(t);
        if (film === this.film && !this.closed) film.draw(t);
        if (this.run) {
          this.wanted = true;
          await new Promise((r) => requestAnimationFrame(r));
        }
      }
    } catch (error) {
      if (!this.closed) this.events.failed(error);
    } finally {
      this.busy = false;
    }
  }

  close() {
    this.closed = true;
    this.halt();
    this.film?.close();
    this.film = null;
    void this.context?.close();
  }
}
