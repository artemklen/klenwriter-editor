// SPDX-License-Identifier: MIT OR Apache-2.0
import type { MountedEditor, MountedSubmission } from '@klenwriter/editor-dom';
import { createCommand } from '@klenwriter/editor-sdk';
import type { HistoryHintDto, SelectionDto } from '@klenwriter/editor-sdk';
import type { UiLocale } from './types.js';
import {
  collectFindSegments, findCaseLabel, findCloseLabel, findMatches, findNextLabel, findOpenLabel,
  findPlaceholder, findPreviousLabel, findQueryLabel, findReplaceAllLabel, findReplaceBlockedLabel,
  findReplaceLabel, findReplaceOneLabel, findReplacePlaceholder, findSpanProtected, formatFindStatus,
  formatReplaceResult, replacementKeepsQuery,
} from './find.js';
import type { FindMatch, FindSegment, FindSourceNode, FindSpan } from './find.js';

const BLOCK = new Set([
  'ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DIV', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HEADER', 'HR', 'LI', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);
const MATCH_BG = '#f3d36b';
const MATCH_INK = '#2a2416';
const CURRENT_BG = '#e07a14';
const CURRENT_INK = '#1c140c';

interface DomPart { readonly node: Text }
interface DomSegment { readonly text: string; readonly parts: readonly DomPart[] }
interface PaintApi {
  readonly registry: { set(name: string, value: unknown): void; delete(name: string): void };
  readonly ctor: new (...ranges: Range[]) => unknown;
}

function button(document: Document, className: string): HTMLButtonElement {
  const result = document.createElement('button');
  result.type = 'button';
  result.className = className;
  return result;
}

function chord(event: KeyboardEvent): boolean {
  return (event.key === 'f' || event.key === 'F') && event.ctrlKey !== event.metaKey
    && !event.altKey && !event.shiftKey && !event.repeat && !event.isComposing;
}

function domSegments(root: HTMLElement): DomSegment[] {
  const segments: DomSegment[] = [];
  let parts: DomPart[] = [];
  const flush = () => {
    if (!parts.length) return;
    const text = parts.map(part => part.node.data).join('');
    if (text.length) segments.push({ text, parts });
    parts = [];
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      if (text.data.length) parts.push({ node: text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    const tag = element.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE') return;
    if (tag === 'BR' || tag === 'HR') { flush(); return; }
    const block = BLOCK.has(tag);
    if (block) flush();
    for (const child of element.childNodes) walk(child);
    if (block) flush();
  };
  walk(root);
  flush();
  return segments;
}

function pointAt(segment: DomSegment, offset: number, end: boolean): { node: Text; offset: number } | null {
  let cursor = 0;
  for (let index = 0; index < segment.parts.length; index++) {
    const part = segment.parts[index]!;
    const next = cursor + part.node.length;
    const last = index === segment.parts.length - 1;
    if (offset < next || (offset === next && (end || last))) return { node: part.node, offset: offset - cursor };
    cursor = next;
  }
  return null;
}

function rangeFor(segment: DomSegment, from: number, to: number): Range | null {
  const start = pointAt(segment, from, false);
  const end = pointAt(segment, to, true);
  if (!start || !end) return null;
  const range = start.node.ownerDocument.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch { return null; }
  return range;
}

function scrollerOf(host: HTMLElement): HTMLElement | null {
  const view = host.ownerDocument.defaultView;
  if (!view) return null;
  let node: HTMLElement | null = host;
  for (let depth = 0; node && depth < 32; depth++, node = node.parentElement) {
    const overflow = view.getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return node;
  }
  return null;
}

function reveal(range: Range, host: HTMLElement): void {
  const target = range.startContainer instanceof host.ownerDocument.defaultView!.Element
    ? range.startContainer
    : range.startContainer.parentElement;
  target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const scroller = scrollerOf(host);
  const rect = range.getBoundingClientRect();
  if (!scroller || rect.height <= 0) return;
  const box = scroller.getBoundingClientRect();
  const pad = 8;
  if (rect.top < box.top + pad) scroller.scrollTop -= box.top + pad - rect.top;
  else if (rect.bottom > box.bottom - pad) scroller.scrollTop += rect.bottom - (box.bottom - pad);
}

function paintApi(view: Window): PaintApi | null {
  const css = (view as unknown as { CSS?: { highlights?: PaintApi['registry'] } }).CSS;
  const ctor = (view as unknown as { Highlight?: PaintApi['ctor'] }).Highlight;
  if (!css?.highlights || typeof ctor !== 'function') return null;
  return { registry: css.highlights, ctor };
}

export interface FindOwnerOptions {
  readonly editor: MountedEditor;
  readonly editorElement: HTMLElement;
  readonly entry: HTMLElement;
  readonly locale: UiLocale;
  readonly prefix: string;
}

/** Host opt-in find chrome. Replace writes through the existing insert-text command. */
export class FindOwner {
  #editor: MountedEditor;
  #editorElement: HTMLElement;
  #document: Document;
  #locale: UiLocale;
  #root: HTMLDivElement;
  #openButton: HTMLButtonElement;
  #bar: HTMLDivElement;
  #input: HTMLInputElement;
  #count: HTMLParagraphElement;
  #previous: HTMLButtonElement;
  #next: HTMLButtonElement;
  #case: HTMLButtonElement;
  #close: HTMLButtonElement;
  #label: HTMLSpanElement;
  #replaceLabel: HTMLSpanElement;
  #replacement: HTMLInputElement;
  #replaceOne: HTMLButtonElement;
  #replaceAll: HTMLButtonElement;
  #result: HTMLParagraphElement;
  #open = false;
  #query = '';
  #caseSensitive = false;
  #revision = '';
  #segments: readonly FindSegment[] = [];
  #matches: readonly FindMatch[] = [];
  #marks = new Map<string, readonly string[]>();
  #index = 0;
  #unavailable = false;
  #replacementText = '';
  #applying = false;
  #advance = false;
  #groupToken = 0;
  #removals: (() => void)[] = [];
  #sheet: CSSStyleSheet | null = null;
  #matchName: string;
  #currentName: string;
  #overlays: HTMLElement | null = null;
  #destroyed = false;

  constructor(options: FindOwnerOptions) {
    this.#editor = options.editor;
    this.#editorElement = options.editorElement;
    this.#document = options.editorElement.ownerDocument;
    this.#locale = options.locale;
    this.#matchName = `${options.prefix}-find-match`;
    this.#currentName = `${options.prefix}-find-current`;
    this.#root = this.#document.createElement('div');
    this.#root.className = 'kw-ui-find';
    this.#root.dataset.editorUiFind = '';
    this.#root.dataset.highlightMatch = this.#matchName;
    this.#root.dataset.highlightCurrent = this.#currentName;
    this.#root.style.setProperty('--kw-find-match', MATCH_BG);
    this.#root.style.setProperty('--kw-find-match-ink', MATCH_INK);
    this.#root.style.setProperty('--kw-find-current', CURRENT_BG);
    this.#root.style.setProperty('--kw-find-current-ink', CURRENT_INK);
    this.#openButton = button(this.#document, 'kw-ui-find-button');
    this.#openButton.dataset.editorUiFindOpen = '';
    this.#bar = this.#document.createElement('div');
    this.#bar.className = 'kw-ui-find-bar';
    this.#bar.dataset.editorUiFindBar = '';
    this.#bar.hidden = true;
    const field = this.#document.createElement('label');
    field.className = 'kw-ui-find-field';
    this.#label = this.#document.createElement('span');
    this.#label.className = 'kw-ui-find-label';
    this.#input = this.#document.createElement('input');
    this.#input.type = 'search';
    this.#input.autocomplete = 'off';
    this.#input.spellcheck = false;
    this.#input.dataset.editorUiFindInput = '';
    this.#count = this.#document.createElement('p');
    this.#count.className = 'kw-ui-find-count';
    this.#count.dataset.editorUiFindCount = '';
    this.#count.id = `${options.prefix}-find-count`;
    this.#count.setAttribute('role', 'status');
    this.#count.setAttribute('aria-live', 'polite');
    this.#count.setAttribute('aria-atomic', 'true');
    this.#input.setAttribute('aria-describedby', this.#count.id);
    this.#previous = button(this.#document, 'kw-ui-find-button');
    this.#previous.dataset.editorUiFindPrevious = '';
    this.#next = button(this.#document, 'kw-ui-find-button');
    this.#next.dataset.editorUiFindNext = '';
    this.#case = button(this.#document, 'kw-ui-find-button');
    this.#case.dataset.editorUiFindCase = '';
    this.#close = button(this.#document, 'kw-ui-find-button');
    this.#close.dataset.editorUiFindClose = '';
    const replaceField = this.#document.createElement('label');
    replaceField.className = 'kw-ui-find-field';
    this.#replaceLabel = this.#document.createElement('span');
    this.#replaceLabel.className = 'kw-ui-find-label';
    this.#replacement = this.#document.createElement('input');
    this.#replacement.type = 'text';
    this.#replacement.autocomplete = 'off';
    this.#replacement.spellcheck = false;
    this.#replacement.dataset.editorUiFindReplace = '';
    this.#replaceOne = button(this.#document, 'kw-ui-find-button');
    this.#replaceOne.dataset.editorUiFindReplaceOne = '';
    this.#replaceAll = button(this.#document, 'kw-ui-find-button');
    this.#replaceAll.dataset.editorUiFindReplaceAll = '';
    this.#result = this.#document.createElement('p');
    this.#result.className = 'kw-ui-find-result';
    this.#result.dataset.editorUiFindResult = '';
    this.#result.setAttribute('role', 'status');
    this.#result.setAttribute('aria-live', 'polite');
    this.#result.setAttribute('aria-atomic', 'true');
    field.append(this.#label, this.#input);
    replaceField.append(this.#replaceLabel, this.#replacement);
    this.#bar.append(
      field, this.#count, replaceField, this.#replaceOne, this.#replaceAll, this.#result,
      this.#previous, this.#next, this.#case, this.#close,
    );
    this.#root.append(this.#openButton, this.#bar);
    options.entry.append(this.#root);
    this.#listen(this.#openButton, 'click', () => this.open());
    this.#listen(this.#close, 'click', () => this.close());
    this.#listen(this.#previous, 'click', () => this.#step(-1));
    this.#listen(this.#next, 'click', () => this.#step(1));
    this.#listen(this.#case, 'click', () => {
      this.#caseSensitive = !this.#caseSensitive;
      this.#rematch(true);
    });
    this.#listen(this.#input, 'input', () => {
      this.#query = this.#input.value;
      if (!this.#editBlock()) this.#result.textContent = '';
      this.#rematch(true);
    });
    this.#listen(this.#replacement, 'input', () => {
      this.#replacementText = this.#replacement.value;
    });
    this.#listen(this.#replacement, 'keydown', event => {
      const key = event as KeyboardEvent;
      if (key.key !== 'Enter' || key.shiftKey || key.altKey || key.ctrlKey || key.metaKey || key.isComposing) return;
      key.preventDefault();
      key.stopPropagation();
      void this.#applyReplace(false);
    });
    this.#listen(this.#replaceOne, 'click', () => { void this.#applyReplace(false); });
    this.#listen(this.#replaceAll, 'click', () => { void this.#applyReplace(true); });
    const mode = new MutationObserver(() => this.#renderStatus());
    mode.observe(this.#editorElement, { attributes: true, attributeFilter: ['contenteditable', 'aria-readonly', 'aria-disabled'] });
    this.#removals.push(() => mode.disconnect());
    this.#listen(this.#root, 'keydown', event => this.#barKey(event as KeyboardEvent));
    this.#listen(this.#editorElement, 'keydown', event => this.#editorKey(event as KeyboardEvent));
    this.#labels();
    this.#installSheet();
  }

  listeners(): number { return this.#removals.length; }

  setLocale(locale: UiLocale): void {
    if (this.#destroyed || locale === this.#locale) return;
    this.#locale = locale;
    this.#labels();
    this.#renderStatus();
  }

  /** Re-read after a publication. An unchanged revision does not repaint or scroll. */
  sync(): void {
    if (this.#destroyed) return;
    try {
      const stamp = this.#editor.capture();
      if (!stamp) { this.#fail(); return; }
      if (stamp.revision === this.#revision) return;
      const segments = this.#read(stamp.revision);
      if (!segments) { this.#fail(); return; }
      this.#unavailable = false;
      this.#segments = segments;
      this.#revision = stamp.revision;
      this.#rematch(false);
    } catch { this.#fail(); }
  }

  open(): void {
    if (this.#destroyed) return;
    this.#open = true;
    this.#bar.hidden = false;
    this.#openButton.hidden = true;
    this.#root.dataset.open = 'true';
    this.sync();
    this.#renderStatus();
    this.#paint(true);
    this.#input.focus();
    this.#input.select();
  }

  close(): void {
    if (this.#destroyed || !this.#open) return;
    this.#open = false;
    this.#bar.hidden = true;
    this.#openButton.hidden = false;
    delete this.#root.dataset.open;
    this.#clearPaint();
    this.#revealCaret();
    this.#editorElement.focus({ preventScroll: true });
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#clearPaint();
    const view = this.#document.defaultView;
    if (view && this.#sheet) {
      view.document.adoptedStyleSheets = view.document.adoptedStyleSheets.filter(sheet => sheet !== this.#sheet);
    }
    this.#sheet = null;
    for (const remove of this.#removals.splice(0)) remove();
    this.#root.remove();
    this.#overlays?.remove();
    this.#overlays = null;
  }

  #listen(target: EventTarget, name: string, callback: EventListener): void {
    target.addEventListener(name, callback);
    this.#removals.push(() => target.removeEventListener(name, callback));
  }

  #labels(): void {
    const locale = this.#locale;
    this.#root.lang = locale;
    this.#openButton.textContent = findOpenLabel(locale);
    this.#label.textContent = findQueryLabel(locale);
    this.#input.placeholder = findPlaceholder(locale);
    this.#previous.textContent = findPreviousLabel(locale);
    this.#next.textContent = findNextLabel(locale);
    this.#close.textContent = findCloseLabel(locale);
    this.#replaceLabel.textContent = findReplaceLabel(locale);
    this.#replacement.placeholder = findReplacePlaceholder(locale);
    this.#replaceOne.textContent = findReplaceOneLabel(locale);
    this.#replaceAll.textContent = findReplaceAllLabel(locale);
    this.#case.textContent = findCaseLabel(locale, this.#caseSensitive);
    this.#case.setAttribute('aria-pressed', String(this.#caseSensitive));
    this.#root.dataset.case = this.#caseSensitive ? 'match' : 'ignore';
  }

  #read(revision: string): readonly FindSegment[] | null {
    const reply = this.#editor.read({ kind: 'state' });
    if (reply.status !== 'ok' || reply.value.kind !== 'state') return null;
    const state = reply.value.state;
    if (state.stamp.revision !== revision) return null;
    const nodes = new Map<string, FindSourceNode>();
    const marks = new Map<string, readonly string[]>();
    const pending = [state.root];
    while (pending.length) {
      if (nodes.size > 20000) return null;
      const id = pending.pop();
      if (!id || nodes.has(id)) return null;
      const response = this.#editor.read({ kind: 'node', stamp: state.stamp, node: id });
      if (response.status !== 'ok' || response.value.kind !== 'node') return null;
      const node = response.value.node;
      nodes.set(id, { id, primitive: node.primitive, text: node.text, children: node.children });
      marks.set(id, node.marks.map(mark => mark.type_id));
      for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]!);
    }
    if (this.#editor.capture()?.revision !== revision) return null;
    this.#marks = marks;
    return collectFindSegments(state.root, nodes);
  }

  #fail(): void {
    this.#unavailable = true;
    this.#segments = [];
    this.#matches = [];
    this.#marks = new Map();
    this.#index = 0;
    this.#revision = '';
    this.#renderStatus();
    this.#clearPaint();
  }

  #rematch(reset: boolean): void {
    if (this.#unavailable) { this.#renderStatus(); return; }
    const previous = this.#index;
    this.#matches = findMatches(this.#segments, this.#query, this.#caseSensitive);
    if (this.#advance) {
      this.#advance = false;
      this.#index = !this.#matches.length ? 0 : previous >= this.#matches.length ? 0 : previous;
    } else {
      this.#index = !this.#matches.length ? 0 : reset ? 0 : Math.min(previous, this.#matches.length - 1);
    }
    this.#labels();
    this.#renderStatus();
    this.#paint(true);
  }

  #renderStatus(): void {
    const count = this.#matches.length;
    const text = !this.#query || this.#unavailable ? '' : formatFindStatus(this.#locale, count, this.#index);
    if (this.#count.textContent !== text) this.#count.textContent = text;
    this.#root.dataset.count = String(count);
    this.#root.dataset.index = count ? String(this.#index + 1) : '0';
    this.#root.dataset.state = this.#unavailable ? 'unavailable' : !this.#query ? 'idle' : count ? 'matches' : 'none';
    const block = this.#editBlock();
    const enabled = this.#open && count > 0 && !this.#applying;
    this.#previous.disabled = !enabled;
    this.#next.disabled = !enabled;
    this.#replaceOne.disabled = !enabled || !!block;
    this.#replaceAll.disabled = !enabled || !!block;
    this.#replacement.disabled = !this.#open || !!block || this.#applying;
    if (block) this.#result.textContent = findReplaceBlockedLabel(this.#locale, block);
    this.#root.dataset.replace = block ?? (enabled ? 'ready' : 'idle');
  }

  #step(delta: number): void {
    if (!this.#matches.length) return;
    this.#index = (this.#index + delta + this.#matches.length) % this.#matches.length;
    this.#renderStatus();
    this.#paint(true);
  }

  #editBlock(): 'readonly' | 'disabled' | null {
    if (this.#editorElement.getAttribute('aria-disabled') === 'true') return 'disabled';
    if (this.#editorElement.getAttribute('contenteditable') !== 'true' || this.#editorElement.getAttribute('aria-readonly') === 'true') {
      return 'readonly';
    }
    return null;
  }

  #historyChord(event: KeyboardEvent): boolean {
    return (event.key === 'z' || event.key === 'Z') && (event.ctrlKey || event.metaKey) && event.ctrlKey !== event.metaKey
      && !event.altKey && !event.isComposing;
  }

  async #history(direction: 'undo' | 'redo'): Promise<void> {
    const stamp = this.#editor.capture();
    if (!stamp || this.#applying) return;
    await settle(this.#editor.submit({ kind: 'history', stamp, direction }));
  }

  #protected(match: FindMatch): boolean {
    return findSpanProtected(match.spans.map(span => this.#marks.get(span.node) ?? []));
  }

  async #applyReplace(all: boolean): Promise<void> {
    if (this.#destroyed || this.#applying || !this.#open || !this.#query || !this.#matches.length) return;
    const block = this.#editBlock();
    if (block) {
      this.#result.textContent = findReplaceBlockedLabel(this.#locale, block);
      this.#renderStatus();
      return;
    }
    const text = this.#replacementText;
    const initial = this.#matches.map(match => ({
      spans: match.spans.map(span => ({ node: span.node, from: span.from, to: span.to })),
      protected: this.#protected(match),
    }));
    const chosen = all ? initial : initial.filter((_, index) => index === this.#index);
    const editable = chosen.filter(row => row.spans.length && !row.protected);
    let skipped = chosen.length - editable.length;
    if (!editable.length) {
      this.#result.textContent = formatReplaceResult(this.#locale, 0, skipped);
      return;
    }
    this.#applying = true;
    this.#renderStatus();
    // Bit 63 of a typing-insert token asks the engine to keep one undo unit
    // across the selections between matches. Ordinary typing tokens stay small.
    const hint: HistoryHintDto = editable.length > 1
      ? { kind: 'typing', class: 'insert', token: (9223372036854775808n + BigInt(++this.#groupToken)).toString() }
      : { kind: 'isolated' };
    let replaced = 0;
    let failed = false;
    try {
      if (replacementKeepsQuery(this.#query, text, this.#caseSensitive)) {
        const outcome = await this.#replaceSnapshot(editable.map(row => row.spans), text, hint);
        replaced = outcome.replaced;
        skipped += outcome.skipped;
        failed = outcome.failed;
      } else {
        const budget = editable.length;
        const banned = new Set<string>();
        for (let step = 0; step < budget && !failed; step++) {
          const pending = this.#matches.filter(match => match.spans.length && !this.#protected(match) && !banned.has(spanKey(match.spans)));
          const target = all ? pending[pending.length - 1] : pending.find(match => spanKey(match.spans) === spanKey(editable[0]!.spans)) ?? pending[0];
          if (!target) break;
          if (!all) this.#advance = true;
          const outcome = await this.#replaceSpans(target.spans, text, hint);
          if (outcome === 'replaced') {
            replaced += 1;
            this.sync();
          } else if (outcome === 'skipped') {
            skipped += 1;
            banned.add(spanKey(target.spans));
          } else failed = true;
          if (!all) break;
        }
      }
      if (!failed && all) this.#index = 0;
      this.#result.textContent = formatReplaceResult(this.#locale, replaced, skipped);
      this.#renderStatus();
      this.#paint(true);
    } finally {
      this.#applying = false;
      this.#renderStatus();
    }
  }

  async #replaceSnapshot(rows: readonly (readonly FindSpan[])[], text: string, hint: HistoryHintDto): Promise<{ replaced: number; skipped: number; failed: boolean }> {
    let replaced = 0;
    let skipped = 0;
    for (let index = rows.length - 1; index >= 0; index--) {
      if (index === rows.length - 1 && rows.length === 1) this.#advance = true;
      const outcome = await this.#replaceSpans(rows[index]!, text, hint);
      if (outcome === 'replaced') {
        replaced += 1;
        this.sync();
      }
      else if (outcome === 'skipped') skipped += 1;
      else return { replaced, skipped, failed: true };
    }
    return { replaced, skipped, failed: false };
  }

  async #replaceSpans(spans: readonly FindSpan[], text: string, hint: HistoryHintDto): Promise<'replaced' | 'skipped' | 'failed'> {
    const selection = selectionFor(spans);
    if (!selection) return 'failed';
    const moved = await this.#select(selection);
    if (moved !== 'ok') return moved === 'fatal' ? 'failed' : 'skipped';
    const command = createCommand('org.klenwriter.kwdj/command/insert-text', { kind: 'insert_text', text });
    const stamp = this.#editor.capture();
    if (!stamp) return 'failed';
    const query = this.#editor.query({ kind: 'query_command', stamp, command });
    if (query.status !== 'ok' || query.value.kind !== 'availability' || !query.value.available) {
      return query.status === 'fatal' ? 'failed' : 'skipped';
    }
    const current = this.#editor.capture();
    if (!current) return 'failed';
    const submitted = await settle(this.#editor.submit({ kind: 'command', stamp: current, command, history_hint: hint }));
    if (!submitted || submitted.status === 'fatal') return 'failed';
    if (submitted.status !== 'ok' || submitted.value.kind !== 'mutation') return 'skipped';
    return 'replaced';
  }

  async #select(selection: SelectionDto): Promise<'ok' | 'skipped' | 'fatal'> {
    const stamp = this.#editor.capture();
    if (!stamp) return 'fatal';
    const submitted = await settle(this.#editor.submit({ kind: 'set_selection', stamp, selection }));
    if (!submitted || submitted.status === 'fatal') return 'fatal';
    return submitted.status === 'ok' ? 'ok' : 'skipped';
  }

  #barKey(event: KeyboardEvent): void {
    if (this.#destroyed) return;
    if (this.#historyChord(event)) {
      event.preventDefault();
      event.stopPropagation();
      void this.#history(event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (chord(event)) {
      event.preventDefault();
      event.stopPropagation();
      this.open();
      return;
    }
    if (!this.#open || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Escape' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'F3' || (event.key === 'Enter' && event.target === this.#input)) {
      event.preventDefault();
      this.#step(event.shiftKey ? -1 : 1);
    }
  }

  #editorKey(event: KeyboardEvent): void {
    if (this.#destroyed || event.defaultPrevented) return;
    if (chord(event)) {
      event.preventDefault();
      event.stopPropagation();
      this.open();
      return;
    }
    if (!this.#open || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === 'F3') {
      event.preventDefault();
      this.#step(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === 'Escape' && !event.shiftKey) {
      event.preventDefault();
      this.close();
    }
  }

  #installSheet(): void {
    const view = this.#document.defaultView;
    if (!view || typeof CSSStyleSheet !== 'function') return;
    try {
      const sheet = new view.CSSStyleSheet();
      const rule = (name: string, background: string, color: string) =>
        `::highlight(${name}){background-color:${background};color:${color}}`;
      sheet.replaceSync([
        rule(this.#matchName, MATCH_BG, MATCH_INK),
        rule(this.#currentName, CURRENT_BG, CURRENT_INK),
        `@media (forced-colors: active){${rule(this.#matchName, 'Mark', 'MarkText')}${rule(this.#currentName, 'Highlight', 'HighlightText')}}`,
      ].join(''));
      view.document.adoptedStyleSheets = [...view.document.adoptedStyleSheets, sheet];
      this.#sheet = sheet;
    } catch { this.#sheet = null; }
  }

  #ranges(): Range[] {
    if (!this.#open || !this.#query || !this.#matches.length) return [];
    const dom = domSegments(this.#editorElement);
    const same = dom.length === this.#segments.length && dom.every((segment, index) => segment.text === this.#segments[index]?.text);
    const source = same ? this.#matches : (() => {
      const domMatches = findMatches(dom.map(segment => ({ text: segment.text, pieces: [] })), this.#query, this.#caseSensitive);
      return domMatches.length === this.#matches.length ? domMatches : [];
    })();
    if (!same && !source.length) return [];
    const ranges: Range[] = [];
    for (const match of source) {
      const segment = dom[match.segment];
      const range = segment ? rangeFor(segment, match.from, match.to) : null;
      if (range) ranges.push(range);
    }
    return ranges.length === this.#matches.length ? ranges : [];
  }

  #paint(revealMatch: boolean): void {
    this.#clearPaint();
    const ranges = this.#ranges();
    const current = ranges[this.#index];
    if (!current) return;
    const others = ranges.filter((_, index) => index !== this.#index);
    const api = paintApi(this.#document.defaultView!);
    if (api && this.#sheet) {
      if (others.length) api.registry.set(this.#matchName, new api.ctor(...others));
      api.registry.set(this.#currentName, new api.ctor(current));
    } else this.#overlay(others, current);
    if (revealMatch) reveal(current, this.#editorElement);
  }

  #overlay(others: readonly Range[], current: Range): void {
    const layer = this.#document.createElement('div');
    layer.className = 'kw-ui-find-layer';
    layer.dataset.editorUiFindLayer = '';
    const paint = (range: Range, kind: 'match' | 'current') => {
      const rects = range.getClientRects();
      for (const rect of rects) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        const mark = this.#document.createElement('div');
        mark.className = 'kw-ui-find-mark';
        mark.dataset.editorUiFindMark = kind;
        mark.style.left = `${rect.left}px`;
        mark.style.top = `${rect.top}px`;
        mark.style.width = `${rect.width}px`;
        mark.style.height = `${rect.height}px`;
        layer.append(mark);
      }
    };
    for (const range of others) paint(range, 'match');
    paint(current, 'current');
    this.#document.body.append(layer);
    this.#overlays = layer;
  }

  #clearPaint(): void {
    const api = this.#document.defaultView ? paintApi(this.#document.defaultView) : null;
    api?.registry.delete(this.#matchName);
    api?.registry.delete(this.#currentName);
    this.#overlays?.remove();
    this.#overlays = null;
  }

  #revealCaret(): void {
    const selection = this.#document.getSelection();
    if (!selection || selection.rangeCount < 1) return;
    const range = selection.getRangeAt(0);
    if (!this.#editorElement.contains(range.startContainer)) return;
    reveal(range, this.#editorElement);
  }
}

function spanKey(spans: readonly FindSpan[]): string {
  return spans.map(span => `${span.node}:${span.from}:${span.to}`).join('|');
}

function selectionFor(spans: readonly FindSpan[]): SelectionDto | null {
  const first = spans[0];
  const last = spans[spans.length - 1];
  if (!first || !last) return null;
  const point = (node: string, offset: number) => ({ kind: 'text' as const, node, offset, affinity: 'after' as const });
  return { anchor: point(first.node, first.from), focus: point(last.node, last.to) };
}

async function settle(submission: MountedSubmission) {
  if (submission.status === 'queued') return submission.completion;
  if (submission.status === 'completed') return submission.response;
  return null;
}
