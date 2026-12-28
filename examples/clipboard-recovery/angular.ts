// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { KlenwriterEditorDirective, KlenwriterEditorOptions } from '@klenwriter/editor-angular';
import type { MountedEditor } from '@klenwriter/editor-dom';
import { createPasteRecovery } from './panel.mjs';

// Create once per chapter before rendering the directive. The container
// belongs to the surrounding app so it survives destruction of that view.
export function chapterPaste(container: HTMLElement, label: string, options: KlenwriterEditorOptions) {
  const panel = createPasteRecovery(container, label);
  let editor: MountedEditor | null = null;
  const clipboard = options.clipboard;
  return {
    options: {
      ...options,
      clipboard: {
        ...clipboard,
        onPasteResult(outcome) {
          panel.onPasteResult(outcome);
          clipboard?.onPasteResult?.(outcome);
        },
        onPasteRecoveryReady(outcome) {
          panel.onPasteRecoveryReady(outcome);
          return clipboard?.onPasteRecoveryReady?.(outcome);
        },
      },
    } satisfies KlenwriterEditorOptions,
    ready(directive: KlenwriterEditorDirective) {
      editor = directive.mounted();
      if (editor) panel.bind(editor);
    },
    close() {
      // The directive may have run its own destroy first. The same handle
      // returns the original receipt, even after directive.mounted() is null.
      const transfer = editor?.destroy().clipboardRecovery;
      editor = null;
      return panel.retire(transfer);
    },
  };
}
