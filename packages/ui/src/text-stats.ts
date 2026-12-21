// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';
import type { UiWordGoal } from './word-goal.js';

/** Host-owned projection. `projectTextStats` is the authoritative implementation. */
export type UiTextStatsReply =
  | { readonly status: 'accepted'; readonly word_count: number; readonly character_count: number }
  | { readonly status: 'refused' };
export interface UiTextStats {
  readonly project: (canonicalUtf8: Uint8Array) => UiTextStatsReply | Promise<UiTextStatsReply>;
  /** Omitted: the counter looks and behaves as it did before word goals existed. */
  readonly wordGoal?: UiWordGoal;
}

export interface DocumentCounts {
  readonly wordCount: number;
  readonly characterCount: number;
}

/** Russian one/few/many, including the teens exception (11–14). */
function russianForm(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const ones = count % 10;
  if (ones === 1 && tens !== 11) return one;
  if (ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)) return few;
  return many;
}

function countWord(locale: UiLocale, count: number, kind: 'words' | 'characters'): string {
  if (locale === 'ru') {
    return kind === 'words'
      ? russianForm(count, 'слово', 'слова', 'слов')
      : russianForm(count, 'символ', 'символа', 'символов');
  }
  if (kind === 'words') return count === 1 ? 'word' : 'words';
  return count === 1 ? 'character' : 'characters';
}

/** Visible label for an accepted document count. Both numbers are required. */
export function formatDocumentCounts(locale: UiLocale, counts: DocumentCounts): string {
  const words = `${counts.wordCount} ${countWord(locale, counts.wordCount, 'words')}`;
  const characters = `${counts.characterCount} ${countWord(locale, counts.characterCount, 'characters')}`;
  return `${words}, ${characters}`;
}

export function documentCountUnavailable(locale: UiLocale): string {
  return locale === 'ru' ? 'Объём недоступен' : 'Count unavailable';
}

function safeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * Accept only a complete pair. A refusal, a throw, or one number without the
 * other is not a count the author can be shown.
 */
export function documentCountsFromReply(value: unknown): DocumentCounts | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { readonly status?: unknown; readonly word_count?: unknown; readonly character_count?: unknown };
  if (record.status !== 'accepted') return null;
  const wordCount = safeCount(record.word_count);
  const characterCount = safeCount(record.character_count);
  if (wordCount === null || characterCount === null) return null;
  return { wordCount, characterCount };
}
