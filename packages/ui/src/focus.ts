// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';

/** Editor text contrast floor already required by the accessibility checks. */
export const FOCUS_TEXT_CONTRAST = 4.5;
/**
 * Dim toward the page until contrast is still comfortably above the floor.
 * The extra margin keeps integer channel rounding and axe on the passing side.
 */
export const FOCUS_DIM_TARGET = 4.8;

const copy = {
  name: ['Режим фокуса', 'Focus mode'],
  on: ['Режим фокуса включён', 'Focus mode on'],
  off: ['Режим фокуса выключен', 'Focus mode off'],
} as const;

export type Rgb = readonly [number, number, number];
export interface CssColor { readonly rgb: Rgb; readonly alpha: number }
export interface FocusModeOption { readonly enabled: boolean }

export function focusLabel(locale: UiLocale): string {
  return copy.name[locale === 'ru' ? 0 : 1];
}

export function focusStateLabel(locale: UiLocale, enabled: boolean): string {
  return (enabled ? copy.on : copy.off)[locale === 'ru' ? 0 : 1];
}

export function parseCssColor(color: string): CssColor | null {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = hex[1]!;
    return {
      rgb: [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255) as unknown as Rgb,
      alpha: 1,
    };
  }
  const match = /^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i.exec(color.trim());
  if (!match) return null;
  const rgb = [1, 2, 3].map(index => Number(match[index]) / 255) as unknown as Rgb;
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  if (rgb.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 1)) return null;
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) return null;
  return { rgb, alpha };
}

function linear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: Rgb): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** Same ratio as scripts/accessibility/measure.mjs. Channels are 0..1. */
export function contrastRatio(front: Rgb, back: Rgb): number {
  const a = luminance(front);
  const b = luminance(back);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function quantize(rgb: Rgb): Rgb {
  return [
    Math.round(rgb[0] * 255) / 255,
    Math.round(rgb[1] * 255) / 255,
    Math.round(rgb[2] * 255) / 255,
  ];
}

function blend(ink: Rgb, paper: Rgb, opacity: number): Rgb {
  return quantize([
    opacity * ink[0] + (1 - opacity) * paper[0],
    opacity * ink[1] + (1 - opacity) * paper[1],
    opacity * ink[2] + (1 - opacity) * paper[2],
  ]);
}

/**
 * Strongest dimming of `ink` toward `paper` that stays at or above `floor`
 * after rounding to an integer sRGB channel. If `ink` itself is already
 * below the floor, it is returned unchanged.
 */
export function dimInk(ink: Rgb, paper: Rgb, floor = FOCUS_DIM_TARGET): Rgb {
  const sharp = quantize(ink);
  const ground = quantize(paper);
  if (!(contrastRatio(sharp, ground) >= floor)) return sharp;
  for (let step = 1; step <= 100; step++) {
    const candidate = blend(ink, paper, step / 100);
    if (contrastRatio(candidate, ground) >= floor) return candidate;
  }
  return sharp;
}

export function rgbCss(rgb: Rgb): string {
  const channel = (value: number) => String(Math.round(value * 255));
  return `rgb(${channel(rgb[0])}, ${channel(rgb[1])}, ${channel(rgb[2])})`;
}

/** Node a selection endpoint names. An end boundary (`index === child count`) is the last child. */
export function focusPointId(
  point: { readonly kind: string; readonly node?: string; readonly parent?: string; readonly index?: number },
  children: readonly string[],
): string | null {
  if (point.kind === 'text' || point.kind === 'edge') return point.node ?? null;
  if (point.kind !== 'child') return null;
  const index = point.index ?? -1;
  if (index < 0) return point.parent ?? null;
  if (index >= children.length) return children[children.length - 1] ?? point.parent ?? null;
  return children[index] ?? point.parent ?? null;
}

export function sameRgb(left: Rgb, right: Rgb): boolean {
  return left.every((channel, index) => Math.round(channel * 255) === Math.round(right[index]! * 255));
}
