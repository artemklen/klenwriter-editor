// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';

/** Host-owned word target. It is not stored in the KWDJ document. */
export interface UiWordGoal {
  /** Positive whole number of words. Omit or null when no target is set. */
  readonly words?: number | null;
  /** The author may set, change, and clear the target. Default false. */
  readonly editable?: boolean;
  /** Called after the author commits a new target or clears it. */
  readonly onChange?: (words: number | null) => void;
}

export type WordGoalRejection = 'empty' | 'zero' | 'negative' | 'fraction' | 'not_a_number' | 'too_large';

export type ParsedWordGoal =
  | { readonly ok: true; readonly words: number }
  | { readonly ok: false; readonly reason: WordGoalRejection };

export interface WordGoalProgress {
  readonly words: number;
  readonly goal: number;
  readonly ratio: number;
  readonly remaining: number;
  readonly reached: boolean;
  readonly over: number;
  readonly state: 'below' | 'met' | 'over';
}

const GROUPING = new Set([' ', '\u00A0', '\u202F', '\u2009']);

/** A host may pass only a positive safe integer. Zero and fractions are refused. */
export function isPositiveWordGoal(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Accept a positive whole number. Spaces may group thousands (`2 000`).
 * A comma or a dot is a fraction, not a thousands separator.
 */
export function parseWordGoal(input: string): ParsedWordGoal {
  const trimmed = input.trim();
  if (trimmed === '') return { ok: false, reason: 'empty' };
  if (trimmed.startsWith('-')) return { ok: false, reason: 'negative' };
  if (trimmed.includes('.') || trimmed.includes(',')) return { ok: false, reason: 'fraction' };
  let digits = '';
  for (const char of trimmed) {
    if (char >= '0' && char <= '9') digits += char;
    else if (!GROUPING.has(char)) return { ok: false, reason: 'not_a_number' };
  }
  if (digits === '') return { ok: false, reason: 'not_a_number' };
  if (digits.length > 16) return { ok: false, reason: 'too_large' };
  const words = Number(digits);
  if (!Number.isSafeInteger(words)) return { ok: false, reason: 'too_large' };
  if (words === 0) return { ok: false, reason: 'zero' };
  return { ok: true, words };
}

/** On refusal the previous target is the returned `words`. */
export function commitWordGoal(current: number | null, input: string):
  | { readonly ok: true; readonly words: number }
  | { readonly ok: false; readonly words: number | null; readonly reason: WordGoalRejection } {
  const parsed = parseWordGoal(input);
  if (!parsed.ok) return { ok: false, words: current, reason: parsed.reason };
  return { ok: true, words: parsed.words };
}

/** Progress against the same word count the counter shows. */
export function wordGoalProgress(words: number, goal: number): WordGoalProgress {
  if (!Number.isSafeInteger(words) || words < 0 || !Number.isSafeInteger(goal) || goal <= 0) {
    throw new TypeError('word goal progress expects a document word count and a positive goal');
  }
  const remaining = Math.max(0, goal - words);
  const over = Math.max(0, words - goal);
  const state = words < goal ? 'below' : words === goal ? 'met' : 'over';
  return { words, goal, ratio: words / goal, remaining, reached: words >= goal, over, state };
}

function russianForm(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const ones = count % 10;
  if (ones === 1 && tens !== 11) return one;
  if (ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)) return few;
  return many;
}

function wordsLabel(locale: UiLocale, count: number): string {
  if (locale === 'ru') return russianForm(count, 'слово', 'слова', 'слов');
  return count === 1 ? 'word' : 'words';
}

export function formatWordGoalProgress(locale: UiLocale, words: number, goal: number): string {
  const progress = wordGoalProgress(words, goal);
  if (progress.state === 'met') {
    return locale === 'ru' ? `Цель достигнута, ${words} из ${goal}` : `Goal reached, ${words} of ${goal}`;
  }
  if (progress.state === 'over') {
    const extra = `${progress.over} ${wordsLabel(locale, progress.over)}`;
    return locale === 'ru'
      ? `Цель достигнута, ${words} из ${goal}, на ${extra} больше`
      : `Goal reached, ${words} of ${goal}, ${extra} over`;
  }
  const left = `${progress.remaining} ${wordsLabel(locale, progress.remaining)}`;
  return locale === 'ru' ? `${words} из ${goal}, осталось ${left}` : `${words} of ${goal}, ${left} remaining`;
}

export function formatWordGoalAnnouncement(locale: UiLocale, words: number, goal: number): string {
  return locale === 'ru' ? `Цель достигнута: ${words} из ${goal}` : `Goal reached: ${words} of ${goal}`;
}

export function formatWordGoalRejection(locale: UiLocale, reason: WordGoalRejection): string {
  const ru: Record<WordGoalRejection, string> = {
    empty: 'Введите целое число слов больше нуля',
    zero: 'Цель должна быть больше нуля',
    negative: 'Цель не может быть отрицательной',
    fraction: 'Цель должна быть целым числом',
    not_a_number: 'Цель должна быть целым числом слов',
    too_large: 'Цель слишком большая',
  };
  const en: Record<WordGoalRejection, string> = {
    empty: 'Enter a whole number of words greater than zero',
    zero: 'Goal must be greater than zero',
    negative: 'Goal cannot be negative',
    fraction: 'Goal must be a whole number',
    not_a_number: 'Goal must be a whole number of words',
    too_large: 'Goal is too large',
  };
  return locale === 'ru' ? ru[reason] : en[reason];
}

export function wordGoalFieldLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Цель, слов' : 'Word goal';
}

export function wordGoalSetLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Задать цель' : 'Set goal';
}

export function wordGoalChangeLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Изменить цель' : 'Change goal';
}

export function wordGoalClearLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Снять цель' : 'Clear goal';
}

export function wordGoalProgressName(locale: UiLocale): string {
  return locale === 'ru' ? 'Прогресс цели' : 'Goal progress';
}

/**
 * Announce only the crossing into the goal. Further keystrokes while the
 * count stays at or above the goal do not produce another announcement.
 * Dropping below the goal arms the announcement for the next crossing.
 */
export function nextWordGoalAnnouncement(announced: boolean, words: number, goal: number | null, locale: UiLocale):
  { readonly announced: boolean; readonly text: string | null } {
  if (goal === null || words < goal) return { announced: false, text: null };
  if (announced) return { announced: true, text: null };
  return { announced: true, text: formatWordGoalAnnouncement(locale, words, goal) };
}
