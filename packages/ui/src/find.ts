// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { UiLocale } from './types.js';

/** One native text leaf, or a slice of it, inside a searchable run. */
export interface FindPiece {
  readonly node: string;
  readonly from: number;
  readonly to: number;
  readonly text: string;
  /** Count between this leaf and its predecessor, never included in text offsets. */
  readonly hardBreaksBefore?: number;
}

/** Text that find may match. An atom or block edge starts a new run. */
export interface FindSegment {
  readonly text: string;
  readonly pieces: readonly FindPiece[];
}

export interface FindSpan {
  readonly node: string;
  readonly from: number;
  readonly to: number;
}

export interface FindMatch {
  readonly segment: number;
  readonly from: number;
  readonly to: number;
  readonly spans: readonly FindSpan[];
}

export interface FindSourceNode {
  readonly id: string;
  readonly primitive: string;
  readonly text: string | null;
  readonly children: readonly string[];
}

const MAX_DEPTH = 128;

function boundary(primitive: string): boolean {
  return primitive === 'hard_break' || primitive.endsWith('_atom');
}

/** Lowercase one code point without letting a longer fold shift later offsets. */
export function findFold(text: string): string {
  // Fold the run at once when offsets are preserved. Normalize final sigma
  // even when the context of a word produced it during lowercasing.
  const folded = text.toLowerCase();
  if (folded.length === text.length) return folded.replaceAll('ς', 'σ');
  // Expansions such as U+0130 require the original per-code-point mapping.
  let out = '';
  for (const unit of text) {
    // Unicode simple folding maps both final sigma (ς) and capital sigma (Σ) to σ.
    const lower = unit === 'ς' ? 'σ' : unit.toLowerCase();
    out += lower.length === unit.length ? lower : unit;
  }
  return out;
}

function splitsPair(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return false;
  const left = text.charCodeAt(offset - 1);
  const right = text.charCodeAt(offset);
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff;
}

// Non-overlapping hits arrive in text order. Keep the start offset of
// the current piece so a second hit in that piece can reuse it.
interface PieceCursor { index: number; offset: number }

function spansFor(segment: FindSegment, cursor: PieceCursor, from: number, to: number): FindSpan[] {
  const spans: FindSpan[] = [];
  while (cursor.index < segment.pieces.length) {
    const piece = segment.pieces[cursor.index]!;
    const next = cursor.offset + piece.text.length;
    const start = Math.max(from, cursor.offset);
    const end = Math.min(to, next);
    if (start < end) {
      spans.push({ node: piece.node, from: piece.from + (start - cursor.offset), to: piece.from + (end - cursor.offset) });
    }
    if (to < next) break;
    cursor.index++;
    cursor.offset = next;
    if (to === next) break;
  }
  return spans;
}

/**
 * Walk a native node map. Consecutive text leaves stay one run, including text
 * split by marks or by hard breaks within one text block. Keep break counts
 * so a replacement can distinguish a crossed break from an adjacent one.
 */
export function collectFindSegments(root: string, nodes: ReadonlyMap<string, FindSourceNode>): FindSegment[] | null {
  const segments: FindSegment[] = [];
  let pieces: FindPiece[] = [];
  let breaks = 0;
  const visiting = new Set<string>();
  const flush = () => {
    breaks = 0;
    if (!pieces.length) return;
    const text = pieces.map(piece => piece.text).join('');
    if (text.length) segments.push(Object.freeze({ text, pieces: Object.freeze(pieces) }));
    pieces = [];
  };
  const walk = (id: string, depth: number, inline = false): boolean => {
    if (depth > MAX_DEPTH || visiting.has(id)) return false;
    const node = nodes.get(id);
    if (!node || node.id !== id) return false;
    if (node.primitive === 'text') {
      if (typeof node.text === 'string' && node.text.length) {
        pieces.push(Object.freeze({
          node: id, from: 0, to: node.text.length, text: node.text,
          ...(breaks ? { hardBreaksBefore: breaks } : {}),
        }));
        breaks = 0;
      }
      return true;
    }
    if (inline && node.primitive === 'hard_break') {
      if (pieces.length) breaks++;
      return true;
    }
    if (boundary(node.primitive)) {
      flush();
      return true;
    }
    visiting.add(id);
    flush();
    for (const child of node.children) {
      if (!walk(child, depth + 1, node.primitive === 'text_block')) return false;
    }
    flush();
    visiting.delete(id);
    return true;
  };
  if (!walk(root, 0)) return null;
  flush();
  return segments;
}

/** Literal, non-overlapping matches. An empty query matches nothing. */
export function findMatches(segments: readonly FindSegment[], query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return [];
  const needle = caseSensitive ? query : findFold(query);
  const matches: FindMatch[] = [];
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
    const segment = segments[segmentIndex]!;
    const haystack = caseSensitive ? segment.text : findFold(segment.text);
    const cursor = { index: 0, offset: 0 };
    let from = 0;
    while (from <= haystack.length - needle.length) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) break;
      const to = at + needle.length;
      if (splitsPair(segment.text, at) || splitsPair(segment.text, to)) {
        from = at + 1;
        continue;
      }
      matches.push(Object.freeze({
        segment: segmentIndex, from: at, to, spans: Object.freeze(spansFor(segment, cursor, at, to)),
      }));
      from = to;
    }
  }
  return matches;
}

export function formatFindStatus(locale: UiLocale, count: number, index: number): string {
  if (count <= 0) return locale === 'ru' ? 'Ничего не найдено' : 'Nothing found';
  const current = index + 1;
  return locale === 'ru' ? `${current} из ${count}` : `${current} of ${count}`;
}

export function findQueryLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Поиск по главе' : 'Find in chapter';
}

export function findOpenLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Найти' : 'Find';
}

export function findCloseLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Закрыть поиск' : 'Close find';
}

export function findPreviousLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Предыдущее' : 'Previous';
}

export function findNextLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Следующее' : 'Next';
}

/** The visible label carries the state. Pressed means case-sensitive. */
export function findCaseLabel(locale: UiLocale, caseSensitive: boolean): string {
  if (locale === 'ru') return caseSensitive ? 'Регистр: учитывать' : 'Регистр: не учитывать';
  return caseSensitive ? 'Case: match' : 'Case: ignore';
}

export function findPlaceholder(locale: UiLocale): string {
  return locale === 'ru' ? 'Слово или фраза' : 'Word or phrase';
}

export function findReplaceLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Заменить на' : 'Replace with';
}

export function findReplacePlaceholder(locale: UiLocale): string {
  return locale === 'ru' ? 'Новый текст' : 'New text';
}

export function findReplaceOneLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Заменить' : 'Replace';
}

export function findReplaceAllLabel(locale: UiLocale): string {
  return locale === 'ru' ? 'Заменить все' : 'Replace all';
}

/** A match that touches a reference link is left unchanged. */
export function findSpanProtected(typeIds: readonly (readonly string[])[]): boolean {
  return typeIds.some(marks => marks.some(id => id.endsWith('/reference_link')));
}

/** True when a fresh search would still see the query inside the replacement. */
export function replacementKeepsQuery(query: string, replacement: string, caseSensitive: boolean): boolean {
  if (!query) return false;
  const needle = caseSensitive ? query : findFold(query);
  const haystack = caseSensitive ? replacement : findFold(replacement);
  return haystack.includes(needle);
}

export function formatReplaceResult(locale: UiLocale, replaced: number, skipped: number): string {
  const parts: string[] = [];
  if (replaced > 0) parts.push(locale === 'ru' ? `Заменено ${replaced}` : `Replaced ${replaced}`);
  if (skipped > 0) parts.push(locale === 'ru' ? `Пропущено ${skipped}` : `Skipped ${skipped}`);
  if (!parts.length) return locale === 'ru' ? 'Нечего заменять' : 'Nothing to replace';
  return parts.join('. ');
}

export function findReplaceBlockedLabel(locale: UiLocale, reason: 'readonly' | 'disabled'): string {
  if (locale === 'ru') {
    return reason === 'readonly' ? 'Замена недоступна: только чтение' : 'Замена недоступна: редактор выключен';
  }
  return reason === 'readonly' ? 'Replace is unavailable: read-only' : 'Replace is unavailable: editor is off';
}
