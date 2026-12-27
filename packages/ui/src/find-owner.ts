// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { bindActionIcon, setActionLabel } from './action-icons.js';
import type { MountedEditor, MountedSubmission } from '@klenwriter/editor-dom';
import { createCommand } from '@klenwriter/editor-sdk';
import type { CommandDto, StampDto } from '@klenwriter/editor-sdk';
import type { UiFindOptions, UiLocale } from './types.js';
import {
  collectFindSegments, findCaseLabel, findCloseLabel, findMatches, findNextLabel, findOpenLabel,
  findPlaceholder, findPreviousLabel, findQueryLabel, findReplaceAllLabel, findReplaceBlockedLabel,
  findReplaceLabel, findReplaceOneLabel, findReplacePlaceholder, findSpanProtected, formatFindStatus,
  formatReplaceResult,
} from './find.js';
import type { FindMatch, FindPiece, FindSegment, FindSourceNode } from './find.js';

const BLOCK = new Set([
  'ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DIV', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HEADER', 'HR', 'LI', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);
// KWDJ apply_ranges checks one edit per text leaf against TransactionLimits.operations.
const MAX_REPLACE_NODES = 256;
// Avoid extra layout reads for short result lists. This only affects paint.
const MIN_WINDOWED_SECONDARY_RANGES = 512;
const MATCH_BG = '#f3d36b';
const MATCH_INK = '#2a2416';
const CURRENT_BG = '#e07a14';
const CURRENT_INK = '#1c140c';

interface DomPart { readonly node: Text }
interface DomPoint { readonly node: Text; readonly offset: number }
interface DomHit { readonly start: DomPoint; readonly end: DomPoint }
interface DomSegment {
  readonly text: string;
  readonly parts: readonly DomPart[];
  index: number;
  offset: number;
}
interface HighlightSet { add(range: Range): unknown; delete(range: Range): unknown }
interface PaintApi {
  readonly registry: { set(name: string, value: unknown): void; delete(name: string): void };
  readonly ctor: new (...ranges: Range[]) => HighlightSet;
}

function button(document: Document, className: string): HTMLButtonElement {
  const result = document.createElement('button');
  result.type = 'button';
  result.tabIndex = 0;
  result.className = className;
  return result;
}

function chord(event: KeyboardEvent): boolean {
  return (event.key === 'f' || event.key === 'F' || event.code === 'KeyF') && event.ctrlKey !== event.metaKey
    && !event.altKey && !event.shiftKey && !event.repeat && !event.isComposing;
}

function domSegments(root: HTMLElement): DomSegment[] {
  const segments: DomSegment[] = [];
  let parts: DomPart[] = [];
  const flush = () => {
    if (!parts.length) return;
    const text = parts.map(part => part.node.data).join('');
    if (text.length) segments.push({ text, parts, index: 0, offset: 0 });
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
    // A caption is a table attribute in the model, outside searchable text leaves.
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CAPTION') return;
    if (tag === 'BR') return; // A DOM range across both text leaves includes the break.
    if (tag === 'HR') { flush(); return; }
    const block = BLOCK.has(tag);
    if (block) flush();
    for (const child of element.childNodes) walk(child);
    if (block) flush();
  };
  walk(root);
  flush();
  return segments;
}

function pointAt(segment: DomSegment, offset: number, end: boolean): DomPoint | null {
  // Segments are fresh for each paint. Endpoints only advance. At a
  // shared boundary the end belongs to the left text, the start to the right.
  while (segment.index < segment.parts.length) {
    const part = segment.parts[segment.index]!;
    const next = segment.offset + part.node.length;
    const last = segment.index === segment.parts.length - 1;
    if (offset < next || (offset === next && (end || last))) {
      return { node: part.node, offset: offset - segment.offset };
    }
    segment.index++;
    segment.offset = next;
  }
  return null;
}

function rangeFor({ start, end }: DomHit, reuse: Range | undefined): Range | null {
  const range = reuse ?? start.node.ownerDocument.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch { return null; }
  return range;
}

function revealDelta(range: Range, top: number, height: number): number {
  const rect = range.getBoundingClientRect();
  if (height <= 0 || rect.height <= 0) return 0;
  const pad = 8;
  if (rect.top < top + pad || rect.height > height - 2 * pad) return rect.top - top - pad;
  return Math.max(0, rect.bottom - (top + height - pad));
}

interface VisibleArea { top: number; bottom: number }
type ViewportChange = 'resize' | 'scroll' | 'refresh';

function visibleArea(options: UiFindOptions | null, height: number): VisibleArea | null {
  try {
    const area = options?.viewport?.();
    if (area) {
      const { top, bottom } = area;
      if (Number.isFinite(top) && Number.isFinite(bottom) && bottom > top && top >= 0 && bottom <= height) {
        return { top, bottom };
      }
    }
  } catch { /* The host may already have detached its header. */ }
  return null;
}

function* scrollports(host: HTMLElement): Iterable<HTMLElement> {
  const view = host.ownerDocument.defaultView!;
  for (let node: HTMLElement | null = host; node && node !== host.ownerDocument.scrollingElement; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight) continue;
    const overflow = view.getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') yield node;
  }
}

function clippedArea(host: HTMLElement, area: VisibleArea): VisibleArea {
  let { top, bottom } = area;
  for (const node of scrollports(host)) {
    const start = node.getBoundingClientRect().top + node.clientTop;
    top = Math.max(top, start);
    bottom = Math.min(bottom, start + node.clientHeight);
  }
  return { top, bottom };
}

function lineVisibility(range: Range, host: HTMLElement, area: VisibleArea): 'inside' | 'partial' | 'outside' {
  const { top, bottom } = clippedArea(host, area);
  const rect = range.getBoundingClientRect();
  if (bottom <= top || rect.bottom <= top || rect.top >= bottom) return 'outside';
  return rect.top >= top && rect.bottom <= bottom ? 'inside' : 'partial';
}

// Distant registered highlights slow down scrolling in WebKit. Measure
// one box per matching block and allow for the next scroll before its event.
// domSegments splits at every block boundary, including across inline marks.
function matchWindow(host: HTMLElement, hits: readonly DomHit[]): (() => DomHit[]) | null {
  if (hits.length < MIN_WINDOWED_SECONDARY_RANGES) return null;
  const blocks = new Map<Element, DomHit[]>();
  for (const hit of hits) {
    let block = hit.start.node.parentElement;
    while (block && block !== host && !BLOCK.has(block.tagName)) block = block.parentElement;
    if (!block || block === host) return null;
    const group = blocks.get(block);
    if (group) group.push(hit);
    else blocks.set(block, [hit]);
  }
  if (blocks.size < 2) return null;
  return () => {
    const { top, bottom } = clippedArea(host, { top: 0, bottom: host.ownerDocument.defaultView!.innerHeight });
    // The 60k-word scroll benchmark moves up to 2.71 viewports per frame.
    const margin = 3 * Math.max(0, bottom - top);
    const visible: DomHit[] = [];
    for (const [block, group] of blocks) {
      const box = block.getBoundingClientRect();
      // A display:contents wrapper has no box of its own.
      if (box.height && (box.bottom < top - margin || box.top > bottom + margin)) continue;
      for (const hit of group) visible.push(hit);
    }
    return visible;
  };
}

function reveal(range: Range, host: HTMLElement, viewport: VisibleArea | null): void {
  const view = host.ownerDocument.defaultView;
  if (!view) return;
  const area = viewport ?? { top: 0, bottom: view.innerHeight };
  const target = range.startContainer instanceof view.Element
    ? range.startContainer
    : range.startContainer.parentElement;
  target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });

  // A paragraph can span several screens. Reveal the range inside each
  // scrollport, remeasuring after inner scrolling before moving the page.
  for (const node of scrollports(host)) {
    const top = node.getBoundingClientRect().top + node.clientTop;
    const start = Math.max(top, area.top);
    const end = Math.min(top + node.clientHeight, area.bottom);
    const delta = viewport && end > start
      ? revealDelta(range, start, end - start)
      : revealDelta(range, top, node.clientHeight);
    if (delta) node.scrollBy({ top: delta, behavior: 'instant' });
  }
  const delta = revealDelta(range, area.top, area.bottom - area.top);
  if (delta) view.scrollBy({ top: delta, behavior: 'instant' });
}

function paintApi(view: Window): PaintApi | null {
  const css = (view as unknown as { CSS?: { highlights?: PaintApi['registry'] } }).CSS;
  const ctor = (view as unknown as { Highlight?: PaintApi['ctor'] }).Highlight;
  if (!css?.highlights || typeof ctor !== 'function') return null;
  return { registry: css.highlights, ctor };
}

export interface FindOwnerOptions {
  readonly icons: ReadonlyMap<string, string>;
  readonly behavior: true | UiFindOptions;
  readonly editor: MountedEditor;
  readonly editorElement: HTMLElement;
  readonly entry: HTMLElement;
  readonly locale: UiLocale;
  readonly prefix: string;
}

/** Host opt-in find chrome. A replacement commits one stamped KWDJ transaction. */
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
  #preview: HTMLParagraphElement;
  #previewActive = false;
  #bulk: { id: symbol; plan: ReplacementPlan } | null = null;
  #open = false;
  #behavior: UiFindOptions | null;
  #stopWriting: (() => void) | null = null;
  #deferReveal = false;
  #trackedArea: VisibleArea | null = null;
  #trackedWidth = 0;
  #viewportChange: 'refresh' | 'resize' | null = null;
  #scrolled = false;
  #query = '';
  #caseSensitive = false;
  #stamp: StampDto | null = null;
  #segments: readonly FindSegment[] = [];
  #matches: readonly FindMatch[] = [];
  #currentRange: Range | null = null;
  #previousRanges: Range[] = [];
  #marks = new Map<string, readonly string[]>();
  #index = 0;
  #skipStart: number | null = null;
  #unavailable = false;
  #drift = false;
  #observer: MutationObserver;
  #replacementText = '';
  #applying = false;
  #navigation = Symbol();
  #feedback: { replaced: number | 'unchanged'; skipped: number } | 'failed' | 'node-limit' | null = null;
  #removals: (() => void)[] = [];
  #sheet: CSSStyleSheet | null = null;
  #matchName: string;
  #currentName: string;
  #updateMatches: (() => void) | null = null;
  #removeOverlay: (() => void) | null = null;
  #scheduleOverlay: (() => void) | null = null;
  #paintFrame: number | null = null;
  #revealFrame: number | null = null;
  #destroyed = false;

  constructor(options: FindOwnerOptions) {
    this.#behavior = options.behavior === true ? null : options.behavior;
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
    bindActionIcon(this.#openButton, 'find', options.icons);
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
    bindActionIcon(this.#previous, 'find-previous', options.icons);
    this.#previous.dataset.editorUiFindPrevious = '';
    this.#next = button(this.#document, 'kw-ui-find-button');
    bindActionIcon(this.#next, 'find-next', options.icons);
    this.#next.dataset.editorUiFindNext = '';
    this.#case = button(this.#document, 'kw-ui-find-button');
    bindActionIcon(this.#case, 'find-case', options.icons);
    this.#case.dataset.editorUiFindCase = '';
    this.#close = button(this.#document, 'kw-ui-find-button');
    bindActionIcon(this.#close, 'find-close', options.icons);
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
    bindActionIcon(this.#replaceOne, 'find-replace-one', options.icons);
    this.#replaceOne.dataset.editorUiFindReplaceOne = '';
    this.#replaceAll = button(this.#document, 'kw-ui-find-button');
    bindActionIcon(this.#replaceAll, 'find-replace-all', options.icons);
    this.#replaceAll.dataset.editorUiFindReplaceAll = '';
    this.#preview = this.#document.createElement('p');
    this.#preview.id = `${options.prefix}-find-preview`;
    this.#preview.className = 'kw-ui-find-result';
    this.#preview.dataset.editorUiFindPreview = '';
    this.#preview.setAttribute('role', 'status');
    this.#preview.setAttribute('aria-live', 'polite');
    this.#preview.setAttribute('aria-atomic', 'true');
    this.#replaceAll.setAttribute('aria-describedby', this.#preview.id);
    this.#replacement.setAttribute('aria-describedby', this.#preview.id);
    this.#result = this.#document.createElement('p');
    this.#result.className = 'kw-ui-find-result';
    this.#result.dataset.editorUiFindResult = '';
    this.#result.setAttribute('role', 'status');
    this.#result.setAttribute('aria-live', 'polite');
    this.#result.setAttribute('aria-atomic', 'true');
    field.append(this.#label, this.#input);
    replaceField.append(this.#replaceLabel, this.#replacement);
    this.#bar.append(
      field, this.#count, replaceField, this.#replaceOne, this.#replaceAll, this.#preview, this.#result,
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
      this.#labels();
      this.#rematch(true);
    });
    this.#listen(this.#input, 'input', () => {
      this.#query = this.#input.value;
      this.#feedback = null;
      this.#rematch(true);
    });
    // Avoid planning a chapter-wide deletion on every Find keystroke.
    const preview = () => {
      this.#previewActive = true;
      this.#renderStatus();
    };
    this.#listen(this.#replacement, 'focus', preview);
    this.#listen(this.#replaceAll, 'focus', preview);
    this.#listen(this.#replaceAll, 'pointerenter', preview);
    this.#listen(this.#replacement, 'input', () => {
      this.#replacementText = this.#replacement.value;
      this.#navigation = Symbol();
      this.#skipStart = null;
      this.#feedback = null;
      this.#bulk = null;
      preview();
    });
    this.#listen(this.#replacement, 'keydown', event => {
      const key = event as KeyboardEvent;
      if (key.key !== 'Enter' || key.shiftKey || key.altKey || key.ctrlKey || key.metaKey || key.isComposing) return;
      key.preventDefault();
      key.stopPropagation();
      if (!key.repeat) void this.#applyReplace(false);
    });
    for (const control of [this.#replaceOne, this.#replaceAll]) {
      const all = control === this.#replaceAll;
      // Keep the exact preview the user started confirming, even if the
      // next preview has identical counts. A fresh activation uses fresh hits.
      let pressed: { stamp: StampDto | null; id: symbol | null; keyboard: boolean } | null = null;
      const press = (keyboard: boolean) => {
        if (all && !this.#previewActive) preview();
        pressed = { stamp: this.#stamp, id: all ? this.#bulk?.id ?? null : null, keyboard };
      };
      this.#listen(control, 'pointerdown', () => press(false));
      this.#listen(control, 'pointercancel', () => { pressed = null; });
      this.#listen(control, 'keydown', event => {
        const key = event as KeyboardEvent;
        // Browsers synthesize a new click on every Enter keydown.
        if (key.key === 'Enter' && key.repeat) key.preventDefault();
        else if (!key.repeat && (key.key === ' ' || key.key === 'Enter')) press(true);
      });
      this.#listen(control, 'click', event => {
        const source = pressed?.keyboard === ((event as MouseEvent).detail === 0) ? pressed : null;
        pressed = null;
        void this.#applyReplace(all, source ? source.stamp : this.#stamp, source?.id);
      });
    }
    this.#observer = new MutationObserver(records => {
      if (this.#open && this.#query && records.some(record => record.type !== 'attributes')) {
        // Only repair the current view. Advancing the stamp here would let
        // a pending click target a new chapter before the UI has refreshed.
        const stamp = this.#editor.capture();
        if (!stamp) this.#fail();
        else if (sameDocument(this.#stamp, stamp)) this.#paint(this.#revealFrame !== null);
      } else if (records.some(record => record.target === this.#editorElement && record.type === 'attributes')) {
        this.#renderStatus();
      }
    });
    this.#observeEditor();
    this.#removals.push(() => this.#observer.disconnect());
    this.#listen(this.#root, 'keydown', event => this.#barKey(event as KeyboardEvent));
    this.#listen(this.#editorElement, 'keydown', event => this.#editorKey(event as KeyboardEvent));
    this.#labels();
    this.#installSheet();
  }

  #observeEditor(): void {
    this.#observer.observe(this.#editorElement, {
      attributes: true, attributeFilter: ['contenteditable', 'aria-readonly', 'aria-disabled'],
      subtree: this.#open, childList: this.#open, characterData: this.#open,
    });
  }

  listeners(): number { return this.#removals.length + (this.#removeOverlay ? 2 : 0) + (this.#stopWriting ? 2 : 0); }
  animationFrames(): number {
    return Number(this.#revealFrame !== null) + Number(this.#paintFrame !== null);
  }

  // Block dragging pauses the ordinary UI refresh, but can still scroll.
  // Update CSS ranges only, without taking a snapshot or revealing a match.
  scheduleHighlightUpdate(): void {
    if (this.#updateMatches) this.#schedulePaint(this.#updateMatches);
  }

  #schedulePaint(draw: () => void): void {
    if (this.#paintFrame !== null) return;
    this.#paintFrame = this.#document.defaultView!.requestAnimationFrame(() => {
      this.#paintFrame = null;
      draw();
    });
  }

  setLocale(locale: UiLocale): void {
    if (this.#destroyed || locale === this.#locale) return;
    this.#locale = locale;
    this.#labels();
    this.#renderStatus();
  }

  /** The UI already coalesces scroll and resize events into its refresh frame. */
  viewportChanged(reason: ViewportChange): void {
    // An in-flow header can shift even marks which are still visible.
    if (reason !== 'scroll') this.#scheduleOverlay?.();
    if (!this.#trackedArea) return;
    if (reason === 'scroll') this.#scrolled = true;
    else if (this.#viewportChange !== 'resize') this.#viewportChange = reason;
  }

  #syncViewport(): void {
    const reason = this.#viewportChange, scrolled = this.#scrolled;
    this.#viewportChange = null;
    this.#scrolled = false;
    const current = this.#currentRange;
    if (!this.#trackedArea || !current || current.collapsed || this.#drift || this.#deferReveal
      || this.#revealFrame !== null || !this.#editorElement.contains(current.commonAncestorContainer)) return;
    const remeasure = reason === 'resize' || (reason === 'refresh' && this.#behavior?.viewport);
    if (remeasure && this.#bar.contains(this.#document.activeElement)) {
      const { innerHeight: height, innerWidth: width } = this.#document.defaultView!;
      const area = visibleArea(this.#behavior, height);
      if (this.#destroyed || !this.#open || !this.#trackedArea || !sameDocument(this.#stamp, this.#editor.capture())
        || this.#currentRange !== current || this.#revealFrame !== null || !this.#bar.contains(this.#document.activeElement)) return;
      const next = area ?? { top: 0, bottom: height };
      if (reason === 'resize' || next.top !== this.#trackedArea.top || next.bottom !== this.#trackedArea.bottom) {
        // A host may collapse its header as the reader scrolls. A width
        // change can reflow a long paragraph and trigger scroll anchoring
        // far beyond both viewports without the reader scrolling at all.
        const visibility = lineVisibility(current, this.#editorElement, next);
        if (scrolled && width === this.#trackedWidth && visibility === 'outside'
          && lineVisibility(current, this.#editorElement, this.#trackedArea) === 'outside') {
          this.#trackedArea = null;
          return;
        }
        this.#trackedWidth = width;
        this.#trackedArea = next;
        if (visibility !== 'inside') reveal(current, this.#editorElement, area);
        return;
      }
    }
    // The reader can leave the result. Only navigation should bring it back.
    if (lineVisibility(current, this.#editorElement, this.#trackedArea) === 'outside') this.#trackedArea = null;
  }

  /** A new viewport can hide the current range even when the revision is unchanged. */
  sync(fromFrame = false): void {
    if (this.#destroyed || !this.#open) return;
    try {
      const stamp = this.#editor.capture();
      if (!stamp) { this.#fail(); return; }
      if (sameDocument(this.#stamp, stamp)) {
        // Synchronous command checks must not call the host inside a replacement.
        if (fromFrame && (this.#viewportChange || this.#scrolled)) this.#syncViewport();
        // Manual scroll can leave the current match behind. Keep painting
        // nearby results even after automatic reveal tracking has ended.
        if (fromFrame) this.#updateMatches?.();
        return;
      }
      if (this.#changedChapter(stamp)) {
        this.#hide(false);
        this.#resetChapter();
        return;
      }
      const segments = this.#read(stamp);
      if (!segments) { this.#fail(); return; }
      this.#unavailable = false;
      this.#segments = segments;
      if (!this.#query || this.#stamp?.session !== stamp.session || this.#stamp.generation !== stamp.generation) {
        this.#previousRanges = [];
      }
      this.#stamp = stamp;
      this.#feedback = null;
      this.#rematch(false);
    } catch { this.#fail(); }
  }

  #changedChapter(stamp: StampDto | null): boolean {
    return !!this.#behavior && !!stamp && !!this.#stamp &&
      (this.#stamp.session !== stamp.session || this.#stamp.generation !== stamp.generation);
  }

  #resetChapter(): void {
    this.#stamp = null;
    this.#segments = [];
    this.#matches = [];
    this.#marks.clear();
    this.#index = 0;
    this.#feedback = null;
    this.#drift = false;
    this.#query = this.#input.value = '';
    this.#replacementText = this.#replacement.value = '';
    this.#renderStatus();
  }

  open(): void {
    if (this.#destroyed) return;
    if (this.#behavior && this.#changedChapter(this.#editor.capture())) this.#resetChapter();
    const preserve = !!this.#behavior?.preservePositionOnOpen;
    this.#deferReveal = preserve;
    const top = preserve ? this.#editorElement.getBoundingClientRect().top : 0;
    this.#open = true;
    this.#observeEditor();
    this.#bar.hidden = false;
    this.#openButton.hidden = true;
    this.#root.dataset.open = 'true';
    this.sync();
    this.#paint(true);
    this.#input.focus({ preventScroll: preserve });
    this.#input.select();
    if (!this.#open || this.#destroyed) return;
    if (preserve) this.#restoreTop(top);
    if (this.#behavior?.closeOnInput && !this.#stopWriting) {
      const resume = (event: Event) => {
        if (event.type === 'compositionstart' || /^(insert|delete)/.test((event as InputEvent).inputType)) {
          this.#hide(false);
        }
      };
      this.#editorElement.addEventListener('beforeinput', resume, true);
      this.#editorElement.addEventListener('compositionstart', resume, true);
      this.#stopWriting = () => {
        this.#editorElement.removeEventListener('beforeinput', resume, true);
        this.#editorElement.removeEventListener('compositionstart', resume, true);
      };
    }
  }

  // An in-flow bar above the manuscript can change the height of its slot.
  #restoreTop(top: number): void {
    const view = this.#document.defaultView!;
    let delta = this.#editorElement.getBoundingClientRect().top - top;
    for (let node = this.#editorElement.parentElement; node && delta; node = node.parentElement) {
      if (node === this.#document.scrollingElement) break;
      if (!node.contains(this.#root) || node.scrollHeight <= node.clientHeight) continue;
      const overflow = view.getComputedStyle(node).overflowY;
      if (overflow !== 'auto' && overflow !== 'scroll') continue;
      node.scrollBy({ top: delta, behavior: 'instant' });
      delta = this.#editorElement.getBoundingClientRect().top - top;
    }
    if (delta) view.scrollBy({ top: delta, behavior: 'instant' });
  }

  close(): void { this.#hide(true); }

  #hide(restoreCaret: boolean): void {
    if (this.#destroyed || !this.#open) return;
    this.#navigation = Symbol();
    this.#stopWriting?.();
    this.#stopWriting = null;
    this.#open = false;
    this.#deferReveal = false;
    this.#previewActive = false;
    this.#skipStart = null;
    this.#bulk = null;
    this.#observeEditor();
    this.#bar.hidden = true;
    this.#openButton.hidden = false;
    delete this.#root.dataset.open;
    this.#clearPaint();
    this.#previousRanges = [];
    // The browser owns focus and the provisional selection during input.
    if (restoreCaret) this.#returnToText();
  }

  #returnToText(): void {
    if (this.#document.activeElement === this.#editorElement) {
      this.#revealCaret();
      return;
    }
    // Focusing an editable can install a temporary range at its start. Restore
    // the current model selection before selectionchange can import that range.
    // Capture on close so edits, history and chapter changes stay authoritative.
    const selection = this.#editor.selection;
    const captured = selection.captureBookmark();
    if (captured.status !== 'captured') {
      this.#focusOpenButton();
      return;
    }
    const { bookmark } = captured;
    try {
      if (!bookmark.selection) {
        this.#editorElement.focus({ preventScroll: true });
        this.#revealCaret();
        return;
      }
      const result = selection.restoreBookmark(bookmark, { policy: 'exact', focus: true });
      if (result.status === 'completed' && result.response.status === 'ok') {
        this.#revealCaret();
      } else if (result.status === 'queued') {
        void result.completion.then(response => {
          if (response.status === 'ok' && !this.#destroyed && !this.#open
            && sameDocument(bookmark.stamp, this.#editor.capture())) this.#revealCaret();
        });
      } else {
        this.#focusOpenButton();
      }
    } finally {
      selection.releaseBookmark(bookmark);
    }
  }

  #focusOpenButton(): void {
    // On refusal keep a keyboard target without importing a guessed caret
    // or taking focus back from an application callback.
    const active = this.#document.activeElement;
    if (!this.#destroyed && !this.#open && (active === this.#document.body || this.#root.contains(active))) {
      this.#openButton.focus({ preventScroll: true });
    }
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#stopWriting?.();
    this.#stopWriting = null;
    this.#clearPaint();
    this.#previousRanges = [];
    const view = this.#document.defaultView;
    if (view && this.#sheet) {
      view.document.adoptedStyleSheets = view.document.adoptedStyleSheets.filter(sheet => sheet !== this.#sheet);
    }
    this.#sheet = null;
    for (const remove of this.#removals.splice(0)) remove();
    this.#root.remove();
  }

  #listen(target: EventTarget, name: string, callback: EventListener): void {
    target.addEventListener(name, callback);
    this.#removals.push(() => target.removeEventListener(name, callback));
  }

  #labels(): void {
    const locale = this.#locale;
    this.#root.lang = locale;
    this.#count.setAttribute('aria-label', locale === 'ru' ? 'Совпадения' : 'Matches');
    setActionLabel(this.#openButton, findOpenLabel(locale));
    this.#label.textContent = findQueryLabel(locale);
    this.#input.placeholder = findPlaceholder(locale);
    setActionLabel(this.#previous, findPreviousLabel(locale));
    setActionLabel(this.#next, findNextLabel(locale));
    setActionLabel(this.#close, findCloseLabel(locale));
    this.#replaceLabel.textContent = findReplaceLabel(locale);
    this.#replacement.placeholder = findReplacePlaceholder(locale);
    setActionLabel(this.#replaceOne, findReplaceOneLabel(locale));
    setActionLabel(this.#replaceAll, findReplaceAllLabel(locale));
    setActionLabel(this.#case, findCaseLabel(locale, this.#caseSensitive));
    this.#case.setAttribute('aria-pressed', String(this.#caseSensitive));
    this.#root.dataset.case = this.#caseSensitive ? 'match' : 'ignore';
  }

  #read(stamp: StampDto): readonly FindSegment[] | null {
    const reply = this.#editor.read({ kind: 'state' });
    if (reply.status !== 'ok' || reply.value.kind !== 'state') return null;
    const state = reply.value.state;
    if (!sameDocument(stamp, state.stamp)) return null;
    const nodes = new Map<string, FindSourceNode>();
    const marks = new Map<string, readonly string[]>();
    const pending = [state.root];
    while (pending.length) {
      if (nodes.size > 50_000) return null;
      const id = pending.pop();
      if (!id || nodes.has(id)) return null;
      const response = this.#editor.read({ kind: 'node', stamp: state.stamp, node: id });
      if (response.status !== 'ok' || response.value.kind !== 'node') return null;
      const node = response.value.node;
      nodes.set(id, { id, primitive: node.primitive, text: node.text, children: node.children });
      marks.set(id, node.marks.map(mark => mark.type_id));
      for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]!);
    }
    if (!sameDocument(stamp, this.#editor.capture())) return null;
    this.#marks = marks;
    return collectFindSegments(state.root, nodes);
  }

  #fail(): void {
    this.#unavailable = true;
    this.#drift = false;
    this.#segments = [];
    this.#matches = [];
    this.#previousRanges = [];
    this.#marks = new Map();
    this.#index = 0;
    this.#stamp = null;
    this.#feedback = null;
    this.#renderStatus();
    this.#clearPaint();
  }

  #rematch(reset: boolean): void {
    this.#skipStart = null;
    this.#bulk = null;
    if (reset) {
      this.#navigation = Symbol();
      this.#deferReveal = false;
    }
    if (this.#unavailable) { this.#renderStatus(); return; }
    const previous = this.#index;
    this.#matches = findMatches(this.#segments, this.#query, this.#caseSensitive);
    this.#index = !this.#matches.length || reset ? 0 : Math.min(previous, this.#matches.length - 1);
    this.#paint(true);
  }

  #renderStatus(): void {
    const unavailable = this.#unavailable || this.#drift;
    const count = unavailable ? 0 : this.#matches.length;
    const text = unavailable ? (this.#locale === 'ru' ? 'Поиск недоступен' : 'Search unavailable')
      : this.#query ? formatFindStatus(this.#locale, count, this.#index) : '';
    if (this.#count.textContent !== text) this.#count.textContent = text;
    this.#root.dataset.count = String(count);
    this.#root.dataset.index = count ? String(this.#index + 1) : '0';
    this.#root.dataset.state = unavailable ? 'unavailable' : !this.#query ? 'idle' : count ? 'matches' : 'none';
    const block = this.#editBlock();
    const enabled = this.#open && count > 0 && !this.#applying;
    this.#previous.disabled = !enabled;
    this.#next.disabled = !enabled;
    for (const button of [this.#replaceOne, this.#replaceAll]) {
      const focused = this.#open && !block && button.matches(':focus');
      // A queued command may span frames. Keep its keyboard target until we
      // know the new count. #applyReplace already rejects repeat activation.
      const pending = focused && this.#applying && count > 0;
      if (pending) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      if (focused && !count) this.#replacement.focus({ preventScroll: true });
      button.disabled = !pending && (!enabled || !!block);
    }
    // Disabling a focused field blurs it before the author can repeat Enter.
    this.#replacement.disabled = !this.#open || !!block;
    this.#replacement.readOnly = this.#applying;
    if (!count || block || !this.#open) this.#bulk = null;
    if (this.#previewActive && enabled && !block) {
      this.#bulk ??= { id: Symbol(), plan: this.#plan(this.#matches, true) };
    }
    const preview = this.#bulk ? formatPreview(this.#locale, this.#bulk.plan) : '';
    if (this.#preview.textContent !== preview) this.#preview.textContent = preview;
    const feedback = block ? findReplaceBlockedLabel(this.#locale, block)
      : this.#feedback === 'node-limit' ? (this.#locale === 'ru'
        ? `Замена не выполнена. За одну операцию можно изменить не более ${MAX_REPLACE_NODES} текстовых узлов. Заменяйте по одному или уточните запрос.`
        : `Could not apply the replacement. One operation can change up to ${MAX_REPLACE_NODES} text nodes. Replace individual matches or narrow the search.`)
      : this.#feedback === 'failed' ? (this.#locale === 'ru'
        ? 'Не удалось применить замену целиком. Проверьте текст и попробуйте заменить по одному.'
        : 'Could not apply the replacement in full. Check the text and try one match at a time.')
      : this.#feedback?.replaced === 'unchanged'
        ? (this.#locale === 'ru' ? 'Без изменений' : 'No changes')
          + (this.#feedback.skipped ? '. ' + formatReplaceResult(this.#locale, 0, this.#feedback.skipped) : '')
      : this.#feedback ? formatReplaceResult(this.#locale, this.#feedback.replaced, this.#feedback.skipped) : '';
    if (this.#result.textContent !== feedback) this.#result.textContent = feedback;
    this.#root.dataset.replace = block ?? (enabled ? 'ready' : 'idle');
  }

  #step(delta: number, skipStart: number | null = null): void {
    if (this.#drift || !this.#matches.length) return;
    this.#navigation = Symbol();
    this.#skipStart = skipStart;
    this.#deferReveal = false;
    this.#index = (this.#index + delta + this.#matches.length) % this.#matches.length;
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
    return (event.key === 'z' || event.key === 'Z' || event.code === 'KeyZ') && (event.ctrlKey || event.metaKey) && event.ctrlKey !== event.metaKey
      && !event.altKey && !event.isComposing;
  }

  async #history(direction: 'undo' | 'redo'): Promise<void> {
    const stamp = this.#editor.capture();
    if (!stamp || this.#changedChapter(stamp) || this.#applying || this.#editBlock()) return;
    await settle(this.#editor.submit({ kind: 'history', stamp, direction }));
  }

  #protected(match: FindMatch): boolean {
    return findSpanProtected(match.spans.map(span => this.#marks.get(span.node) ?? []));
  }

  #plan(matches: readonly FindMatch[], check: boolean): ReplacementPlan {
    const editable = matches.filter(match => match.spans.length && !this.#protected(match));
    const skipped = matches.length - editable.length;
    if (!editable.length) return { skipped, changed: 0, unchanged: 0, nodes: 0, command: null, failure: null };
    try {
      const { edits, changed, nodes } = replacementEdits(this.#segments, editable, this.#replacementText);
      const counts = { changed, nodes, skipped, unchanged: editable.length - changed };
      if (nodes > MAX_REPLACE_NODES) return { ...counts, failure: 'node-limit', command: null };
      const command = edits.length
        ? createCommand('org.klenwriter.kwdj/command/replace-ranges', { kind: 'replace_ranges', edits }) : null;
      if (command && check) {
        const stamp = this.#editor.capture();
        if (!stamp || !sameDocument(this.#stamp, stamp)) return { failure: 'failed' };
        const reply = this.#editor.query({ kind: 'query_command', stamp, command });
        if (reply.status !== 'ok' || reply.value.kind !== 'availability' || !reply.value.available
          || !sameDocument(stamp, this.#editor.capture())) return { failure: 'failed' };
        if (reply.value.effect === 'unchanged') {
          return { changed: 0, nodes: 0, skipped, unchanged: editable.length, command: null, failure: null };
        }
      }
      return { ...counts, command, failure: null };
    } catch { return { failure: 'failed' }; }
  }

  async #applyReplace(all: boolean, previous = this.#stamp, confirmed?: symbol | null): Promise<void> {
    if (this.#destroyed || this.#applying || !this.#open || !this.#query) return;
    // A publication can precede the next UI frame. Rebuild hits before choosing
    // ranges, but never carry a click across a chapter/session replacement.
    this.sync();
    if (this.#observer.takeRecords().length) this.#paint(this.#revealFrame !== null);
    if (all && confirmed !== undefined && (!confirmed || confirmed !== this.#bulk?.id)) return;
    if (this.#drift || !this.#matches.length || !previous || previous.session !== this.#stamp?.session ||
        previous.generation !== this.#stamp.generation) return;
    if (this.#editBlock()) { this.#renderStatus(); return; }
    const stamp = this.#editor.capture();
    if (!stamp || !sameDocument(this.#stamp, stamp)) {
      this.#feedback = 'failed';
      this.#renderStatus();
      return;
    }
    this.#deferReveal = false;
    const current = this.#matches[this.#index]!;
    const text = this.#replacementText;
    const plan = all ? this.#bulk?.plan ?? this.#plan(this.#matches, true) : this.#plan([current], false);
    if (plan.failure) {
      this.#feedback = plan.failure;
      this.#renderStatus();
      return;
    }
    const { skipped, changed, command } = plan;
    if (skipped === (all ? this.#matches.length : 1)) {
      this.#feedback = { replaced: 0, skipped };
      // Move one hit per explicit request. Returning to the starting hit
      // means every hit was protected. Manual navigation starts a new pass.
      if (!all) this.#replacement.focus({ preventScroll: true });
      if (!all && this.#skipStart !== this.#index) this.#step(1, this.#skipStart ?? this.#index);
      else this.#renderStatus();
      return;
    }
    this.#skipStart = null;
    // Text order is stable across leaf normalization, even when deleting the
    // only text in a paragraph removes its entire searchable segment.
    const resume = all ? 0 : this.#segments.slice(0, current.segment)
      .reduce((total, segment) => total + segment.text.length, current.from + text.length);
    // A submitted command can complete after the reader has moved on.
    // Refresh its edits but never apply its resume position to a new search.
    const navigation = this.#navigation;
    const canResume = () => this.#open && navigation === this.#navigation
      && stamp.session === this.#stamp?.session && stamp.generation === this.#stamp.generation;
    this.#applying = true;
    this.#renderStatus();
    try {
      let replaced: number | 'unchanged' = 'unchanged';
      if (command) {
        const reply = await settle(this.#editor.submit({ kind: 'command', stamp, command, history_hint: { kind: 'isolated' } }));
        if (this.#destroyed) return;
        this.sync();
        if (!canResume()) return;
        if (reply?.status !== 'ok' || reply.value.kind !== 'mutation' ||
            !sameDocument(reply.value.state.stamp, this.#stamp)) {
          this.#feedback = 'failed';
          return;
        }
        if (reply.value.effect !== 'unchanged') replaced = changed;
      }
      this.#feedback = { replaced, skipped };
      let offset = 0;
      let segment = 0;
      const next = this.#matches.findIndex(match => {
        while (segment < match.segment) offset += this.#segments[segment++]!.text.length;
        return offset + match.from >= resume;
      });
      this.#index = Math.max(0, next);
      this.#paint(true);
    } catch {
      if (canResume()) this.#feedback = 'failed';
    } finally {
      this.#applying = false;
      if (!this.#destroyed) this.#renderStatus();
    }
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
    const navigate = event.key === 'Enter' && (event.target === this.#input
      || (event.target === this.#replacement && event.shiftKey));
    if (event.key === 'F3' || navigate) {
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

  #domHits(): DomHit[] {
    if (!this.#open || !this.#query || !this.#matches.length) return [];
    const dom = domSegments(this.#editorElement);
    const same = dom.length === this.#segments.length && dom.every((segment, index) => segment.text === this.#segments[index]?.text);
    const source = same ? this.#matches : (() => {
      const domMatches = findMatches(dom.map(segment => ({ text: segment.text, pieces: [] })), this.#query, this.#caseSensitive);
      return domMatches.length === this.#matches.length ? domMatches : [];
    })();
    if (!same && !source.length) return [];
    // Resolve every endpoint in document order, including offscreen hits.
    // A partial mapping still blocks the entire query and any replacement.
    const hits: DomHit[] = [];
    for (const match of source) {
      const segment = dom[match.segment];
      if (!segment) return [];
      const start = pointAt(segment, match.from, false);
      const end = pointAt(segment, match.to, true);
      if (!start || !end) return [];
      hits.push({ start, end });
    }
    return hits;
  }

  #mappingFailed(): void {
    this.#clearPaint();
    this.#previousRanges = [];
    this.#drift = true;
    this.#renderStatus();
  }

  #paint(revealMatch: boolean): void {
    this.#clearPaint();
    if (revealMatch) this.#trackedArea = null;
    // Consume pending records for the view we are about to measure. Keep
    // the matches and index for recovery, but never offer a blind replacement.
    this.#observer.takeRecords();
    const hits = this.#domHits();
    this.#drift = this.#open && hits.length !== this.#matches.length;
    this.#renderStatus();
    const [active] = hits.splice(this.#index, 1);
    if (!active) {
      if (this.#query) this.#previousRanges = [];
      return;
    }
    // Live ranges increase the cost of every subsequent DOM mutation.
    // Keep the current match separate and recycle only painted ranges.
    const pool = this.#previousRanges;
    const current = rangeFor(active, pool.pop());
    if (!current) return this.#mappingFailed();
    this.#currentRange = current;
    const nearby = matchWindow(this.#editorElement, hits);
    const painted = new Map<DomHit, Range>();
    const others = (target?: HighlightSet) => {
      const visible = nearby ? nearby() : hits;
      if (painted.size && nearby) {
        const wanted = new Set(visible);
        for (const [hit, range] of painted) {
          if (wanted.has(hit)) continue;
          target?.delete(range);
          painted.delete(hit);
          pool.push(range);
        }
      }
      for (const hit of visible) {
        if (painted.has(hit)) continue;
        const range = rangeFor(hit, pool.pop());
        if (!range) { this.#mappingFailed(); return null; }
        painted.set(hit, range);
        target?.add(range);
      }
      pool.length = 0;
      this.#previousRanges = [current, ...painted.values()];
      return painted.values();
    };
    const api = paintApi(this.#document.defaultView!);
    if (api && this.#sheet) {
      if (hits.length) {
        const highlights = new api.ctor();
        if (!others(highlights)) return;
        if (nearby) this.#updateMatches = () => { others(highlights); };
        api.registry.set(this.#matchName, highlights);
      } else this.#previousRanges = [current];
      api.registry.set(this.#currentName, new api.ctor(current));
    }
    const overlay = api && this.#sheet ? null : others;
    if (!revealMatch || this.#deferReveal) {
      if (overlay) this.#overlay(overlay, current);
      return;
    }
    // Firefox scrolls the focused input back into view after the input event.
    // Wait for that default action and measure any fallback marks after scrolling.
    this.#revealFrame = this.#document.defaultView!.requestAnimationFrame(() => {
      this.#revealFrame = null;
      if (current.collapsed || !this.#editorElement.contains(current.commonAncestorContainer)) return;
      const area = visibleArea(this.#behavior, this.#document.defaultView!.innerHeight);
      // The host may have changed the query during measurement. A new
      // reveal can even recycle this Range before the callback returns.
      if (this.#destroyed || !this.#open || this.#currentRange !== current || this.#revealFrame !== null
        || !sameDocument(this.#stamp, this.#editor.capture())) return;
      reveal(current, this.#editorElement, area);
      this.#updateMatches?.();
      this.#trackedWidth = this.#document.defaultView!.innerWidth;
      this.#trackedArea = area ?? { top: 0, bottom: this.#document.defaultView!.innerHeight };
      if (overlay) this.#overlay(overlay, current);
    });
  }

  #overlay(others: () => Iterable<Range> | null, current: Range): void {
    const view = this.#document.defaultView!;
    const layer = this.#document.createElement('div');
    layer.className = 'kw-ui-find-layer';
    layer.dataset.editorUiFindLayer = '';
    const draw = () => {
      // Fixed marks are outside the editor. Clip them to its scrollports
      // so offscreen matches cannot cover adjacent controls.
      let left = 0, top = 0, right = view.innerWidth, bottom = view.innerHeight;
      for (let node: HTMLElement | null = this.#editorElement; node; node = node.parentElement) {
        if (node === this.#document.scrollingElement) break;
        const style = view.getComputedStyle(node);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const box = node.getBoundingClientRect();
        if (style.overflowX !== 'visible') {
          left = Math.max(left, box.left + node.clientLeft);
          right = Math.min(right, box.left + node.clientLeft + node.clientWidth);
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top, box.top + node.clientTop);
          bottom = Math.min(bottom, box.top + node.clientTop + node.clientHeight);
        }
      }
      const marks = this.#document.createDocumentFragment();
      const paint = (range: Range, kind: 'match' | 'current') => {
        for (const rect of range.getClientRects()) {
          const x = Math.max(left, rect.left), y = Math.max(top, rect.top);
          const width = Math.min(right, rect.right) - x, height = Math.min(bottom, rect.bottom) - y;
          if (width <= 0 || height <= 0) continue;
          const mark = this.#document.createElement('div');
          mark.className = 'kw-ui-find-mark';
          mark.dataset.editorUiFindMark = kind;
          mark.style.left = `${x}px`;
          mark.style.top = `${y}px`;
          mark.style.width = `${width}px`;
          mark.style.height = `${height}px`;
          marks.append(mark);
        }
      };
      const ranges = others();
      if (!ranges) return;
      for (const range of ranges) paint(range, 'match');
      paint(current, 'current');
      layer.replaceChildren(marks);
    };
    // Retain the live ranges. Scrolling should neither search again nor
    // pull the reader back to the active match.
    const schedule = () => this.#schedulePaint(draw);
    draw();
    if (this.#drift) return;
    this.#document.body.append(layer);
    view.addEventListener('scroll', schedule, true);
    view.addEventListener('resize', schedule);
    this.#scheduleOverlay = schedule;
    this.#removeOverlay = () => {
      view.removeEventListener('scroll', schedule, true);
      view.removeEventListener('resize', schedule);
      layer.remove();
    };
  }

  #clearPaint(): void {
    this.#currentRange = null;
    this.#updateMatches = null;
    if (this.#paintFrame !== null) {
      this.#document.defaultView?.cancelAnimationFrame(this.#paintFrame);
      this.#paintFrame = null;
    }
    this.#viewportChange = null;
    this.#scrolled = false;
    if (!this.#open || this.#destroyed || this.#unavailable) this.#trackedArea = null;
    if (this.#revealFrame !== null) {
      this.#document.defaultView?.cancelAnimationFrame(this.#revealFrame);
      this.#revealFrame = null;
    }
    const api = this.#document.defaultView ? paintApi(this.#document.defaultView) : null;
    api?.registry.delete(this.#matchName);
    api?.registry.delete(this.#currentName);
    this.#removeOverlay?.();
    this.#removeOverlay = null;
    this.#scheduleOverlay = null;
  }

  #revealCaret(): void {
    if (this.#destroyed || this.#open || this.#document.activeElement !== this.#editorElement) return;
    const selection = this.#document.getSelection();
    if (!selection || selection.rangeCount < 1) return;
    const range = selection.getRangeAt(0);
    if (!this.#editorElement.contains(range.commonAncestorContainer)) return;
    const area = visibleArea(this.#behavior, this.#document.defaultView!.innerHeight);
    // The viewport callback belongs to the host and may switch chapters or focus.
    if (!this.#destroyed && !this.#open && this.#document.activeElement === this.#editorElement
      && selection.rangeCount && selection.getRangeAt(0) === range
      && this.#editorElement.contains(range.commonAncestorContainer)) reveal(range, this.#editorElement, area);
  }
}

function sameDocument(a: StampDto | null, b: StampDto | null): boolean {
  return !!a && !!b && a.session === b.session && a.generation === b.generation && a.revision === b.revision;
}

type ReplacementPlan = { failure: 'failed' } | {
  failure: 'node-limit' | null;
  command: CommandDto | null;
  changed: number;
  unchanged: number;
  skipped: number;
  nodes: number;
};

function formatPreview(locale: UiLocale, plan: ReplacementPlan): string {
  const ru = locale === 'ru';
  if (plan.failure === 'failed') return ru
    ? 'Массовая замена недоступна. Проверьте текст или уточните запрос.'
    : 'Replace all unavailable. Check the text or narrow the search.';
  const { changed, skipped, unchanged, nodes } = plan;
  const action = plan.failure ? 'Требуют замены' : 'Будет заменено';
  const parts = ru
    ? [changed ? `${action} ${changed}` : 'Без изменений', `Защищено ${skipped}`, `Уже совпадает ${unchanged}`]
    : [changed ? `${changed} to change` : 'No changes', `${skipped} protected`, `${unchanged} unchanged`];
  if (nodes) parts.push(ru ? `Текстовых узлов ${nodes}` : `${nodes} text node${nodes === 1 ? '' : 's'}`);
  const summary = parts.join(' · ');
  if (!plan.failure) return summary;
  return ru
    ? `${summary}. Лимит ${MAX_REPLACE_NODES}. Массовая замена недоступна.`
    : `${summary}. Limit ${MAX_REPLACE_NODES}. Replace all unavailable.`;
}

interface LeafEdit { node: string; from: number; to: number; text: string; hard_breaks_before?: number }
interface TextRun { text: string; boundaries?: Intl.Segments }

function isBoundary(run: TextRun, offset: number, segmenter: Intl.Segmenter): boolean {
  if (offset === 0 || offset === run.text.length) return true;
  run.boundaries ??= segmenter.segment(run.text);
  return run.boundaries.containing(offset)?.index === offset;
}

/** Coalesce the original non-overlapping hits per text leaf, retaining marks
 * and all intervening text. Only the first span receives the replacement. */
function replacementEdits(segments: readonly FindSegment[], matches: readonly FindMatch[], text: string): { edits: LeafEdit[]; changed: number; nodes: number } {
  let changed = 0;
  const edits: LeafEdit[] = [];
  // Marks can split a grapheme. A real line break always ends the grapheme
  // run, even though it has zero width in the searchable string.
  const leaves = new Map<string, { piece: FindPiece; run: TextRun; offset: number }>();
  for (const segment of segments) {
    let run: TextRun = { text: '' };
    for (const piece of segment.pieces) {
      if (piece.hardBreaksBefore) run = { text: '' };
      leaves.set(piece.node, { piece, run, offset: run.text.length - piece.from });
      run.text += piece.text;
    }
  }
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let units = 0;
  let nodes = 0;
  let previous: string | null = null;
  for (const match of matches) {
    const first = match.spans[0]!, last = match.spans.at(-1)!;
    const left = leaves.get(first.node)!, right = leaves.get(last.node)!;
    if (!isBoundary(left.run, left.offset + first.from, segmenter) ||
        !isBoundary(right.run, right.offset + last.to, segmenter)) {
      throw new RangeError('Match splits a grapheme');
    }
    // Removing only a break preserves the marks on both sides.
    const identical = segments[match.segment]!.text.slice(match.from, match.to) === text;
    if (identical && left.run === right.run) continue;
    changed++;
    for (const [index, span] of match.spans.entries()) {
      // Hits are in document order. Keep exact counts beyond the limit
      // without constructing an unbounded command or splitting the batch.
      if (span.node !== previous) nodes++;
      previous = span.node;
      if (nodes > MAX_REPLACE_NODES) continue;
      const { piece } = leaves.get(span.node)!;
      const source = piece.text;
      let edit = edits.at(-1);
      if (!edit || edit.node !== span.node) {
        edit = { node: span.node, from: span.from, to: span.from, text: '' };
        if (index > 0 && piece.hardBreaksBefore) edit.hard_breaks_before = piece.hardBreaksBefore;
        edits.push(edit);
      }
      const inserted = identical ? source.slice(span.from, span.to) : index === 0 ? text : '';
      units += span.from - edit.to + inserted.length;
      if (units > 16 * 1024 * 1024) throw new RangeError('Replacement exceeds SDK request budget');
      edit.text += source.slice(edit.to, span.from) + inserted;
      edit.to = span.to;
    }
  }
  return { edits, changed, nodes };
}

async function settle(submission: MountedSubmission) {
  if (submission.status === 'queued') return submission.completion;
  if (submission.status === 'completed') return submission.response;
  return null;
}
