// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Additive ABI2 profile commands. The legacy KwdjIntentDto stays closed.
use editor_protocol::SelectionDto;
use serde::{Deserialize, Serialize};

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjMediaAccessibilityV2 {
    Alt { alt: String },
    Decorative {},
}

impl KwdjMediaAccessibilityV2 {
    pub(crate) fn into_alt(self) -> Option<String> {
        match self {
            Self::Alt { alt } => Some(alt),
            Self::Decorative {} => None,
        }
    }
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KwdjMediaAlignV2 {
    None,
    Center,
    Wide,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjMediaPlacementV2 {
    AfterRootBlock { node: String },
}

fn present_value<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjMediaIntentV2 {
    InsertMedia {
        media_asset_id: String,
        accessibility: KwdjMediaAccessibilityV2,
        #[serde(
            default,
            deserialize_with = "present_value",
            skip_serializing_if = "Option::is_none"
        )]
        #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
        placement: Option<KwdjMediaPlacementV2>,
        #[serde(
            default,
            deserialize_with = "present_value",
            skip_serializing_if = "Option::is_none"
        )]
        #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
        align: Option<KwdjMediaAlignV2>,
        #[serde(
            default,
            deserialize_with = "present_value",
            skip_serializing_if = "Option::is_none"
        )]
        #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
        caption: Option<String>,
    },
    ReplaceMedia {
        node: String,
        current_asset_id: String,
        media_asset_id: String,
        accessibility: KwdjMediaAccessibilityV2,
    },
}
#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjClipboardIntentV2 {
    InsertFragment { fragment_json: String },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case", try_from = "String")]
pub enum LiteraryAuthoringKindV2 {
    AuthorNote,
}

// The wire format uses strings, never externally tagged unit objects.
impl TryFrom<String> for LiteraryAuthoringKindV2 {
    type Error = &'static str;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "author_note" => Ok(Self::AuthorNote),
            _ => Err("unsupported literary kind"),
        }
    }
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum LiteraryBlockTargetV2 {
    LiteraryBlock {
        literary_kind: LiteraryAuthoringKindV2,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjLiteraryIntentV2 {
    InsertBlock {
        target: LiteraryBlockTargetV2,
    },
    SetLiteraryKind {
        node: String,
        literary_kind: LiteraryAuthoringKindV2,
    },
    WrapLiteraryBlock {
        literary_kind: LiteraryAuthoringKindV2,
    },
    UnwrapLiteraryBlock {
        node: String,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case", try_from = "String")]
pub enum WarningKindV2 {
    General,
    Content,
}

impl TryFrom<String> for WarningKindV2 {
    type Error = &'static str;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "general" => Ok(Self::General),
            "content" => Ok(Self::Content),
            _ => Err("unsupported warning kind"),
        }
    }
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum WarningBlockTargetV2 {
    Warning { warning_kind: WarningKindV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjWarningIntentV2 {
    InsertBlock {
        target: WarningBlockTargetV2,
    },
    SetWarningKind {
        node: String,
        warning_kind: WarningKindV2,
    },
    WrapWarning {
        warning_kind: WarningKindV2,
    },
    UnwrapWarning {
        node: String,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum LabeledContainerBlockTargetV2 {
    Spoiler {},
    Disclosure {},
}

/// Explicit UI locale, independent of optional typing rules.
#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case", try_from = "String")]
pub enum KwdjUiLocaleV2 {
    Ru,
    En,
}

// The wire accepts only a string, never an externally tagged unit object.
impl TryFrom<String> for KwdjUiLocaleV2 {
    type Error = &'static str;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "ru" => Ok(Self::Ru),
            "en" => Ok(Self::En),
            _ => Err("unsupported UI locale"),
        }
    }
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum LocalizedContainerTargetV2 {
    Spoiler { locale: KwdjUiLocaleV2 },
    Disclosure { locale: KwdjUiLocaleV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjLocalizedContainerIntentV2 {
    InsertBlock { target: LocalizedContainerTargetV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LabeledContainerKindV2 {
    Spoiler,
    Disclosure,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjLabeledContainerIntentV2 {
    InsertBlock {
        target: LabeledContainerBlockTargetV2,
    },
    SetContainerLabel {
        node: String,
        label: String,
    },
    WrapLabeledContainer {
        container_kind: LabeledContainerKindV2,
        label: String,
    },
    UnwrapLabeledContainer {
        node: String,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjForwardDeleteIntentV2 {
    DeleteForward {},
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjVerseIndentIntentV2 {
    IncreaseVerseIndent {},
    DecreaseVerseIndent {},
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum VerseBlockTargetV2 {
    Verse {},
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjVerseInsertIntentV2 {
    InsertBlock { target: VerseBlockTargetV2 },
}

/// Closed targets added to accept_slash in SDK2. Table options belong to insert_block.
#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjSlashTargetV2 {
    Table {},
    Verse {},
    LiteraryBlock {
        literary_kind: LiteraryAuthoringKindV2,
    },
    Warning {
        warning_kind: WarningKindV2,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjAcceptSlashIntentV2 {
    AcceptSlash {
        target: KwdjSlashTargetV2,
        range: SelectionDto,
        literal: String,
    },
}

pub const KWDJ_SLASH_ADDITIONS_V2: &[(&str, KwdjSlashTargetV2)] = &[
    (
        "org.klenwriter.kwdj/slash/table",
        KwdjSlashTargetV2::Table {},
    ),
    (
        "org.klenwriter.kwdj/slash/verse",
        KwdjSlashTargetV2::Verse {},
    ),
    (
        "org.klenwriter.kwdj/slash/author-note",
        KwdjSlashTargetV2::LiteraryBlock {
            literary_kind: LiteraryAuthoringKindV2::AuthorNote,
        },
    ),
    (
        "org.klenwriter.kwdj/slash/warning",
        KwdjSlashTargetV2::Warning {
            warning_kind: WarningKindV2::General,
        },
    ),
    (
        "org.klenwriter.kwdj/slash/content-warning",
        KwdjSlashTargetV2::Warning {
            warning_kind: WarningKindV2::Content,
        },
    ),
];

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KwdjDeleteSelectionScopeV2 {
    ProfileBody,
    PoetryBoundary,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjScopedSelectionIntentV2 {
    DeleteSelection { scope: KwdjDeleteSelectionScopeV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTypingIntentV2 {
    InsertTypedText {
        text: String,
        origin: editor_protocol::v2::InputOriginV2,
    },
    RestoreTypedText {
        restore: Box<editor_protocol::v2::RawInputRestoreV2>,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KwdjTypingLocaleV2 {
    Ru,
    En,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KwdjTypingFeatureV2 {
    SpacedEmDash,
    DoubleQuotes,
    CyrillicNbsp,
}

fn required_typing_option<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    Option::<T>::deserialize(d)
}
fn present_u32<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u32>, D::Error> {
    u32::deserialize(d).map(Some)
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct KwdjTypingRulesV2 {
    pub version: u32,
    pub locale: KwdjTypingLocaleV2,
    #[serde(deserialize_with = "required_typing_option")]
    pub rules: Option<Vec<KwdjTypingFeatureV2>>,
    #[serde(deserialize_with = "required_typing_option")]
    pub limits: Option<KwdjTypingLimitsV2>,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct KwdjTypingLimitsV2 {
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub lookbehind_scalars: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub inline_slots: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub ancestor_depth: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub selected_scalars: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub selected_utf8: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub selected_nodes: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub mark_records: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub work_units: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub work_bytes: Option<u32>,
    #[serde(
        default,
        deserialize_with = "present_u32",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
    pub restoration_bytes: Option<u32>,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableRowIntentV2 {
    InsertRowAbove { row: String },
    InsertRowBelow { row: String },
    DeleteRow { row: String },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableColumnIntentV2 {
    InsertColumnLeft { table: String, column: u32 },
    InsertColumnRight { table: String, column: u32 },
    DeleteColumn { table: String, column: u32 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TableCellAlignV2 {
    Left,
    Center,
    Right,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ParagraphAlignV2 {
    Left,
    Center,
    Right,
    Justify,
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjParagraphLayoutIntentV2 {
    SetParagraphAlign {
        #[serde(deserialize_with = "Option::deserialize")]
        align: Option<ParagraphAlignV2>,
    },
    SetFirstLineIndent {
        enabled: bool,
    },
    ToggleFirstLineIndent {},
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum TableBlockTargetV2 {
    Table {
        #[serde(
            default,
            deserialize_with = "present_value",
            skip_serializing_if = "Option::is_none"
        )]
        #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
        headers: Option<[String; 2]>,
        #[serde(
            default,
            deserialize_with = "present_value",
            skip_serializing_if = "Option::is_none"
        )]
        #[cfg_attr(all(feature = "sdk-types", not(target_arch = "wasm32")), ts(optional))]
        caption: Option<String>,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableInsertIntentV2 {
    InsertBlock { target: TableBlockTargetV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjReferenceLinkIntentV2 {
    SetReferenceLink { reference_entity_id: String },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableCaptionIntentV2 {
    SetTableCaption {
        node: String,
        // Require the field even when its explicit value can be null.
        #[serde(deserialize_with = "Option::deserialize")]
        caption: Option<String>,
    },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableCellAlignIntentV2 {
    SetTableCellAlign { align: TableCellAlignV2 },
}

#[cfg_attr(
    all(feature = "sdk-types", not(target_arch = "wasm32")),
    derive(ts_rs::TS)
)]
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum KwdjTableCellIntentV2 {
    MergeCells { anchor: String, focus: String },
    SplitCell { cell: String },
    MoveCell { cell: String, target: String },
}
