// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Frozen compiled KWDJ command policies. No engine import or publication authority.

mod block;
pub mod clipboard;
mod delete;
mod inline;
mod selection;
pub mod typing;
pub use selection::{SelectionText, SelectionTextError, selected_text};

use binding::{Binding, ParagraphLayout, Parts, VerseIndent};
use editor_core::candidate::CandidateRead;
use editor_core::commands::{
    CommandDescriptor, CommandPresentation, CommandProvider, CommandState, PlanBuilder,
};
use editor_core::document::Mark;
use editor_core::positions::Selection;
use editor_core::transaction::WorkMeter;

use crate::{
    KwdjError, KwdjErrorCode, KwdjProfileError,
    model::{CellAlign, MediaAlign, WarningKind},
    table_geometry::{table_of_cell, table_selection},
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BlockTarget {
    Paragraph,
    Heading { level: u8 },
    CodeBlock { language: Option<String> },
    Blockquote,
    BulletList,
    OrderedList { start: u64 },
    TaskList,
    SceneBreak,
    Table,
    Poetry,
    Media,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListKind {
    Bullet,
    Ordered { start: u64 },
    Task,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LabeledContainerKind {
    Spoiler,
    Disclosure,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaUsage<I> {
    pub after_root_block: Option<I>,
    pub align: MediaAlign,
    pub caption: Option<String>,
}

/// Native bootstrap intents; public transport/descriptor compatibility is63/64.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KwdjIntent<I> {
    Enter,
    ShiftEnter,
    ToggleMark {
        mark: Mark,
    },
    SetLink {
        href: String,
        title: Option<String>,
    },
    UnsetLink,
    InsertText {
        text: String,
    },
    TransformBlock {
        target: BlockTarget,
    },
    ToggleQuote,
    ToggleList {
        kind: ListKind,
    },
    InsertBlock {
        target: BlockTarget,
    },
    InsertMedia {
        asset_id: String,
        alt: Option<String>,
    },
    InsertMediaWithUsage {
        asset_id: String,
        alt: Option<String>,
        usage: MediaUsage<I>,
    },
    ReplaceMedia {
        node: I,
        current_asset_id: String,
        asset_id: String,
        alt: Option<String>,
    },
    InsertAuthorNote,
    SetLiteraryKind {
        node: I,
    },
    WrapLiteraryBlock,
    UnwrapLiteraryBlock {
        node: I,
    },
    InsertWarning {
        warning_kind: WarningKind,
    },
    SetWarningKind {
        node: I,
        warning_kind: WarningKind,
    },
    WrapWarning {
        warning_kind: WarningKind,
    },
    UnwrapWarning {
        node: I,
    },
    InsertLabeledContainer {
        container_kind: LabeledContainerKind,
    },
    WrapLabeledContainer {
        container_kind: LabeledContainerKind,
        label: String,
    },
    UnwrapLabeledContainer {
        node: I,
    },
    SetContainerLabel {
        node: I,
        label: String,
    },
    SetTableCellAlign {
        align: CellAlign,
    },
    InsertRowAbove {
        row: I,
    },
    InsertRowBelow {
        row: I,
    },
    DeleteRow {
        row: I,
    },
    InsertColumnLeft {
        table: I,
        column: usize,
    },
    InsertColumnRight {
        table: I,
        column: usize,
    },
    DeleteColumn {
        table: I,
        column: usize,
    },
    MergeCells {
        anchor: I,
        focus: I,
    },
    SplitCell {
        cell: I,
    },
    MoveCell {
        cell: I,
        target: I,
    },
    Move {
        node: I,
        parent: I,
        before_index: usize,
    },
    Duplicate {
        node: I,
        parent: I,
        index: usize,
    },
    Remove {
        node: I,
    },
    AcceptSlash {
        target: BlockTarget,
        range: Selection<I>,
        literal: String,
    },
    DismissSlash,
    DeleteBackward,
    DeleteForward,
    DeleteSelection,
    DeleteSelectionInProfileBody,
    DeleteSelectionAtPoetryBoundary,
    InsertFragment {
        fragment: clipboard::Fragment,
    },
    InsertTypedText {
        text: String,
        origin: editor_core::commands::InputOrigin,
    },
    RestoreTypedText {
        restore: crate::typing::Restore<I>,
    },
}

pub const MEDIA_COMMAND_ID: &str = "org.klenwriter.kwdj/command/media";
pub const CLIPBOARD_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-fragment";
pub const INSERT_COLUMN_LEFT_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-column-left";
pub const INSERT_COLUMN_RIGHT_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-column-right";
pub const DELETE_COLUMN_COMMAND_ID: &str = "org.klenwriter.kwdj/command/delete-column";
pub const INCREASE_VERSE_INDENT_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/increase-verse-indent";
pub const DECREASE_VERSE_INDENT_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/decrease-verse-indent";

pub const SET_TABLE_CAPTION_COMMAND_ID: &str = "org.klenwriter.kwdj/command/set-table-caption";
pub const SET_TABLE_CELL_ALIGN_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/set-table-cell-align";
pub const MERGE_CELLS_COMMAND_ID: &str = "org.klenwriter.kwdj/command/merge-cells";
pub const SPLIT_CELL_COMMAND_ID: &str = "org.klenwriter.kwdj/command/split-cell";
pub const MOVE_CELL_COMMAND_ID: &str = "org.klenwriter.kwdj/command/move-cell";
pub const INSERT_ROW_ABOVE_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-row-above";
pub const INSERT_ROW_BELOW_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-row-below";
pub const DELETE_ROW_COMMAND_ID: &str = "org.klenwriter.kwdj/command/delete-row";
pub const DELETE_FORWARD_COMMAND_ID: &str = "org.klenwriter.kwdj/command/delete-forward";
pub const SET_LITERARY_KIND_COMMAND_ID: &str = "org.klenwriter.kwdj/command/set-literary-kind";
pub const WRAP_LITERARY_BLOCK_COMMAND_ID: &str = "org.klenwriter.kwdj/command/wrap-literary-block";
pub const UNWRAP_LITERARY_BLOCK_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/unwrap-literary-block";
pub const TYPED_INPUT_COMMAND_ID: &str = "org.klenwriter.kwdj/command/insert-typed-text";
pub const SET_WARNING_KIND_COMMAND_ID: &str = "org.klenwriter.kwdj/command/set-warning-kind";
pub const WRAP_WARNING_COMMAND_ID: &str = "org.klenwriter.kwdj/command/wrap-warning";
pub const UNWRAP_WARNING_COMMAND_ID: &str = "org.klenwriter.kwdj/command/unwrap-warning";
pub const SET_CONTAINER_LABEL_COMMAND_ID: &str = "org.klenwriter.kwdj/command/set-container-label";
pub const WRAP_LABELED_CONTAINER_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/wrap-labeled-container";
pub const UNWRAP_LABELED_CONTAINER_COMMAND_ID: &str =
    "org.klenwriter.kwdj/command/unwrap-labeled-container";
pub const RESTORE_INPUT_COMMAND_ID: &str = "org.klenwriter.kwdj/command/restore-typed-text";

pub const KWDJ_COMMANDS: &[CommandDescriptor] = &[
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/enter",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/shift-enter",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/toggle-mark",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/set-link",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/unset-link",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/insert-text",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/transform-block",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/toggle-quote",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/toggle-list",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/insert-block",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/move",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/duplicate",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/remove",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/accept-slash",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/dismiss-slash",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/delete-backward",
    },
    CommandDescriptor {
        id: "org.klenwriter.kwdj/command/delete-selection",
    },
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlashCandidate {
    pub id: &'static str,
    pub target: BlockTarget,
}

/// Existing insertion source contexts. Presentation generation consumes this
/// same native predicate; text-block primitive alone does not imply eligibility.
pub const KWDJ_SLASH_TEXT_BLOCK_TYPES: &[&str] = &[
    "org.klenwriter.kwdj/paragraph",
    "org.klenwriter.kwdj/heading",
];
pub fn is_slash_text_block(type_id: &str) -> bool {
    KWDJ_SLASH_TEXT_BLOCK_TYPES.contains(&type_id)
}

/// Discovery is immutable; exact execution availability is queried separately.
pub const KWDJ_SLASH_CANDIDATES: &[SlashCandidate] = &[
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/paragraph",
        target: BlockTarget::Paragraph,
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/heading2",
        target: BlockTarget::Heading { level: 2 },
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/heading3",
        target: BlockTarget::Heading { level: 3 },
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/blockquote",
        target: BlockTarget::Blockquote,
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/bullet-list",
        target: BlockTarget::BulletList,
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/ordered-list",
        target: BlockTarget::OrderedList { start: 1 },
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/task-list",
        target: BlockTarget::TaskList,
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/code-block",
        target: BlockTarget::CodeBlock { language: None },
    },
    SlashCandidate {
        id: "org.klenwriter.kwdj/slash/scene-break",
        target: BlockTarget::SceneBreak,
    },
];

pub(super) fn refusal(code: KwdjErrorCode) -> KwdjError {
    KwdjError::categorized(code, "", "command")
}

fn uses_linear_selection<I>(intent: &KwdjIntent<I>) -> bool {
    // Fragment insertion validates the destination through clipboard context.
    matches!(
        intent,
        KwdjIntent::Enter
            | KwdjIntent::ShiftEnter
            | KwdjIntent::ToggleMark { .. }
            | KwdjIntent::SetLink { .. }
            | KwdjIntent::UnsetLink
            | KwdjIntent::InsertText { .. }
            | KwdjIntent::TransformBlock { .. }
            | KwdjIntent::ToggleQuote
            | KwdjIntent::ToggleList { .. }
            | KwdjIntent::InsertBlock { .. }
            | KwdjIntent::InsertMedia { .. }
            | KwdjIntent::InsertMediaWithUsage { .. }
            | KwdjIntent::InsertAuthorNote
            | KwdjIntent::WrapLiteraryBlock
            | KwdjIntent::InsertWarning { .. }
            | KwdjIntent::WrapWarning { .. }
            | KwdjIntent::InsertLabeledContainer { .. }
            | KwdjIntent::WrapLabeledContainer { .. }
            | KwdjIntent::AcceptSlash { .. }
            | KwdjIntent::DeleteBackward
            | KwdjIntent::DeleteForward
            | KwdjIntent::DeleteSelection
            | KwdjIntent::DeleteSelectionInProfileBody
            | KwdjIntent::DeleteSelectionAtPoetryBoundary
    )
}

// Keep exhaustive matches and struct literals in native consumers valid.
/// The command representation is fixed when the profile is constructed.
mod binding {
    use super::{
        KwdjIntent,
        clipboard::{SdkCommand, SdkIntent, SdkSlashTarget},
    };
    use crate::table_captions::TableCaption;

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum VerseIndent {
        Increase,
        Decrease,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ParagraphLayout {
        Align(Option<crate::model::Align>),
        FirstLineIndent(bool),
        ToggleFirstLineIndent,
    }

    pub enum Parts<'a, I> {
        ParagraphLayout(ParagraphLayout),
        SetReferenceLink(&'a str),
        InsertBlock(SdkSlashTarget, Option<(&'a super::Selection<I>, &'a str)>),
        VerseIndent(VerseIndent),
        Native(&'a KwdjIntent<I>, &'a [TableCaption]),
        InsertLabeledContainer(super::LabeledContainerKind, crate::typing::Locale),
        InsertTable {
            headers: &'a [String; 2],
            caption: Option<&'a str>,
        },
        SetTableCaption {
            node: &'a I,
            caption: Option<&'a str>,
        },
    }

    pub trait Binding {
        type Request<I>;
        fn parts<I>(request: &Self::Request<I>) -> Parts<'_, I>;
    }
    impl Binding for crate::KwdjProfile<'_> {
        type Request<I> = KwdjIntent<I>;
        fn parts<I>(request: &KwdjIntent<I>) -> Parts<'_, I> {
            Parts::Native(request, &[])
        }
    }
    impl Binding for crate::KwdjSdkProfile<'_> {
        type Request<I> = SdkIntent<I>;
        fn parts<I>(request: &SdkIntent<I>) -> Parts<'_, I> {
            match &request.command {
                SdkCommand::ParagraphLayout(change) => Parts::ParagraphLayout(*change),
                SdkCommand::SetReferenceLink(id) => Parts::SetReferenceLink(id),
                SdkCommand::InsertVerse => Parts::InsertBlock(SdkSlashTarget::Verse, None),
                SdkCommand::AcceptSlash {
                    target,
                    range,
                    literal,
                } => Parts::InsertBlock(*target, Some((range, literal))),
                SdkCommand::Native(intent, captions) => Parts::Native(intent, captions),
                SdkCommand::VerseIndent(direction) => Parts::VerseIndent(*direction),
                SdkCommand::InsertLabeledContainer(kind, locale) => {
                    Parts::InsertLabeledContainer(*kind, *locale)
                }
                SdkCommand::InsertTable { headers, caption } => Parts::InsertTable {
                    headers,
                    caption: caption.as_deref(),
                },
                SdkCommand::SetTableCaption { node, caption } => Parts::SetTableCaption {
                    node,
                    caption: caption.as_deref(),
                },
            }
        }
    }
}

impl<const SDK: bool> CommandProvider for crate::ProfileWithCommands<'_, SDK>
where
    Self: Binding,
{
    type Intent<I: Copy + Eq + Ord> = <Self as Binding>::Request<I>;
    const COMMANDS: &'static [CommandDescriptor] = KWDJ_COMMANDS;

    fn command_catalog(&self) -> editor_core::commands::CommandCatalog<'_> {
        if self.clipboard_v2() {
            editor_core::commands::CommandCatalog::Runtime(self.registry().compiled_catalog_ids())
        } else {
            editor_core::commands::CommandCatalog::Static(KWDJ_COMMANDS)
        }
    }

    fn command_id<I: Copy + Eq + Ord>(intent: &Self::Intent<I>) -> &'static str {
        let intent = match Self::parts(intent) {
            Parts::Native(intent, _) => intent,
            Parts::ParagraphLayout(_) => return KWDJ_COMMANDS[6].id,
            Parts::SetReferenceLink(_) => return KWDJ_COMMANDS[3].id,
            Parts::VerseIndent(VerseIndent::Increase) => return INCREASE_VERSE_INDENT_COMMAND_ID,
            Parts::VerseIndent(VerseIndent::Decrease) => return DECREASE_VERSE_INDENT_COMMAND_ID,
            Parts::InsertBlock(_, Some(_)) => return KWDJ_COMMANDS[13].id,
            Parts::InsertBlock(_, None)
            | Parts::InsertLabeledContainer(..)
            | Parts::InsertTable { .. } => {
                return KWDJ_COMMANDS[9].id;
            }
            Parts::SetTableCaption { .. } => return SET_TABLE_CAPTION_COMMAND_ID,
        };
        match intent {
            KwdjIntent::Enter => KWDJ_COMMANDS[0].id,
            KwdjIntent::ShiftEnter => KWDJ_COMMANDS[1].id,
            KwdjIntent::ToggleMark { .. } => KWDJ_COMMANDS[2].id,
            KwdjIntent::SetLink { .. } => KWDJ_COMMANDS[3].id,
            KwdjIntent::UnsetLink => KWDJ_COMMANDS[4].id,
            KwdjIntent::InsertText { .. } => KWDJ_COMMANDS[5].id,
            KwdjIntent::TransformBlock { .. } => KWDJ_COMMANDS[6].id,
            KwdjIntent::ToggleQuote => KWDJ_COMMANDS[7].id,
            KwdjIntent::ToggleList { .. } => KWDJ_COMMANDS[8].id,
            KwdjIntent::InsertBlock { .. }
            | KwdjIntent::InsertAuthorNote
            | KwdjIntent::InsertWarning { .. }
            | KwdjIntent::InsertLabeledContainer { .. } => KWDJ_COMMANDS[9].id,
            KwdjIntent::InsertMedia { .. }
            | KwdjIntent::InsertMediaWithUsage { .. }
            | KwdjIntent::ReplaceMedia { .. } => MEDIA_COMMAND_ID,
            KwdjIntent::SetLiteraryKind { .. } => SET_LITERARY_KIND_COMMAND_ID,
            KwdjIntent::WrapLiteraryBlock => WRAP_LITERARY_BLOCK_COMMAND_ID,
            KwdjIntent::UnwrapLiteraryBlock { .. } => UNWRAP_LITERARY_BLOCK_COMMAND_ID,
            KwdjIntent::SetWarningKind { .. } => SET_WARNING_KIND_COMMAND_ID,
            KwdjIntent::WrapWarning { .. } => WRAP_WARNING_COMMAND_ID,
            KwdjIntent::UnwrapWarning { .. } => UNWRAP_WARNING_COMMAND_ID,
            KwdjIntent::SetContainerLabel { .. } => SET_CONTAINER_LABEL_COMMAND_ID,
            KwdjIntent::WrapLabeledContainer { .. } => WRAP_LABELED_CONTAINER_COMMAND_ID,
            KwdjIntent::UnwrapLabeledContainer { .. } => UNWRAP_LABELED_CONTAINER_COMMAND_ID,
            KwdjIntent::InsertColumnLeft { .. } => INSERT_COLUMN_LEFT_COMMAND_ID,
            KwdjIntent::InsertColumnRight { .. } => INSERT_COLUMN_RIGHT_COMMAND_ID,
            KwdjIntent::DeleteColumn { .. } => DELETE_COLUMN_COMMAND_ID,
            KwdjIntent::SetTableCellAlign { .. } => SET_TABLE_CELL_ALIGN_COMMAND_ID,
            KwdjIntent::MergeCells { .. } => MERGE_CELLS_COMMAND_ID,
            KwdjIntent::SplitCell { .. } => SPLIT_CELL_COMMAND_ID,
            KwdjIntent::MoveCell { .. } => MOVE_CELL_COMMAND_ID,
            KwdjIntent::InsertRowAbove { .. } => INSERT_ROW_ABOVE_COMMAND_ID,
            KwdjIntent::InsertRowBelow { .. } => INSERT_ROW_BELOW_COMMAND_ID,
            KwdjIntent::DeleteRow { .. } => DELETE_ROW_COMMAND_ID,
            KwdjIntent::Move { .. } => KWDJ_COMMANDS[10].id,
            KwdjIntent::Duplicate { .. } => KWDJ_COMMANDS[11].id,
            KwdjIntent::Remove { .. } => KWDJ_COMMANDS[12].id,
            KwdjIntent::AcceptSlash { .. } => KWDJ_COMMANDS[13].id,
            KwdjIntent::DismissSlash => KWDJ_COMMANDS[14].id,
            KwdjIntent::DeleteBackward => KWDJ_COMMANDS[15].id,
            KwdjIntent::DeleteForward => DELETE_FORWARD_COMMAND_ID,
            KwdjIntent::DeleteSelection
            | KwdjIntent::DeleteSelectionInProfileBody
            | KwdjIntent::DeleteSelectionAtPoetryBoundary => KWDJ_COMMANDS[16].id,
            KwdjIntent::InsertFragment { .. } => CLIPBOARD_COMMAND_ID,
            KwdjIntent::InsertTypedText { .. } => TYPED_INPUT_COMMAND_ID,
            KwdjIntent::RestoreTypedText { .. } => RESTORE_INPUT_COMMAND_ID,
        }
    }

    fn prepare_command<V: CandidateRead>(
        &self,
        context: &Self::Context,
        view: &V,
        state: CommandState<'_, V::Id>,
        intent: &Self::Intent<V::Id>,
        plan: &mut PlanBuilder<'_, V::Id>,
    ) -> Result<CommandPresentation, Self::Error> {
        let (intent, captions) = match Self::parts(intent) {
            Parts::Native(intent, captions) => (intent, captions),
            Parts::ParagraphLayout(change) => {
                if !self.clipboard_v2() || table_selection(view, state.selection.copied()).is_some()
                {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                return block::paragraph_layout(view, state, change, plan).map_err(Into::into);
            }
            Parts::SetReferenceLink(id) => {
                if !self.clipboard_v2() || table_selection(view, state.selection.copied()).is_some()
                {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                return inline::set_reference_link(view, state, id, plan).map_err(Into::into);
            }
            Parts::InsertBlock(target, query) => {
                if !self.clipboard_v2() || table_selection(view, state.selection.copied()).is_some()
                {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                let query = query.map(|(range, literal)| (*range, literal));
                return block::insert_sdk_block(*context, view, state, target, query, plan)
                    .map_err(Into::into);
            }
            Parts::VerseIndent(direction) => {
                return block::shift_verse_indent(view, state, direction, plan).map_err(Into::into);
            }
            Parts::InsertLabeledContainer(kind, locale) => {
                if !self.clipboard_v2() || table_selection(view, state.selection.copied()).is_some()
                {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                return block::insert_labeled_container(view, state, kind, locale, plan)
                    .map_err(Into::into);
            }
            Parts::InsertTable { headers, caption } => {
                if !self.clipboard_v2()
                    || caption.is_some() && self.version() != crate::KwdjProfileVersion::V1_1
                    || table_selection(view, state.selection.copied()).is_some()
                {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                return block::insert_table(view, state, headers, caption, plan)
                    .map_err(Into::into);
            }
            Parts::SetTableCaption { node, caption } => {
                if !self.clipboard_v2() || self.version() != crate::KwdjProfileVersion::V1_1 {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                return block::set_table_caption(view, *node, caption, plan).map_err(Into::into);
            }
        };
        if self.clipboard_v2()
            && uses_linear_selection(intent)
            && table_selection(view, state.selection.copied()).is_some()
        {
            return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
        }
        if self.clipboard_v2()
            && let KwdjIntent::Move { node, .. } = intent
            && let Some(rectangle) = table_selection(view, state.selection.copied())
            && table_of_cell(view, *node) == Some(rectangle.table)
        {
            return block::refuse_table_cell_operation(view, *node, None, plan).map_err(Into::into);
        }
        Ok(match intent {
            KwdjIntent::InsertMedia { .. }
            | KwdjIntent::InsertMediaWithUsage { .. }
            | KwdjIntent::ReplaceMedia { .. }
            | KwdjIntent::InsertAuthorNote
            | KwdjIntent::SetLiteraryKind { .. }
            | KwdjIntent::WrapLiteraryBlock
            | KwdjIntent::UnwrapLiteraryBlock { .. }
            | KwdjIntent::InsertWarning { .. }
            | KwdjIntent::SetWarningKind { .. }
            | KwdjIntent::WrapWarning { .. }
            | KwdjIntent::UnwrapWarning { .. }
            | KwdjIntent::SetContainerLabel { .. }
            | KwdjIntent::InsertLabeledContainer { .. }
            | KwdjIntent::WrapLabeledContainer { .. }
            | KwdjIntent::UnwrapLabeledContainer { .. }
            | KwdjIntent::DeleteSelectionInProfileBody
            | KwdjIntent::SetTableCellAlign { .. }
            | KwdjIntent::InsertRowAbove { .. }
            | KwdjIntent::InsertRowBelow { .. }
            | KwdjIntent::DeleteRow { .. }
            | KwdjIntent::InsertColumnLeft { .. }
            | KwdjIntent::InsertColumnRight { .. }
            | KwdjIntent::DeleteColumn { .. }
            | KwdjIntent::MergeCells { .. }
            | KwdjIntent::SplitCell { .. }
            | KwdjIntent::MoveCell { .. }
                if !self.clipboard_v2() =>
            {
                return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
            }
            KwdjIntent::InsertTypedText { .. } | KwdjIntent::RestoreTypedText { .. } => {
                return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
            }
            KwdjIntent::ToggleMark { mark } => inline::toggle_mark(view, state, mark, plan)?,
            KwdjIntent::SetLink { href, title } => {
                inline::set_link(view, state, href, title.as_deref(), plan)?
            }
            KwdjIntent::UnsetLink => inline::unset_link(view, state, plan)?,
            KwdjIntent::InsertText { text } => inline::insert_text(view, state, text, plan)?,
            KwdjIntent::DeleteBackward => delete::prepare(
                view,
                state,
                self.clipboard_v2() && *context == crate::model::Profile::Poetry,
                plan,
            )?,
            KwdjIntent::DeleteForward => {
                if !self.clipboard_v2() {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                delete::prepare_forward(
                    view,
                    state,
                    *context == crate::model::Profile::Poetry,
                    plan,
                )?
            }
            KwdjIntent::DeleteSelectionAtPoetryBoundary => {
                if !self.clipboard_v2() || *context != crate::model::Profile::Poetry {
                    return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
                }
                delete::prepare_poetry_selection(view, state, plan)?
            }
            KwdjIntent::DeleteSelection | KwdjIntent::DeleteSelectionInProfileBody => {
                selection::prepare(
                    view,
                    state,
                    matches!(intent, KwdjIntent::DeleteSelectionInProfileBody),
                    plan,
                )?
            }
            KwdjIntent::InsertFragment { fragment } => {
                clipboard::prepare(self, *context, view, state, fragment, captions, plan)?
            }
            KwdjIntent::SetTableCellAlign { align } => {
                block::set_table_cell_align(view, state, *align, plan)?
            }
            KwdjIntent::MergeCells { anchor, focus }
            | KwdjIntent::MoveCell {
                cell: anchor,
                target: focus,
            } => block::refuse_table_cell_operation(view, *anchor, Some(*focus), plan)?,
            KwdjIntent::SplitCell { cell } => {
                block::refuse_table_cell_operation(view, *cell, None, plan)?
            }
            KwdjIntent::InsertRowAbove { row } => {
                block::edit_table_row(view, *row, block::TableRowEdit::Above, self.limits(), plan)?
            }
            KwdjIntent::InsertRowBelow { row } => {
                block::edit_table_row(view, *row, block::TableRowEdit::Below, self.limits(), plan)?
            }
            KwdjIntent::DeleteRow { row } => {
                block::edit_table_row(view, *row, block::TableRowEdit::Delete, self.limits(), plan)?
            }
            KwdjIntent::InsertColumnLeft { table, column } => block::edit_table_column(
                view,
                *table,
                *column,
                block::TableColumnEdit::Left,
                self.limits(),
                plan,
            )?,
            KwdjIntent::InsertColumnRight { table, column } => block::edit_table_column(
                view,
                *table,
                *column,
                block::TableColumnEdit::Right,
                self.limits(),
                plan,
            )?,
            KwdjIntent::DeleteColumn { table, column } => block::edit_table_column(
                view,
                *table,
                *column,
                block::TableColumnEdit::Delete,
                self.limits(),
                plan,
            )?,
            KwdjIntent::DismissSlash => CommandPresentation { active: None },
            _ => block::prepare(*context, view, state, intent, plan)?,
        })
    }

    fn supports_input_command<I: Copy + Eq + Ord>(&self, intent: &Self::Intent<I>) -> bool {
        self.typing_rules().is_some()
            && matches!(
                Self::parts(intent),
                Parts::Native(
                    KwdjIntent::InsertTypedText { .. } | KwdjIntent::RestoreTypedText { .. },
                    _
                )
            )
    }

    fn prepare_input_command<V: CandidateRead>(
        &self,
        context: &Self::Context,
        view: &V,
        state: CommandState<'_, V::Id>,
        intent: &Self::Intent<V::Id>,
        policy: editor_core::commands::InputCommandPolicy,
        plan: &mut PlanBuilder<'_, V::Id>,
    ) -> Result<CommandPresentation, Self::Error> {
        if table_selection(view, state.selection.copied()).is_some() {
            return Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into());
        }
        let rules = self
            .typing_rules()
            .ok_or_else(|| refusal(KwdjErrorCode::CommandUnsupportedContext))?;
        match Self::parts(intent) {
            Parts::Native(KwdjIntent::InsertTypedText { text, origin }, _) => {
                typing::prepare(rules, view, state, text, *origin, policy, plan).map_err(Into::into)
            }
            Parts::Native(KwdjIntent::RestoreTypedText { restore }, _) => {
                typing::restore_for(self, *context, rules, view, state, restore, plan)
                    .map_err(Into::into)
            }
            _ => Err(refusal(KwdjErrorCode::CommandUnsupportedContext).into()),
        }
    }

    fn finalize_typing_override<V: CandidateRead>(
        &self,
        context: &Self::Context,
        final_candidate: &V,
        final_selection: Option<Selection<V::Id>>,
        proposed: Option<&[Mark]>,
        work: &mut WorkMeter,
    ) -> Result<Option<Vec<Mark>>, Self::Error> {
        let marks = inline::finalize_typing_override(
            self,
            *context,
            final_candidate,
            final_selection,
            proposed,
            work,
        )?;
        if let Some(marks) = &marks {
            self.registry()
                .validate_marks("org.klenwriter.kwdj/text", marks, work)?;
        }
        Ok(marks)
    }

    fn error_code(error: &Self::Error) -> &'static str {
        match error {
            KwdjProfileError::Document(error) => error.code.as_str(),
            KwdjProfileError::Binding(_) => "kwdj.command_binding_mismatch",
            KwdjProfileError::Registry(error) => error.code.as_str(),
        }
    }
}
