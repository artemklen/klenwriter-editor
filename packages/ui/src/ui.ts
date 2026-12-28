// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { CommandDto, DeepReadonly, NodeViewDto, SessionContextV2, StampDto, StateDto } from '@klenwriter/editor-sdk';
import type { CssRect, HostFocus, InteractionMode, MountedEditor, MountedHostRequest, TableNavigationExit } from '@klenwriter/editor-dom';
import type { EditorUi, UiFindOptions, UiAction, UiActionContext, UiActionIcons, UiBlockContext, UiCloseReason, UiCommandAction, UiDragProfile, UiFailure, UiHostAction, UiJson, UiLocale, UiMoveChoice, UiPanelPlacement, UiProfile, UiResult, UiText, UiUnavailable } from './types.js';
import { command, element, fields, host, id, json, list, text, UiError, unavailable } from './data.js';
import { label } from './strings.js';
import { documentCountUnavailable, documentCountsFromReply, formatDocumentCounts } from './text-stats.js';
import type { UiTextStats } from './text-stats.js';
import {
  commitWordGoal, formatWordGoalProgress, formatWordGoalRejection, isPositiveWordGoal, nextWordGoalAnnouncement,
  wordGoalChangeLabel, wordGoalClearLabel, wordGoalFieldLabel, wordGoalProgressName, wordGoalSetLabel,
} from './word-goal.js';
import type { UiWordGoal, WordGoalRejection } from './word-goal.js';
import { FindOwner } from './find-owner.js';
import { FocusOwner } from './focus-owner.js';
import { TypewriterOwner } from './typewriter-owner.js';
import { OutlineOwner } from './outline-owner.js';
import { slashProfile } from './slash-profile.js';
import { SlashOwner } from './slash-owner.js';
import { DragOwner } from './drag-owner.js';
import { actionIcons, bindActionIcon, setActionLabel } from './action-icons.js';

interface Options {
  readonly icons: ReadonlyMap<string, string>;
  readonly editor: MountedEditor; readonly editorElement: HTMLElement;
  readonly slots: Readonly<{ toolbar: HTMLElement; gutter: HTMLElement; entry: HTMLElement }>;
  readonly placement?: UiPanelPlacement;
  readonly locale: UiLocale; readonly profile: (context: DeepReadonly<SessionContextV2>) => UiProfile | UiUnavailable;
  readonly onResult?: (result: UiResult) => void;
  readonly textStats?: UiTextStats;
  /** Explicit Add with no selection may target the gap after the last root child. */
  readonly addFallback?: 'document-end';
  /** Host opt-in. Absent: no find chrome and no find shortcut. */
  readonly find?: true | UiFindOptions;
  /** Host opt-in. Absent: no focus control and no dimming. `enabled` starts it on. */
  readonly focusMode?: { readonly enabled: boolean };
  /** Host opt-in. Absent: no typewriter control and the previous scroll. `enabled` starts it on. */
  readonly typewriter?: { readonly enabled: boolean };
  /** Host opt-in. Absent: no outline control. The author opens the heading list. */
  readonly outline?: true;
}
type UiOptions = Omit<Options, 'focusMode' | 'typewriter' | 'icons'> & {
  /** Static host SVG references keyed by action ID. Labels remain visible and localized. */
  readonly icons?: UiActionIcons;
  readonly focusMode?: true | Options['focusMode'];
  readonly typewriter?: true | Options['typewriter'];
};
type ShownCounts =
  | { readonly kind: 'ready'; readonly documentKey: string; readonly words: number; readonly characters: number }
  | { readonly kind: 'unavailable'; readonly documentKey: string | null };
type CountRequest = { readonly documentKey: string; deliver: ((reply: unknown) => void) | null };
// Remount advances the generation and starts again at revision zero.
function countDocumentKey(stamp: DeepReadonly<StampDto>): string {
  return JSON.stringify([stamp.session, stamp.generation, stamp.revision]);
}
// A host promise can outlive the editor. It must not hold the UI or block toolbar actions.
function observeProjection(request: CountRequest, reply: Promise<unknown>): void {
  void Promise.resolve(reply).then(value => request.deliver?.(value), () => request.deliver?.(null));
}
type Pending = {
  request: MountedHostRequest; context: UiActionContext; scope: HTMLElement;
  emptyTab?: true;
  action: string | null; claimed: boolean; abort: AbortController | null;
  close: ((reason: UiCloseReason) => void) | null; closed: UiCloseReason | null;
};
type Availability = { available: boolean; reason: string; message?: UiText; diagnostic?: string; active: string | null; failure: UiFailure | null };
type Control = {
  button: HTMLButtonElement; reason: HTMLElement; scope: 'toolbar' | 'block' | 'add' | 'move' | 'popup';
  action: UiAction | null; choice: UiMoveChoice | null; command: CommandDto | null;
  availability: Availability; context: UiActionContext | null;
};
type Popup = { kind: 'add' | 'move'; element: HTMLElement; controls: Control[]; pending: Pending; trigger: HTMLButtonElement };
type Task = { done: ((value: unknown) => void) | null; dispose: (() => void) | null };
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const failure = (code: Extract<UiFailure, { status: 'ui_refused' }>['code'], action: string | null = null): UiFailure => Object.freeze({ status: 'ui_refused', code, action });
// A profile can move an enclosing block, for example a list item containing the caret paragraph.
// Follow the retained IDs to the first changed parent or position without inspecting command JSON.
function movedPosition(before: UiBlockContext | null, after: UiBlockContext): number {
  if (before?.node.id === after.node.id) {
    let child = after.node.id;
    for (const [level, parent] of after.ancestors.entries()) {
      const old = before.ancestors[level];
      const index = parent.children.indexOf(child);
      if (index < 0) break;
      if (old?.id !== parent.id || old.children.indexOf(child) !== index) return index + 1;
      child = parent.id;
    }
  }
  return after.index + 1;
}

const unavailableAvailability = (): Availability => ({ available: false, reason: '', active: null, failure: null });
const unsupportedCellOperation = 'kwdj.table_cell_operation_unsupported';
const unavailableReason = (code: string, locale: UiLocale): string =>
  `${label(code === unsupportedCellOperation ? 'tableCellOperationUnavailable' : 'unavailable', locale)} (${code.slice(0, 256)})`;
let nextUi = 1;

function action(value: unknown): UiAction {
  if (value && typeof value === 'object' && Object.getOwnPropertyDescriptor(value, 'kind')?.value === 'host') {
    if (!host(value as UiHostAction)) throw new UiError('ui.invalid_options');
    return value as UiHostAction;
  }
  const f = fields(value, ['kind', 'id', 'label', 'command'], ['nativeDisabled']);
  if (f.kind !== 'command' && f.kind !== 'toggle' || typeof f.command !== 'function'
    || f.nativeDisabled !== undefined && f.nativeDisabled !== true) throw new UiError('ui.invalid_options');
  return Object.freeze({ kind: f.kind, id: id(f.id), label: text(f.label), command: f.command as UiCommandAction['command'],
    ...(f.nativeDisabled === true ? { nativeDisabled: true as const } : {}) });
}
function actions(value: unknown, allowed: 'all' | 'commands' | 'hosts'): readonly UiAction[] {
  const result = list(value).map(action), ids = new Set<string>();
  for (const item of result) {
    if (ids.has(item.id) || allowed === 'commands' && item.kind === 'host' || allowed === 'hosts' && item.kind !== 'host') throw new UiError('ui.invalid_options');
    ids.add(item.id);
  }
  return Object.freeze(result);
}
function profile(value: unknown): UiProfile | UiUnavailable {
  const absent = unavailable(value); if (absent) return absent;
  const f = fields(value, ['toolbar', 'insertions', 'blockActions', 'moves'], ['slash', 'drag', 'contextualToolbar']);
  if (typeof f.moves !== 'function' || f.contextualToolbar !== undefined && typeof f.contextualToolbar !== 'function')
    throw new UiError('ui.invalid_options');
  let drag: UiDragProfile | undefined;
  if (f.drag !== undefined) {
    const d = fields(f.drag, ['move'], ['textBlockParents']); if (typeof d.move !== 'function') throw new UiError('ui.invalid_options');
    const parents = d.textBlockParents === undefined ? null : Object.freeze(list(d.textBlockParents).map(id));
    drag = Object.freeze({ move: d.move as UiDragProfile['move'], ...(parents ? {textBlockParents: parents} : {}) });
  }
  return Object.freeze({ toolbar: actions(f.toolbar, 'all'), insertions: actions(f.insertions, 'commands') as readonly UiCommandAction[],
    blockActions: actions(f.blockActions, 'hosts') as readonly UiHostAction[], moves: f.moves as UiProfile['moves'],
    ...(f.slash !== undefined ? {slash:slashProfile(f.slash)} : {}), ...(drag ? { drag } : {}),
    ...(f.contextualToolbar ? { contextualToolbar: f.contextualToolbar as NonNullable<UiProfile['contextualToolbar']> } : {}) });
}
function moves(value: unknown): readonly UiMoveChoice[] | UiUnavailable {
  const absent = unavailable(value); if (absent) return absent;
  const ids = new Set<string>();
  return Object.freeze(list(value).map(v => {
    const f = fields(v, ['id', 'direction', 'label', 'command']), key = id(f.id);
    if (ids.has(key) || !['up', 'down', 'nest', 'unnest'].includes(String(f.direction))) throw new UiError('ui.invalid_options');
    ids.add(key);
    return Object.freeze({ id: key, direction: f.direction as UiMoveChoice['direction'], label: text(f.label), command: unavailable(f.command) ?? command(f.command) });
  }));
}
function wordGoalOption(value: unknown): UiWordGoal {
  const f = fields(value, [], ['words', 'editable', 'onChange']);
  if (f.words !== undefined && f.words !== null && !isPositiveWordGoal(f.words)) throw new UiError('ui.invalid_options');
  if (f.editable !== undefined && f.editable !== true && f.editable !== false) throw new UiError('ui.invalid_options');
  if (f.onChange !== undefined && typeof f.onChange !== 'function') throw new UiError('ui.invalid_options');
  return Object.freeze({
    ...(f.words !== undefined ? { words: f.words as number | null } : {}),
    ...(f.editable !== undefined ? { editable: f.editable as boolean } : {}),
    ...(typeof f.onChange === 'function' ? { onChange: f.onChange as UiWordGoal['onChange'] } : {}),
  });
}
function textStatsOption(value: unknown): UiTextStats {
  const f = fields(value, ['project'], ['wordGoal']);
  if (typeof f.project !== 'function') throw new UiError('ui.invalid_options');
  const wordGoal = f.wordGoal !== undefined ? wordGoalOption(f.wordGoal) : undefined;
  return Object.freeze({ project: f.project as UiTextStats['project'], ...(wordGoal ? { wordGoal } : {}) });
}
function findOption(value: unknown): true | UiFindOptions {
  if (value === true) return true;
  const source = fields(value, [], ['viewport', 'preservePositionOnOpen', 'closeOnInput']);
  if (source.viewport !== undefined && typeof source.viewport !== 'function'
      || source.preservePositionOnOpen !== undefined && typeof source.preservePositionOnOpen !== 'boolean'
      || source.closeOnInput !== undefined && typeof source.closeOnInput !== 'boolean') {
    throw new UiError('ui.invalid_options');
  }
  return Object.freeze(source) as UiFindOptions;
}
function focusModeOption(value: unknown): { readonly enabled: boolean } {
  if (value === true) return Object.freeze({ enabled: false });
  const source = fields(value, ['enabled']);
  if (source.enabled !== true && source.enabled !== false) throw new UiError('ui.invalid_options');
  return Object.freeze({ enabled: source.enabled === true });
}
function outlineOption(value: unknown): true {
  if (value !== true) throw new UiError('ui.invalid_options');
  return true;
}
function typewriterOption(value: unknown): { readonly enabled: boolean } {
  if (value === true) return Object.freeze({ enabled: false });
  const source = fields(value, ['enabled']);
  if (source.enabled !== true && source.enabled !== false) throw new UiError('ui.invalid_options');
  return Object.freeze({ enabled: source.enabled === true });
}
function placementOption(value: unknown): UiPanelPlacement {
  const { toolbar = 'auto', gutter = 'auto' } = fields(value, [], ['toolbar', 'gutter']);
  if ((toolbar !== 'auto' && toolbar !== 'flow') || (gutter !== 'auto' && gutter !== 'flow')) throw new UiError('ui.invalid_options');
  return Object.freeze({ toolbar, gutter });
}
function options(value: UiOptions): Options {
  const f = fields(value, ['editor', 'editorElement', 'slots', 'locale', 'profile'], ['onResult', 'textStats', 'find', 'focusMode', 'typewriter', 'outline', 'icons', 'addFallback', 'placement']);
  if (f.addFallback !== undefined && f.addFallback !== 'document-end') throw new UiError('ui.invalid_options');
  const roots = fields(f.slots, ['toolbar', 'gutter', 'entry']);
  if (!element(f.editorElement) || !f.editorElement.isConnected || !['ru', 'en'].includes(String(f.locale)) || typeof f.profile !== 'function'
    || f.onResult !== undefined && typeof f.onResult !== 'function') throw new UiError('ui.invalid_options');
  const editorElement = f.editorElement, slots = Object.values(roots);
  for (const root of slots) if (!element(root) || !root.isConnected || root.ownerDocument !== editorElement.ownerDocument
    || root.contains(editorElement) || editorElement.contains(root)) throw new UiError('ui.invalid_options');
  for (let a = 0; a < slots.length; a++) for (let b = a + 1; b < slots.length; b++) {
    if ((slots[a] as HTMLElement).contains(slots[b] as HTMLElement) || (slots[b] as HTMLElement).contains(slots[a] as HTMLElement)) throw new UiError('ui.invalid_options');
  }
  const editor = f.editor as MountedEditor;
  if (!editor || typeof editor.capture !== 'function' || typeof editor.context !== 'function' || typeof editor.read !== 'function'
    || typeof editor.query !== 'function' || typeof editor.subscribe !== 'function' || !editor.hostRequests || !editor.geometry) throw new UiError('ui.invalid_options');
  return { editor, editorElement, slots: Object.freeze({ toolbar: roots.toolbar as HTMLElement, gutter: roots.gutter as HTMLElement, entry: roots.entry as HTMLElement }),
    locale: f.locale as UiLocale, profile: f.profile as Options['profile'], ...(f.onResult ? { onResult: f.onResult as Options['onResult'] } : {}),
    icons: actionIcons(f.icons, editorElement.ownerDocument),
    ...(f.placement !== undefined ? { placement: placementOption(f.placement) } : {}),
    ...(f.addFallback !== undefined ? { addFallback: f.addFallback } : {}),
    ...(f.textStats !== undefined ? { textStats: textStatsOption(f.textStats) } : {}),
    ...(f.find !== undefined ? { find: findOption(f.find) } : {}),
    ...(f.focusMode !== undefined ? { focusMode: focusModeOption(f.focusMode) } : {}),
    ...(f.typewriter !== undefined ? { typewriter: typewriterOption(f.typewriter) } : {}),
    ...(f.outline !== undefined ? { outline: outlineOption(f.outline) } : {}) };
}

class Ui implements EditorUi {
  readonly ready: Promise<{ readonly status: 'ready' } | UiFailure>;
  #options: Options | null; #locale: UiLocale; #document: Document; #window: Window;
  #destroyed = false; #initialized = false; #profile: UiProfile | null = null; #profileContext: DeepReadonly<SessionContextV2> | null = null;
  #context: UiActionContext | null = null;
  #hover: { id: string; stamp: DeepReadonly<StampDto> } | null = null;
  #pointer: { x: number; y: number } | null = null;
  #toolbar: HTMLElement; #gutter: HTMLElement; #entry: HTMLElement; #addPopup: HTMLElement; #movePopup: HTMLElement;
  #statusOwner: 'loading' | 'availability' | 'feedback' = 'loading';
  #statusMessage: UiText | null = null;
  #status: HTMLElement; #blockLabel: HTMLElement; #add: Control; #move: Control;
  #controls = new WeakMap<Element, Control>(); #toolbarControls = new Map<string, Control>(); #blockControls = new Map<string, Control>();
  #reasonHoverControl: Control | null = null; #reasonFocusControl: Control | null = null;
  #pending: Pending | null = null; #popup: Popup | null = null; #tasks = new Set<Task>();
  #slash: SlashOwner | null = null;
  #drag: DragOwner | null = null;
  #pointerGesture = new WeakMap<Control, { readonly pointerId: number; admitted: boolean; request: MountedHostRequest | null }>();
  #documentObserver: MutationObserver | null = null;
  #removals: (() => void)[] = []; #observer: ResizeObserver | null = null; #subscription: (() => void) | null = null;
  #raf: number | null = null; #followupFrames = 0; #rendering = false; #refreshAgain = false; #emitting = false; #callbackDepth = 0;
  #onResult: Options['onResult']; #settle: (() => void)[] = [];
  #prefix = `kw-ui-${nextUi++}`; #nextReason = 0;
  #textStats: UiTextStats | null = null; #counts: HTMLElement | null = null;
  #shown: ShownCounts | null = null; #statsComposing = false; #countRequest: CountRequest | null = null;
  #wordGoal: number | null = null; #wordGoalEditable = false; #wordGoalOnChange: UiWordGoal['onChange'] | null = null;
  #goalReached = false; #goalRoot: HTMLElement | null = null; #goalProgress: HTMLElement | null = null;
  #goalLabel: HTMLLabelElement | null = null; #goalInput: HTMLInputElement | null = null;
  #goalCommit: HTMLButtonElement | null = null; #goalClear: HTMLButtonElement | null = null;
  #goalError: HTMLElement | null = null; #goalLive: HTMLElement | null = null; #goalFill: HTMLElement | null = null;
  #goalRejection: WordGoalRejection | null = null;
  #openSnapshot: string | null = null;
  #findOwner: FindOwner | null = null;
  #focusOwner: FocusOwner | null = null;
  #typewriterOwner: TypewriterOwner | null = null;
  #outlineOwner: OutlineOwner | null = null;

  constructor(configuration: Options) {
    this.#options = configuration; this.#locale = configuration.locale;
    this.#document = configuration.editorElement.ownerDocument; this.#window = this.#document.defaultView!;
    this.#onResult = configuration.onResult;
    this.#toolbar = this.#node('div', 'kw-ui-toolbar'); this.#toolbar.setAttribute('role', 'toolbar');
    if (configuration.placement?.toolbar === 'flow') this.#toolbar.classList.add('kw-ui-toolbar-flow');
    this.#toolbar.hidden = true; this.#toolbar.tabIndex = -1;
    this.#gutter = this.#node('div', 'kw-ui-gutter'); this.#entry = this.#node('div', 'kw-ui-entry');
    this.#status = this.#node('div', 'kw-ui-status'); this.#status.setAttribute('role', 'status'); this.#status.setAttribute('aria-live', 'polite');
    this.#blockLabel = this.#node('div', 'kw-ui-context');
    this.#blockLabel.id = `${this.#prefix}-block-context`;
    this.#addPopup = this.#node('div', 'kw-ui-popup'); this.#addPopup.setAttribute('role', 'listbox'); this.#addPopup.hidden = true;
    this.#movePopup = this.#node('div', 'kw-ui-popup'); this.#movePopup.setAttribute('role', 'menu'); this.#movePopup.hidden = true;
    this.#add = this.#control('add', 'add'); this.#move = this.#control('move', 'move');
    this.#move.button.setAttribute('aria-describedby', `${this.#move.reason.id} ${this.#blockLabel.id}`);
    this.#movePopup.setAttribute('aria-describedby', `${this.#move.reason.id} ${this.#blockLabel.id}`);
    this.#add.button.dataset.editorUiControl = 'add'; this.#move.button.dataset.editorUiControl = 'move';
    this.#add.button.setAttribute('aria-haspopup', 'listbox'); this.#move.button.setAttribute('aria-haspopup', 'menu');
    this.#add.button.setAttribute('aria-expanded', 'false'); this.#move.button.setAttribute('aria-expanded', 'false');
    this.#gutter.append(this.#blockLabel, this.#move.button, this.#move.reason, this.#movePopup);
    this.#entry.append(this.#add.button, this.#add.reason, this.#addPopup, this.#status);
    this.#textStats = configuration.textStats ?? null;
    if (this.#textStats) {
      this.#counts = this.#node('div', 'kw-ui-counts');
      this.#counts.tabIndex = 0;
      this.#counts.setAttribute('role', 'group');
      this.#counts.dataset.editorUiCounts = 'document';
      this.#counts.dataset.state = 'pending';
      this.#counts.setAttribute('aria-busy', 'true');
      this.#entry.append(this.#counts);
      this.#mountWordGoal(this.#textStats.wordGoal);
    }
    configuration.slots.toolbar.append(this.#toolbar); configuration.slots.gutter.append(this.#gutter); configuration.slots.entry.append(this.#entry);
    if (configuration.find) {
      this.#findOwner = new FindOwner({
        icons: configuration.icons,
        behavior: configuration.find,
        editor: configuration.editor, editorElement: configuration.editorElement, entry: this.#entry,
        locale: this.#locale, prefix: this.#prefix,
      });
    }
    if (configuration.focusMode) {
      this.#focusOwner = new FocusOwner({
        icons: configuration.icons,
        editor: configuration.editor, editorElement: configuration.editorElement, entry: this.#entry,
        locale: this.#locale, prefix: this.#prefix, enabled: configuration.focusMode.enabled,
      });
    }
    if (configuration.typewriter) {
      this.#typewriterOwner = new TypewriterOwner({
        icons: configuration.icons,
        editorElement: configuration.editorElement, entry: this.#entry,
        locale: this.#locale, enabled: configuration.typewriter.enabled, onPlaced: () => this.#scheduleRefresh(),
      });
    }
    if (configuration.outline) {
      this.#outlineOwner = new OutlineOwner({
        icons: configuration.icons,
        editor: configuration.editor, editorElement: configuration.editorElement, entry: this.#entry,
        locale: this.#locale, prefix: this.#prefix,
      });
    }
    this.#setStatus(label('loading', this.#locale), 'loading'); this.#wire(); this.#labels();
    this.ready = configuration.editor.ready.then(() => {
      if (this.#destroyed) return failure('ui.disposed');
      this.#wireInput(); // Mounted input owner is attached before its ready promise resolves.
      this.#initialized = true;
      const subscription = configuration.editor.subscribe(event => { this.#drag?.publication(event); this.#slash?.publication(event); this.#scheduleRefresh(); });
      if (typeof subscription !== 'function') {
        const result: UiFailure = subscription.status === 'dom_refused' ? subscription : { status: 'sdk_failure', response: subscription };
        this.#show(result); return result;
      }
      const detachTableChrome = configuration.editor.selection?.observeTableNavigation?.(
        (stamp, exit) => this.#tableNavigation(stamp, exit),
      );
      this.#subscription = () => { detachTableChrome?.(); subscription(); };
      const result = this.#update();
      return result ?? Object.freeze({ status: 'ready' as const });
    }, () => { const result = failure('ui.callback_failed'); this.#show(result); return result; });
  }
  #node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
    const result = this.#document.createElement(tag); result.className = className; return result;
  }
  #control(key: string, scope: Control['scope']): Control {
    const button = this.#node('button', 'kw-ui-button'); button.type = 'button'; button.tabIndex = 0; button.dataset.editorUiAction = key;
    bindActionIcon(button, key, this.#options!.icons);
    const reason = this.#node('span', 'kw-ui-reason'); reason.id = `${this.#prefix}-reason-${++this.#nextReason}`;
    button.setAttribute('aria-describedby', reason.id); button.setAttribute('aria-disabled', 'true');
    const result: Control = { button, reason, scope, action: null, choice: null, command: null,
      availability: unavailableAvailability(), context: null };
    this.#controls.set(button, result); return result;
  }
  #listen(target: EventTarget, name: string, callback: EventListener, capture = false): void {
    target.addEventListener(name, callback, capture); this.#removals.push(() => target.removeEventListener(name, callback, capture));
  }
  #wire(): void {
    const configuration = this.#options!;
    for (const slot of Object.values(configuration.slots)) {
      this.#listen(slot, 'pointerover', e => {
        const event = e as PointerEvent, control = this.#find(event.target);
        if (control && !control.button.contains(event.relatedTarget as Node)) this.#enterReason(true, control);
      });
      this.#listen(slot, 'pointerdown', e => this.#pointerDown(e as PointerEvent));
      this.#listen(slot, 'click', e => this.#click(e as MouseEvent));
      this.#listen(slot, 'keydown', e => this.#key(e as KeyboardEvent));
    }
    this.#listen(configuration.editorElement, 'keydown', e => {
      const event = e as KeyboardEvent;
      if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey && !this.#destroyed) {
        const scope = event.shiftKey ? configuration.slots.toolbar : configuration.slots.entry;
        const pending = this.#capture(scope);
        if (configuration.addFallback && pending?.context.state.selection === null) pending.emptyTab = true;
      }
    }, true);
    this.#listen(configuration.editorElement, 'pointermove', e => {
      const event = e as PointerEvent;
      if (!this.#pending && !this.#tasks.size && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        this.#pointer = { x: event.clientX, y: event.clientY }; this.#scheduleRefresh();
      }
    });
    this.#listen(configuration.editorElement, 'keyup', () => { if (!this.#pending) { this.#hover = null; this.#pointer = null; } this.#scheduleRefresh(); });
    this.#listen(this.#document, 'selectionchange', () => this.#scheduleRefresh());
    this.#listen(this.#document, 'focusin', () => {
      const control = this.#controls.get(this.#document.activeElement!) ?? null;
      if (control !== this.#reasonFocusControl) this.#enterReason(false, control);
      this.#slash?.focusChanged();
      const current = this.#document.activeElement;
      if (this.#pending && !this.#pending.abort && current && !this.#insideUi(current)) {
        this.#releasePending('invalidated'); this.#hidePopup();
      }
    });
    this.#listen(this.#document, 'focusout', e => {
      if (this.#reasonFocusControl && this.#controls.get((e as FocusEvent).relatedTarget as Element) !== this.#reasonFocusControl) this.#leaveReason(false);
    });
    this.#listen(this.#document, 'pointermove', e => this.#reasonPointerMove(e as PointerEvent));
    this.#listen(this.#document, 'pointerout', e => { if ((e as PointerEvent).relatedTarget === null) this.#leaveReason(true); });
    this.#listen(this.#document, 'pointerdown', e => {
      const control = this.#reasonHoverControl;
      if (control && !control.button.contains(e.target as Node)) this.#leaveReason(true);
    });
    this.#listen(this.#document, 'keydown', e => this.#dismissReasons(e as KeyboardEvent));
    this.#listen(this.#window, 'resize', () => { this.#findOwner?.viewportChanged('resize'); this.#scheduleRefresh(); });
    this.#listen(this.#window, 'scroll', () => { this.#findOwner?.viewportChanged('scroll'); this.#scheduleRefresh(); }, true);
    if (this.#document.fonts) this.#listen(this.#document.fonts, 'loadingdone', () => this.#scheduleRefresh());
    // A remount starts a fresh event queue. Equal-height chapters may also
    // leave ResizeObserver silent, but the root always gets fresh children.
    if (this.#textStats || this.#findOwner || this.#outlineOwner || this.#focusOwner) {
      this.#documentObserver = new MutationObserver(() => this.#scheduleRefresh());
      this.#documentObserver.observe(configuration.editorElement, { childList: true });
    }
    const observer = (this.#window as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (observer) {
      this.#observer = new observer(entries => {
        // The Find bar can wrap or expand without a window resize.
        if (entries.some(entry => entry.target === configuration.slots.entry)) this.#findOwner?.viewportChanged('resize');
        this.#scheduleRefresh();
      });
      this.#observer.observe(configuration.editorElement);
      for (const slot of Object.values(configuration.slots)) this.#observer.observe(slot);
    }
  }
  #wireInput(): void {
    const element = this.#options!.editorElement;
    for (const name of ['compositionstart', 'beforeinput']) this.#listen(element, name, event => {
      if (name === 'compositionstart' || (event as InputEvent).isComposing) this.#statsComposing = true;
      this.#drag?.cancel(label('stale', this.#locale)); this.#scheduleRefresh();
    });
    for (const name of ['dragstart', 'drop']) this.#listen(element, name, () => {
      this.#drag?.cancel(); this.#slash?.retire(); this.#releasePending('invalidated'); this.#hidePopup();
      this.#setStatus(label('externalDrop', this.#locale)); this.#scheduleRefresh();
    }, true);
    for (const name of ['compositionend', 'input']) this.#listen(element, name, event => {
      if (name === 'compositionend') this.#statsComposing = false;
      else if ((event as InputEvent).isComposing) this.#statsComposing = true;
      // An unchanged terminal has no native publication. Discard an older UI
      // frame so both finite followups are queued after the mounted owner.
      if (this.#raf !== null) { this.#window.cancelAnimationFrame(this.#raf); this.#raf = null; }
      this.#followupFrames = 2; this.#scheduleRefresh();
    });
  }
  #insideUi(element: Element): boolean {
    return !!this.#options && Object.values(this.#options.slots).some(slot => slot.contains(element));
  }
  #ownedFocus(scope: HTMLElement): boolean { return this.#document.hasFocus() && scope.isConnected && !!this.#document.activeElement && scope.contains(this.#document.activeElement); }
  #find(target: EventTarget | null): Control | null {
    const constructor = (this.#window as unknown as { Node: typeof Node }).Node;
    let node = target instanceof constructor ? target as Node : null;
    while (node && node !== this.#document) {
      if (node.nodeType === 1) { const result = this.#controls.get(node as Element); if (result) return result; }
      node = node.parentNode;
    }
    return null;
  }
  #reasonLive(control: Control): boolean {
    const parent = control.button.parentElement;
    return !this.#destroyed && control.scope !== 'popup' && control.button.isConnected && control.reason.isConnected
      && !control.button.hidden && !!parent && !parent.hidden && [this.#toolbar, this.#gutter, this.#entry].includes(parent)
      && control.button.nextSibling === control.reason && control.reason.textContent !== '';
  }
  #resetReason(control: Control): void {
    control.reason.removeAttribute('data-open'); control.reason.removeAttribute('data-dismissed');
  }
  #forgetReason(control: Control): void {
    if (this.#reasonHoverControl === control) this.#reasonHoverControl = null;
    if (this.#reasonFocusControl === control) this.#reasonFocusControl = null;
    this.#resetReason(control);
  }
  #leaveReason(hover: boolean): void {
    const control = hover ? this.#reasonHoverControl : this.#reasonFocusControl;
    if (hover) this.#reasonHoverControl = null; else this.#reasonFocusControl = null;
    if (control && control !== this.#reasonHoverControl && control !== this.#reasonFocusControl) this.#resetReason(control);
  }
  #enterReason(hover: boolean, control: Control | null, entry = true): void {
    if ((hover ? this.#reasonHoverControl : this.#reasonFocusControl) !== control) this.#leaveReason(hover);
    if (!control || !this.#reasonLive(control)) return;
    if (hover) this.#reasonHoverControl = control; else this.#reasonFocusControl = control;
    // A stable reason's dismissal resets only on genuine button/focus entry.
    if (entry) control.reason.removeAttribute('data-dismissed');
    if (!control.reason.hasAttribute('data-dismissed')) control.reason.setAttribute('data-open', '');
  }
  #reasonPointerMove(event: PointerEvent): void {
    const control = this.#reasonHoverControl; if (!control) return;
    if (!this.#reasonLive(control)) { this.#forgetReason(control); return; }
    // Reasons remain pointer-transparent. Read only the original button/reason
    // rectangles, including their gap; never move paint or capture a pointer.
    const button = control.button.getBoundingClientRect(), reason = control.reason.getBoundingClientRect();
    const rectangles = [button, reason];
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
      || rectangles.some(rect => ![rect.x, rect.y, rect.width, rect.height, rect.x + rect.width, rect.y + rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0)
      || event.clientX < Math.min(button.x, reason.x) || event.clientX > Math.max(button.x + button.width, reason.x + reason.width)
      || event.clientY < Math.min(button.y, reason.y) || event.clientY > Math.max(button.y + button.height, reason.y + reason.height)) this.#leaveReason(true);
    // In particular, movement inside the union never clears data-dismissed.
  }
  #dismissReasons(event: KeyboardEvent): void {
    if (this.#destroyed || event.key !== 'Escape' || event.defaultPrevented || event.isComposing
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Bubble after the existing popup handlers. This is visual dismissal only:
    // no prevention, propagation, focus, SDK request, result or native action.
    for (const control of [this.#reasonFocusControl, this.#reasonHoverControl]) if (control) {
      if (!this.#reasonLive(control)) { this.#forgetReason(control); continue; }
      control.reason.removeAttribute('data-open'); control.reason.setAttribute('data-dismissed', '');
    }
  }
  #scope(control: Control): HTMLElement {
    if (control.action?.kind === 'host') return host(control.action)!.scope;
    const roots = this.#options!.slots;
    return control.scope === 'toolbar' ? roots.toolbar : control.scope === 'add' ? roots.entry : roots.gutter;
  }
  #pointerDown(event: PointerEvent): void {
    this.#drag?.cancel();
    this.#slash?.foreignGesture(event.target);
    this.#pointerGesture = new WeakMap();
    const control = this.#find(event.target); if (!control || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || this.#destroyed) return;
    const gesture = { pointerId: event.pointerId, admitted: false, request: null as MountedHostRequest | null }; this.#pointerGesture.set(control, gesture);
    if (control.scope === 'add' && this.#slash?.closeAdd()) { event.preventDefault(); return; }
    if (!this.#pending && !this.#tasks.size && !this.#rendering && !this.#callbackDepth) this.#update();
    if (!control.availability.available || this.#tasks.size) { event.preventDefault(); this.#showControl(control); return; }
    if (this.#popup && control.scope === 'popup') { gesture.request = this.#popup.pending.request; gesture.admitted = true; return; }
    const capture = control.scope === 'add' ? this.#captureAdd() : this.#capture(this.#scope(control));
    gesture.request = capture?.request ?? null; gesture.admitted = !!capture;
    if (!capture) event.preventDefault();
  }
  #click(event: MouseEvent): void {
    const control = this.#find(event.target), gesture = control ? this.#pointerGesture.get(control) : undefined;
    this.#pointerGesture = new WeakMap(); // Consume before callbacks or availability re-evaluation.
    this.#scheduleRefresh(); // Resume current placement next frame, including a refused click.
    if (!control || this.#destroyed) return;
    event.preventDefault();
    if (control.scope === 'add' && this.#options?.addFallback && (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey)) return;
    const pointerId = (event as PointerEvent).pointerId;
    const pending = this.#popup && control.scope === 'popup' ? this.#popup.pending : this.#pending;
    if (event.detail > 0 && (!gesture?.admitted || !gesture.request || pending?.request !== gesture.request || Number.isSafeInteger(pointerId) && pointerId >= 0 && pointerId !== gesture.pointerId)) return;
    this.#activate(control);
  }
  #key(event: KeyboardEvent): void {
    if (this.#destroyed) return;
    const control = this.#find(event.target);
    if (control?.scope === 'add' && this.#options?.addFallback && event.isComposing) return;
    const menuOwned = !!this.#popup && this.#popup.element.contains(this.#document.activeElement);
    const moveOwned = this.#document.activeElement === this.#move.button || menuOwned && this.#popup?.kind === 'move';
    if (event.altKey && !event.ctrlKey && !event.metaKey && moveOwned && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault(); this.#shortcut(({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'unnest', ArrowRight: 'nest' } as const)[event.key as 'ArrowUp']); return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && this.#popup) { event.preventDefault(); this.#cancelPopup(true); return; }
    if (event.key === 'Tab' && this.#popup) { this.#cancelPopup(false); return; }
    const all = menuOwned ? this.#popup!.controls : this.#toolbar.contains(this.#document.activeElement) ? [...this.#toolbarControls.values()] : [];
    const controls = all.filter(item => !item.button.disabled);
    const navigation = menuOwned ? ['ArrowUp', 'ArrowDown', 'Home', 'End'] : ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (controls.length && navigation.includes(event.key)) {
      event.preventDefault(); const at = controls.findIndex(c => c.button === this.#document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
        : (Math.max(0, at) + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + controls.length) % controls.length;
      this.#rove(all, controls[next]); controls[next]!.button.focus(); return;
    }
    if (control && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); if (!event.repeat) this.#activate(control, true); }
  }
  #rove(controls: readonly Control[], active?: Control): Control | undefined {
    const selected = active ?? controls.find(c => !c.button.disabled && c.button.tabIndex === 0) ?? controls.find(c => !c.button.disabled);
    for (const control of controls) {
      control.button.tabIndex = control === selected ? 0 : -1;
      if (control.button.hasAttribute('aria-selected')) control.button.setAttribute('aria-selected', String(control === selected));
    }
    return selected;
  }
  #readNode(node: string, state: DeepReadonly<StateDto>): DeepReadonly<NodeViewDto> | UiFailure {
    const response = this.#options!.editor.read({ kind: 'node', stamp: state.stamp, node });
    if (response.status === 'dom_refused') return response;
    if (response.status !== 'ok' || response.value.kind !== 'node') return { status: 'sdk_failure', response };
    return response.value.node;
  }
  #tableNavigation(stamp: DeepReadonly<StampDto>, exit?: TableNavigationExit): void {
    const configuration = this.#options;
    if (!configuration || !this.#ownedFocus(configuration.editorElement)
      || this.#tasks.size || !same(stamp, configuration.editor.capture())) return;
    // An admitted table Tab supersedes the editor's ordinary Tab capture.
    this.#releasePending('invalidated');
    this.#hidePopup();
    if (!exit) return;

    const scope = exit.kind === 'add' ? configuration.slots.entry : configuration.slots.gutter;
    const pending = this.#capture(scope, true);
    if (!pending) return;
    if (exit.kind === 'atom' && pending.context.block?.node.id !== exit.node) {
      this.#releasePending('invalidated');
      return;
    }
    if (this.#update() || this.#pending !== pending) return;
    const control = exit.kind === 'add' ? this.#add
      : [...this.#blockControls.values()].find(item => item.availability.available) ?? this.#move;
    const button = control.button;
    if (!control.availability.available || !button.isConnected || button.ownerDocument !== this.#document
      || !scope.contains(button) || !this.#ownedFocus(configuration.editorElement)
      || !same(stamp, configuration.editor.capture())) {
      this.#releasePending('invalidated');
      return;
    }
    button.focus({preventScroll: true});
  }
  #snapshot(preferSelection = false, movedNode?: string): UiActionContext | UiFailure {
    const editor = this.#options!.editor, context = editor.context(), stamp = editor.capture();
    if (!context || !stamp) return failure('ui.unavailable');
    const reply = editor.read({ kind: 'state' });
    if (reply.status === 'dom_refused') return reply;
    if (reply.status !== 'ok' || reply.value.kind !== 'state') return { status: 'sdk_failure', response: reply };
    const state = reply.value.state;
    const catalog = editor.read({ kind: 'catalog' });
    if (catalog.status === 'dom_refused') return catalog;
    if (catalog.status !== 'ok' || catalog.value.kind !== 'catalog') return { status: 'sdk_failure', response: catalog };
    // A moved container can disappear in the next edit (e.g. unwrapping a task list).
    // Only the completed move's own revision may keep its source pinned to the gutter.
    const previous = this.#hover?.stamp ?? this.#context?.state.stamp;
    if (previous && (previous.session !== stamp.session || previous.generation !== stamp.generation)) {
      this.#hover = null;
      this.#pointer = null;
    } else if (this.#hover && this.#hover.stamp.revision !== stamp.revision) this.#hover = null;
    let target = movedNode ?? (preferSelection ? null : this.#hover?.id);
    if (!movedNode && !preferSelection && this.#pointer && !this.#pending) {
      const measured = editor.geometry.read({ kind: 'block_at_point', stamp: state.stamp, ...this.#pointer });
      if (measured.status === 'measured' && measured.target.kind === 'block') {
        target = measured.target.node;
        this.#hover = { id: target, stamp: state.stamp };
      }
    }
    if (!target && state.selection) {
      const point = state.selection.focus; target = point.kind === 'child' ? point.parent : point.node;
    }
    let block: UiBlockContext | null = null;
    if (target) {
      const seen = new Set<string>(); let current = this.#readNode(target, state);
      if ('status' in current) return current;
      while (current.primitive !== 'root' && !['text_block', 'container', 'block_atom'].includes(current.primitive)) {
        if (!current.parent) break;
        if (seen.size >= 128) return failure('ui.limit'); seen.add(current.id);
        current = this.#readNode(current.parent, state); if ('status' in current) return current;
        if (seen.has(current.id)) return failure('ui.unavailable');
      }
      if (current.primitive !== 'root' && current.parent) {
        const node = current, ancestors: DeepReadonly<NodeViewDto>[] = [];
        while (current.parent) {
          if (seen.size + ancestors.length >= 128) return failure('ui.limit');
          const parent = this.#readNode(current.parent, state); if ('status' in parent) return parent;
          if (ancestors.some(v => v.id === parent.id) || parent.id === node.id) return failure('ui.unavailable');
          ancestors.push(parent); current = parent;
        }
        const parent = ancestors[0], index = parent?.children.indexOf(node.id) ?? -1;
        if (parent && index >= 0) block = Object.freeze({ node, parent, index, ancestors: Object.freeze(ancestors) });
      }
    }
    if (!same(stamp, state.stamp) || !same(editor.capture(), state.stamp) || !same(context, editor.context())) return failure('ui.unavailable');
    return Object.freeze({ context, state, catalog: catalog.value.commands, block });
  }
  #sameCapture(pending: Pending, context: UiActionContext): boolean {
    return same(pending.context.context, context.context) && same(pending.context.state.stamp, context.state.stamp)
      && same(pending.context.state.selection, context.state.selection)
      && this.#options?.editor.hostRequests.status(pending.request).status === 'available';
  }
  #captureAdd(): Pending | null {
    const options = this.#options;
    if (!options || this.#destroyed) return null;
    const { editor, slots } = options, context = this.#pending?.context ?? this.#add.context;
    if (!options.addFallback || context?.state.selection !== null) return this.#capture(slots.entry);
    if (this.#callbackDepth || this.#rendering || this.#tasks.size) return null;
    // Only Tab can have saved a missing position for keyboard navigation.
    // A click after pointerdown must reuse (or reject) that exact request.
    if (this.#pending) {
      const old = this.#pending;
      if (old.action || old.abort || old.claimed) return null;
      if (!old.emptyTab || this.#popup) return this.#capture(slots.entry);
      const valid = editor.hostRequests.status(old.request).status === 'available';
      this.#releasePending('cancelled');
      if (!valid) { this.#showStale(); return null; }
    }
    const current = (stamp: DeepReadonly<StampDto>) => {
      const status = editor.hostRequests.status(), resources = editor.resources();
      return !this.#destroyed && !this.#pending && !resources.hostRequests.pending && !resources.clipboard.pending
        && status.status === 'available' && same(status.stamp, stamp) && same(status.context, context.context);
    };
    const { state } = context;
    if (!current(state.stamp)) { this.#showStale(); return null; }
    const root = this.#readNode(state.root, state);
    if ('status' in root) { this.#show(root); return null; }
    // Verify bookmark capacity and browser/SDK agreement before changing selection.
    const check = editor.hostRequests.capture({ focusScope: slots.entry });
    if (check.status !== 'captured') { this.#show(check); return null; }
    if (!editor.hostRequests.release(check.request) || root.id !== state.root || root.primitive !== 'root'
      || !same(root.stamp, state.stamp) || !current(state.stamp)) { this.#showStale(); return null; }
    const end = { kind: 'child', parent: root.id, index: root.children.length, affinity: 'after' } as const;
    const selection = { anchor: end, focus: end };
    const submitted = this.#callback(() => editor.submit({ kind: 'set_selection', stamp: state.stamp, selection }));
    // Subscribers can publish a new selection or dispose the UI before submit returns.
    const result = submitted.status === 'completed' && submitted.response.status === 'ok' ? submitted.response.value : null;
    if (result?.kind !== 'mutation' || result.effect !== 'state_changed' || !same(result.state.selection, selection)
      || !current(result.state.stamp)) { this.#showStale(); return null; }
    return this.#capture(slots.entry, true);
  }
  #capture(scope: HTMLElement, preferSelection = false): Pending | null {
    if (this.#destroyed || !this.#initialized || this.#tasks.size) return null;
    const editor = this.#options!.editor, status = editor.hostRequests.status();
    if (status.status !== 'available') { this.#show(status); return null; }
    const context = this.#snapshot(preferSelection); if ('status' in context) { this.#show(context); return null; }
    if (preferSelection) {
      this.#hover = context.block ? { id: context.block.node.id, stamp: context.state.stamp } : null;
      this.#pointer = null;
    }
    if (this.#pending) {
      const old = this.#pending;
      if (old.abort || old.claimed || !this.#sameCapture(old, context)) { this.#releasePending('invalidated'); this.#showStale(); return null; }
      if (old.scope === scope && (!preferSelection || old.context.block?.node.id === context.block?.node.id)) return old;
      this.#pending = null;
      if (!editor.hostRequests.release(old.request)) { this.#showStale(); return null; }
      if (this.#popup?.pending === old) this.#hidePopup();
    }
    const captured = editor.hostRequests.capture({ focusScope: scope });
    if (captured.status !== 'captured') { this.#show(captured); return null; }
    if (!same(context.state.stamp, editor.capture()) || !same(context.context, editor.context())) {
      editor.hostRequests.release(captured.request); this.#showStale(); return null;
    }
    return this.#pending = { request: captured.request, context, scope, action: null, claimed: false, abort: null, close: null, closed: null };
  }
  #availability(commandDto: CommandDto | UiUnavailable, context: UiActionContext, toggle = false): Availability {
    if ('status' in commandDto) return { available: false, reason: commandDto.message[this.#locale], message: commandDto.message, active: null, failure: null };
    const editor = this.#options!.editor, status = editor.hostRequests.status();
    if (status.status !== 'available') return { available: false, reason: this.#reason(status), active: null, failure: status };
    const query = editor.query({ kind: 'query_command', stamp: context.state.stamp, command: commandDto });
    if (query.status === 'dom_refused') return { available: false, reason: this.#reason(query), active: null, failure: query };
    if (query.status !== 'ok' || query.value.kind !== 'availability') {
      const result: UiFailure = { status: 'sdk_failure', response: query };
      return { available: false, reason: this.#reason(result), active: null, failure: result };
    }
    const active = query.value.presentation?.active ?? null;
    return { available: query.value.available && (!toggle || active === 'on' || active === 'off' || active === 'mixed'),
      diagnostic: query.value.diagnostic?.code,
      reason: query.value.diagnostic ? unavailableReason(query.value.diagnostic.code, this.#locale)
        : query.value.available && (!toggle || ['on', 'off', 'mixed'].includes(active ?? '')) ? '' : label('unavailable', this.#locale), active, failure: null };
  }
  #commandAction(item: UiAction, context: UiActionContext): CommandDto | UiUnavailable | null {
    if (item.kind === 'host') return null;
    const value = this.#callback(() => item.command(context)); return unavailable(value) ?? command(value);
  }
  #renderControl(control: Control, item: UiAction, context: UiActionContext): void {
    control.action = item; control.context = context;
    setActionLabel(control.button, item.label[this.#locale]);
    const guard = this.#options!.editor.hostRequests.status();
    if (guard.status !== 'available') {
      control.command = null; control.availability = { available: false, reason: this.#reason(guard), active: null, failure: guard };
      this.#drawAvailability(control); return;
    }
    if (item.kind === 'host') {
      const definition = host(item)!;
      const scope = definition.scope, options = this.#options!;
      if (scope.ownerDocument !== this.#document || !scope.isConnected || scope.contains(options.editorElement) || options.editorElement.contains(scope)) throw new UiError('ui.invalid_options');
      const status = options.editor.hostRequests.status();
      control.command = null; control.availability = status.status === 'available' && (control.scope !== 'block' || context.block !== null) ? { available: true, active: null, failure: null, reason: '' }
        : status.status === 'available' ? { available: false, active: null, failure: null, reason: label('unavailable', this.#locale) }
        : { available: false, active: null, failure: status, reason: this.#reason(status) };
    } else {
      const value = this.#commandAction(item, context)!;
      control.command = 'status' in value ? null : value;
      control.availability = this.#availability(value, context, item.kind === 'toggle');
    }
    this.#drawAvailability(control);
  }
  #drawAvailability(control: Control): void {
    const native = control.action && control.action.kind !== 'host' && control.action.nativeDisabled;
    control.button.disabled = native === true && !control.availability.available;
    control.button.setAttribute('aria-disabled', String(!control.availability.available));
    if (control.reason.textContent !== control.availability.reason) {
      this.#resetReason(control); control.reason.textContent = control.availability.reason;
    }
    if (!control.availability.reason) this.#forgetReason(control);
    else if (this.#reasonLive(control)) {
      // A previously available, already focused/hovered button can gain a
      // reason without a new DOM entry event. Bind the actual current trigger
      // so Escape can dismiss it; unchanged text never resets dismissal.
      if (this.#document.activeElement === control.button && this.#reasonFocusControl !== control) this.#enterReason(false, control, false);
      if (control.button.matches(':hover') && this.#reasonHoverControl !== control) this.#enterReason(true, control, false);
      if ((control === this.#reasonHoverControl || control === this.#reasonFocusControl) && !control.reason.hasAttribute('data-dismissed')) control.reason.setAttribute('data-open', '');
    }
    if (control.action?.kind === 'toggle' && ['on', 'off', 'mixed'].includes(control.availability.active ?? '')) {
      control.button.setAttribute('aria-pressed', control.availability.active === 'on' ? 'true' : control.availability.active === 'off' ? 'false' : 'mixed');
    } else control.button.removeAttribute('aria-pressed');
  }
  #syncControls(map: Map<string, Control>, items: readonly UiAction[], parent: HTMLElement, scope: 'toolbar' | 'block', context: UiActionContext): void {
    const live = new Set<string>();
    let next: ChildNode | null = scope === 'toolbar' ? parent.firstChild : this.#movePopup.nextSibling;
    for (const item of items) {
      live.add(item.id); let control = map.get(item.id);
      if (!control) { control = this.#control(item.id, scope); map.set(item.id, control); }
      this.#renderControl(control, item, context);
      // Moving an already correctly placed focused button can blur it in a UA.
      if (control.button !== next) parent.insertBefore(control.button, next);
      next = control.button.nextSibling;
      if (control.reason !== next) parent.insertBefore(control.reason, next);
      next = control.reason.nextSibling;
    }
    for (const [key, control] of map) if (!live.has(key)) { this.#forgetReason(control); control.button.remove(); control.reason.remove(); map.delete(key); }
    if (scope === 'toolbar') { this.#toolbar.hidden = map.size === 0; this.#rove([...map.values()]); this.#toolbar.tabIndex = -1; }
  }
  #labels(): void {
    this.#toolbar.setAttribute('aria-label', label('toolbar', this.#locale));
    setActionLabel(this.#add.button, label('add', this.#locale));
    setActionLabel(this.#move.button, label('move', this.#locale));
    this.#addPopup.setAttribute('aria-label', label('picker', this.#locale)); this.#movePopup.setAttribute('aria-label', label('move', this.#locale));
    for (const root of [this.#toolbar, this.#gutter, this.#entry]) root.lang = this.#locale;
    this.#paintWordGoalLabels();
    this.#findOwner?.setLocale(this.#locale);
    this.#focusOwner?.setLocale(this.#locale);
    this.#typewriterOwner?.setLocale(this.#locale);
    this.#outlineOwner?.setLocale(this.#locale);
  }
  #update(fromFrame = false): UiFailure | null {
    if (this.#destroyed || !this.#options || !this.#initialized) return null;
    // Drag motion uses compact composite geometry, never ordinary NodeView snapshots.
    if (this.#drag?.active) { this.#drag.check(); return null; }
    if (this.#rendering) { this.#refreshAgain = true; return null; }
    this.#rendering = true;
    try {
      const context = this.#snapshot();
      if ('status' in context) { this.#disable(context, true, context.status === 'dom_refused' ? 'availability' : 'feedback'); return context; }
      if (!same(this.#profileContext, context.context)) {
        this.#disposeDrag();
        this.#disposeSlash();
        this.#releasePending('invalidated'); this.#hidePopup();
        const selected = profile(this.#callback(() => this.#options!.profile(context.context)));
        if ('status' in selected) { const result = failure('ui.unavailable'); this.#setStatus(selected.message[this.#locale]); this.#disable(result, false); return result; }
        this.#profile = selected; this.#profileContext = context.context;
      }
      if (!same(context.state.stamp, this.#options.editor.capture()) || !same(context.context, this.#options.editor.context())) return failure('ui.unavailable');
      if (this.#pending && !this.#sameCapture(this.#pending, context)) { this.#releasePending('invalidated'); this.#hidePopup(); }
      this.#context = context; this.#labels();
      if (!this.#drag) this.#drag = new DragOwner({
        icons: this.#options.icons,
        editor: this.#options.editor, element: this.#options.editorElement, gutter: this.#gutter, prefix: this.#prefix,
        source: () => {
          const block = this.#context?.block;
          if (!block) return null;
          const parents = this.#profile?.drag?.textBlockParents;
          return block.node.primitive === 'text_block' && block.parent.primitive === 'container'
            && parents?.includes(block.parent.type_id) ? block.parent.id : block.node.id;
        },
        beforeOpen: () => {
          this.#slash?.retire(); this.#releasePending('invalidated'); this.#hidePopup();
          if (this.#raf !== null) this.#window.cancelAnimationFrame(this.#raf); this.#raf = null; this.#followupFrames = 0;
        },
        keyboard: () => {
          if (this.#destroyed || this.#callbackDepth || this.#tasks.size) return;
          try { this.#update(); if (this.#move.availability.available) this.#openPopup('move', this.#drag!.handle); else this.#showControl(this.#move); }
          catch (error) { const result = this.#error(error); this.#show(result); this.#emit(result); }
        },
        invoke: callback => this.#callback(callback), feedback: message => this.#setStatus(message),
        result: result => this.#emit(result), failure: result => { this.#show(result); this.#emit(result); }, reason: result => this.#reason(result),
        schedule: () => this.#scheduleRefresh(), moved: (id, stamp) => {
          if (same(stamp, this.#options?.editor.capture())) { this.#hover = { id, stamp }; this.#pointer = null; }
        },
      }, this.#locale);
      this.#drag.configure(this.#profile!.drag ?? null, this.#locale);
      if (this.#profile!.slash && !this.#slash && !this.#inputModeBlocked()) this.#slash = new SlashOwner({
        icons: this.#options.icons,
        editor:this.#options.editor,element:this.#options.editorElement,entry:this.#entry,add:this.#add.button,prefix:this.#prefix,
        snapshot:()=>this.#snapshot(true),invoke:callback=>this.#callback(callback),
        availability:(value,captured)=>this.#availability(value,captured),
        result:result=>this.#emit(result),failure:result=>{this.#show(result);this.#emit(result);},
        feedback:message=>this.#setStatus(message),schedule:()=>this.#scheduleRefresh(),
        beforeOpen:()=>{this.#releasePending('invalidated');this.#hidePopup();},
      },this.#profile!.slash,this.#locale);
      const {toolbar,contextualToolbar}=this.#profile!;
      let toolbarActions=toolbar;
      if (contextualToolbar) {
        const additional=actions(this.#callback(() => contextualToolbar(context)), 'commands');
        if (this.#destroyed || !same(context.state.stamp, this.#options.editor.capture())
          || !same(context.context, this.#options.editor.context())) return failure('ui.unavailable');
        if (additional.length) toolbarActions=actions([...toolbar,...additional],'all');
      }
      this.#syncControls(this.#toolbarControls, toolbarActions, this.#toolbar, 'toolbar', context);
      this.#syncControls(this.#blockControls, this.#profile!.blockActions, this.#gutter, 'block', context);
      const status = this.#options.editor.hostRequests.status();
      this.#add.context = this.#move.context = context;
      this.#add.availability = { available: status.status === 'available' && (this.#profile!.slash?.choices.length ?? this.#profile!.insertions.length) > 0, active: null, failure: status.status === 'available' ? null : status, reason: status.status === 'available' ? '' : this.#reason(status) };
      this.#move.availability = { available: status.status === 'available' && context.block !== null, active: null, failure: status.status === 'available' ? null : status, reason: status.status === 'available' ? context.block ? '' : label('unavailable', this.#locale) : this.#reason(status) };
      this.#drawAvailability(this.#add); this.#drawAvailability(this.#move);
      this.#blockLabel.textContent = context.block ? `${label('block', this.#locale).replace('{position}', String(context.block.index + 1)).replace('{type}', this.#typeLabel(context.block.node))} — ${[...context.block.ancestors].reverse().map(node => this.#typeLabel(node)).join(' / ')}` : '';
      this.#position(context);
      if (this.#profile!.slash) this.#slash?.refresh(this.#profile!.slash,this.#locale);
      if (status.status !== 'available') { this.#releasePending('invalidated'); this.#hidePopup(); this.#setStatus(this.#reason(status), 'availability'); }
      else if (same(context.state.stamp, this.#options.editor.capture()) && same(context.context, this.#options.editor.context())
        && (this.#statusOwner === 'loading' || this.#statusOwner === 'availability')) this.#setStatus('');
      return null;
    } catch (error) {
      const result = this.#error(error); this.#releasePending('invalidated'); this.#hidePopup(); this.#disable(result); return result;
    } finally {
      this.#measureCounts();
      this.#findOwner?.sync(fromFrame);
      this.#focusOwner?.sync();
      this.#outlineOwner?.sync();
      for (const control of [this.#reasonHoverControl, this.#reasonFocusControl]) if (control && !this.#reasonLive(control)) this.#forgetReason(control);
      this.#rendering = false;
      if (this.#refreshAgain) { this.#refreshAgain = false; this.#scheduleRefresh(); }
    }
  }
  #placementHeld(): boolean {
    const controls = [...this.#toolbarControls.values(), ...this.#blockControls.values(), this.#add, this.#move, ...(this.#popup?.controls ?? [])];
    return controls.some(control => this.#pointerGesture.has(control) && control.button.matches(':active'));
  }
  #gutterPosition(first: CssRect, viewport: CssRect, phase: 'preliminary' | 'floating'): { x: number; y: number } | null {
    const { width, height } = this.#gutter.getBoundingClientRect();
    const left = first.x - width - 8;
    const top = Math.max(viewport.y + 8, Math.min(first.y, viewport.y + viewport.height - height - 8));
    // Only the floating box has the viewport height cap.
    if (![left, top, width, height, viewport.x].every(Number.isFinite) || left < viewport.x + 8
      || width <= 0 || (phase === 'floating' && height > viewport.height - 16)) return null;
    const x = Math.round(left * 2) / 2, y = Math.round(top * 2) / 2;
    // A host sidebar can occupy the margin even when the viewport has room.
    // Check both ends and the middle of the leading edge, including layers
    // behind an already fixed gutter. A sidebar may start below a header.
    // The editor, its containers and a page-wide backdrop are not sidebars.
    const editor = this.#options!.editorElement;
    for (const at of [y + height / 2, y + 0.5, y + height - 0.5]) {
      for (const hit of this.#document.elementsFromPoint(x, at)) {
        if (hit.contains(this.#gutter) || this.#gutter.contains(hit) || hit.contains(editor) || editor.contains(hit)) continue;
        const { right } = hit.getBoundingClientRect();
        if (right > x && right <= first.x) return null;
      }
    }
    return { x, y };
  }
  #position(context: UiActionContext): void {
    const placement = this.#options!.placement;
    const toolbar = placement?.toolbar !== 'flow', gutter = placement?.gutter !== 'flow';
    if (!toolbar && !gutter) return;
    if (this.#placementHeld()) return; // Presentation only; native action guards remain separate.
    // A gutter slot before the editor can move the caret when it enters or
    // leaves flow. Resolve it before measuring the selection for the toolbar.
    if (toolbar) this.#clearToolbarPlacement();
    if (gutter) this.#positionGutter(context);
    if (toolbar) this.#positionToolbar(context);
  }
  #positionGutter(context: UiActionContext): void {
    const clear = () => { this.#gutter.classList.remove('kw-ui-floating'); this.#gutter.style.removeProperty('left'); this.#gutter.style.removeProperty('top'); };
    if (!context.block) { clear(); return; }
    // Reject an already known fallback without temporarily removing the
    // in-flow gutter and shrinking an ancestor scroll range under host focus.
    const preliminary = this.#options!.editor.geometry.read({ kind: 'block', stamp: context.state.stamp, node: context.block.node.id });
    if (preliminary.status !== 'measured' || !preliminary.visible || !preliminary.rects.length) { clear(); return; }
    if (!this.#gutterPosition(preliminary.rects[0]!, preliminary.viewport, 'preliminary')) { clear(); return; }
    // For a viable float, fit the intended presentation before the FINAL read:
    // an earlier host slot leaving flow can also move the source block.
    this.#gutter.classList.add('kw-ui-floating');
    const result = this.#options!.editor.geometry.read({ kind: 'block', stamp: context.state.stamp, node: context.block.node.id });
    if (result.status !== 'measured' || !result.visible || !result.rects.length) { clear(); return; }
    const position = this.#gutterPosition(result.rects[0]!, result.viewport, 'floating');
    if (!position) { clear(); return; }
    this.#gutter.style.left = `${position.x}px`; this.#gutter.style.top = `${position.y}px`;
  }
  #clearToolbarPlacement(): void {
    this.#toolbar.classList.remove('kw-ui-toolbar-floating');
    this.#toolbar.style.removeProperty('left'); this.#toolbar.style.removeProperty('top');
  }
  #positionToolbar(context: UiActionContext): void {
    if (!this.#toolbarControls.size) return;
    const result = this.#options!.editor.geometry.read({ kind: 'selection', stamp: context.state.stamp });
    // Unavailable/busy/stale/unsupported geometry keeps the original entry;
    // geometry never supplies authority to capture or execute a command.
    if (result.status !== 'measured' || !result.visible) return;
    const viewport = result.viewport, clip = result.clip;
    const fragments = [...result.rects, ...(result.anchor ? [result.anchor] : []), ...(result.focus ? [result.focus] : [])].flatMap(rect => {
      const left = Math.max(rect.x, clip.x, viewport.x), right = Math.min(rect.x + rect.width, clip.x + clip.width, viewport.x + viewport.width);
      const top = Math.max(rect.y, clip.y, viewport.y), bottom = Math.min(rect.y + rect.height, clip.y + clip.height, viewport.y + viewport.height);
      return bottom > top && (right > left || rect.width === 0 && right === left) ? [{ left, right, top, bottom }] : [];
    });
    if (!fragments.length) return;
    // Relative offsets keep the toolbar's original flow box: taking it out of
    // flow would itself move the selection we have just measured.
    this.#toolbar.classList.add('kw-ui-toolbar-floating');
    const box = this.#toolbar.getBoundingClientRect(), first = fragments[0]!;
    const top = Math.min(...fragments.map(rect => rect.top)), bottom = Math.max(...fragments.map(rect => rect.bottom));
    const minX = viewport.x + 8, maxX = viewport.x + viewport.width - box.width - 8;
    if (maxX < minX || ![box.x, box.y, box.width, box.height, minX, maxX, top, bottom].every(Number.isFinite)
      || box.width <= 0 || box.height <= 0) { this.#clearToolbarPlacement(); return; }
    const x = Math.max(minX, Math.min(first.left, maxX));
    this.#toolbar.style.left = `${Math.round((x - box.x) * 2) / 2}px`;
    // Prefer the usual 8px gap on either side, then try the minimum gap
    // allowed by the placement contract before returning to the host slot.
    // A short editor can put Add and its open choices immediately below the caret.
    const occupied = [this.#gutter.getBoundingClientRect(), this.#entry.getBoundingClientRect()];
    for (const y of [top - box.height - 8, bottom + 8, top - box.height - 4, bottom + 4]) {
      if (y < viewport.y + 8 || y + box.height > viewport.y + viewport.height - 8) continue;
      this.#toolbar.style.top = `${Math.round((y - box.y) * 2) / 2}px`;
      const placed = this.#toolbar.getBoundingClientRect();
      if (occupied.some(area => Math.min(placed.right, area.right) > Math.max(placed.left, area.left)
        && Math.min(placed.bottom, area.bottom) > Math.max(placed.top, area.top))) continue;
      if (this.#toolbarFits(placed, x, y, viewport)) return;
    }
    this.#clearToolbarPlacement();
  }
  #toolbarFits(placed: DOMRect, x: number, y: number, viewport: CssRect): boolean {
    // A transformed host slot may not realize the requested offsets.
    // Never retain that position as a successful presentation measurement.
    if (![placed.x, placed.y, placed.width, placed.height].every(Number.isFinite)
      || Math.abs(placed.x - x) > 0.5 || Math.abs(placed.y - y) > 0.5
      || placed.x < viewport.x + 7.5 || placed.x + placed.width > viewport.x + viewport.width - 7.5
      || placed.y < viewport.y + 7.5 || placed.y + placed.height > viewport.y + viewport.height - 7.5)
      return false;
    // Selection geometry describes editor ancestry, while this slot may have
    // different paint clips. Inspect at most128 own ancestors, with no retained
    // witness. Refuse presentation that a host clip could hide.
    let ancestor = this.#toolbar.parentElement, inspected = 0;
    while (ancestor) {
      if (++inspected > 128) return false;
      const style = this.#window.getComputedStyle(ancestor), outer = ancestor.getBoundingClientRect();
      const clipsX = /^(hidden|clip|auto|scroll)$/.test(style.overflowX), clipsY = /^(hidden|clip|auto|scroll)$/.test(style.overflowY);
      if ((clipsX && (placed.left < outer.left + ancestor.clientLeft - 0.5 || placed.right > outer.left + ancestor.clientLeft + ancestor.clientWidth + 0.5))
        || (clipsY && (placed.top < outer.top + ancestor.clientTop - 0.5 || placed.bottom > outer.top + ancestor.clientTop + ancestor.clientHeight + 0.5))
        || style.clipPath !== 'none' || style.transform !== 'none' || style.perspective !== 'none'
        || (clipsX || clipsY) && [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius].some(value => parseFloat(value) !== 0)) {
        return false;
      }
      ancestor = ancestor.parentElement;
    }
    return true;
  }
  #typeLabel(node: DeepReadonly<NodeViewDto>): string {
    return label(node.primitive === 'root' ? 'document' : node.primitive === 'text_block' ? 'textBlock'
      : node.primitive === 'container' ? 'container' : node.primitive === 'block_atom' ? 'object' : 'genericBlock', this.#locale);
  }
  #disable(result: UiFailure, show = true, owner: 'availability' | 'feedback' = 'feedback'): void {
    this.#drag?.cancel();
    this.#slash?.retire();
    if (this.#options?.placement?.toolbar !== 'flow') this.#clearToolbarPlacement();
    for (const control of [...this.#toolbarControls.values(), ...this.#blockControls.values(), this.#add, this.#move]) {
      control.availability = { available: false, active: null, failure: result, reason: this.#reason(result) }; this.#drawAvailability(control);
    }
    this.#rove([...this.#toolbarControls.values()]);
    if (show) this.#setStatus(this.#reason(result), owner);
  }
  #setStatus(message: string, owner: 'loading' | 'availability' | 'feedback' = 'feedback'): void {
    if (this.#destroyed) return;
    // Writer provenance is updated even when independent feedback has equal text.
    this.#statusOwner = owner; this.#statusMessage = null; this.#status.textContent = message;
  }
  #showControl(control: Control): void {
    const value = control.availability;
    this.#setStatus(value.reason || label('unavailable', this.#locale), value.failure?.status === 'dom_refused' ? 'availability' : 'feedback');
    this.#statusMessage = value.message ?? (value.diagnostic ? {
      ru: unavailableReason(value.diagnostic, 'ru'), en: unavailableReason(value.diagnostic, 'en'),
    } : null);
  }
  #reason(result: UiFailure): string {
    const code = result.status === 'dom_refused' ? result.diagnostic.code : result.status === 'sdk_failure'
      ? result.response.status === 'ok' ? '' : result.response.diagnostic.code : result.code;
    if (code === unsupportedCellOperation) return unavailableReason(code, this.#locale);
    const key = code.includes('composition') ? 'composing' : code === 'dom.mode_blocked' ? 'disabled'
      : code === 'dom.native_read_only' ? 'readonly' : code.includes('stale') || code.includes('bookmark') ? 'stale'
      : code === 'ui.callback_failed' ? 'callback' : 'unavailable';
    return `${label(key, this.#locale)}${code ? ` (${code.slice(0, 256)})` : ''}`;
  }
  #error(error: unknown, action: string | null = null): UiFailure { return failure(error instanceof UiError ? error.code : 'ui.callback_failed', action); }
  #show(result: UiFailure): void { if (!this.#destroyed) this.#setStatus(this.#reason(result)); }
  #showStale(): void { if (!this.#destroyed) this.#setStatus(label('stale', this.#locale)); }
  #emit(result: UiResult): void {
    if (this.#destroyed || !this.#onResult || this.#emitting) return;
    this.#emitting = true;
    try { this.#onResult(result); } catch { this.#show(failure('ui.callback_failed')); }
    finally { this.#emitting = false; }
  }
  #callback<T>(callback: () => T): T {
    this.#callbackDepth++;
    try { return callback(); } finally { this.#callbackDepth--; }
  }
  #activate(control: Control, keyboard = false): void {
    if (!this.#destroyed && !this.#pending && !this.#tasks.size && !this.#rendering && !this.#callbackDepth) this.#update();
    if (!this.#options || this.#destroyed || this.#tasks.size || this.#callbackDepth || this.#rendering || !control.availability.available) { this.#showControl(control); return; }
    try {
      if (control.scope === 'add') { this.#openPopup('add'); return; }
      if (control.scope === 'move') { this.#openPopup('move', undefined, keyboard); return; }
      const pending = this.#popup && control.scope === 'popup' ? this.#popup.pending : this.#capture(this.#scope(control));
      if (!pending) return;
      if (control.action?.kind === 'host') { this.#openHost(control.action, pending, control); return; }
      const item = control.choice?.command ?? (control.action ? this.#commandAction(control.action, pending.context) : null);
      if (!item) throw new UiError('ui.callback_failed');
      const owned = unavailable(item) ?? command(item), availability = this.#availability(owned, pending.context, control.action?.kind === 'toggle');
      if (!availability.available || 'status' in owned) {
        this.#setStatus(availability.reason || label('unavailable', this.#locale));
        this.#emit(availability.failure ?? failure('ui.unavailable', control.action?.id ?? control.choice?.id ?? null));
        this.#releasePending('refused'); this.#hidePopup(); return;
      }
      this.#complete(pending, control.action?.id ?? control.choice!.id, owned, control.choice !== null);
    } catch (error) { const result = this.#error(error, control.action?.id ?? null); this.#show(result); this.#emit(result); this.#releasePending('refused'); this.#hidePopup(); }
  }
  #openPopup(kind: 'add' | 'move', initiating?: HTMLButtonElement, preferSelection = false): void {
    this.#drag?.cancel();
    if (this.#popup) { this.#cancelPopup(true); return; }
    if (kind === 'add' && this.#profile?.slash) {
      if (this.#slash?.closeAdd()) { this.#releasePending('cancelled'); return; }
      const pending = this.#captureAdd();
      if (pending && this.#slash) { this.#pending = null; pending.claimed = true; this.#slash.openAdd(pending.request,pending.context); }
      return;
    }
    this.#slash?.retire();
    const trigger = initiating ?? (kind === 'add' ? this.#add.button : this.#move.button);
    const pending = kind === 'add' ? this.#captureAdd() : this.#capture(this.#options!.slots.gutter, preferSelection); if (!pending) return;
    // Normal keyboard Move names and positions the captured caret block. The
    // explicitly hovered Drag handle keeps its own source and existing request.
    if (preferSelection && (this.#update() || this.#pending !== pending)) return;
    const popup = kind === 'add' ? this.#addPopup : this.#movePopup;
    const choices = kind === 'move' && pending.context.block ? moves(this.#callback(() => this.#profile!.moves(pending.context as UiActionContext & { block: UiBlockContext }))) : null;
    if (choices && 'status' in choices) { this.#setStatus(choices.message[this.#locale]); this.#releasePending('refused'); return; }
    popup.replaceChildren(); const controls: Control[] = [];
    if (kind === 'add') {
      for (const item of this.#profile!.insertions) { const control = this.#control(item.id, 'popup'); this.#renderControl(control, item, pending.context); controls.push(control); }
    } else if (choices) {
      for (const choice of choices) {
        const control = this.#control(choice.id, 'popup'); control.choice = choice; control.context = pending.context;
        setActionLabel(control.button, choice.label[this.#locale]); control.command = 'status' in choice.command ? null : choice.command;
        control.availability = this.#availability(choice.command, pending.context); this.#drawAvailability(control); controls.push(control);
      }
    }
    if (!same(pending.context.state.stamp, this.#options!.editor.capture()) || !same(pending.context.context, this.#options!.editor.context())) { this.#releasePending('invalidated'); this.#showStale(); return; }
    for (const control of controls) { control.button.setAttribute('role', kind === 'add' ? 'option' : 'menuitem'); if (kind === 'add') control.button.setAttribute('aria-selected', 'false'); popup.append(control.button, control.reason); }
    if (!controls.length) { const empty = this.#node('div', 'kw-ui-reason'); empty.textContent = label('empty', this.#locale); popup.append(empty); }
    this.#popup = { kind, element: popup, controls, pending, trigger }; popup.hidden = false; trigger.setAttribute('aria-expanded', 'true');
    const initial = this.#rove(controls);
    if (initial) {
      popup.removeAttribute('tabindex');
      initial.button.focus();
    } else {
      popup.tabIndex = controls.length ? -1 : 0;
      popup.focus();
    }
  }
  #shortcut(direction: UiMoveChoice['direction']): void {
    try {
      if (!this.#popup) this.#openPopup('move', undefined, true);
      const popup = this.#popup; if (!popup || popup.kind !== 'move') return;
      const candidates = popup.controls.filter(control => control.choice?.direction === direction);
      if (candidates.length === 1) this.#activate(candidates[0]!);
      else if (candidates.length) { this.#rove(popup.controls, candidates[0]); candidates[0]!.button.focus(); }
      else this.#setStatus(label('unavailable', this.#locale));
    } catch (error) { const result = this.#error(error); this.#show(result); this.#emit(result); }
  }
  #complete(pending: Pending, actionId: string, owned: CommandDto, moving: boolean): void {
    if (pending.claimed || this.#pending !== pending) return;
    pending.claimed = true; pending.action = actionId; this.#pending = null;
    const popup = this.#popup, pointer = this.#pointer;
    const result = this.#options!.editor.hostRequests.complete(pending.request, owned, { focus: moving ? 'none' : 'native_result' });
    if (result.status !== 'submitted') { this.#show(result); this.#emit(result); this.#closeHost(pending, 'refused'); this.#hidePopup(); return; }
    const completion = result.submission.status === 'completed' ? Promise.resolve(result.submission.response) : result.submission.completion;
    this.#track(Promise.all([completion, result.focus]), ([response, focus]) => {
      if (response.status !== 'ok') this.#show({ status: 'sdk_failure', response });
      else if (moving && response.value.kind === 'mutation' && response.value.effect === 'unchanged') this.#setStatus(label('unchanged', this.#locale));
      else if (moving && response.value.kind === 'mutation' && same(response.value.state.stamp, this.#options!.editor.capture())) {
        // The block now under the old pointer coordinates may be a different sibling.
        const context = this.#snapshot(false, pending.context.block?.node.id);
        if (!('status' in context) && context.block) {
          if (this.#pointer === pointer) {
            this.#hover = { id: context.block.node.id, stamp: context.state.stamp };
            this.#pointer = null;
          }
          const position = movedPosition(pending.context.block, context.block);
          this.#setStatus(label('position', this.#locale).replace('{position}', String(position)));
        }
      } else if (focus.failure) this.#show(focus.failure);
      this.#closeHost(pending, response.status === 'ok' ? 'accepted' : 'refused');
      if (this.#popup === popup && popup) {
        const owns = this.#ownedFocus(popup.element); this.#hidePopup();
        if (moving && owns && popup.trigger.isConnected) popup.trigger.focus({ preventScroll: true });
      }
      this.#scheduleRefresh();
    }, () => this.#closeHost(pending, 'destroyed'));
    this.#emit(Object.freeze({ status: 'submitted', action: actionId, submission: result.submission, focus: result.focus }));
  }
  #triggerBounds(control: Control, item: UiHostAction, pending: Pending, returning = false) {
    const options = this.#options;
    if (!options || this.#destroyed || pending.closed || !pending.scope.isConnected || !options.editorElement.isConnected) return null;
    if (returning ? this.#pending || !this.#ownedFocus(pending.scope) : this.#pending !== pending || pending.claimed) return null;
    const toolbar = control.scope === 'toolbar', panel = toolbar ? this.#toolbar : this.#gutter;
    const slot = toolbar ? options.slots.toolbar : options.slots.gutter;
    const button = control.button;
    if (control.action !== item || !control.availability.available || !button.isConnected || button.ownerDocument !== this.#document
      || panel.parentElement !== slot || button.parentElement !== panel || button.matches(':disabled') || button.closest('[inert]')
      || this.#window.getComputedStyle(button).visibility !== 'visible') return null;
    const { left, top, right, bottom, width, height } = button.getBoundingClientRect();
    if (![left, top, right, bottom, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
    // Cancellation consumes the request. Only the original session and stamp
    // may receive synchronous focus, before handing control back to the host.
    const status = options.editor.hostRequests.status(returning ? undefined : pending.request);
    if (status.status !== 'available' || !same(status.stamp, pending.context.state.stamp)
      || !same(status.context, pending.context.context)) return null;
    return Object.freeze({ left, top, right, bottom, width, height });
  }
  #openHost(item: UiHostAction, pending: Pending, control: Control): void {
    const definition = host(item)!;
    pending.action = item.id; pending.abort = new AbortController();
    try {
      const trigger = Object.freeze({
        bounds: () => this.#triggerBounds(control, item, pending),
        cancelAndFocus: () => this.#cancelHost(pending, () => {
          if (!this.#triggerBounds(control, item, pending, true)) return;
          if (control.scope === 'toolbar') this.#rove([...this.#toolbarControls.values()], control);
          control.button.focus({ preventScroll: true });
        }),
      });
      const close = this.#callback(() => definition.open(Object.freeze({ context: pending.context, signal: pending.abort!.signal, trigger,
        accept: (value: UiJson) => this.#acceptHost(item, pending, value), cancel: () => this.#cancelHost(pending) })));
      if (typeof close !== 'function') throw new UiError('ui.callback_failed');
      pending.close = close;
      if (this.#destroyed || pending.closed) { pending.close = null; close(pending.closed ?? 'destroyed'); }
    } catch (error) { const result = this.#error(error, item.id); this.#show(result); this.#emit(result); if (!pending.claimed) this.#releasePending('refused'); }
  }
  #acceptHost(item: UiHostAction, pending: Pending, value: unknown): void {
    if (this.#destroyed || pending.claimed || this.#pending !== pending) return;
    // Claim UI acceptance before traversing host-owned result data or callbacks.
    pending.claimed = true;
    try {
      const copied = json(value), result = this.#callback(() => host(item)!.command(pending.context, copied));
      const owned = unavailable(result) ?? command(result);
      if ('status' in owned) {
        this.#setStatus(owned.message[this.#locale]); this.#emit(failure('ui.unavailable', item.id)); this.#releasePending('refused'); return;
      }
      if (this.#destroyed || this.#pending !== pending) return;
      const availability = this.#availability(owned, pending.context);
      if (!availability.available) {
        const stale = !same(pending.context.context, this.#options!.editor.context()) || !same(pending.context.state.stamp, this.#options!.editor.capture());
        this.#setStatus(stale ? label('staleDialog', this.#locale) : availability.reason || label('unavailable', this.#locale));
        this.#emit(availability.failure ?? failure('ui.unavailable', item.id)); this.#releasePending('refused'); return;
      }
      pending.claimed = false; this.#complete(pending, item.id, owned, false);
    } catch (error) { const result = this.#error(error, item.id); this.#show(result); this.#emit(result); this.#releasePending('refused'); }
  }
  #cancelHost(pending: Pending, returnToTrigger?: () => void): void {
    if (this.#destroyed || pending.claimed || this.#pending !== pending) return;
    const owned = this.#ownedFocus(pending.scope); pending.claimed = true; this.#pending = null;
    const result = this.#options!.editor.hostRequests.cancel(pending.request, { focus: owned && !returnToTrigger });
    if (result.status === 'cancelled') {
      if (returnToTrigger && owned && result.restore?.status === 'completed' && result.restore.response.status === 'ok') {
        try { returnToTrigger(); } catch { /* Best effort. Never retry after close or skip host cleanup. */ }
      }
      this.#emit(Object.freeze({ status: 'cancelled', action: pending.action!, restore: result.restore }));
    }
    else { this.#show(result); this.#emit(result); }
    this.#closeHost(pending, 'cancelled');
    if (!returnToTrigger && result.status !== 'cancelled' && owned && this.#document.activeElement === this.#document.body) this.#add.button.focus();
    this.#scheduleRefresh();
  }
  #closeHost(pending: Pending, reason: UiCloseReason): void {
    if (pending.closed) return;
    pending.closed = reason; pending.abort?.abort(); pending.abort = null;
    const close = pending.close; pending.close = null;
    if (close) try { close(reason); } catch { this.#show(failure('ui.callback_failed', pending.action)); }
  }
  #releasePending(reason: UiCloseReason): void {
    const pending = this.#pending; this.#pending = null;
    if (!pending) return;
    this.#options?.editor.hostRequests.release(pending.request); this.#closeHost(pending, reason);
  }
  #cancelPopup(focus: boolean): void {
    const popup = this.#popup; if (!popup || !this.#options) return;
    const pending = popup.pending, owned = this.#ownedFocus(popup.element);
    this.#pending = null; pending.claimed = true;
    const result = this.#options.editor.hostRequests.cancel(pending.request, { focus: popup.kind === 'add' && focus && owned });
    this.#hidePopup();
    if (result.status === 'cancelled') {
      this.#emit(Object.freeze({ status: 'cancelled', action: popup.kind, restore: result.restore }));
      if (owned && (popup.kind === 'move' || !focus) && popup.trigger.isConnected
        && (this.#document.activeElement === this.#document.body || popup.element.contains(this.#document.activeElement))) popup.trigger.focus({ preventScroll: true });
    }
    else { this.#show(result); this.#emit(result); if (focus && owned && this.#document.activeElement === this.#document.body) this.#add.button.focus(); }
  }
  #hidePopup(): void {
    const popup = this.#popup; this.#popup = null;
    if (popup) { popup.element.hidden = true; popup.trigger.setAttribute('aria-expanded', 'false'); popup.element.replaceChildren(); }
  }
  #track<T>(promise: Promise<T>, callback: (value: T) => void, dispose: () => void): void {
    const task: Task = { done: value => callback(value as T), dispose }; this.#tasks.add(task);
    void promise.then(value => {
      try { task.done?.(value); } catch { if (!this.#destroyed) this.#show(failure('ui.callback_failed')); }
      finally { task.done = null; task.dispose = null; this.#tasks.delete(task); this.#finishDisposal(); }
    }, () => {
      try { if (!this.#destroyed) this.#show(failure('ui.callback_failed')); task.dispose?.(); }
      finally { task.done = null; task.dispose = null; this.#tasks.delete(task); this.#finishDisposal(); }
    });
  }
  #retireCountRequest(): void {
    if (this.#countRequest) this.#countRequest.deliver = null;
    this.#countRequest = null;
  }
  /** Committed document only. An open IME composition is not a finished count. */
  #measureCounts(): void {
    if (this.#destroyed || !this.#textStats || !this.#counts || !this.#options) return;
    if (this.#statsComposing) return;
    const editor = this.#options.editor;
    const stamp = editor.capture();
    if (!stamp) { this.#retireCountRequest(); this.#paintUnavailable(null); return; }
    const documentKey = countDocumentKey(stamp);
    if (this.#shown?.documentKey === documentKey || this.#countRequest?.documentKey === documentKey) return;
    this.#retireCountRequest();
    const request: CountRequest = { documentKey, deliver: null };
    this.#countRequest = request;
    try {
      const submission = editor.submit({ kind: 'snapshot', stamp, max_bytes: 16_777_216 });
      if (submission.status === 'queued') {
        this.#paintPending();
        const watched = submission.completion.then(
          response => this.#finishSnapshot(request, response, editor),
          () => this.#applyReply(request, null),
        );
        this.#track(watched, () => {}, () => {});
        return;
      }
      this.#finishSnapshot(request, submission.status === 'completed' ? submission.response : submission, editor);
    } catch {
      this.#applyReply(request, null);
    }
  }
  #finishSnapshot(request: CountRequest, response: { readonly status?: string; readonly value?: { readonly kind?: string; readonly handle?: string; readonly canonical_json?: string }; readonly diagnostic?: { readonly code?: string } }, editor: MountedEditor): void {
    const value = response.value;
    if (response.status !== 'ok' || value?.kind !== 'snapshot' || typeof value.handle !== 'string' || typeof value.canonical_json !== 'string') {
      if (typeof value?.handle === 'string') this.#releaseSnapshot(value.handle, editor);
      if (request !== this.#countRequest) return;
      const code = response.diagnostic?.code ?? '';
      if (code.includes('composition') || code === 'dom.busy' || code === 'dom.not_ready') {
        this.#retireCountRequest();
        this.#paintPending();
        return;
      }
      this.#applyReply(request, null);
      return;
    }
    if (!this.#releaseSnapshot(value.handle, editor)) {
      this.#applyReply(request, null);
      return;
    }
    if (request !== this.#countRequest || !this.#textStats) return;
    const stamp = editor.capture();
    if (!stamp || countDocumentKey(stamp) !== request.documentKey || this.#statsComposing) {
      this.#retireCountRequest();
      return;
    }
    try {
      const reply = this.#textStats.project(new TextEncoder().encode(value.canonical_json));
      if (reply && 'then' in reply && typeof reply.then === 'function') {
        if (request === this.#countRequest) {
          this.#paintPending();
          request.deliver = next => this.#applyReply(request, next);
        }
        observeProjection(request, reply);
        return;
      }
      this.#applyReply(request, reply);
    } catch { this.#applyReply(request, null); }
  }
  #releaseSnapshot(handle: string, editor: MountedEditor): boolean {
    this.#openSnapshot = handle;
    try {
      const submission = editor.submit({ kind: 'release_snapshot', handle });
      if (submission.status === 'queued') {
        this.#track(submission.completion.then(response => {
          if (response.status === 'ok' && response.value.kind === 'released' && this.#openSnapshot === handle) this.#openSnapshot = null;
        }), () => {}, () => {});
        return false;
      }
      if (submission.status === 'completed' && submission.response.status === 'ok' && submission.response.value.kind === 'released') {
        if (this.#openSnapshot === handle) this.#openSnapshot = null;
        return true;
      }
    } catch { /* The handle stays recorded so destroy can release it. */ }
    return false;
  }
  #applyReply(request: CountRequest, reply: unknown): void {
    if (request !== this.#countRequest) return;
    this.#retireCountRequest();
    if (this.#statsComposing) return;
    const { documentKey } = request;
    const current = this.#options?.editor.capture();
    if (!current) { this.#paintUnavailable(null); return; }
    if (countDocumentKey(current) !== documentKey) return;
    let counts;
    try { counts = documentCountsFromReply(reply); }
    catch { this.#paintUnavailable(documentKey); return; }
    if (!counts) { this.#paintUnavailable(documentKey); return; }
    this.#paintReady(documentKey, counts.wordCount, counts.characterCount);
  }
  #repaintCounts(): void {
    const shown = this.#shown;
    if (this.#destroyed) return;
    if (!shown) { this.#paintPending(); return; }
    if (shown.kind === 'ready') this.#paintReady(shown.documentKey, shown.words, shown.characters);
    else this.#paintUnavailable(shown.documentKey);
  }
  #paintPending(): void {
    const el = this.#counts;
    if (!el || this.#destroyed) return;
    this.#shown = null;
    const text = this.#locale === 'ru' ? 'Подсчёт…' : 'Counting…';
    if (el.textContent !== text) el.textContent = text;
    el.setAttribute('aria-label', text);
    delete el.dataset.words;
    delete el.dataset.characters;
    el.dataset.state = 'pending';
    el.setAttribute('aria-busy', 'true');
    this.#paintWordGoal();
  }
  #paintUnavailable(documentKey: string | null): void {
    const el = this.#counts;
    if (!el || this.#destroyed) return;
    const text = documentCountUnavailable(this.#locale);
    this.#shown = { documentKey, kind: 'unavailable' };
    if (el.textContent !== text) el.textContent = text;
    el.setAttribute('aria-label', text);
    delete el.dataset.words;
    delete el.dataset.characters;
    el.dataset.state = 'unavailable';
    el.removeAttribute('aria-busy');
    this.#paintWordGoal();
  }
  #paintReady(documentKey: string, words: number, characters: number): void {
    const el = this.#counts;
    if (!el || this.#destroyed) return;
    const text = formatDocumentCounts(this.#locale, { wordCount: words, characterCount: characters });
    this.#shown = { documentKey, kind: 'ready', words, characters };
    if (el.textContent !== text) el.textContent = text;
    el.setAttribute('aria-label', text);
    el.dataset.words = String(words);
    el.dataset.characters = String(characters);
    el.dataset.state = 'ready';
    el.removeAttribute('aria-busy');
    this.#paintWordGoal();
  }
  /** Present only when the host opts in. Absent: the counter surface is unchanged. */
  #mountWordGoal(goal: UiWordGoal | undefined): void {
    if (!goal) return;
    const words = goal.words ?? null;
    const editable = goal.editable === true;
    if (!editable && words === null) return;
    this.#wordGoal = words;
    this.#wordGoalEditable = editable;
    this.#wordGoalOnChange = goal.onChange ?? null;
    const root = this.#node('div', 'kw-ui-word-goal');
    root.dataset.editorUiWordGoal = 'document';
    root.dataset.state = 'none';
    root.dataset.announced = '0';
    const progress = this.#node('div', 'kw-ui-word-goal-progress');
    progress.dataset.editorUiWordGoalProgress = 'document';
    progress.setAttribute('role', 'progressbar');
    progress.tabIndex = -1;
    progress.hidden = true;
    const meter = this.#node('span', 'kw-ui-word-goal-meter');
    meter.setAttribute('aria-hidden', 'true');
    const fill = this.#node('span', '');
    fill.dataset.editorUiWordGoalFill = 'document';
    meter.append(fill);
    const sentence = this.#node('span', '');
    sentence.dataset.editorUiWordGoalText = 'document';
    progress.append(meter, sentence);
    const live = this.#node('div', 'kw-ui-word-goal-live');
    live.dataset.editorUiWordGoalLive = 'document';
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    root.append(progress, live);
    if (editable) {
      const field = this.#node('div', 'kw-ui-word-goal-field');
      const inputId = `${this.#prefix}-word-goal`;
      const errorId = `${this.#prefix}-word-goal-error`;
      const fieldLabel = this.#node('label', 'kw-ui-word-goal-label');
      fieldLabel.htmlFor = inputId;
      const input = this.#node('input', '');
      input.id = inputId;
      input.type = 'text';
      input.inputMode = 'numeric';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.dataset.editorUiWordGoalInput = 'document';
      if (words !== null) input.value = String(words);
      const commit = this.#node('button', 'kw-ui-word-goal-button');
      commit.type = 'button';
      bindActionIcon(commit, 'word-goal-commit', this.#options!.icons);
      commit.tabIndex = 0;
      commit.dataset.editorUiWordGoalCommit = 'document';
      const clear = this.#node('button', 'kw-ui-word-goal-button');
      clear.type = 'button';
      bindActionIcon(clear, 'word-goal-clear', this.#options!.icons);
      clear.tabIndex = 0;
      clear.dataset.editorUiWordGoalClear = 'document';
      clear.hidden = words === null;
      const error = this.#node('p', 'kw-ui-word-goal-error');
      error.id = errorId;
      error.dataset.editorUiWordGoalError = 'document';
      error.setAttribute('role', 'alert');
      field.append(fieldLabel, input, commit, clear);
      root.append(field, error);
      this.#goalLabel = fieldLabel; this.#goalInput = input; this.#goalCommit = commit; this.#goalClear = clear; this.#goalError = error;
      this.#listen(input, 'keydown', event => {
        const key = event as KeyboardEvent;
        if (key.key !== 'Enter' || key.altKey || key.ctrlKey || key.metaKey || key.shiftKey || key.isComposing || key.repeat) return;
        key.preventDefault();
        this.#commitWordGoal();
      });
      this.#listen(commit, 'click', event => { event.preventDefault(); this.#commitWordGoal(); });
      this.#listen(clear, 'click', event => { event.preventDefault(); this.#clearWordGoal(); });
    }
    this.#goalRoot = root; this.#goalProgress = progress; this.#goalLive = live; this.#goalFill = fill;
    this.#entry.append(root);
    this.#paintWordGoalLabels();
  }
  #paintWordGoalLabels(): void {
    if (!this.#goalRoot || this.#destroyed) return;
    this.#goalRoot.lang = this.#locale;
    if (this.#goalLabel) {
      const text = wordGoalFieldLabel(this.#locale);
      if (this.#goalLabel.textContent !== text) this.#goalLabel.textContent = text;
    }
    if (this.#goalClear) {
      const text = wordGoalClearLabel(this.#locale);
      setActionLabel(this.#goalClear, text);
    }
    if (this.#goalRejection && this.#goalError) {
      const text = formatWordGoalRejection(this.#locale, this.#goalRejection);
      if (this.#goalError.textContent !== text) this.#goalError.textContent = text;
    }
    this.#syncWordGoalControls();
  }
  #syncWordGoalControls(): void {
    const commit = this.#goalCommit;
    if (!commit) return;
    const text = this.#wordGoal === null ? wordGoalSetLabel(this.#locale) : wordGoalChangeLabel(this.#locale);
    setActionLabel(commit, text);
    if (this.#goalClear) this.#goalClear.hidden = this.#wordGoal === null;
  }
  #showWordGoalError(reason: WordGoalRejection): void {
    this.#goalRejection = reason;
    this.#paintWordGoalLabels();
    this.#goalInput?.setAttribute('aria-invalid', 'true');
    if (this.#goalInput && this.#goalError) this.#goalInput.setAttribute('aria-describedby', this.#goalError.id);
  }
  #clearWordGoalError(): void {
    this.#goalRejection = null;
    if (this.#goalError && this.#goalError.textContent !== '') this.#goalError.textContent = '';
    this.#goalInput?.removeAttribute('aria-invalid');
    this.#goalInput?.removeAttribute('aria-describedby');
  }
  #notifyWordGoal(words: number | null): void {
    const notify = this.#wordGoalOnChange;
    if (!notify) return;
    try { notify(words); }
    catch { if (!this.#destroyed) this.#show(failure('ui.callback_failed')); }
  }
  #commitWordGoal(): void {
    if (!this.#wordGoalEditable || !this.#goalInput || this.#destroyed) return;
    const result = commitWordGoal(this.#wordGoal, this.#goalInput.value);
    if (!result.ok) { this.#showWordGoalError(result.reason); return; }
    this.#clearWordGoalError();
    this.#goalInput.value = String(result.words);
    if (result.words === this.#wordGoal) return;
    this.#wordGoal = result.words;
    this.#paintWordGoal();
    this.#notifyWordGoal(result.words);
  }
  #clearWordGoal(): void {
    if (!this.#wordGoalEditable || this.#destroyed || this.#wordGoal === null) return;
    this.#clearWordGoalError();
    this.#wordGoal = null;
    if (this.#goalInput) this.#goalInput.value = '';
    this.#paintWordGoal();
    this.#notifyWordGoal(null);
  }
  #paintWordGoal(): void {
    const root = this.#goalRoot;
    if (!root || this.#destroyed) return;
    this.#paintWordGoalLabels();
    const goal = this.#wordGoal;
    const words = this.#shown?.kind === 'ready' ? this.#shown.words : null;
    const progress = this.#goalProgress;
    if (goal === null || words === null) {
      if (goal === null) this.#goalReached = false;
      if (this.#goalLive && this.#goalLive.textContent !== '') this.#goalLive.textContent = '';
      if (progress) {
        progress.hidden = true;
        progress.tabIndex = -1;
        progress.removeAttribute('aria-valuemin');
        progress.removeAttribute('aria-valuenow');
        progress.removeAttribute('aria-valuemax');
        progress.removeAttribute('aria-valuetext');
        progress.removeAttribute('aria-label');
      }
      delete root.dataset.words;
      delete root.dataset.goal;
      root.dataset.state = goal !== null ? 'pending' : 'none';
      const sentence = progress?.querySelector('[data-editor-ui-word-goal-text]');
      if (sentence && sentence.textContent !== '') sentence.textContent = '';
      return;
    }
    const sentence = formatWordGoalProgress(this.#locale, words, goal);
    const decision = nextWordGoalAnnouncement(this.#goalReached, words, goal, this.#locale);
    root.dataset.state = words < goal ? 'below' : words === goal ? 'met' : 'over';
    root.dataset.words = String(words);
    root.dataset.goal = String(goal);
    if (progress) {
      progress.hidden = false;
      progress.tabIndex = 0;
      progress.setAttribute('aria-valuemin', '0');
      progress.setAttribute('aria-valuemax', String(goal));
      progress.setAttribute('aria-valuenow', String(Math.min(words, goal)));
      progress.setAttribute('aria-valuetext', sentence);
      progress.setAttribute('aria-label', wordGoalProgressName(this.#locale));
      const text = progress.querySelector('[data-editor-ui-word-goal-text]');
      if (text && text.textContent !== sentence) text.textContent = sentence;
    }
    if (this.#goalFill) {
      const width = `${Math.min(100, (words / goal) * 100)}%`;
      if (this.#goalFill.style.width !== width) this.#goalFill.style.width = width;
    }
    if (decision.text && this.#goalLive && this.#goalLive.textContent !== decision.text) {
      this.#goalLive.textContent = decision.text;
      root.dataset.announced = String(Number(root.dataset.announced ?? '0') + 1);
    } else if (!decision.announced && this.#goalLive && this.#goalLive.textContent !== '') {
      this.#goalLive.textContent = '';
    }
    this.#goalReached = decision.announced;
  }
  setLocale(locale: UiLocale): void {
    if (this.#destroyed) return;
    if (locale !== 'ru' && locale !== 'en') { this.#show(failure('ui.invalid_options')); return; }
    this.#drag?.cancel(); this.#locale = locale; this.#labels(); this.#repaintCounts(); this.#scheduleRefresh();
    // Keep the focused button and captured request. Translation never reruns a host factory.
    if (this.#statusMessage) this.#status.textContent = this.#statusMessage[locale];
    if (this.#popup && !this.#popup.controls.length && this.#popup.element.firstElementChild) {
      this.#popup.element.firstElementChild.textContent = label('empty', locale);
    }
    for (const control of this.#popup?.controls ?? []) {
      const text = (control.choice ?? control.action)?.label[locale];
      if (text) setActionLabel(control.button, text);
      const value = control.availability;
      if (value.reason) {
        value.reason = value.message?.[locale] ?? (value.failure ? this.#reason(value.failure)
          : value.diagnostic ? unavailableReason(value.diagnostic, locale) : label('unavailable', locale));
        this.#drawAvailability(control);
      }
    }
  }
  setInteractionMode(mode: InteractionMode): ReturnType<MountedEditor['setInteractionMode']> {
    if (!this.#options || this.#destroyed) return { status: 'dom_refused', diagnostic: { code: 'dom.disposed', phase: 'mode', stamp: null, node: null, typeId: null, publication: 'none' } };
    this.#drag?.cancel(); const result = this.#options.editor.setInteractionMode(mode); this.#releasePending('invalidated'); this.#hidePopup(); this.#slash?.retire(); this.#scheduleRefresh(); return result;
  }
  refresh(): void {
    // Hosts can change geometry outside the slots observed by the UI.
    if (!this.#rendering) this.#findOwner?.viewportChanged('refresh');
    this.#scheduleRefresh();
  }
  #scheduleRefresh(): void {
    if (this.#destroyed || !this.#initialized || this.#raf !== null) return;
    if (this.#drag?.active) {
      this.#drag.check();
      this.#findOwner?.scheduleHighlightUpdate();
      return;
    }
    this.#raf = this.#window.requestAnimationFrame(() => {
      this.#raf = null; if (this.#followupFrames > 0) this.#followupFrames--;
      this.#update(true); if (this.#followupFrames > 0) this.#scheduleRefresh();
    });
  }
  resources(): ReturnType<EditorUi['resources']> {
    const slash = this.#slash?.resources(), drag = this.#drag?.resources();
    return Object.freeze({ listeners: this.#removals.length + (slash?.listeners ?? 0) + (drag?.listeners ?? 0) + (this.#findOwner?.listeners() ?? 0) + (this.#focusOwner?.listeners() ?? 0) + (this.#typewriterOwner?.listeners() ?? 0) + (this.#outlineOwner?.listeners() ?? 0), observers: (this.#observer ? 1 : 0) + (this.#documentObserver ? 1 : 0) + (this.#focusOwner?.observers() ?? 0) + (this.#findOwner ? 1 : 0), animationFrames: (this.#raf === null ? 0 : 1) + (drag?.animationFrames ?? 0) + (this.#typewriterOwner?.animationFrames() ?? 0) + (this.#outlineOwner?.animationFrames() ?? 0) + (this.#findOwner?.animationFrames() ?? 0),
      subscriptions: (this.#subscription ? 1 : 0) + (slash?.subscriptions ?? 0), hostRequests: (this.#pending ? 1 : 0) + (slash?.hostRequests ?? 0) + (drag?.hostRequests ?? 0), continuations: this.#tasks.size + (this.#countRequest?.deliver ? 1 : 0) + (slash?.continuations ?? 0) + (drag?.continuations ?? 0),
      dragGestures: drag?.dragGestures ?? 0, pointerCaptures: drag?.pointerCaptures ?? 0 });
  }
  #disposeDrag(): void {
    const owner = this.#drag; this.#drag = null;
    if (owner) this.#track(owner.destroy(), () => {}, () => {});
  }
  // A host can attach the UI before enabling editing. Subscribe on the first
  // editable refresh, keeping the toolbar available in read-only views.
  #inputModeBlocked(): boolean {
    const status = this.#options!.editor.hostRequests.status();
    return status.status === 'dom_refused'
      && (status.diagnostic.code === 'dom.mode_blocked' || status.diagnostic.code === 'dom.native_read_only');
  }
  #disposeSlash(): void {
    const owner = this.#slash; this.#slash = null;
    if (owner) this.#track(owner.destroy(),()=>{},()=>{});
  }
  #finishDisposal(): void { if (this.#destroyed && !this.#tasks.size) for (const resolve of this.#settle.splice(0)) resolve(); }
  destroy(): ReturnType<EditorUi['destroy']> {
    if (!this.#destroyed) {
      this.#destroyed = true; this.#onResult = undefined; this.#retireCountRequest(); this.#textStats = null;
      this.#wordGoalOnChange = null;
      const handle = this.#openSnapshot; this.#openSnapshot = null;
      if (handle && this.#options) { try { this.#options.editor.submit({ kind: 'release_snapshot', handle }); } catch { /* Destroy still drops the UI even if the session already refused the handle. */ } }
      if (this.#raf !== null) this.#window.cancelAnimationFrame(this.#raf); this.#raf = null; this.#followupFrames = 0;
      this.#releasePending('destroyed'); this.#hidePopup();
      this.#disposeSlash();
      this.#disposeDrag();
      this.#findOwner?.destroy(); this.#findOwner = null;
      this.#focusOwner?.destroy(); this.#focusOwner = null;
      this.#typewriterOwner?.destroy(); this.#typewriterOwner = null;
      this.#outlineOwner?.destroy(); this.#outlineOwner = null;
      for (const task of this.#tasks) { task.done = null; task.dispose?.(); task.dispose = null; }
      this.#documentObserver?.disconnect(); this.#documentObserver = null;
      this.#subscription?.(); this.#subscription = null; this.#observer?.disconnect(); this.#observer = null;
      for (const remove of this.#removals.splice(0)) remove();
      this.#leaveReason(true); this.#leaveReason(false);
      this.#toolbar.remove(); this.#gutter.remove(); this.#entry.remove();
      this.#toolbarControls.clear(); this.#blockControls.clear(); this.#profile = null; this.#profileContext = null; this.#context = null;
      this.#options = null; this.#pointer = null; this.#hover = null;
    }
    return Object.freeze({ status: 'destroy_requested', settled: new Promise<void>(resolve => { this.#settle.push(resolve); this.#finishDisposal(); }) });
  }
}

export function createEditorUi(configuration: UiOptions): EditorUi | UiFailure {
  try { return new Ui(options(configuration)); }
  catch { return failure('ui.invalid_options'); }
}
