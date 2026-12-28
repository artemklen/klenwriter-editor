// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { ClipboardPasteOutcome, DestroyReceipt, MountedEditor } from '@klenwriter/editor-dom';

export function createPasteRecovery(container: HTMLElement, chapterLabel: string): {
  bind(mounted: MountedEditor): void;
  onPasteResult(outcome: ClipboardPasteOutcome): void;
  onPasteRecoveryReady(outcome: ClipboardPasteOutcome): void;
  retire(transfer: DestroyReceipt['clipboardRecovery']): Promise<void>;
};
