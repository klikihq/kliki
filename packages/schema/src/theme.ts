/** Workspace theme: how demos look. Shared by the app, the player and exported files. */
import { z } from 'zod';
import { clickStyles } from './demo';

export const themeFonts = ['system', 'serif', 'rounded', 'mono'] as const;
export const ThemeFont = z.enum(themeFonts);
export type ThemeFont = z.infer<typeof ThemeFont>;

/** System font stacks only: no font files are downloaded, so demos stay private and work offline. */
export const fontStacks: Record<ThemeFont, string> = {
  system: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
  serif: "ui-serif, Georgia, Cambria, 'Times New Roman', serif",
  rounded:
    "ui-rounded, 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Quicksand, 'Arial Rounded MT Bold', sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
};

export const HexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'theme.badColor')
  .transform((v) => v.toLowerCase());

export const Theme = z.object({
  color: HexColor,
  font: ThemeFont,
  radius: z.number().int().min(0).max(24),
  hotspotStyle: z.enum(clickStyles),
});
export type Theme = z.infer<typeof Theme>;

export const defaultTheme: Theme = {
  color: '#ff5a1f',
  font: 'system',
  radius: 12,
  hotspotStyle: 'pulse',
};

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on the colour. */
export function textColorOn(background: string): '#000000' | '#ffffff' {
  return contrastRatio(background, '#000000') >= contrastRatio(background, '#ffffff')
    ? '#000000'
    : '#ffffff';
}

/** AA for normal text. */
export const MIN_CONTRAST = 4.5;
