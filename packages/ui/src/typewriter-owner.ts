// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { bindActionIcon, setActionLabel } from './action-icons.js';
import type { UiLocale } from './types.js';
import {
  caretLineRect, typewriterChord, typewriterLabel, typewriterScroll, typewriterScrollport, typewriterStateLabel,
} from './typewriter.js';

const NAVIGATION = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];

export interface TypewriterOwnerOptions {
  readonly icons: ReadonlyMap<string, string>;
  readonly editorElement: HTMLElement;
  readonly entry: HTMLElement;
  readonly locale: UiLocale;
  readonly enabled: boolean;
  /** Reposition host chrome after the viewport moves. */
  readonly onPlaced?: () => void;
}

/**
 * Opt-in typewriter chrome. Scroll changes stay in the viewport: the document,
 * its bytes, and Undo are never written. Hosts that omit the option never
 * construct this owner, so their scroll stays as it was.
 */
export class TypewriterOwner {
  #editorElement: HTMLElement;
  #document: Document;
  #locale: UiLocale;
  #on: boolean;
  #paused = false;
  #destroyed = false;
  #generation = 0;
  #frame = 0;
  #root: HTMLDivElement;
  #button: HTMLButtonElement;
  #live: HTMLSpanElement;
  #onPlaced: (() => void) | null;
  #removals: (() => void)[] = [];

  constructor(options: TypewriterOwnerOptions) {
    this.#editorElement = options.editorElement;
    this.#document = options.editorElement.ownerDocument;
    this.#locale = options.locale;
    this.#on = options.enabled;
    this.#onPlaced = options.onPlaced ?? null;
    this.#root = this.#document.createElement('div');
    this.#root.className = 'kw-ui-typewriter';
    this.#root.dataset.editorUiTypewriter = '';
    this.#root.dataset.state = this.#on ? 'on' : 'off';
    this.#button = this.#document.createElement('button');
    this.#button.type = 'button';
    this.#button.tabIndex = 0;
    this.#button.className = 'kw-ui-typewriter-button';
    bindActionIcon(this.#button, 'typewriter', options.icons);
    this.#button.dataset.editorUiTypewriterToggle = '';
    this.#button.setAttribute('aria-pressed', String(this.#on));
    this.#button.setAttribute('aria-keyshortcuts', 'Control+Shift+T Meta+Shift+T');
    this.#live = this.#document.createElement('span');
    this.#live.className = 'kw-ui-typewriter-live';
    this.#live.dataset.editorUiTypewriterState = '';
    this.#live.setAttribute('role', 'status');
    this.#live.setAttribute('aria-live', 'polite');
    this.#live.setAttribute('aria-atomic', 'true');
    this.#root.append(this.#button, this.#live);
    options.entry.append(this.#root);
    this.#labels();
    this.#listen(this.#button, 'click', () => this.#toggle());
    this.#listen(this.#editorElement, 'keydown', event => {
      this.#chord(event as KeyboardEvent);
      // Key repeat can move through many lines before the first keyup.
      this.#navigation(event as KeyboardEvent);
    });
    this.#listen(this.#root, 'keydown', event => this.#chord(event as KeyboardEvent));
    this.#listen(this.#editorElement, 'keyup', event => this.#navigation(event as KeyboardEvent));
    this.#listen(this.#editorElement, 'beforeinput', () => this.#arm());
    this.#listen(this.#editorElement, 'input', () => this.#arm());
    this.#listen(this.#editorElement, 'compositionupdate', () => this.#arm());
    this.#listen(this.#editorElement, 'compositionend', () => this.#arm());
    this.#listen(this.#document, 'wheel', event => this.#wheel(event as WheelEvent));
    this.#listen(this.#document, 'pointerdown', event => this.#scrollbar(event as PointerEvent));
    if (this.#on) this.#arm();
  }

  listeners(): number { return this.#removals.length; }

  animationFrames(): number { return this.#frame ? 1 : 0; }

  setLocale(locale: UiLocale): void {
    if (this.#destroyed || locale === this.#locale) return;
    this.#locale = locale;
    this.#labels();
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#cancel();
    for (const remove of this.#removals.splice(0)) remove();
    this.#root.remove();
    this.#onPlaced = null;
  }

  #labels(): void {
    const name = typewriterLabel(this.#locale);
    setActionLabel(this.#button, name);
    if (this.#on || this.#live.textContent) this.#live.textContent = typewriterStateLabel(this.#locale, this.#on);
  }

  #listen(target: EventTarget, name: string, callback: EventListener): void {
    target.addEventListener(name, callback);
    this.#removals.push(() => target.removeEventListener(name, callback));
  }

  #chord(event: KeyboardEvent): void {
    if (this.#destroyed || !typewriterChord(event)) return;
    event.preventDefault();
    this.#toggle();
  }

  #navigation(event: KeyboardEvent): void {
    if (this.#destroyed || !this.#on || event.altKey || event.isComposing) return;
    if (!NAVIGATION.includes(event.key)) return;
    this.#arm();
  }

  #toggle(): void {
    if (this.#destroyed) return;
    this.#on = !this.#on;
    this.#button.setAttribute('aria-pressed', String(this.#on));
    this.#root.dataset.state = this.#on ? 'on' : 'off';
    this.#live.textContent = typewriterStateLabel(this.#locale, this.#on);
    if (this.#on) this.#arm();
    else { this.#paused = true; this.#cancel(); }
  }

  #arm(): void {
    if (this.#destroyed || !this.#on) return;
    this.#paused = false;
    const generation = ++this.#generation;
    this.#step(generation, 3);
  }

  #step(generation: number, left: number): void {
    const view = this.#document.defaultView;
    if (!view || this.#destroyed) return;
    this.#cancel();
    this.#frame = view.requestAnimationFrame(() => {
      this.#frame = 0;
      if (this.#destroyed || generation !== this.#generation || this.#paused || !this.#on) return;
      this.#place();
      if (left > 1) this.#step(generation, left - 1);
    });
  }

  #cancel(): void {
    const view = this.#document.defaultView;
    if (this.#frame && view) view.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #pause(): void {
    this.#paused = true;
    this.#cancel();
  }

  #wheel(event: WheelEvent): void {
    if (this.#destroyed || !this.#on) return;
    const port = typewriterScrollport(this.#editorElement);
    const target = event.target;
    if (!port || !(target instanceof Node) || (target !== port.element && !port.element.contains(target) && !this.#editorElement.contains(target))) return;
    this.#pause();
  }

  #scrollbar(event: PointerEvent): void {
    if (this.#destroyed || !this.#on) return;
    const port = typewriterScrollport(this.#editorElement);
    if (!port || !overScrollbar(port.element, event)) return;
    this.#pause();
  }

  #place(): void {
    if (this.#destroyed || !this.#on || this.#paused) return;
    const port = typewriterScrollport(this.#editorElement);
    const rect = port ? caretLineRect(this.#editorElement) : null;
    const view = this.#document.defaultView;
    if (!port || !rect || !view) return;
    const scrollTop = port.viewport ? view.scrollY : port.element.scrollTop;
    const clientHeight = port.viewport ? view.innerHeight : port.element.clientHeight;
    const caretTop = port.viewport ? rect.top : rect.top - (port.element.getBoundingClientRect().top + port.element.clientTop);
    const placed = typewriterScroll({
      scrollTop,
      maxScroll: port.element.scrollHeight - clientHeight,
      clientHeight,
      caretTop,
      caretHeight: rect.height,
    });
    if (Math.abs(placed.scrollTop - scrollTop) < 0.5) return;
    if (port.viewport) view.scrollTo(view.scrollX, placed.scrollTop);
    else port.element.scrollTop = placed.scrollTop;
    this.#onPlaced?.();
  }
}

function overScrollbar(scroller: HTMLElement, event: PointerEvent): boolean {
  if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
  const rect = scroller.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return false;
  const left = scroller.clientLeft;
  const top = scroller.clientTop;
  return x < left || y < top || x >= left + scroller.clientWidth || y >= top + scroller.clientHeight;
}
