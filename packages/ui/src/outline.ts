// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';

const MAX_DEPTH = 128;
// KWDJ admits 50,000 authored nodes in addition to the session root.
export const MAX_OUTLINE_NODES = 50_001;

const copy = {
  open: ['Оглавление', 'Outline'],
  close: ['Закрыть оглавление', 'Close outline'],
  name: ['Оглавление главы', 'Chapter outline'],
  emptyDocument: ['В документе нет заголовков', 'This document has no headings'],
  emptyHeading: ['Пустой заголовок', 'Empty heading'],
  level: ['Уровень', 'Level'],
  on: ['Оглавление открыто', 'Outline open'],
  off: ['Оглавление закрыто', 'Outline closed'],
} as const;

export interface OutlineChord {
  readonly key: string;
  readonly code?: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly repeat: boolean;
  readonly isComposing: boolean;
}

/** One native node the outline may read. `level` is 1–6 only for a heading. */
export interface OutlineSourceNode {
  readonly id: string;
  readonly typeId: string;
  readonly primitive: string;
  readonly text: string | null;
  readonly children: readonly string[];
  readonly level: number | null;
}

export interface OutlineEntry {
  readonly id: string;
  readonly level: number;
  readonly text: string;
  readonly empty: boolean;
  readonly order: number;
}

export interface OutlineModel {
  readonly entries: readonly OutlineEntry[];
  readonly order: ReadonlyMap<string, number>;
}

export interface OutlineScrollInput {
  readonly itemTop: number;
  readonly itemBottom: number;
  readonly viewTop: number;
  readonly viewBottom: number;
  readonly pad: number;
}

export function outlineOpenLabel(locale: UiLocale): string {
  return copy.open[locale === 'ru' ? 0 : 1];
}

export function outlineCloseLabel(locale: UiLocale): string {
  return copy.close[locale === 'ru' ? 0 : 1];
}

export function outlineName(locale: UiLocale): string {
  return copy.name[locale === 'ru' ? 0 : 1];
}

export function outlineEmptyDocumentLabel(locale: UiLocale): string {
  return copy.emptyDocument[locale === 'ru' ? 0 : 1];
}

export function outlineEmptyHeadingLabel(locale: UiLocale): string {
  return copy.emptyHeading[locale === 'ru' ? 0 : 1];
}

export function outlineLevelLabel(locale: UiLocale, level: number): string {
  return `${copy.level[locale === 'ru' ? 0 : 1]} ${level}`;
}

export function outlineStateLabel(locale: UiLocale, open: boolean): string {
  return (open ? copy.on : copy.off)[locale === 'ru' ? 0 : 1];
}

/** Ctrl/Cmd+Shift+O. `code` keeps the physical key when the layout is Russian. */
export function outlineChord(event: OutlineChord): boolean {
  const letter = event.key === 'o' || event.key === 'O' || event.key === 'щ' || event.key === 'Щ' || event.code === 'KeyO';
  return letter && event.shiftKey && event.ctrlKey !== event.metaKey && !event.altKey && !event.repeat && !event.isComposing;
}

/** A heading carries its own level. Other nodes, including a bare `level`, are not headings. */
export function headingLevel(typeId: string, level: number | null): number | null {
  if (!typeId.endsWith('/heading')) return null;
  if (level === null || !Number.isInteger(level) || level < 1 || level > 6) return null;
  return level;
}

/** Inline start padding that grows with the heading level and stays inside 1–6. */
export function outlineIndent(level: number): string {
  if (!Number.isInteger(level) || level < 1) return '0rem';
  return `${(Math.min(level, 6) - 1) * 0.75}rem`;
}

/**
 * How far to move `scrollTop` so the heading meets the visible box.
 * A negative result scrolls up. Zero means the heading is already inside the padded box.
 */
export function outlineScrollDelta(input: OutlineScrollInput): number {
  const top = input.viewTop + input.pad;
  const bottom = input.viewBottom - input.pad;
  if (!(bottom > top) || !Number.isFinite(input.itemTop) || !Number.isFinite(input.itemBottom)) return 0;
  if (input.itemTop < top) return input.itemTop - top;
  if (input.itemBottom > bottom) return input.itemBottom - bottom;
  return 0;
}

export function outlineFocusId(selection: {
  readonly focus: { readonly kind: string; readonly node?: string; readonly parent?: string };
} | null): string | null {
  if (!selection) return null;
  const point = selection.focus;
  if (point.kind === 'text' || point.kind === 'edge') return point.node ?? null;
  if (point.kind === 'child') return point.parent ?? null;
  return null;
}

/** The heading that owns the caret: the last heading at or before that node. */
export function currentOutlineId(
  entries: readonly Pick<OutlineEntry, 'id' | 'order'>[],
  order: ReadonlyMap<string, number>,
  focusId: string | null,
): string | null {
  if (!focusId) return null;
  const at = order.get(focusId);
  if (at === undefined) return null;
  let current: string | null = null;
  for (const entry of entries) {
    if (entry.order <= at) current = entry.id;
    else break;
  }
  return current;
}

function readableText(id: string, nodes: ReadonlyMap<string, OutlineSourceNode>, seen: Set<string>, depth: number): string | null {
  if (depth > MAX_DEPTH || seen.has(id)) return null;
  const node = nodes.get(id);
  if (!node || node.id !== id) return null;
  if (node.primitive === 'text') return node.text ?? '';
  if (node.primitive === 'hard_break') return ' ';
  if (depth > 0 && headingLevel(node.typeId, node.level) !== null) return '';
  seen.add(id);
  let text = '';
  for (const child of node.children) {
    const piece = readableText(child, nodes, seen, depth + 1);
    if (piece === null) return null;
    text += piece;
  }
  seen.delete(id);
  return text;
}

/**
 * Headings in document order. Each level is the heading's own level.
 * A cycle, a missing node, or a tree past the walk limit yields null.
 */
export function collectOutline(root: string, nodes: ReadonlyMap<string, OutlineSourceNode>): OutlineModel | null {
  const entries: OutlineEntry[] = [];
  const order = new Map<string, number>();
  const visiting = new Set<string>();
  let next = 0;
  const walk = (id: string, depth: number): boolean => {
    if (depth > MAX_DEPTH || order.size >= MAX_OUTLINE_NODES || visiting.has(id)) return false;
    const node = nodes.get(id);
    if (!node || node.id !== id || order.has(id)) return false;
    const at = next;
    next += 1;
    order.set(id, at);
    const level = headingLevel(node.typeId, node.level);
    if (level !== null) {
      const text = readableText(id, nodes, new Set(), 0);
      if (text === null) return false;
      const empty = text.trim().length === 0;
      entries.push(Object.freeze({ id, level, text: empty ? '' : text, empty, order: at }));
    }
    visiting.add(id);
    for (const child of node.children) {
      if (!walk(child, depth + 1)) return false;
    }
    visiting.delete(id);
    return true;
  };
  if (!walk(root, 0)) return null;
  return { entries: Object.freeze(entries), order };
}
