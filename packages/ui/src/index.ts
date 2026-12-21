// SPDX-License-Identifier: LicenseRef-MITNC-1.0
export { artifactStage } from '@klenwriter/editor-dom';
export type * from './types.js';
export { defineUiHostAction } from './data.js';
export { documentCountUnavailable, documentCountsFromReply, formatDocumentCounts } from './text-stats.js';
export type { DocumentCounts, UiTextStats, UiTextStatsReply } from './text-stats.js';
export {
  commitWordGoal, formatWordGoalAnnouncement, formatWordGoalProgress, formatWordGoalRejection,
  isPositiveWordGoal, nextWordGoalAnnouncement, parseWordGoal, wordGoalProgress,
} from './word-goal.js';
export type { ParsedWordGoal, UiWordGoal, WordGoalProgress, WordGoalRejection } from './word-goal.js';
export {
  collectFindSegments, findCaseLabel, findCloseLabel, findFold, findMatches, findNextLabel, findOpenLabel,
  findPlaceholder, findPreviousLabel, findQueryLabel, findReplaceAllLabel, findReplaceBlockedLabel,
  findReplaceLabel, findReplaceOneLabel, findReplacePlaceholder, findSpanProtected, formatFindStatus,
  formatReplaceResult, replacementKeepsQuery,
} from './find.js';
export type { FindMatch, FindPiece, FindSegment, FindSourceNode, FindSpan } from './find.js';
export {
  FOCUS_DIM_TARGET, FOCUS_TEXT_CONTRAST, contrastRatio, dimInk, focusLabel, focusPointId, focusStateLabel, parseCssColor,
  rgbCss, sameRgb,
} from './focus.js';
export type { CssColor, FocusModeOption, Rgb } from './focus.js';
export {
  TYPEWRITER_ANCHOR, caretLineRect, typewriterChord, typewriterLabel, typewriterScroll, typewriterScrollport,
  typewriterStateLabel,
} from './typewriter.js';
export type { TypewriterChord, TypewriterOption, TypewriterPort, TypewriterScrollInput, TypewriterScrollResult } from './typewriter.js';
export {
  collectOutline, currentOutlineId, headingLevel, outlineChord, outlineCloseLabel, outlineEmptyDocumentLabel,
  outlineEmptyHeadingLabel, outlineFocusId, outlineIndent, outlineLevelLabel, outlineName, outlineOpenLabel,
  outlineScrollDelta, outlineStateLabel,
} from './outline.js';
export type { OutlineChord, OutlineEntry, OutlineModel, OutlineScrollInput, OutlineSourceNode } from './outline.js';
export { createEditorUi } from './ui.js';
