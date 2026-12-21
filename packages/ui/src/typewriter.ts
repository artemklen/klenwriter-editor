// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';

/** The caret line is held at the vertical center of the visible area. */
export const TYPEWRITER_ANCHOR = 0.5;

const copy = {
  name: ['Печатная машинка', 'Typewriter'],
  on: ['Печатная машинка включена', 'Typewriter on'],
  off: ['Печатная машинка выключена', 'Typewriter off'],
} as const;

export interface TypewriterOption { readonly enabled: boolean }

export interface TypewriterChord {
  readonly key: string;
  readonly code?: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly repeat: boolean;
  readonly isComposing: boolean;
}

export interface TypewriterScrollInput {
  readonly scrollTop: number;
  readonly maxScroll: number;
  readonly clientHeight: number;
  readonly caretTop: number;
  readonly caretHeight: number;
}

export interface TypewriterScrollResult {
  readonly scrollTop: number;
  readonly caretTop: number;
  /** True when the line sits within one line of the anchor. False at a clamped edge. */
  readonly anchored: boolean;
}

export function typewriterLabel(locale: UiLocale): string {
  return copy.name[locale === 'ru' ? 0 : 1];
}

export function typewriterStateLabel(locale: UiLocale, enabled: boolean): string {
  return (enabled ? copy.on : copy.off)[locale === 'ru' ? 0 : 1];
}

/** Ctrl/Cmd+Shift+T. `code` keeps the physical key when the layout is Russian. */
export function typewriterChord(event: TypewriterChord): boolean {
  const letter = event.key === 't' || event.key === 'T' || event.key === 'е' || event.key === 'Е' || event.code === 'KeyT';
  return letter && event.shiftKey && event.ctrlKey !== event.metaKey && !event.altKey && !event.repeat && !event.isComposing;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Scroll offset that puts the caret line on the anchor, clamped to the real
 * range. It never invents space past the document, and if centering would
 * hide a line that still fits, it pulls the line back into view.
 */
export function typewriterScroll(input: TypewriterScrollInput): TypewriterScrollResult {
  const max = Number.isFinite(input.maxScroll) ? Math.max(0, input.maxScroll) : 0;
  const current = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const height = input.clientHeight;
  const line = input.caretHeight;
  if (!(height > 0) || !(line > 0) || !Number.isFinite(input.caretTop)) {
    const scrollTop = clamp(current, 0, max);
    return { scrollTop, caretTop: input.caretTop - (scrollTop - current), anchored: false };
  }
  const anchor = height * TYPEWRITER_ANCHOR;
  let scrollTop = clamp(current + (input.caretTop + line / 2 - anchor), 0, max);
  let caretTop = input.caretTop - (scrollTop - current);
  if (caretTop < 0) scrollTop = clamp(scrollTop + caretTop, 0, max);
  else if (caretTop + line > height) scrollTop = clamp(scrollTop + (caretTop + line - height), 0, max);
  caretTop = input.caretTop - (scrollTop - current);
  const anchored = Math.abs(caretTop + line / 2 - anchor) <= line + 0.5;
  return { scrollTop, caretTop, anchored };
}

export interface TypewriterPort { readonly element: HTMLElement; readonly viewport: boolean }

/**
 * Nearest element that actually scrolls. The document viewport is used only
 * when the editor and its ancestors do not. Viewport scrolling follows
 * `window`, not `getBoundingClientRect` of the root.
 */
export function typewriterScrollport(editor: HTMLElement): TypewriterPort | null {
  const view = editor.ownerDocument.defaultView;
  if (!view) return null;
  const doc = editor.ownerDocument;
  let node: HTMLElement | null = editor;
  for (let depth = 0; node && depth < 32; depth += 1, node = node.parentElement) {
    if (node === doc.documentElement || node === doc.scrollingElement) continue;
    const port = scrollable(node, view);
    // A body with overflow:auto and a fixed height can still leave scrolling to
    // the viewport. Writing body.scrollTop then does nothing.
    if (port && (node !== doc.body || scrollOffsetSticks(port))) return { element: port, viewport: false };
  }
  const scrolling = doc.scrollingElement;
  if (!(scrolling instanceof view.HTMLElement)) return null;
  if (scrolling.scrollHeight - view.innerHeight > 1) return { element: scrolling, viewport: true };
  return null;
}

function scrollOffsetSticks(node: HTMLElement): boolean {
  const max = node.scrollHeight - node.clientHeight;
  if (max <= 1) return false;
  const before = node.scrollTop;
  const next = before < max ? Math.min(max, before + 1) : before - 1;
  node.scrollTop = next;
  const stuck = Math.abs(node.scrollTop - next) < 0.5 && Math.abs(node.scrollTop - before) >= 0.5;
  if (node.scrollTop !== before) node.scrollTop = before;
  return stuck;
}

function scrollable(node: HTMLElement, view: Window): HTMLElement | null {
  const css = view.getComputedStyle(node);
  if (css.writingMode !== 'horizontal-tb') return null;
  const overflow = css.overflowY;
  if (overflow !== 'auto' && overflow !== 'scroll' && overflow !== 'overlay') return null;
  if (node.scrollHeight - node.clientHeight <= 1) return null;
  return node;
}

/** Line box of the focus caret. A collapsed range with no height borrows the neighboring character. */
export function caretLineRect(editor: HTMLElement): DOMRect | null {
  const doc = editor.ownerDocument;
  const selection = doc.getSelection();
  if (!selection || selection.rangeCount < 1) return null;
  const node = selection.focusNode;
  if (!node || !editor.contains(node)) return null;
  const offset = selection.focusOffset;
  const range = doc.createRange();
  try { range.setStart(node, offset); range.collapse(true); } catch { return null; }
  const direct = [...range.getClientRects()].find(rect => rect.height > 0);
  if (direct) return direct;
  if (node.nodeType === 1) {
    // A caret between hard breaks is an element boundary. Using the whole
    // paragraph would lose the line, which can be outside the viewport.
    const next = node.childNodes[offset];
    const adjacent = next ?? node.childNodes[offset - 1];
    if (adjacent instanceof Element) {
      const boxes = [...adjacent.getClientRects()].filter(rect => rect.height > 0);
      const line = next ? boxes[0] : boxes.at(-1);
      if (line) return line;
    }
  }
  const block = lineBlock(node, editor);
  if (block) {
    const boxes = [...block.getClientRects()].filter(rect => rect.height > 0);
    if (boxes.length === 1) return boxes[0]!;
  }
  if (node.nodeType !== 3) return boxOf(node, editor);
  const text = node as Text;
  const start = Math.max(0, offset - 1);
  const end = Math.min(text.length, Math.max(offset + 1, start + 1));
  if (end <= start) return boxOf(node, editor);
  try {
    range.setStart(text, start);
    range.setEnd(text, end);
  } catch { return boxOf(node, editor); }
  return [...range.getClientRects()].find(rect => rect.height > 0) ?? boxOf(node, editor);
}

function lineBlock(node: Node, editor: HTMLElement): HTMLElement | null {
  const host = node.nodeType === 1 ? node as Element : node.parentElement;
  const block = host?.closest('[data-editor-node]');
  return block instanceof editor.ownerDocument.defaultView!.HTMLElement && editor.contains(block) ? block : null;
}

function boxOf(node: Node, editor: HTMLElement): DOMRect | null {
  const host = node.nodeType === 1 ? node as Element : node.parentElement;
  if (!host || !editor.contains(host)) return null;
  const box = [...host.getClientRects()].find(rect => rect.height > 0);
  return box ?? null;
}
