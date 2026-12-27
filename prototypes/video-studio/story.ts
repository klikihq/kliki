/** The film: what is where at every moment. */
import { both, camera, clamp, into, mix, pop, span } from './motion';
import { Apart, place, type Piece } from './pieces';
import { form, home, library, results, rowsAll, rowsMedium, types } from './screens';
import type { Quad, Stage, Tex } from './stage';
import { say } from './words';

export const LENGTH = 26;
type Color = [number, number, number];
const GREEN: Color = [0.09, 0.42, 0.28];
const CREAM: Color = [0.953, 0.957, 0.933];
const AMBER = '#f5a524';
const BAR = 40;

function sketch(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  return canvas;
}

export async function prepare(stage: Stage, fonts: string) {
  const [any, only, make, start, end] = await Promise.all(
    [library(fonts, false), library(fonts, true), form(fonts), home(fonts), results(fonts)].map(
      (p) => Apart.open(stage, p),
    ),
  );
  const list: Record<string, Piece> = {};
  for (const name of [
    'side',
    'title',
    'new',
    'tabs',
    'search',
    'filter',
    'head',
    'menu',
    ...rowsAll,
  ])
    list[name] = await any!.piece(name);
  const mediumBox = any!.box('medium');
  const after: Record<string, Piece> = { filter: await only!.piece('filter') };
  for (const name of rowsMedium) after[name] = await only!.piece(name);
  const fields: Record<string, Piece> = {};
  for (const name of ['side', 'title', 'save', 'l1', 'l2', ...types])
    fields[name] = await make!.piece(name, types.includes(name as 'sql') ? 5 : 3);
  const field = make!.box('field');
  const area = make!.box('area');
  const whole = {
    home: await start!.plate([]),
    library: await only!.plate([]),
    form: await make!.plate([]),
    results: await end!.plate([]),
  };

  const ground = stage.texture(
    sketch(960, 540, (ctx) => {
      ctx.fillStyle = '#0b2219';
      ctx.fillRect(0, 0, 960, 540);
      for (const [x, y, r, c] of [
        [700, 120, 620, 'rgb(27 104 71 / .75)'],
        [120, 520, 460, 'rgb(18 74 51 / .8)'],
      ] as const) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, c);
        g.addColorStop(1, 'rgb(11 34 25 / 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 960, 540);
      }
      // A little grain, so the soft colors don't show steps.
      const all = ctx.getImageData(0, 0, 960, 540);
      let seed = 7;
      for (let i = 0; i < all.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647;
        const n = (seed % 5) - 2;
        for (let c = 0; c < 3; c++) all.data[i + c]! += n;
      }
      ctx.putImageData(all, 0, 0);
    }),
  );
  const bar = stage.texture(
    sketch(1280 * 2, BAR * 2, (ctx) => {
      ctx.scale(2, 2);
      ctx.fillStyle = '#e6e8df';
      ctx.fillRect(0, 0, 1280, BAR);
      for (const i of [0, 1, 2]) {
        ctx.fillStyle = '#c3c8bc';
        ctx.beginPath();
        ctx.arc(24 + i * 20, BAR / 2, 6, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = '#f7f8f3';
      ctx.beginPath();
      ctx.roundRect(490, 8, 300, 24, 7);
      ctx.fill();
      ctx.fillStyle = '#66716a';
      ctx.font = '600 13px Manrope';
      ctx.textAlign = 'center';
      ctx.fillText('hirentic.in', 640, 25);
    }),
  );
  const arrow = stage.texture(
    sketch(160, 200, (ctx) => {
      ctx.shadowColor = 'rgb(0 0 0 / .4)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      const path = new Path2D('M20 16 L20 144 L52 114 L74 164 L98 153 L76 105 L120 102 Z');
      ctx.lineJoin = 'round';
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#fff';
      ctx.stroke(path);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#111';
      ctx.fill(path);
    }),
  );
  const ring = stage.texture(
    sketch(256, 256, (ctx) => {
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 12;
      ctx.arc(128, 128, 118, 0, 7);
      ctx.stroke();
    }),
  );
  let sheet: Tex | undefined;
  let mark: Tex | undefined;
  let typed: Tex | undefined;

  // -------------------------------------------------------------------------

  const shadow = (q: Quad, soft: number, alpha: number, down = soft * 0.4) =>
    stage.draw({ ...q, tex: undefined, color: [0, 0.05, 0.03], blur: soft, alpha, y: q.y + down });

  function windowFrame(alpha = 1, z = 0, at = { x: 0, y: 0 }) {
    const whole = { x: at.x, y: at.y - BAR / 2, z, w: 1280, h: 800 + BAR, radius: 18 };
    shadow(whole, 90, 0.5 * alpha, 50);
    stage.draw({ ...whole, color: CREAM, alpha });
    // Only its upper corners are round, so the lower ones lie under the page.
    stage.draw({
      ...whole,
      y: at.y - 400 - 9,
      h: 18,
      radius: 0,
      color: [0.902, 0.91, 0.875],
      alpha,
    });
    stage.draw({ ...whole, y: at.y - 400 - BAR / 2, h: BAR, radius: 18, tex: bar, alpha });
  }
  const piece = (p: Piece, more: Partial<Quad> = {}) => {
    const at = place(p);
    stage.draw({
      ...at,
      ...more,
      x: at.x + (more.x ?? 0),
      y: at.y + (more.y ?? 0),
      tex: p.tex,
    });
  };
  /** Pulls a piece out of the page, towards the viewer. */
  const lifted = (p: Piece, k: number, radius: number, more: Partial<Quad> = {}) => {
    const at = place(p);
    const q = { ...at, ...more, x: at.x + (more.x ?? 0), y: at.y + (more.y ?? 0), radius };
    if (k > 0.01) shadow(q, mix(6, 46, k), 0.42 * Math.min(1, k * 2));
    stage.draw({ ...q, tex: p.tex });
  };
  function cursor(
    t: number,
    keys: [t: number, x: number, y: number][],
    clicks: number[],
    end: number,
  ) {
    if (t < keys[0]![0] || t > end + 0.3) return;
    let [x, y] = [keys[0]![1], keys[0]![2]];
    for (let i = 1; i < keys.length; i++) {
      const [a, b] = [keys[i - 1]!, keys[i]!];
      if (t < a[0]) break;
      const k = both(clamp((t - a[0]) / (b[0] - a[0])));
      x = mix(a[1], b[1], k);
      // People's hands move in a slight bow.
      y = mix(a[2], b[2], k) - Math.sin(k * Math.PI) * 26;
    }
    const size = 1 / Math.sqrt(stage.cam.zoom);
    let press = 0;
    for (const c of clicks) {
      press = Math.max(press, 1 - Math.abs(t - c) / 0.13);
      const k = span(t, c, c + 0.55);
      if (t > c && k < 1)
        stage.draw({ x, y, z: 6, w: 110 * k * size, h: 110 * k * size, tex: ring, alpha: 1 - k });
    }
    const alpha = span(t, keys[0]![0], keys[0]![0] + 0.2) * (1 - span(t, end, end + 0.25));
    const s = size * (1 - 0.18 * Math.max(0, press)) * 0.36;
    stage.draw({ x: x + 60 * s, y: y + 84 * s, z: 8, w: 160 * s, h: 200 * s, tex: arrow, alpha });
  }

  // -------------------------------------------------------------------------

  function blank(t: number) {
    // 1. The problem.
    const leave = span(t, 2.8, 3.4, into);
    const words = ['1. Explain closures in Jav', '1. What is a', '1.'];
    const text =
      t < 1.5
        ? words[0]!.slice(0, Math.floor(span(t, 0.35, 1.35, (x) => x) * 26))
        : t < 2
          ? words[0]!.slice(0, Math.max(3, 26 - Math.floor(span(t, 1.55, 1.9, (x) => x) * 26)))
          : t < 2.5
            ? words[1]!.slice(0, 3 + Math.floor(span(t, 2, 2.35, (x) => x) * 9))
            : words[1]!.slice(0, Math.max(3, 12 - Math.floor(span(t, 2.55, 2.75, (x) => x) * 9)));
    sheet = stage.texture(
      sketch(1000, 1200, (ctx) => {
        ctx.fillStyle = '#fbfbf7';
        ctx.fillRect(0, 0, 1000, 1200);
        ctx.fillStyle = '#17201b';
        ctx.font = "700 62px 'Bricolage Grotesque'";
        ctx.fillText('Interview questions', 90, 160);
        ctx.fillStyle = '#e2e5da';
        ctx.fillRect(90, 205, 820, 4);
        ctx.fillStyle = '#17201b';
        ctx.font = '500 46px Manrope';
        ctx.fillText(text, 90, 310);
        if (t % 0.8 < 0.45 || (t > 0.35 && t < 1.35)) {
          ctx.fillStyle = AMBER;
          ctx.fillRect(100 + ctx.measureText(text).width, 268, 5, 54);
        }
      }),
      sheet,
    );
    stage.cam = {
      ...stage.cam,
      ...camera(
        [
          { t: 0, yaw: -0.42, pitch: 0.12 },
          { t: 3.4, yaw: -0.3 },
        ],
        t,
      ),
    };
    const come = span(t, 0, 0.9);
    const q = {
      x: 440 + leave * 500,
      y: 60 + (1 - come) * 260 + leave * 1500,
      z: leave * 200,
      rz: 0.03 + leave * 0.3,
      w: 700,
      h: 840,
      radius: 16,
      alpha: come,
    };
    shadow(q, 80, 0.5 * q.alpha, 40);
    stage.draw({ ...q, tex: sheet });
    say(
      stage,
      t,
      ['Writing', 'interview', 'questions'],
      { x: 130, y: 270, from: 0.3, to: 2.95 },
      { size: 138 },
    );
    say(
      stage,
      t,
      ['takes hours.'],
      { x: 130, y: 708, from: 1.25, to: 2.98 },
      { size: 138, color: AMBER },
    );
  }

  function find(t: number) {
    // 2 and 3. The library builds itself, and is filtered.
    stage.cam = camera(
      [
        { t: 3.1, x: 0, y: 0, zoom: 0.62, yaw: 0.75, pitch: 0.3, roll: -0.05, ox: 520, oy: 40 },
        { t: 4.9, zoom: 0.93, yaw: 0.3, pitch: 0.08, roll: 0, ox: 390, oy: 20 },
        { t: 7.3, yaw: 0.2, pitch: 0.05 },
        { t: 8.3, x: 80, y: -110, zoom: 2.05, yaw: 0.04, pitch: 0.04, ox: 0, oy: 0 },
        { t: 9.75 },
        { t: 10.7, x: 0, y: 0, zoom: 0.93, yaw: 0.26, pitch: 0.06, ox: 390, oy: 20 },
        { t: 12.5, yaw: 0.2 },
        { t: 13.25, x: 470, y: -310, zoom: 2.2, yaw: 0, pitch: 0, ox: 180, oy: -80 },
      ],
      t,
    );
    const here = span(t, 3.05, 3.6);
    windowFrame(1, 0, { x: 0, y: (1 - here) * 1500 });
    const build = (n: number) => span(t, 3.5 + n * 0.08, 4.2 + n * 0.08);
    const drop = (p: Piece, n: number, dx = 0, dy = 0) => {
      const k = build(n);
      piece(p, { x: dx * (1 - k), y: dy * (1 - k), z: 150 * (1 - k), alpha: k });
    };
    {
      const k = build(0);
      piece(list.side!, { alpha: k, radius: 18 });
    }
    drop(list.title!, 2, 0, -40);
    drop(list.tabs!, 4, 0, -30);
    drop(list.search!, 5, 0, -20);
    drop(list.head!, 6);
    const newK = span(t, 4.7, 5.2, pop);
    const press = Math.max(0, 1 - Math.abs(t - 13.45) / 0.12) * 0.05;
    const button = place(list.new!);
    if (t > 4.7)
      stage.draw({
        ...button,
        w: button.w * (newK - press),
        h: button.h * (newK - press),
        tex: list.new!.tex,
      });

    const picked = 9.55;
    const chosen = span(t, picked + 0.05, picked + 0.25);
    if (chosen < 1) drop(list.filter!, 5, 0, -20);
    piece(after.filter!, { alpha: chosen });

    // Rows that don't fit leave; the others close up; new ones come in below.
    const go = picked + 0.55;
    const hero = 'query';
    const lift = span(t, 11.05, 11.75, both) * (1 - span(t, 12.35, 12.8, both));
    rowsAll.forEach((name, i) => {
      const k = span(t, 3.9 + i * 0.09, 4.7 + i * 0.09);
      const to = after[name];
      if (to) {
        if (name === hero && lift > 0) return;
        const move = span(t, go + 0.12, go + 0.85, both);
        piece(list[name]!, {
          y: (to.y - list[name]!.y) * move + 60 * (1 - k),
          z: 130 * (1 - k),
          alpha: k,
          dim: lift * 0.1,
        });
      } else {
        const off = span(t, go + i * 0.05, go + 0.5 + i * 0.05, into);
        piece(list[name]!, {
          x: off * 420,
          y: 60 * (1 - k),
          z: 130 * (1 - k) + off * 120,
          rz: off * 0.05,
          alpha: k * (1 - off),
        });
      }
    });
    rowsMedium.forEach((name, i) => {
      if (list[name]) return;
      const k = span(t, go + 0.35 + i * 0.07, go + 1.05 + i * 0.07);
      piece(after[name]!, { y: 90 * (1 - k), z: 120 * (1 - k), alpha: k, dim: lift * 0.1 });
    });
    if (lift > 0)
      lifted(after[hero]!, lift, 11, {
        x: -95 * lift,
        y: 70 * lift,
        z: 330 * lift,
        rx: -0.05 * lift,
      });

    const open = span(t, 8.75, 9.0) * (1 - span(t, picked + 0.12, picked + 0.3));
    if (open > 0) {
      const m = place(list.menu!);
      const q = { ...m, y: m.y - (1 - open) * 14, radius: 11, alpha: open };
      shadow(q, 26, 0.3 * open);
      stage.draw({ ...q, tex: list.menu!.tex });
      const over = span(t, 9.25, 9.4) * open;
      stage.draw({
        ...place(mediumBox),
        radius: 7,
        color: [0.96, 0.647, 0.141],
        alpha: 0.28 * over,
      });
    }

    const f = place(list.filter!);
    const m = place(mediumBox);
    cursor(
      t,
      [
        [7.7, f.x + 260, f.y + 230],
        [8.55, f.x + 40, f.y + 6],
        [8.95, f.x + 40, f.y + 6],
        [9.45, m.x - 10, m.y + 6],
      ],
      [8.7, picked],
      10,
    );
    cursor(
      t,
      [
        [12.55, button.x - 330, button.y + 260],
        [13.3, button.x + 10, button.y + 8],
      ],
      [13.45],
      13.6,
    );

    say(stage, t, ['Or start with'], { x: 110, y: 330, from: 3.5, to: 7.2 }, { size: 74 });
    const count = Math.round(span(t, 3.85, 5.6) * 242);
    if (t > 3.75 && t < 7.7) {
      const k = span(t, 3.75, 4.35);
      const gone = span(t, 7.2, 7.55, into);
      say(
        stage,
        10,
        [String(count)],
        { x: 100 - gone * 700, y: 400 + (1 - k) * 60, from: 0 },
        { size: 290, color: AMBER, weight: 800 },
      );
    }
    say(
      stage,
      t,
      ['ready-made', 'questions.'],
      { x: 110, y: 720, from: 5.1, to: 7.2 },
      { size: 74 },
    );
    say(
      stage,
      t,
      ['Find the', 'right level.'],
      { x: 100, y: 430, from: 10.35, to: 12.45 },
      { size: 98 },
    );
  }

  function write(t: number) {
    // 4. The button grows into the next screen. 5. Four kinds step out of it.
    const grow = span(t, 13.5, 14.25, both);
    const cards = span(t, 17.1, 18, both);
    stage.cam = camera(
      [
        { t: 13.5, x: 470, y: -310, zoom: 2.2, yaw: 0, pitch: 0, ox: 180, oy: -80 },
        { t: 14.35, x: 0, y: 0, zoom: 0.93, yaw: -0.24, pitch: 0.06, ox: -390, oy: 20 },
        { t: 17.0, yaw: -0.16 },
        { t: 18.0, zoom: 1, yaw: 0, pitch: 0, ox: 0, oy: 0 },
        { t: 21, zoom: 1.06 },
      ],
      t,
    );
    const b = place(list.new!);
    const away = span(t, 17.25, 18.1, into) * 1500;
    if (grow < 1) {
      windowFrame();
      piece(whole.library, { radius: 18 });
      stage.draw({
        x: mix(b.x, 0, grow),
        y: mix(b.y, 0, grow),
        w: mix(b.w, 1280, grow),
        h: mix(b.h, 800, grow),
        radius: mix(10, 4, grow),
        color: GREEN,
      });
      stage.draw({ ...b, tex: list.new!.tex, radius: 10, alpha: 1 - span(t, 13.5, 13.7) });
    } else windowFrame(1, 0, { x: 0, y: away });
    if (t < 14.1) return;
    const paper = span(t, 14.1, 14.55);
    if (grow >= 1 && paper < 1)
      stage.draw({ x: 0, y: 0, w: 1280, h: 800, color: GREEN, alpha: 1 - paper });
    const show = (name: string, n: number, dx = 0) => {
      const k = span(t, 14.15 + n * 0.07, 14.8 + n * 0.07);
      piece(fields[name]!, {
        x: dx * (1 - k),
        y: 34 * (1 - k) + away,
        alpha: k,
        radius: name === 'side' ? 18 : 0,
      });
    };
    show('side', 2);
    show('title', 1);
    show('save', 2);
    show('l1', 5);
    show('l2', 7);

    // Typing.
    const title = 'Find customers who never came back';
    const about = 'Write a query that lists everyone without\nan order in the last 90 days.';
    const n = Math.floor(span(t, 15.0, 16.0, (x) => x) * title.length);
    const m = Math.floor(span(t, 16.05, 16.95, (x) => x) * about.length);
    if (t > 14.8 && cards < 1) {
      typed = stage.texture(
        sketch(1280 * 2, 500 * 2, (ctx) => {
          ctx.scale(2, 2);
          ctx.translate(0, -300);
          ctx.fillStyle = '#17201b';
          ctx.font = '600 19px Manrope';
          const line = (text: string, x: number, y: number, last: boolean) => {
            ctx.fillText(text, x, y);
            if (last) {
              ctx.save();
              ctx.fillStyle = '#176b47';
              ctx.fillRect(x + ctx.measureText(text).width + 2, y - 18, 2.5, 23);
              ctx.restore();
            }
          };
          line(title.slice(0, n), field.x + 17, field.y + 32, m === 0);
          const parts = about.slice(0, m).split('\n');
          if (m)
            parts.forEach((p, i) =>
              line(p, area.x + 17, area.y + 34 + i * 30, i === parts.length - 1),
            );
        }),
        typed,
      );
      piece({ x: 0, y: 300, w: 1280, h: 500, tex: typed }, { y: away });
    }

    const leave = span(t, 20.55, 21.2, into);
    types.forEach((name, i) => {
      const k = span(t, 14.15 + (3 + i) * 0.07, 14.8 + (3 + i) * 0.07);
      const step = span(t, 17.1 + i * 0.16, 18.1 + i * 0.16, both);
      const p = fields[name]!;
      const at = place(p);
      const bob = Math.sin(t * 1.5 + i) * 7 * step;
      const big = mix(1, 1.7, step);
      const x = mix(at.x, (i - 1.5) * 432, step);
      const y = mix(at.y + 34 * (1 - k), 95 + bob, step);
      const side = i - 1.5;
      lifted(p, step, 14 * big, {
        x: x - at.x + side * leave * 2600,
        y: y - at.y,
        z: mix(0, 40, step) + leave * 700,
        w: p.w * big,
        h: p.h * big,
        ry: -side * 0.09 * step,
        rz: side * leave * 0.2,
        alpha: k,
      });
    });
    say(
      stage,
      t,
      ['Or write', 'your own.'],
      { x: 1395, y: 430, from: 14.6, to: 16.95 },
      { size: 98 },
    );
    say(
      stage,
      t,
      ['Code. SQL. API. Written.'],
      { x: 960, y: 215, from: 17.85, to: 20.45, center: true, gap: 0.2 },
      { size: 132 },
    );
  }

  function close(t: number) {
    // 6. All of it at once, then the name.
    const fall = span(t, 22.6, 23.4, both);
    stage.cam = camera(
      [
        { t: 20.7, x: 700, y: 440, zoom: 1.15, yaw: -0.1, pitch: 0.12, roll: 0.02, ox: 0, oy: 0 },
        { t: 22.9, x: 700, y: 440, zoom: 0.52, yaw: -0.36, pitch: 0.56, roll: 0.14, oy: 0 },
        { t: 26, zoom: 0.47, yaw: -0.46 },
      ],
      t,
    );
    const spots: [Piece, number, number][] = [
      [whole.home, 0, 0],
      [whole.library, 1400, 0],
      [whole.form, 0, 920],
      [whole.results, 1400, 920],
    ];
    for (const [i, [p, x, to]] of spots.entries()) {
      const y = to + (1 - span(t, 20.75 + i * 0.08, 21.6 + i * 0.08)) * 1700;
      windowFrame(1, 0, { x, y });
      piece(p, { x, y, radius: 18 });
    }
    stage.draw({
      flat: true,
      x: 960,
      y: 540,
      w: 1920,
      h: 1080,
      color: [0.03, 0.115, 0.08],
      alpha: fall * 0.93,
    });
    if (t < 22.8) return;
    const drawn = span(t, 22.85, 23.7, both);
    const h = span(t, 23.2, 23.7);
    const badge = span(t, 23.55, 24.0, pop);
    mark = stage.texture(
      sketch(480, 480, (ctx) => {
        ctx.scale(10, 10);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#4fbf8b';
        ctx.beginPath();
        ctx.arc(22, 22, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * drawn);
        ctx.stroke();
        ctx.globalAlpha = h;
        ctx.stroke(new Path2D('M17 11v20M17 24.5a6 6 0 0 1 12 0V31'));
        ctx.globalAlpha = 1;
        if (t < 23.55) return;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(37, 37, 10.5 * badge, 0, 7);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = AMBER;
        ctx.beginPath();
        ctx.arc(37, 37, 7.5 * badge, 0, 7);
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#0b2219';
        if (badge > 0.5) ctx.stroke(new Path2D('M33.6 37.2l2.3 2.3 4.5-4.7'));
      }),
      mark,
    );
    stage.draw({ flat: true, x: 960, y: 330, w: 220, h: 220, tex: mark });
    say(
      stage,
      t,
      ['Hire on skill.'],
      { x: 960, y: 478, from: 23.5, center: true, gap: 0.11 },
      { size: 176, weight: 800 },
    );
    const pill = span(t, 24.15, 24.7, pop);
    if (t > 24.15) {
      stage.draw({
        flat: true,
        x: 960,
        y: 790,
        w: 330 * pill,
        h: 78 * pill,
        radius: 39,
        color: [0.96, 0.647, 0.141],
      });
      say(
        stage,
        t,
        ['hirentic.in'],
        { x: 960, y: 766, from: 24.3, center: true },
        { size: 40, color: '#0b2219', weight: 700 },
      );
    }
  }

  return (t: number) => {
    stage.draw({
      flat: true,
      x: 960 + Math.sin(t * 0.3) * 50,
      y: 540 + Math.cos(t * 0.24) * 30,
      w: 2080,
      h: 1180,
      tex: ground,
    });
    if (t >= 20.7) close(t);
    if (t >= 13.5 && t < 21.3) write(t);
    else if (t >= 3.1 && t < 13.5) find(t);
    if (t < 3.45) blank(t);
  };
}
