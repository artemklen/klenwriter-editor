// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { bindActionIcon, setActionLabel } from './action-icons.js';
import type { MountedEditor, MountedSubmission } from '@klenwriter/editor-dom';
import type { SelectionDto, StampDto } from '@klenwriter/editor-sdk';
import type { UiLocale } from './types.js';
import {
  MAX_OUTLINE_NODES, collectOutline, currentOutlineId, headingLevel, outlineChord, outlineCloseLabel, outlineEmptyDocumentLabel,
  outlineEmptyHeadingLabel, outlineFocusId, outlineIndent, outlineLevelLabel, outlineName, outlineOpenLabel,
  outlineStateLabel,
} from './outline.js';
import type { OutlineEntry, OutlineSourceNode } from './outline.js';

export interface OutlineOwnerOptions {
  readonly icons: ReadonlyMap<string, string>;
  readonly editor: MountedEditor;
  readonly editorElement: HTMLElement;
  readonly entry: HTMLElement;
  readonly locale: UiLocale;
  readonly prefix: string;
}

function levelOf(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { kind?: unknown; value?: unknown };
  if (record.kind !== 'number' || typeof record.value !== 'string' || !/^[1-6]$/.test(record.value)) return null;
  return Number(record.value);
}

function firstText(id: string, nodes: ReadonlyMap<string, OutlineSourceNode>, depth = 0): string | null {
  if (depth > 128) return null;
  const node = nodes.get(id);
  if (!node) return null;
  if (node.primitive === 'text') return node.id;
  for (const child of node.children) {
    const childNode = nodes.get(child);
    if (childNode && headingLevel(childNode.typeId, childNode.level) !== null) continue;
    const found = firstText(child, nodes, depth + 1);
    if (found) return found;
  }
  return null;
}

function caretFor(id: string, nodes: ReadonlyMap<string, OutlineSourceNode>): SelectionDto | null {
  const heading = nodes.get(id);
  if (!heading) return null;
  const first = nodes.get(heading.children[0] ?? '');
  const text = first?.primitive === 'hard_break' ? null : firstText(id, nodes);
  if (text) {
    const point = { kind: 'text' as const, node: text, offset: 0, affinity: 'after' as const };
    return { anchor: point, focus: point };
  }
  const point = { kind: 'child' as const, parent: id, index: 0, affinity: 'after' as const };
  return { anchor: point, focus: point };
}

function documentKey(stamp: StampDto): string {
  return JSON.stringify([stamp.session, stamp.generation, stamp.revision]);
}

/**
 * Opt-in chapter outline. Reading headings and moving the caret do not write
 * the document or its Undo history. Hosts that omit the option never construct
 * this owner.
 */
export class OutlineOwner {
  #editor: MountedEditor;
  #editorElement: HTMLElement;
  #document: Document;
  #locale: UiLocale;
  #root: HTMLDivElement;
  #button: HTMLButtonElement;
  #panel: HTMLElement;
  #empty: HTMLParagraphElement;
  #list: HTMLUListElement;
  #live: HTMLSpanElement;
  #open = false;
  #destroyed = false;
  #identity = '';
  #entries: readonly OutlineEntry[] = [];
  #order = new Map<string, number>();
  #nodes = new Map<string, OutlineSourceNode>();
  #modelIds: readonly string[] = [];
  #current: string | null = null;
  #signature = '';
  #jumpGeneration = 0;
  #frame = 0;
  #removals: (() => void)[] = [];

  constructor(options: OutlineOwnerOptions) {
    this.#editor = options.editor;
    this.#editorElement = options.editorElement;
    this.#document = options.editorElement.ownerDocument;
    this.#locale = options.locale;
    this.#root = this.#document.createElement('div');
    this.#root.className = 'kw-ui-outline';
    this.#root.dataset.editorUiOutline = '';
    this.#root.dataset.state = 'closed';
    this.#button = this.#document.createElement('button');
    this.#button.type = 'button';
    this.#button.tabIndex = 0;
    this.#button.className = 'kw-ui-outline-button';
    bindActionIcon(this.#button, 'outline', options.icons);
    this.#button.dataset.editorUiOutlineToggle = '';
    this.#button.setAttribute('aria-expanded', 'false');
    this.#button.setAttribute('aria-keyshortcuts', 'Control+Shift+O Meta+Shift+O');
    this.#panel = this.#document.createElement('nav');
    this.#panel.className = 'kw-ui-outline-panel';
    this.#panel.id = `${options.prefix}-outline`;
    this.#panel.dataset.editorUiOutlinePanel = '';
    this.#panel.hidden = true;
    this.#button.setAttribute('aria-controls', this.#panel.id);
    this.#empty = this.#document.createElement('p');
    this.#empty.className = 'kw-ui-outline-empty';
    this.#empty.dataset.editorUiOutlineEmpty = '';
    this.#empty.hidden = true;
    this.#list = this.#document.createElement('ul');
    this.#list.className = 'kw-ui-outline-list';
    this.#list.dataset.editorUiOutlineList = '';
    this.#live = this.#document.createElement('span');
    this.#live.className = 'kw-ui-outline-live';
    this.#live.dataset.editorUiOutlineState = '';
    this.#live.setAttribute('role', 'status');
    this.#live.setAttribute('aria-live', 'polite');
    this.#live.setAttribute('aria-atomic', 'true');
    this.#panel.append(this.#empty, this.#list);
    this.#root.append(this.#button, this.#panel, this.#live);
    options.entry.append(this.#root);
    this.#labels();
    this.#listen(this.#button, 'click', () => {
      if (this.#open) this.close(false);
      else this.open(false);
    });
    this.#listen(this.#root, 'keydown', event => this.#panelKey(event as KeyboardEvent));
    this.#listen(this.#editorElement, 'keydown', event => this.#editorKey(event as KeyboardEvent));
  }

  listeners(): number { return this.#removals.length; }

  animationFrames(): number { return this.#frame ? 1 : 0; }

  setLocale(locale: UiLocale): void {
    if (this.#destroyed || locale === this.#locale) return;
    this.#locale = locale;
    this.#labels();
    this.#signature = '';
    if (this.#open) this.#paint(this.#current);
  }

  sync(): void {
    // Rebuild on open. A closed outline should cost no reads while typing.
    if (this.#destroyed || !this.#open) return;
    try {
      const reply = this.#editor.read({ kind: 'state' });
      if (reply.status !== 'ok' || reply.value.kind !== 'state') { this.#fail(); return; }
      const state = reply.value.state;
      const identity = documentKey(state.stamp);
      if (identity !== this.#identity) {
        this.#cancelFrame();
        this.#jumpGeneration++;
        const read = this.#read(state);
        if (!read) { this.#fail(); return; }
        this.#entries = read.entries;
        this.#order = read.order;
        this.#nodes = read.nodes;
        this.#modelIds = read.modelIds;
        this.#identity = identity;
      }
      const current = currentOutlineId(this.#entries, this.#order, outlineFocusId(state.selection));
      this.#current = current;
      this.#paint(current);
    } catch { this.#fail(); }
  }

  open(focusList: boolean): void {
    if (this.#destroyed) return;
    this.#open = true;
    this.#panel.hidden = false;
    this.#button.setAttribute('aria-expanded', 'true');
    this.#root.dataset.state = 'open';
    this.#labels();
    this.#live.textContent = outlineStateLabel(this.#locale, true);
    this.sync();
    if (focusList) this.#focusEntry();
  }

  close(focusEditor: boolean): void {
    if (this.#destroyed || !this.#open) return;
    this.#open = false;
    this.#cancelFrame();
    this.#jumpGeneration++;
    this.#panel.hidden = true;
    this.#button.setAttribute('aria-expanded', 'false');
    this.#root.dataset.state = 'closed';
    this.#labels();
    this.#live.textContent = outlineStateLabel(this.#locale, false);
    if (focusEditor) this.#editorElement.focus({ preventScroll: true });
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#cancelFrame();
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
    const name = this.#open ? outlineCloseLabel(locale) : outlineOpenLabel(locale);
    setActionLabel(this.#button, name);
    this.#panel.setAttribute('aria-label', outlineName(locale));
    this.#empty.textContent = outlineEmptyDocumentLabel(locale);
  }

  #read(state: { readonly stamp: StampDto; readonly root: string }): {
    entries: readonly OutlineEntry[];
    order: Map<string, number>;
    nodes: Map<string, OutlineSourceNode>;
    modelIds: readonly string[];
  } | null {
    const nodes = new Map<string, OutlineSourceNode>();
    const pending = [state.root];
    while (pending.length) {
      if (nodes.size >= MAX_OUTLINE_NODES) return null;
      const id = pending.pop();
      if (!id || nodes.has(id)) return null;
      const response = this.#editor.read({ kind: 'node', stamp: state.stamp, node: id });
      if (response.status !== 'ok' || response.value.kind !== 'node') return null;
      const node = response.value.node;
      const level = levelOf(node.attributes.level);
      nodes.set(node.id, Object.freeze({
        id: node.id,
        typeId: node.type_id,
        primitive: node.primitive,
        text: node.text,
        children: Object.freeze([...node.children]),
        level,
      }));
      for (let index = node.children.length - 1; index >= 0; index -= 1) pending.push(node.children[index]!);
    }
    const stamp = this.#editor.capture();
    if (!stamp || documentKey(stamp) !== documentKey(state.stamp)) return null;
    const model = collectOutline(state.root, nodes);
    if (!model) return null;
    const modelIds = [...model.order.entries()]
      .filter(([id]) => id !== state.root)
      .sort((left, right) => left[1] - right[1])
      .map(([id]) => id);
    return { entries: model.entries, order: new Map(model.order), nodes, modelIds };
  }

  #fail(): void {
    this.#entries = [];
    this.#order = new Map();
    this.#nodes = new Map();
    this.#modelIds = [];
    this.#current = null;
    this.#identity = '';
    this.#signature = '\0';
    if (this.#open) this.#paint(null);
  }

  #paint(current: string | null): void {
    const signature = this.#entries.map(entry => `${entry.id}\t${entry.level}\t${entry.empty ? '' : entry.text}`).join('\n');
    if (signature !== this.#signature) {
      this.#signature = signature;
      this.#renderList();
    }
    this.#mark(current);
    const none = this.#entries.length === 0;
    this.#empty.hidden = !none;
    this.#list.hidden = none;
    this.#root.dataset.count = String(this.#entries.length);
    this.#root.dataset.state = none ? 'empty' : 'open';
  }

  #renderList(): void {
    const locale = this.#locale;
    const items = this.#document.createDocumentFragment();
    for (const entry of this.#entries) {
      const item = this.#document.createElement('li');
      const button = this.#document.createElement('button');
      button.type = 'button';
      button.tabIndex = 0;
      button.className = 'kw-ui-outline-item';
      button.dataset.editorUiOutlineItem = '';
      button.dataset.node = entry.id;
      button.dataset.level = String(entry.level);
      if (entry.empty) button.dataset.empty = 'true';
      button.style.paddingInlineStart = outlineIndent(entry.level);
      const level = this.#document.createElement('span');
      level.className = 'kw-ui-outline-level';
      level.textContent = outlineLevelLabel(locale, entry.level);
      const text = this.#document.createElement('span');
      text.className = 'kw-ui-outline-text';
      text.textContent = entry.empty ? outlineEmptyHeadingLabel(locale) : entry.text;
      button.append(level, text);
      button.addEventListener('click', () => { void this.#jump(entry.id); });
      item.append(button);
      items.append(item);
    }
    this.#list.replaceChildren(items);
  }

  #mark(current: string | null): void {
    for (const button of this.#list.querySelectorAll('button')) {
      if (current && button.dataset.node === current) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    }
    this.#root.dataset.current = current ?? '';
  }

  #focusEntry(): void {
    const buttons = [...this.#list.querySelectorAll('button')];
    const current = buttons.find(button => button.getAttribute('aria-current') === 'location');
    (current ?? buttons[0] ?? this.#button).focus();
  }

  #panelKey(event: KeyboardEvent): void {
    if (this.#destroyed) return;
    if (outlineChord(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (this.#open) this.close(true);
      else this.open(true);
      return;
    }
    if (!this.#open || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Escape' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
      return;
    }
    const buttons = [...this.#list.querySelectorAll('button')];
    if (!buttons.length) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    event.stopPropagation();
    const index = buttons.findIndex(button => button === this.#document.activeElement);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? buttons.length - 1
      : event.key === 'ArrowDown' ? Math.min(buttons.length - 1, (index < 0 ? -1 : index) + 1)
      : Math.max(0, (index < 0 ? 0 : index) - 1);
    buttons[next]?.focus();
  }

  #editorKey(event: KeyboardEvent): void {
    if (this.#destroyed || event.defaultPrevented || !outlineChord(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.#open) this.close(false);
    else this.open(true);
  }

  async #jump(id: string): Promise<void> {
    if (this.#destroyed || !this.#open) return;
    this.sync();
    const generation = ++this.#jumpGeneration;
    const selection = caretFor(id, this.#nodes);
    if (!selection) return;
    // Scroll first, then focus, then move the caret. Focusing a contenteditable
    // before the heading is selected would park the caret at the start, and the
    // selection owner would keep that browser caret.
    this.#reveal(id);
    this.#editorElement.focus({ preventScroll: true });
    const moved = await this.#select(selection);
    if (this.#destroyed || generation !== this.#jumpGeneration || moved !== 'ok') return;
    this.#reveal(id);
    this.sync();
    const view = this.#document.defaultView;
    if (!view) return;
    this.#cancelFrame();
    this.#frame = view.requestAnimationFrame(() => {
      this.#frame = 0;
      if (this.#destroyed || generation !== this.#jumpGeneration) return;
      this.#reveal(id);
    });
  }

  async #select(selection: SelectionDto): Promise<'ok' | 'skipped'> {
    const stamp = this.#editor.capture();
    if (!stamp || documentKey(stamp) !== this.#identity) return 'skipped';
    const submitted = await settle(this.#editor.submit({ kind: 'set_selection', stamp, selection }));
    if (!submitted || submitted.status === 'fatal') return 'skipped';
    return submitted.status === 'ok' ? 'ok' : 'skipped';
  }

  #elementFor(id: string): HTMLElement | null {
    const dom = [...this.#editorElement.querySelectorAll('[data-editor-node]')]
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    const index = this.#modelIds.indexOf(id);
    if (index < 0 || dom.length !== this.#modelIds.length) return null;
    return dom[index] ?? null;
  }

  #reveal(id: string): void {
    const element = this.#elementFor(id);
    if (!element) { this.#revealSelection(); return; }
    // A growing editor can have overflow:auto but no scroll range. Reveal
    // the heading start through every clipping ancestor and the viewport.
    element.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
  }

  #revealSelection(): void {
    const selection = this.#document.getSelection();
    if (!selection || selection.rangeCount < 1) return;
    const range = selection.getRangeAt(0);
    const target = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    if (target && this.#editorElement.contains(target)) target.scrollIntoView({ block: 'start', inline: 'nearest' });
  }

  #cancelFrame(): void {
    if (!this.#frame) return;
    this.#document.defaultView?.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }
}

async function settle(submission: MountedSubmission) {
  if (submission.status === 'queued') return submission.completion;
  if (submission.status === 'completed') return submission.response;
  return null;
}
