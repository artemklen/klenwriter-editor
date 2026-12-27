// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { bindActionIcon, setActionLabel } from './action-icons.js';
import type { MountedEditor } from '@klenwriter/editor-dom';
import type { UiLocale } from './types.js';
import {
  FOCUS_DIM_TARGET, dimInk, focusLabel, focusPointId, focusStateLabel, parseCssColor, rgbCss, sameRgb,
} from './focus.js';
import type { Rgb } from './focus.js';

const INLINE = new Set(['SPAN', 'A', 'B', 'I', 'EM', 'STRONG', 'CODE', 'MARK', 'U', 'S', 'SUB', 'SUP', 'BR', 'WBR', 'SMALL']);

export interface FocusOwnerOptions {
  readonly icons: ReadonlyMap<string, string>;
  readonly editor: MountedEditor;
  readonly editorElement: HTMLElement;
  readonly entry: HTMLElement;
  readonly locale: UiLocale;
  readonly prefix: string;
  readonly enabled: boolean;
}

interface FocusTree {
  readonly session: string;
  readonly generation: string;
  readonly revision: string;
  readonly domCount: number;
  readonly elementById: ReadonlyMap<string, HTMLElement>;
  readonly parentById: ReadonlyMap<string, string | null>;
  readonly primitiveById: ReadonlyMap<string, string>;
  readonly childrenById: ReadonlyMap<string, readonly string[]>;
}

/** A block the author reads as one paragraph: no nested editor block inside it. */
export function isFocusBlock(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (!element.hasAttribute('data-editor-node')) return false;
  if (INLINE.has(element.tagName)) return false;
  for (const child of element.querySelectorAll('[data-editor-node]')) {
    if (!INLINE.has(child.tagName)) return false;
  }
  return true;
}

export function focusBlocks(root: HTMLElement): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  for (const node of root.querySelectorAll('[data-editor-node]')) {
    if (isFocusBlock(node)) blocks.push(node);
  }
  return blocks;
}

function intersects(range: Range, element: HTMLElement): boolean {
  try { return range.intersectsNode(element); } catch { return false; }
}

/** Blocks touched by the browser selection. Empty when the selection is outside the editor. */
export function sharpBlocks(root: HTMLElement, selection: Selection | null): HTMLElement[] {
  const blocks = focusBlocks(root);
  if (!blocks.length || !selection || selection.rangeCount < 1) return [];
  let range: Range;
  try { range = selection.getRangeAt(0); } catch { return []; }
  if (!root.contains(range.startContainer) && !root.contains(range.endContainer)) return [];
  return blocks.filter(block => intersects(range, block));
}

function escapeId(id: string): string {
  const css = typeof CSS !== 'undefined' ? CSS.escape : undefined;
  return typeof css === 'function' ? css(id) : id.replace(/[^a-zA-Z0-9_-]/g, char => `\\${char}`);
}

function selector(blocks: readonly HTMLElement[]): string {
  return blocks.filter(block => block.id).map(block => `#${escapeId(block.id)}`).join(',');
}

function readInk(element: HTMLElement, view: Window): Rgb | null {
  return parseCssColor(view.getComputedStyle(element).color)?.rgb ?? null;
}

function readPaper(element: HTMLElement, view: Window): Rgb | null {
  let node: HTMLElement | null = element;
  for (let depth = 0; node && depth < 32; depth += 1, node = node.parentElement) {
    const parsed = parseCssColor(view.getComputedStyle(node).backgroundColor);
    if (parsed && parsed.alpha >= 1) return parsed.rgb;
  }
  return [1, 1, 1];
}

function focusChord(event: KeyboardEvent): boolean {
  const letter = event.key === 'f' || event.key === 'F' || event.key === 'а' || event.key === 'А' || event.code === 'KeyF';
  return letter && event.shiftKey && event.ctrlKey !== event.metaKey
    && !event.altKey && !event.repeat && !event.isComposing;
}

/**
 * Opt-in focus chrome. Dimming is a stylesheet over existing node ids.
 * It does not write attributes inside the editor, so the mounted observer
 * does not see a document change.
 */
export class FocusOwner {
  #editor: MountedEditor;
  #editorElement: HTMLElement;
  #document: Document;
  #locale: UiLocale;
  #on: boolean;
  #destroyed = false;
  #root: HTMLDivElement;
  #button: HTMLButtonElement;
  #live: HTMLSpanElement;
  #sheet: CSSStyleSheet | null = null;
  #theme: MutationObserver | null = null;
  #fallback: HTMLStyleElement | null = null;
  #signature = '';
  #lastSharp: HTMLElement[] = [];
  #tree: FocusTree | null = null;
  #removals: (() => void)[] = [];

  constructor(options: FocusOwnerOptions) {
    this.#editor = options.editor;
    this.#editorElement = options.editorElement;
    this.#document = options.editorElement.ownerDocument;
    this.#locale = options.locale;
    this.#on = options.enabled;
    this.#root = this.#document.createElement('div');
    this.#root.className = 'kw-ui-focus';
    this.#root.dataset.editorUiFocus = '';
    this.#root.dataset.state = this.#on ? 'on' : 'off';
    this.#button = this.#document.createElement('button');
    this.#button.type = 'button';
    this.#button.tabIndex = 0;
    this.#button.className = 'kw-ui-focus-button';
    bindActionIcon(this.#button, 'focus-mode', options.icons);
    this.#button.dataset.editorUiFocusToggle = '';
    this.#button.setAttribute('aria-pressed', String(this.#on));
    this.#button.setAttribute('aria-keyshortcuts', 'Control+Shift+F Meta+Shift+F');
    this.#live = this.#document.createElement('span');
    this.#live.className = 'kw-ui-focus-live';
    this.#live.dataset.editorUiFocusState = '';
    this.#live.setAttribute('role', 'status');
    this.#live.setAttribute('aria-live', 'polite');
    this.#live.setAttribute('aria-atomic', 'true');
    this.#root.append(this.#button, this.#live);
    options.entry.append(this.#root);
    this.#labels();
    this.#listen(this.#button, 'click', () => this.#toggle());
    this.#listen(this.#editorElement, 'keydown', event => this.#key(event as KeyboardEvent));
    this.#listen(this.#root, 'keydown', event => this.#key(event as KeyboardEvent));
    this.#listen(this.#document, 'selectionchange', () => this.#paint());
    const scheme = this.#document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
    if (scheme) this.#listen(scheme, 'change', () => this.#paint());
    this.#watchTheme();
    this.#installSheet();
    this.#paint();
  }

  listeners(): number { return this.#removals.length; }
  observers(): number { return this.#theme ? 1 : 0; }

  setLocale(locale: UiLocale): void {
    if (this.#destroyed || locale === this.#locale) return;
    this.#locale = locale;
    this.#labels();
  }

  sync(): void { this.#paint(); }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#theme?.disconnect();
    this.#theme = null;
    this.#tree = null;
    for (const remove of this.#removals.splice(0)) remove();
    const view = this.#document.defaultView;
    if (this.#sheet && view) {
      view.document.adoptedStyleSheets = [...view.document.adoptedStyleSheets].filter(sheet => sheet !== this.#sheet);
    }
    this.#sheet = null;
    this.#root.remove();
    this.#lastSharp = [];
    this.#signature = '';
  }

  #labels(): void {
    const name = focusLabel(this.#locale);
    setActionLabel(this.#button, name);
    if (this.#on || this.#live.textContent) this.#live.textContent = focusStateLabel(this.#locale, this.#on);
  }

  #listen(target: EventTarget, name: string, callback: EventListener): void {
    target.addEventListener(name, callback);
    this.#removals.push(() => target.removeEventListener(name, callback));
  }

  #key(event: KeyboardEvent): void {
    if (this.#destroyed || event.defaultPrevented || !focusChord(event)) return;
    event.preventDefault();
    this.#toggle();
  }

  #toggle(): void {
    if (this.#destroyed) return;
    this.#on = !this.#on;
    this.#watchTheme();
    this.#button.setAttribute('aria-pressed', String(this.#on));
    this.#root.dataset.state = this.#on ? 'on' : 'off';
    this.#live.textContent = focusStateLabel(this.#locale, this.#on);
    this.#signature = '';
    this.#paint();
  }

  #watchTheme(): void {
    this.#theme?.disconnect();
    this.#theme = null;
    const Observer = this.#document.defaultView?.MutationObserver;
    if (!this.#on || !Observer) return;
    // The host can change the palette while the caret is idle. Observe its
    // ancestors only, so typing and our own stylesheet never trigger a repaint.
    this.#theme = new Observer(() => this.#paint());
    for (let node: HTMLElement | null = this.#editorElement; node; node = node.parentElement) {
      this.#theme.observe(node, {
        attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'],
      });
    }
  }

  #installSheet(): void {
    const view = this.#document.defaultView;
    if (!view || typeof view.CSSStyleSheet !== 'function') return;
    try {
      const sheet = new view.CSSStyleSheet();
      view.document.adoptedStyleSheets = [...view.document.adoptedStyleSheets, sheet];
      this.#sheet = sheet;
    } catch { this.#sheet = null; }
  }

  #apply(css: string): void {
    if (this.#sheet) {
      this.#sheet.replaceSync(css);
      return;
    }
    if (!this.#fallback) {
      this.#fallback = this.#document.createElement('style');
      this.#fallback.dataset.editorUiFocusSheet = '';
      this.#root.append(this.#fallback);
    }
    this.#fallback.textContent = css;
  }

  #paint(): void {
    if (this.#destroyed) return;
    if (!this.#on) {
      if (this.#signature === 'off') return;
      this.#apply('');
      this.#signature = 'off';
      return;
    }
    let css = '';
    try { css = this.#css(); } catch { css = ''; }
    if (css === this.#signature) return;
    this.#apply(css);
    this.#signature = css;
  }

  #modelSharp(): HTMLElement[] | null {
    const tree = this.#loadTree();
    if (!tree) return null;
    const reply = this.#editor.read({ kind: 'state' });
    if (reply.status !== 'ok' || reply.value.kind !== 'state' || !reply.value.state.selection) return null;
    const selection = reply.value.state.selection;
    const anchor = this.#blockFor(selection.anchor, tree);
    const focus = this.#blockFor(selection.focus, tree);
    if (!anchor || !focus) return null;
    if (anchor === focus) return [anchor];
    const blocks = focusBlocks(this.#editorElement);
    const start = blocks.indexOf(anchor);
    const end = blocks.indexOf(focus);
    if (start < 0 || end < 0) return [anchor];
    const [from, to] = start <= end ? [start, end] : [end, start];
    return blocks.slice(from, to + 1);
  }

  #blockFor(point: { readonly kind: string; readonly node?: string; readonly parent?: string; readonly index?: number }, tree: FocusTree): HTMLElement | null {
    let id = focusPointId(point, tree.childrenById.get(point.parent ?? '') ?? (point.node ? [point.node] : []));
    for (let guard = 0; id && guard < 64; guard += 1) {
      const element = tree.elementById.get(id);
      const primitive = tree.primitiveById.get(id);
      if (element && (primitive === 'text_block' || primitive === 'block_atom') && isFocusBlock(element)) return element;
      id = tree.parentById.get(id) ?? null;
    }
    return null;
  }

  #loadTree(): FocusTree | null {
    const reply = this.#editor.read({ kind: 'state' });
    if (reply.status !== 'ok' || reply.value.kind !== 'state') return null;
    const state = reply.value.state;
    const dom = [...this.#editorElement.querySelectorAll('[data-editor-node]')]
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    const { session, generation, revision } = state.stamp;
    if (this.#tree?.session === session && this.#tree.generation === generation
      && this.#tree.revision === revision && this.#tree.domCount === dom.length) return this.#tree;
    const elementById = new Map<string, HTMLElement>();
    const parentById = new Map<string, string | null>();
    const primitiveById = new Map<string, string>();
    const childrenById = new Map<string, readonly string[]>();
    const ordered: string[] = [];
    const pending = [state.root];
    while (pending.length) {
      // 50,000 authored nodes plus the session root.
      if (ordered.length > 50_000) return null;
      const id = pending.pop();
      if (!id || primitiveById.has(id)) return null;
      const response = this.#editor.read({ kind: 'node', stamp: state.stamp, node: id });
      if (response.status !== 'ok' || response.value.kind !== 'node') return null;
      const node = response.value.node;
      primitiveById.set(node.id, node.primitive);
      parentById.set(node.id, node.parent);
      childrenById.set(node.id, node.children);
      ordered.push(node.id);
      for (let index = node.children.length - 1; index >= 0; index -= 1) pending.push(node.children[index]!);
    }
    const model = ordered.filter(id => id !== state.root);
    if (model.length !== dom.length) return null;
    model.forEach((id, index) => elementById.set(id, dom[index]!));
    this.#tree = {
      session, generation, revision, domCount: dom.length, elementById, parentById, primitiveById, childrenById,
    };
    return this.#tree;
  }

  #css(): string {
    const blocks = focusBlocks(this.#editorElement);
    if (!blocks.length) return '';
    let sharp = this.#modelSharp() ?? sharpBlocks(this.#editorElement, this.#document.getSelection());
    if (!sharp.length) {
      const kept = this.#lastSharp.filter(block => block.isConnected);
      sharp = kept.length ? kept : [blocks[0]!];
    }
    this.#lastSharp = sharp;
    const chosen = new Set(sharp);
    const dim = blocks.filter(block => !chosen.has(block));
    const view = this.#document.defaultView;
    if (!view) return '';
    const ink = readInk(this.#editorElement, view);
    const paper = readPaper(this.#editorElement, view);
    if (!ink || !paper) return '';
    const dimmed = dimInk(ink, paper, FOCUS_DIM_TARGET);
    const parts: string[] = [];
    const dimSel = selector(dim);
    const sharpSel = selector(sharp);
    if (dimSel && !sameRgb(ink, dimmed)) parts.push(`${dimSel}{color:${rgbCss(dimmed)}}`);
    const forced: string[] = [];
    if (dimSel) forced.push(`${dimSel}{color:GrayText}`);
    if (sharpSel) forced.push(`${sharpSel}{color:CanvasText}`);
    if (forced.length) parts.push(`@media (forced-colors:active){${forced.join('')}}`);
    return parts.join('');
  }
}
