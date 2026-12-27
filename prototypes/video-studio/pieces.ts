/** Takes a saved page apart: every element as a sharp picture of its own. */
import { pageSvg } from '../../packages/page/src/picture';
import type { PageElement, SavedPage } from '../../packages/page/src/types';
import type { Quad, Stage, Tex } from './stage';

export type Box = { x: number; y: number; w: number; h: number };
export type Piece = Box & { tex: Tex };

const named = (name: string) => `[data-p="${name}"],[data-p="${name}"] *`;

function withStyle(page: SavedPage, css: string): SavedPage {
  const [head, ...rest] = page.root.children as PageElement[];
  const style = { k: 0, tag: 'style', children: [css] };
  return {
    ...page,
    root: {
      ...page.root,
      children: [{ ...head!, children: [...head!.children!, style] }, ...rest],
    },
  };
}

async function picture(svg: string) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}

export class Apart {
  private constructor(
    private readonly stage: Stage,
    readonly page: SavedPage,
    private readonly layout: Document,
  ) {}

  static async open(stage: Stage, page: SavedPage) {
    const frame = document.createElement('iframe');
    frame.style.cssText = `position:fixed;left:-9999px;width:${page.width}px;height:${page.height}px;border:0`;
    frame.src = URL.createObjectURL(new Blob([pageSvg(page, () => '')], { type: 'image/svg+xml' }));
    await new Promise((done) => {
      frame.onload = done;
      document.body.append(frame);
    });
    await frame.contentDocument!.fonts.ready;
    return new Apart(stage, page, frame.contentDocument!);
  }

  box(name: string): Box {
    const r = this.layout.querySelector(`[data-p="${name}"]`)!.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  /** The page without some elements. */
  async plate(without: string[], scale = 2): Promise<Piece> {
    const css = without.map((n) => `${named(n)}{visibility:hidden!important}`).join('');
    const image = await picture(pageSvg(withStyle(this.page, css), () => ''));
    return this.cut(image, { x: 0, y: 0, w: this.page.width, h: this.page.height }, scale);
  }

  /** One element, with nothing behind it. */
  async piece(name: string, scale = 3, without: string[] = []): Promise<Piece> {
    const css =
      `body,body *{visibility:hidden!important}${named(name)}{visibility:visible!important}` +
      without.map((n) => `${named(n)}{visibility:hidden!important}`).join('');
    const svg = pageSvg(withStyle(this.page, css), () => '').replace('fill="#fff"', 'fill="none"');
    return this.cut(await picture(svg), this.box(name), scale);
  }

  private cut(image: HTMLImageElement, box: Box, scale: number): Piece {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(box.w * scale);
    canvas.height = Math.ceil(box.h * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(scale, scale);
    ctx.drawImage(image, -box.x, -box.y, this.page.width, this.page.height);
    return { ...box, tex: this.stage.texture(canvas) };
  }
}

/** Where a piece stands in the room: the middle of its page is the middle of the room. */
export const place = (
  b: Box,
  page = { width: 1280, height: 800 },
): Pick<Quad, 'x' | 'y' | 'w' | 'h'> => ({
  x: b.x + b.w / 2 - page.width / 2,
  y: b.y + b.h / 2 - page.height / 2,
  w: b.w,
  h: b.h,
});
