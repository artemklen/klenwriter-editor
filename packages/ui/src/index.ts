// SPDX-License-Identifier: MIT OR Apache-2.0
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
export { createEditorUi } from './ui.js';
