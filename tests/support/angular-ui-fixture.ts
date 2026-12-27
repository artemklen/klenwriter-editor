// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { Component, ElementRef, signal, ViewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { KlenwriterEditorDirective } from '@klenwriter/editor-angular';
import type { KlenwriterEditorOptions, KlenwriterEditorUiContext, KlenwriterEditorUiReady } from '@klenwriter/editor-angular';
import type { InteractionMode, MountedReady } from '@klenwriter/editor-dom';
import { createKwdjUiProfile } from '@klenwriter/editor-kwdj';
import { createEditorUi, type EditorUi, type UiLocale } from '@klenwriter/editor-ui';

@Component({
  imports: [KlenwriterEditorDirective],
  template: `
    @if (mode() === 'editable' || context) { <div #toolbar></div><div #gutter></div> }
    <div id="surface" #binding="kwEditor" aria-label="Document" [kwEditor]="options()" [kwEditorMode]="mode()"
         [kwEditorUi]="{ create: factory(), slots: slots }" [kwEditorLocale]="locale()"
         (editorReady)="nativeReady($event, binding)" (editorUiReady)="controlsReady($event)"
         (editorModeResult)="onMode($event.status)"></div>
    <div #entry></div>
    <output>{{ result()?.status }}</output>
  `,
})
class ControlsHost {
  readonly options = signal<KlenwriterEditorOptions>(null!);
  readonly mode = signal<InteractionMode>('editable');
  readonly locale = signal<UiLocale>('en');
  readonly result = signal<KlenwriterEditorUiReady | null>(null);
  readonly events: string[] = [];
  // This TestBed fixture is bundled without the Angular compiler's signal query transform.
  @ViewChild('toolbar') toolbar!: ElementRef<HTMLElement>;
  @ViewChild('gutter') gutter!: ElementRef<HTMLElement>;
  @ViewChild('entry') entry!: ElementRef<HTMLElement>;
  readonly slots = () => {
    this.events.push('slots');
    return {
      toolbar: this.toolbar.nativeElement, gutter: this.gutter.nativeElement, entry: this.entry.nativeElement,
    };
  };
  lastMode = '';
  modeEvents = 0;
  onReady?: (binding: KlenwriterEditorDirective) => void;
  actionOpenDuringModeUpdate = false;
  onMode(status: string) {
    this.modeEvents++;
    this.lastMode = status;
    this.actionOpenDuringModeUpdate =
      this.context?.slots.entry.querySelector('[data-editor-ui-control=add]')?.getAttribute('aria-expanded') === 'true';
  }
  ui?: EditorUi;
  context?: KlenwriterEditorUiContext;
  readonly create = (context: KlenwriterEditorUiContext) => {
    this.events.push('create');
    this.context = context;
    const ui = createEditorUi({
      ...context,
      profile: () => createKwdjUiProfile(context.editor, { toolbar: ['strong'], insertions: ['heading2'] }),
    });
    if ('ready' in ui) this.ui = ui;
    return ui;
  };
  readonly factory = signal(this.create);
  nativeReady(event: MountedReady, binding: KlenwriterEditorDirective) {
    this.events.push('native:' + event.status);
    if (event.status === 'ready') this.onReady?.(binding);
  }
  controlsReady(event: KlenwriterEditorUiReady) {
    this.events.push('ui:' + event.status);
    this.result.set(event);
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('OSR-359 ' + message);
}
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
async function until(predicate: () => boolean, message: string) {
  for (let i = 0; i < 40 && !predicate(); i++) await frame();
  check(predicate(), message);
}

async function checkCatalogFailure(options: KlenwriterEditorOptions) {
  const wasm = await options.editor.loader!();
  let stamp: unknown;
  // Only the catalog read fails. Keep actual initialization, state, context and disposal.
  class CatalogFailure extends wasm.Session {
    override initialization() {
      const reply = super.initialization();
      stamp = JSON.parse(reply).value.state.stamp;
      return reply;
    }
    override call(json: string) {
      if (JSON.parse(json).kind !== 'catalog') return super.call(json);
      return JSON.stringify({ status: 'fatal', diagnostic: {
        code: 'fixture.native_fatal', path: '/controlled-transport', category: 'transport',
        details: { fixture: 'angular-ui' }, stamp, may_have_committed: false,
      } });
    }
  }
  const fixture = TestBed.createComponent(ControlsHost);
  const host = fixture.componentInstance;
  host.options.set({ ...options, editor: { ...options.editor, loader: async () => ({ ...wasm, Session: CatalogFailure }) } });
  try {
    await until(() => host.context?.editor.lifecycle === 'fatal', 'fatal catalog reply not observed');
    await frame();
    const result = host.result();
    check(result?.status === 'sdk_failure' && result.response.status === 'fatal'
      && result.response.diagnostic.code === 'fixture.native_fatal', 'fatal UI result lost ' + host.events.join());
    check(host.ui && Object.values(host.ui.resources()).every(n => n === 0), 'failed controls remained mounted');
  } finally { fixture.destroy(); }
}

async function checkReplaceOnReady(options: KlenwriterEditorOptions, timing: 'sync' | 'cached' | 'destroy') {
  const fixture = TestBed.createComponent(ControlsHost);
  const host = fixture.componentInstance;
  let release!: () => void;
  const replacement = new Promise<void>(resolve => { release = resolve; });
  let loads = 0;
  host.options.set({ ...options, editor: { ...options.editor, loader: async () => {
    if (++loads === 2) await replacement;
    return options.editor.loader!();
  } } });
  let replaced!: Promise<boolean>;
  let refresh!: () => void;
  host.onReady = binding => {
    const editor = binding.mounted()!;
    refresh = () => binding.refreshUi();
    const replace = () => editor.replace(options.editor.input).then(result =>
      result.status === 'completed' && result.response.status === 'ok');
    replaced = timing === 'cached' ? Promise.resolve().then(replace).finally(refresh) : replace();
  };
  try {
    await until(() => loads === 2, 'replace loader not reached');
    await frame();
    check(host.events.join() === 'native:ready', 'controls consumed during ' + timing + ' replacement ' + host.events.join());
    if (timing === 'destroy') {
      fixture.destroy();
      release();
      await replaced;
      await frame();
      check(host.events.join() === 'native:ready', 'UI started after destroy');
      return;
    }
    release();
    check(await replaced, 'initial replacement failed');
    await until(() => host.result()?.status === 'ready', 'no controls after replacement');
    check(host.events.join() === 'native:ready,slots,create,ui:ready', 'duplicate creation after replacement');
    const editor = host.context!.editor;
    for (const name of ['add', 'move']) {
      const surface = host.context!.editorElement;
      surface.focus();
      getSelection()!.collapse(document.createTreeWalker(surface, NodeFilter.SHOW_TEXT).nextNode(), 1);
      await frame();
      await frame();
      const trigger = fixture.nativeElement.querySelector('[data-editor-ui-control=' + name + ']') as HTMLButtonElement;
      trigger.click();
      await until(() => trigger.getAttribute('aria-expanded') === 'true', 'cannot open ' + name);
      // A refused replacement preserves stamp and selection but retires the popup's request.
      const stamp = editor.capture();
      const result = await editor.replace(new Uint8Array([255]));
      check(result.status === 'dom_refused' && result.diagnostic.code === 'dom.invalid_utf8', 'expected malformed input refusal');
      check(JSON.stringify(editor.capture()) === JSON.stringify(stamp), 'refused replacement changed the document');
      refresh();
      await until(() => trigger.getAttribute('aria-expanded') === 'false' && host.ui?.resources().hostRequests === 0,
        name + ' retained a retired request after refused replacement');
    }
  } finally {
    release();
    if (!fixture.componentRef.hostView.destroyed) fixture.destroy();
  }
}

export async function checkAngularUi(options: KlenwriterEditorOptions, nativeSessions: () => number) {
  await checkCatalogFailure(options);
  for (const timing of ['destroy', 'sync', 'cached'] as const) await checkReplaceOnReady(options, timing);
  check(nativeSessions() === 0, 'initial UI failure or document replacement leaked a session');
  const fixture = TestBed.createComponent(ControlsHost);
  const host = fixture.componentInstance;
  const root = fixture.nativeElement as HTMLElement;
  const loader = options.editor.loader;
  check(loader, 'fixture requires a native loader');
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let loads = 0;
  host.options.set({ ...options, editor: { ...options.editor, loader: async () => {
    loads++;
    await waiting;
    return loader();
  } } });
  try {
    await fixture.whenStable();
    check(loads === 1 && !host.events.length && nativeSessions() === 0, 'mounted before loader');
    host.mode.set('readOnly');
    host.options.set({ ...options, editor: { ...options.editor, loader: () => { throw Error('rebound loader'); } } });
    host.factory.set(() => { throw Error('rebound profile'); });
    host.locale.set('ru');
    await fixture.whenStable();
    release();
    await until(() => host.events.length > 0, 'no editorReady');
    await fixture.whenStable();
    check(host.events.join() === 'native:ready' && !root.querySelector('[role=toolbar]'), 'UI started while read-only');
    host.mode.set('editable');
    await until(() => host.result() !== null, 'missing editorUiReady after editable mode');
    await fixture.whenStable();
    const strong = () => root.querySelector<HTMLButtonElement>('[data-editor-ui-action=strong]');
    const button = strong();
    const surface = root.querySelector<HTMLElement>('#surface');
    check(host.events.join() === 'native:ready,slots,create,ui:ready' && host.context && host.ui && surface,
      'readiness order or factory ' + host.events.join() + ' ' + JSON.stringify(host.result()));
    check(host.context.editorElement === surface && host.context.locale === 'ru' && button?.textContent === 'Полужирный',
      'wrong surface, slots or locale');
    check(root.querySelector('output')?.textContent === 'ready' && nativeSessions() === 1, 'unobservable readiness');
    button.focus();
    host.factory.set(host.create);
    host.options.set(options);
    host.locale.set('en');
    await until(() => strong()?.textContent === 'Bold', 'language did not change');
    check(button === strong() && document.activeElement === button, 'focus or identity lost on locale update');
    surface.focus();
    surface.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    host.mode.set('disabled');
    await fixture.whenStable();
    check(host.lastMode === 'dom_refused' && surface.isContentEditable, 'composition refusal missing');
    const attempts = host.modeEvents;
    host.locale.set('ru');
    await fixture.whenStable();
    check(host.modeEvents === attempts, 'locale change retried the blocked mode transition');
    surface.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await until(() => !surface.isContentEditable && button.getAttribute('aria-disabled') === 'true', 'disabled retry did not update UI');
    host.mode.set('editable');
    await until(() => surface.isContentEditable && button.getAttribute('aria-disabled') === 'false', 'editable UI not refreshed');
    surface.focus();
    const add = host.context.slots.entry.querySelector<HTMLButtonElement>('[data-editor-ui-control=add]');
    add?.click();
    await until(() => add?.getAttribute('aria-expanded') === 'true', 'Add did not open');
    host.mode.set('readOnly');
    await fixture.whenStable();
    check(!host.actionOpenDuringModeUpdate && add?.getAttribute('aria-expanded') === 'false',
      'a retired picker remained open during the mode result');
    check(strong() === button && loads === 1 && host.events.join() === 'native:ready,slots,create,ui:ready', 'remounted after input change');
    check(root.querySelectorAll('[role=toolbar]').length === 1, 'duplicate toolbar');
  } finally {
    release();
    fixture.destroy();
  }
  // Teardown detaches synchronously. Drag and slash settle their continuations asynchronously.
  check(host.ui?.resources().listeners === 0 && host.context, 'UI listeners leaked');
  check(Object.values(host.context.slots).every(slot => !slot.childNodes.length), 'slots not emptied');
  await until(() => Object.values(host.ui!.resources()).every(value => value === 0), 'UI resources leaked');
  check(nativeSessions() === 0, 'session leaked');

  const refused = TestBed.createComponent(ControlsHost);
  const refusedHost = refused.componentInstance;
  refusedHost.options.set({ ...options, editor: { ...options.editor, input: new TextEncoder().encode('{}') } });
  try {
    await until(() => refusedHost.events.length > 0, 'no readiness on refused document');
    await frame();
    check(refusedHost.events.join() === 'native:sdk_failure' && nativeSessions() === 0,
      'refused document created UI or emitted UI readiness');
  } finally {
    refused.destroy();
  }

  for (const kind of ['invalid slots', 'throw', 'invalid profile', 'destroy in factory', 'destroy before ui.ready'] as const) {
    const fixture = TestBed.createComponent(ControlsHost);
    const host = fixture.componentInstance;
    host.options.set(options);
    let destroyed = false;
    host.factory.set(context => {
      if (kind === 'throw') throw Error('Host failed');
      if (kind === 'invalid slots') return host.create({ ...context, slots: { ...context.slots, entry: context.editorElement } });
      if (kind === 'invalid profile') {
        const ui = createEditorUi({ ...context, profile: () => { throw Error('Profile failed'); } });
        if ('ready' in ui) host.ui = ui;
        return ui;
      }
      const ui = host.create(context);
      const destroy = () => { destroyed = true; fixture.destroy(); };
      if (kind === 'destroy in factory') destroy();
      else queueMicrotask(destroy);
      return ui;
    });
    try {
      await until(() => destroyed || host.result() !== null, 'no result for ' + kind);
      await frame();
      if (destroyed) {
        check(host.ui && !host.result() && nativeSessions() === 0, 'late UI event or session leak for ' + kind);
      } else {
        const result = host.result();
        check(result?.status === 'ui_refused' && result.code === (kind === 'invalid slots' ? 'ui.invalid_options' : 'ui.callback_failed'),
          'incorrect refusal for ' + kind + ': ' + JSON.stringify(result));
        check(host.events[0] === 'native:ready' && nativeSessions() === 1, 'UI refusal retired native editor');
        check(!fixture.nativeElement.querySelector('[role=toolbar]'), 'failed UI still attached');
      }
      if (host.ui) check(Object.values(host.ui.resources()).every(value => value === 0), 'UI leak for ' + kind);
    } finally {
      if (!destroyed) fixture.destroy();
    }
    check(nativeSessions() === 0, 'native leak for ' + kind);
  }
}
