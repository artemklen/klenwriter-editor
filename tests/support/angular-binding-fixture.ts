// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import '@angular/compiler';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { createKlenwriterEditorOptions, KlenwriterEditorDirective } from '@klenwriter/editor-angular';
import type { KlenwriterEditorOptions, KlenwriterEditorRevision } from '@klenwriter/editor-angular';
import type { InteractionMode, MountedEditor, MountedReady } from '@klenwriter/editor-dom';
import { kwdjCommand } from '@klenwriter/editor-kwdj';
import { kwdjBasicRenderers } from '@klenwriter/editor-kwdj/dom';
import { loadSdkV2, sdkBuildId } from '@klenwriter/editor-sdk';
import type { LazyWasmLoaderV2 } from '@klenwriter/editor-sdk';
import { checkAngularUi } from './angular-ui-fixture.js';

@Component({
  imports: [KlenwriterEditorDirective],
  template: `
    <div #editor id="editor" aria-label="Angular editor" [kwEditor]="options()" [kwEditorMode]="mode()"
         (editorReady)="onReady($event, editor)" (editorModeResult)="onMode($event)"
         (editorRevision)="onRevision($event)"></div>
    <output id="ready">{{ ready()?.status }}</output>
    <output id="mode">{{ modeResult() }}</output>
    <output id="revision">{{ revision()?.after?.revision }}</output>
  `,
})
class AngularEditorHost {
  readonly options = signal<KlenwriterEditorOptions>(null!);
  readonly mode = signal<InteractionMode>('readOnly');
  readonly ready = signal<MountedReady | null>(null);
  readonly modeResult = signal('');
  readonly revision = signal<KlenwriterEditorRevision | null>(null);
  readonly revisions: KlenwriterEditorRevision[] = [];
  readonly autosaveRequests: string[] = [];
  readonly readyResult = deferred<MountedReady>();
  readyEvents = 0;
  modeOnReady: string | null = null;

  onReady(result: MountedReady, element: HTMLElement): void {
    this.readyEvents += 1;
    this.modeOnReady = element.getAttribute('aria-disabled');
    this.ready.set(result);
    this.readyResult.resolve(result);
  }

  onMode(result: ReturnType<MountedEditor['setInteractionMode']>): void {
    this.modeResult.set(result.status === 'updated' ? result.mode : result.diagnostic.code);
  }

  onRevision(event: KlenwriterEditorRevision): void {
    this.revisions.push(event);
    this.revision.set(event);
    // The chapter host schedules autosave only on a document revision.
    queueMicrotask(() => this.autosaveRequests.push(event.after.revision));
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function documentBytes(text: string, schemaVersion = 1): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({
    content: [{ content: [{ text, type: 'text' }], type: 'paragraph' }],
    profile: 'prose', schema: 'klenwriter.document', schema_version: schemaVersion,
  }));
}

export async function runAngularBindingProbe(load: LazyWasmLoaderV2 = () => loadSdkV2()) {
  check(!('Zone' in globalThis), 'The Angular binding test must run without Zone.js');
  const [wasm, registryJson] = await Promise.all([
    load(),
    fetch('/kwdj-registry.json').then(async response => {
      check(response.ok, 'The KWDJ browser fixture is unavailable');
      return await response.text();
    }),
  ]);
  const { promise: mountLoader, resolve: releaseMount } = deferred<typeof wasm>();
  const nativeSessions = () => (JSON.parse(wasm.resourceCounts()) as { sessions: number }).sessions;
  const options: KlenwriterEditorOptions = createKlenwriterEditorOptions({
    renderers: kwdjBasicRenderers,
    editor: {
      input: documentBytes('Angular'),
      loader: () => mountLoader,
      options: {
        abi: 'editor-sdk/2', build_id: sdkBuildId,
        profile: kwdjBasicRenderers.definition.binding.profile,
        registry_json: registryJson, admission: 'validate', access: 'editable',
        profile_options_json: '{"identities":{"media":[],"references":[]},"limits":null}',
      },
    },
  });
  const original = kwdjBasicRenderers.definition.binding.profile;
  const adapted = options.editor.options.profile;
  check(adapted !== original && adapted.extensions !== original.extensions
    && adapted.extensions[0] !== original.extensions[0], 'Shared mutable profile data with the renderer');
  const version = adapted.extensions[0].version;
  adapted.extensions[0].version = 'test';
  check(original.extensions[0].version === version, 'The original renderer changed');
  adapted.extensions[0].version = version;

  TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  try {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(AngularEditorHost);
    const host = fixture.componentInstance;
    host.options.set(options);
    let mounted: MountedEditor | null = null;
    let revision: KlenwriterEditorRevision | null = null;
    let surface: HTMLElement | null = null;
    try {
      await fixture.whenStable();
      const root: HTMLElement = fixture.nativeElement;
      surface = root.querySelector<HTMLElement>('#editor');
      check(surface, 'Angular did not render the host');
      const debugEditor = fixture.debugElement.query(By.directive(KlenwriterEditorDirective));
      check(debugEditor, 'Angular did not create the directive');
      const binding = debugEditor.injector.get(KlenwriterEditorDirective);
      check(binding.mounted() === null, 'The binding exposed a handle during the native load');
      check(host.ready() === null && nativeSessions() === 0, 'A session opened before the loader settled');

      host.mode.set('disabled');
      await fixture.whenStable();
      releaseMount(wasm);
      await host.readyResult.promise;
      await fixture.whenStable();
      mounted = binding.mounted();
      check(mounted, 'The binding did not expose the ready native handle');
      check(host.ready() === await mounted.ready && root.querySelector('#ready')?.textContent === 'ready',
        'Angular did not render the original native readiness in the zoneless template');
      check(host.modeOnReady === 'true', 'Angular exposed readiness before applying the latest bound mode');
      check(surface.textContent?.toString() === 'Angular' && surface.getAttribute('contenteditable') === 'false',
        'Native mounting did not render the document with the initial read-only mode');
      check(mounted.resources().sdk.sessions === 1 && nativeSessions() === 1,
        'The Angular host did not own exactly one native session');

      host.options.set({ ...options, editor: { ...options.editor, input: documentBytes('Replacement') } });
      host.mode.set('editable');
      await fixture.whenStable();
      check(binding.mounted() === mounted && host.readyEvents === 1 && surface.textContent?.toString() === 'Angular',
        'Changing creation options remounted the editor');
      check(surface.getAttribute('contenteditable') === 'true' && root.querySelector('#mode')?.textContent === 'editable',
        'Angular did not apply the native mode update');

      const nativeEvents: KlenwriterEditorRevision[] = [];
      const unsubscribe = mounted.subscribe(event => {
        if (event.change.kind === 'document') nativeEvents.push(event);
      });
      check(typeof unsubscribe === 'function', 'The native document observer could not subscribe');
      try {
        const stamp = mounted.capture();
        const state = mounted.read({ kind: 'state' });
        check(stamp && state.status === 'ok' && state.value.kind === 'state', 'The native state and stamp are unavailable');
        const rootNode = mounted.read({ kind: 'node', stamp, node: state.value.state.root });
        check(rootNode.status === 'ok' && rootNode.value.kind === 'node', 'The native root is unavailable');
        const paragraph = mounted.read({ kind: 'node', stamp, node: rootNode.value.node.children[0] });
        check(paragraph.status === 'ok' && paragraph.value.kind === 'node', 'The native paragraph is unavailable');
        const leaf = paragraph.value.node.children[0];
        check(leaf, 'The native text leaf is unavailable');
        const caret = { kind: 'text', node: leaf, offset: 7, affinity: 'after' } as const;
        const selected = mounted.submit({ kind: 'set_selection', stamp, selection: { anchor: caret, focus: caret } });
        check(selected.status === 'completed' && selected.response.status === 'ok', 'Native selection failed');
        check(host.revisions.length === 0, 'A selection change escaped the document revision output');
        const current = mounted.capture();
        check(current, 'The selection lost the native stamp');
        const edited = mounted.submit({
          kind: 'command', stamp: current, command: kwdjCommand({ kind: 'insert_text', text: '!' }),
          history_hint: { kind: 'isolated' },
        });
        check(edited.status === 'completed' && edited.response.status === 'ok', 'Native text insertion failed');
        await fixture.whenStable();
        const revisions = [...host.revisions];
        [revision] = revisions;
        check(revisions.length === 1 && revision === nativeEvents[0] && revision.change.kind === 'document',
          'The directive must emit the original document event exactly once');
        check(host.autosaveRequests.length === 1 && host.autosaveRequests[0] === revision.after.revision,
          'The control edit must trigger exactly one host autosave request');
        check(revision.before.revision === revision.change.from_revision && revision.after.revision === revision.change.to_revision,
          'The Angular output lost native revision tokens');
        check(surface.textContent === 'Angular!' && root.querySelector('#revision')?.textContent === revision.after.revision,
          'The native revision did not reach the zoneless Angular view');
      } finally {
        unsubscribe();
      }

      surface.focus();
      surface.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      host.mode.set('disabled');
      await fixture.whenStable();
      check(host.modeResult() === 'dom.composition_conflict', 'The binding hid the native mode refusal');
      surface.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      for (let frame = 0; frame < 20 && host.modeResult() !== 'disabled'; frame += 1) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
      await fixture.whenStable();
      check(surface.getAttribute('contenteditable') === 'false' && host.modeResult() === 'disabled',
        `The binding did not apply the disabled mode after composition settled (${host.modeResult()})`);
      host.mode.set('editable');
      await fixture.whenStable();
      check(surface.getAttribute('contenteditable') === 'true', 'The binding failed to restore editable mode');
    } finally {
      fixture.destroy();
    }

    check(mounted && revision && surface, 'The editor lifecycle did not complete');
    check(mounted.lifecycle === 'destroyed', 'Angular destruction did not retire the native handle');
    const released = mounted.resources();
    check(released.sdk.sessions === 0 && released.sdk.listeners === 0 && nativeSessions() === 0,
      'Angular destruction leaked a native session or subscriber');
    check(released.dom.listeners === 0 && released.dom.observers === 0 && !surface.hasAttribute('contenteditable'),
      'Angular destruction leaked DOM ownership');

    // OSR-241 AC5. Listen through the Angular template from the first render.
    const future = TestBed.createComponent(AngularEditorHost);
    const chapter = future.componentInstance;
    chapter.mode.set('editable');
    chapter.options.set({ ...options, editor: { ...options.editor, input: documentBytes('Future chapter', 2) } });
    try {
      await future.whenStable();
      const result = await chapter.readyResult.promise;
      await future.whenStable();
      const binding = future.debugElement.query(By.directive(KlenwriterEditorDirective)).injector.get(KlenwriterEditorDirective);
      check(result.status === 'sdk_failure' && result.response.status === 'refused' &&
        result.response.diagnostic.code === 'kwdj.unsupported_schema_version', 'Expected a future KWDJ refusal');
      check(binding.mounted() === null && nativeSessions() === 0, 'A refused chapter exposed an editable session');
    } finally {
      future.destroy();
    }
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    check(chapter.readyEvents === 1 && chapter.revisions.length === 0 && chapter.autosaveRequests.length === 0,
      'OSR-241: refusing a future chapter must not emit editorRevision or trigger host autosave');

    const retired = TestBed.createComponent(AngularEditorHost);
    const retiredHost = retired.componentInstance;
    const { promise: retiredLoader, resolve: releaseRetired } = deferred<typeof wasm>();
    let loading = false;
    retiredHost.options.set({ ...options, editor: { ...options.editor, loader: () => {
      loading = true;
      return retiredLoader;
    } } });
    try {
      await retired.whenStable();
      check(loading, 'The retirement case did not enter a pending native load');
    } finally {
      retired.destroy();
      releaseRetired(wasm);
    }
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    check(retiredHost.readyEvents === 0 && nativeSessions() === 0, 'A retired directive published a late ready result or opened a session');

    const reentrant = TestBed.createComponent(AngularEditorHost);
    const reentrantHost = reentrant.componentInstance;
    const destroyedInLoader = deferred<void>();
    reentrantHost.options.set({ ...options, editor: { ...options.editor, loader: () => {
      reentrant.destroy();
      destroyedInLoader.resolve();
      return Promise.resolve(wasm);
    } } });
    await destroyedInLoader.promise;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    check(reentrantHost.readyEvents === 0 && nativeSessions() === 0, 'A loader that retired its view leaked a native session');

    await checkAngularUi(options, nativeSessions);
    return { angularUi: true, ready: true, mode: 'editable', revision: revision.after.revision, lifecycle: mounted.lifecycle,
      mountedSessions: released.sdk.sessions, nativeSessions: nativeSessions(),
      retiredWhileLoading: true, retiredInsideLoader: true, modeBeforeReady: true, modeAfterComposition: true };
  } finally {
    TestBed.resetTestingModule();
    TestBed.resetTestEnvironment();
  }
}
