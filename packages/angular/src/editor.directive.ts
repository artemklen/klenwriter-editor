// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import {
  DestroyRef, Directive, ElementRef, afterNextRender, afterRenderEffect, inject, input, isDevMode, output, signal, untracked,
} from '@angular/core';
import type { OnChanges, OutputEmitterRef, SimpleChanges } from '@angular/core';
import { mountEditor } from '@klenwriter/editor-dom';
import type {
  DomRefusal, InteractionMode, MountedEditor, MountedReady, MountEditorInput, MountEditorOptions, SelectionReadFailure,
} from '@klenwriter/editor-dom';

export type KlenwriterEditorOptions = Omit<MountEditorOptions, 'element' | 'mode'>;
export type KlenwriterEditorInput = Omit<MountEditorInput, 'element' | 'mode'>;

/** Adapt a plain configuration once. Keep kwEditor and existing view queries typed as before. */
export function createKlenwriterEditorOptions(input: KlenwriterEditorInput): KlenwriterEditorOptions {
  const { editor } = input;
  const { options } = editor;
  const { profile } = options;
  // Existing bindings expose a mutable profile, including each extension descriptor.
  const extensions = profile.extensions.map(extension => ({ ...extension }));
  return {
    ...input,
    editor: { ...editor, options: { ...options, profile: { ...profile, extensions } } },
  };
}

export type KlenwriterEditorRevision = Parameters<Parameters<MountedEditor['subscribe']>[0]>[0];

// Structural subset of editor-ui. A canvas-only Angular app needs no UI package, even for type checking.
export interface KlenwriterEditorUiContext {
  readonly editor: MountedEditor;
  readonly editorElement: HTMLElement;
  readonly slots: Readonly<{ toolbar: HTMLElement; gutter: HTMLElement; entry: HTMLElement }>;
  readonly locale: 'en' | 'ru';
}
type UiFailure = DomRefusal | SelectionReadFailure | Readonly<{
  status: 'ui_refused';
  code: 'ui.invalid_options' | 'ui.unavailable' | 'ui.callback_failed' | 'ui.limit' | 'ui.disposed';
  action: string | null;
}>;
export type KlenwriterEditorUiReady = Readonly<{ status: 'ready' }> | UiFailure;
interface UiHandle {
  readonly ready: Promise<KlenwriterEditorUiReady>;
  setLocale(locale: KlenwriterEditorUiContext['locale']): void;
  setInteractionMode: MountedEditor['setInteractionMode'];
  refresh(): void;
  destroy(): void;
}
export interface KlenwriterEditorUiOptions {
  /** Resolve view queries once when opening the UI, or pass template elements directly. */
  readonly slots: KlenwriterEditorUiContext['slots'] | (() => KlenwriterEditorUiContext['slots']);
  readonly create: (context: KlenwriterEditorUiContext) => UiHandle | UiFailure;
}

@Directive({
  selector: '[kwEditor]', exportAs: 'kwEditor', standalone: true,
  host: { '(compositionstart)': 'cancelModeRetry()', '(compositionend)': 'retryModeAfterComposition()' },
})
export class KlenwriterEditorDirective implements OnChanges {
  /** Creation options are read once. Use the native handle to replace the document explicitly. */
  readonly kwEditor = input.required<KlenwriterEditorOptions>();
  readonly kwEditorMode = input<InteractionMode>();
  /** Creation-only. The first ready editable mode can subscribe to ordinary input for slash commands. */
  readonly kwEditorUi = input<KlenwriterEditorUiOptions>();
  readonly kwEditorLocale = input<KlenwriterEditorUiContext['locale']>('en');
  readonly editorReady = output<MountedReady>();
  readonly editorUiReady = output<KlenwriterEditorUiReady>();
  readonly editorRevision: OutputEmitterRef<KlenwriterEditorRevision> = output<KlenwriterEditorRevision>();
  readonly editorModeResult = output<ReturnType<MountedEditor['setInteractionMode']>>();

  readonly #mounted = signal<MountedEditor | null>(null);
  readonly #element = inject(ElementRef<HTMLElement>).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #owner: MountedEditor | null = null;
  #unsubscribe: (() => void) | null = null;
  #defaultMode: InteractionMode = 'editable';
  #appliedMode: InteractionMode | undefined;
  #modeFrame: number | undefined;
  #started = false;
  #warnedOptions = false;
  #warnedUi = false;
  #pendingUi?: KlenwriterEditorUiOptions;
  #uiFrame: number | undefined;
  #ui: UiHandle | null = null;
  #locale?: KlenwriterEditorUiContext['locale'];

  constructor() {
    afterNextRender({ mixedReadWrite: () => this.#mount() });
    afterRenderEffect({ mixedReadWrite: () => {
      const mounted = this.#mounted(), mode = this.kwEditorMode() ?? this.#defaultMode;
      untracked(() => this.#applyMode(mounted, mode));
    } });
    afterRenderEffect({ mixedReadWrite: () => {
      const locale = this.kwEditorLocale();
      if (this.#ui && this.#locale !== locale) {
        this.#locale = locale;
        untracked(() => this.#ui?.setLocale(locale));
      }
    } });

    this.#destroyRef.onDestroy(() => {
      this.cancelModeRetry();
      this.#cancelUiRetry();
      const owner = this.#owner;
      const ui = this.#ui;
      this.#ui = null;
      this.#pendingUi = undefined;
      this.#owner = null;
      this.#mounted.set(null);
      this.#unsubscribe?.();
      this.#unsubscribe = null;
      // Closing a host dialog must not be able to submit a final edit.
      try { owner?.destroy(); } finally { ui?.destroy(); }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.#started || !isDevMode()) return;
    if (changes['kwEditor'] && !this.#warnedOptions) {
      this.#warnedOptions = true;
      console.warn('[kwEditor] kwEditor is read once. Use mounted().replace(bytes) or recreate the directive.');
    }
    if (changes['kwEditorUi'] && !this.#warnedUi) {
      this.#warnedUi = true;
      console.warn('[kwEditor] kwEditorUi is read once. Bind kwEditorLocale for language changes or recreate the directive.');
    }
  }

  /** The ready SDK handle, retired automatically when Angular destroys the directive. */
  mounted(): MountedEditor | null {
    return this.#mounted();
  }

  /** Call in finally after a direct mounted().replace(), including a refused replacement. */
  refreshUi(): void {
    if (this.#ui) this.#ui.refresh();
    else if (this.#owner) this.#scheduleUi(this.#owner);
  }

  #scheduleUi(editor: MountedEditor): void {
    if (!this.#pendingUi || this.#owner !== editor || this.#mounted() !== editor
      || this.#appliedMode !== 'editable' || this.#uiFrame !== undefined) return;
    // Let output handlers and their microtasks finish before consuming the one-shot factory.
    this.#uiFrame = this.#element.ownerDocument.defaultView?.requestAnimationFrame(() => {
      this.#uiFrame = undefined;
      void this.#startUi(editor);
    });
  }

  #cancelUiRetry(): void {
    if (this.#uiFrame === undefined) return;
    this.#element.ownerDocument.defaultView?.cancelAnimationFrame(this.#uiFrame);
    this.#uiFrame = undefined;
  }

  protected cancelModeRetry(): void {
    if (this.#modeFrame === undefined) return;
    this.#element.ownerDocument.defaultView?.cancelAnimationFrame(this.#modeFrame);
    this.#modeFrame = undefined;
  }

  protected retryModeAfterComposition(): void {
    if (!this.#owner || this.#modeFrame !== undefined || this.#appliedMode === (this.kwEditorMode() ?? this.#defaultMode)) return;
    this.#modeFrame = this.#element.ownerDocument.defaultView?.requestAnimationFrame(() => {
      this.#modeFrame = undefined;
      if (this.#applyMode(this.#mounted(), this.kwEditorMode() ?? this.#defaultMode, true)) {
        this.retryModeAfterComposition();
      }
    });
  }

  #applyMode(mounted: MountedEditor | null, mode: InteractionMode, retry = false): boolean {
    if (!mounted || this.#owner !== mounted || mode === this.#appliedMode) return false;
    // The UI forwards the native transition once and retires any open picker before the output.
    const result = (this.#ui ?? mounted).setInteractionMode(mode);
    if (result.status === 'updated') {
      this.#appliedMode = result.mode;
      if (result.mode !== 'editable') this.#cancelUiRetry();
    }
    const pending = result.status === 'dom_refused' && result.diagnostic.code === 'dom.composition_conflict';
    if (this.#owner === mounted && (!retry || !pending)) this.editorModeResult.emit(result);
    if (result.status === 'updated') this.#scheduleUi(mounted);
    return pending;
  }

  async #startUi(editor: MountedEditor): Promise<void> {
    const options = this.#pendingUi;
    if (!options || this.#owner !== editor || this.#mounted() !== editor
      || this.#disposed(editor) || this.#appliedMode !== 'editable') return;
    // An editorReady listener can start replacing the document before slash can observe input.
    const status = editor.hostRequests.status();
    if (status.status === 'dom_refused'
      && (status.diagnostic.code === 'dom.busy' || status.diagnostic.code === 'dom.composition_conflict')) {
      this.#scheduleUi(editor);
      return;
    }
    this.#pendingUi = undefined;
    if (status.status === 'dom_refused') {
      this.editorUiReady.emit(status);
      return;
    }
    this.#locale = this.kwEditorLocale();
    let result: KlenwriterEditorUiReady;
    try {
      const slots = typeof options.slots === 'function' ? options.slots() : options.slots;
      if (this.#owner !== editor) return;
      const ui = options.create({ editor, editorElement: this.#element, slots, locale: this.#locale });
      if ('ready' in ui) {
        if (this.#owner !== editor) { ui.destroy(); return; }
        this.#ui = ui;
        result = await ui.ready;
      } else {
        result = ui;
      }
    } catch {
      result = { status: 'ui_refused', code: 'ui.callback_failed', action: null };
    }
    if (this.#owner !== editor) return;
    if (result.status === 'ready' && editor.lifecycle !== 'ready') {
      result = { status: 'ui_refused', code: 'ui.unavailable', action: null };
    }
    if (result.status !== 'ready') {
      const ui = this.#ui;
      this.#ui = null;
      ui?.destroy();
    }
    if (this.#owner === editor && !this.#disposed(editor)) this.editorUiReady.emit(result);
  }

  #disposed(editor: MountedEditor): boolean {
    return editor.lifecycle === 'disposing' || editor.lifecycle === 'destroyed';
  }

  #mount(): void {
    const options = this.kwEditor();
    this.#started = true;
    this.#pendingUi = this.kwEditorUi();
    this.#defaultMode = options.editor.options.access === 'read_only' ? 'readOnly' : 'editable';
    this.#appliedMode = this.kwEditorMode() ?? this.#defaultMode;
    const owner = mountEditor({ ...options, element: this.#element, mode: this.#appliedMode });
    if (this.#destroyRef.destroyed) {
      owner.destroy();
      return;
    }
    this.#owner = owner;

    void owner.ready.then(result => {
      if (this.#owner !== owner) return;
      if (result.status === 'ready') {
        this.#applyMode(owner, this.kwEditorMode() ?? this.#defaultMode);
        if (this.#owner !== owner) return;
        const unsubscribe = owner.subscribe(event => {
          if (this.#owner === owner && event.change.kind === 'document') this.editorRevision.emit(event);
        });
        if (typeof unsubscribe === 'function') this.#unsubscribe = unsubscribe;
        this.#mounted.set(owner);
      }
      this.editorReady.emit(result);
      if (result.status === 'ready') this.#scheduleUi(owner);
    });
  }
}
