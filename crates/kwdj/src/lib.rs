// SPDX-License-Identifier: MIT OR Apache-2.0
// Derived from owner-controlled KlenWriter CMS source; see provenance/source-files.json.
//! KlenWriter Document JSON (KWDJ) v1 domain validator and normalizer.
//!
//! This module owns the closed canonical document contract. It intentionally has
//! no dependency on HTTP, persistence, the editor, or public rendering.

mod admission;
mod candidate_cache;
mod candidate_validate;
pub use candidate_cache::{KwdjCache, KwdjCachePatch};
pub mod commands;
mod core_bridge;
mod edit_normalize;
pub mod model;
pub mod text_stats;
pub mod typing;
pub use admission::{AdmissionBudget, RAW_INPUT_BYTE_CEILING};
pub use core_bridge::{admit_core_document, admit_core_document_with_budget};
mod normalize;
mod project;
pub mod registry;
mod registry_guards;
mod session_profile;
mod table_captions;
mod table_geometry;
mod validate;
mod wire_view;

pub use session_profile::{
    KWDJ_BASE_EXTENSION_ID, KWDJ_BASE_EXTENSION_VERSION, KWDJ_CODEC_ID, KWDJ_PROFILE_VERSION,
    KwdjProfile, KwdjProfileError, KwdjProfileVersion,
};

use serde_json::Value;
use thiserror::Error;
use uuid::Uuid;

use model::Document;
pub use model::Profile;
pub use project::{ProjectionBudget, ProjectionBudgetKind, ProjectionError, ProjectionResult};

pub const MAX_CANONICAL_DOCUMENT_BYTES: u64 = 2_097_152;
pub const MAX_TREE_DEPTH: u64 = 32;
pub const MAX_NODE_COUNT: u64 = 50_000;
pub const MAX_TEXT_LEAF_BYTES: u64 = 262_144;
pub const MAX_TABLE_ROWS: u64 = 500;
pub const MAX_TABLE_EFFECTIVE_COLUMNS: u64 = 50;
pub const MAX_AUTHORED_ATTRIBUTE_BYTES: u64 = 8_192;

/// Host reductions of the seven normative v1 domain ceilings. Values above the
/// profile ceiling are clamped; they can never weaken the v1 contract.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    pub document_bytes: u64,
    pub tree_depth: u64,
    pub node_count: u64,
    pub text_leaf_bytes: u64,
    pub table_rows: u64,
    pub table_effective_columns: u64,
    pub authored_attribute_bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            document_bytes: MAX_CANONICAL_DOCUMENT_BYTES,
            tree_depth: MAX_TREE_DEPTH,
            node_count: MAX_NODE_COUNT,
            text_leaf_bytes: MAX_TEXT_LEAF_BYTES,
            table_rows: MAX_TABLE_ROWS,
            table_effective_columns: MAX_TABLE_EFFECTIVE_COLUMNS,
            authored_attribute_bytes: MAX_AUTHORED_ATTRIBUTE_BYTES,
        }
    }
}

impl Limits {
    pub fn effective(self) -> Self {
        use editor_core::limits::effective;
        let ceiling = Self::default();
        Self {
            document_bytes: effective(ceiling.document_bytes, self.document_bytes),
            tree_depth: effective(ceiling.tree_depth, self.tree_depth),
            node_count: effective(ceiling.node_count, self.node_count),
            text_leaf_bytes: effective(ceiling.text_leaf_bytes, self.text_leaf_bytes),
            table_rows: effective(ceiling.table_rows, self.table_rows),
            table_effective_columns: effective(
                ceiling.table_effective_columns,
                self.table_effective_columns,
            ),
            authored_attribute_bytes: effective(
                ceiling.authored_attribute_bytes,
                self.authored_attribute_bytes,
            ),
        }
    }
}

/// Opaque, structurally closed input that may still contain canonical defaults.
#[derive(Debug, Clone)]
pub struct CandidateDocument {
    version: KwdjProfileVersion,
    value: Value,
    limits: Limits,
}

/// Opaque normalized and semantically valid KWDJ value.
///
/// Construction is crate-private. External callers obtain instances only through
/// the validate/normalize entry points (`decode_normalize_validate`,
/// `normalize_and_validate`, `validate_normalized_json`) via
/// [`ValidatedDocument`]. There is no public constructor, `Default`, or
/// `serde::Deserialize` implementation.
///
/// ```compile_fail,E0424,E0451
/// use klenwriter_editor_kwdj::NormalizedDocument;
/// // Private field: external crates cannot assemble an unchecked document.
/// let _ = NormalizedDocument { inner: unimplemented!() };
/// ```
///
/// ```compile_fail
/// use klenwriter_editor_kwdj::NormalizedDocument;
/// // No Deserialize: unchecked JSON cannot become NormalizedDocument.
/// fn _parse(s: &str) -> NormalizedDocument {
///     serde_json::from_str(s).unwrap()
/// }
/// ```
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedDocument {
    inner: Document,
    table_captions: Vec<table_captions::TableCaption>,
}

impl NormalizedDocument {
    /// Original v1 Rust node view. For additive table metadata use
    /// [`Self::table_caption`], or [`Self::to_json_value`] for the full wire document.
    pub fn model(&self) -> &model::Document {
        &self.inner
    }

    /// Raw stored caption at a sequence of zero-based child indices from the root.
    pub fn table_caption(&self, indices: &[usize]) -> Option<&str> {
        self.table_captions
            .binary_search_by(|c| c.indices.as_slice().cmp(indices))
            .ok()
            .map(|i| self.table_captions[i].text.as_str())
    }

    /// Generic structural metrics; not CMS word count or reading-time policy.
    pub fn structural_metrics(&self) -> editor_core::document::TreeMetrics {
        editor_core::document::measure(&self.inner.content)
    }

    pub fn profile(&self) -> Profile {
        self.inner.profile
    }

    pub fn to_json_value(&self) -> Value {
        let mut value = serde_json::to_value(&self.inner).expect("KWDJ typed model must serialize");
        for caption in &self.table_captions {
            let mut node = &mut value;
            for &index in &caption.indices {
                node = &mut node["content"][index];
            }
            node["attrs"] = serde_json::json!({"caption":caption.text});
        }
        value
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdentityReference {
    pub id: Uuid,
    pub path: String,
}

/// Successful outcome of resolving an authored identity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityStatus {
    Exists,
    Missing,
}

/// Closed domain-safe failure returned when an identity backend cannot answer.
/// Backend-specific details must remain outside the KWDJ error boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum IdentityResolverError {
    #[error("identity resolution unavailable")]
    Unavailable,
}

/// Domain-only identity lookup boundary. Implementations may query any store,
/// while this crate remains independent of DB and web layers.
pub trait IdentityResolver {
    fn resolve_media(&self, id: &Uuid) -> Result<IdentityStatus, IdentityResolverError>;
    fn resolve_reference(&self, id: &Uuid) -> Result<IdentityStatus, IdentityResolverError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedDocument {
    document: NormalizedDocument,
    canonical_json: Vec<u8>,
    media_manifest: Vec<IdentityReference>,
    reference_manifest: Vec<IdentityReference>,
    normalization_events: Vec<NormalizationEvent>,
}

impl ValidatedDocument {
    pub fn document(&self) -> &NormalizedDocument {
        &self.document
    }

    pub fn canonical_json(&self) -> &[u8] {
        &self.canonical_json
    }

    pub fn media_manifest(&self) -> &[IdentityReference] {
        &self.media_manifest
    }

    pub fn reference_manifest(&self) -> &[IdentityReference] {
        &self.reference_manifest
    }

    pub fn normalization_events(&self) -> &[NormalizationEvent] {
        &self.normalization_events
    }

    /// Deterministic plain-text projections (`full_text`, `search_index_text`,
    /// `public_snippet_text`) derived only from the validated normalized document.
    ///
    /// This is the primary projection entry point for production callers.
    pub fn project_text(&self) -> Result<ProjectionResult, ProjectionError> {
        self.project_text_with_budget(ProjectionBudget::default())
    }

    /// Apply tighter operational limits without changing document admission.
    pub fn project_text_with_budget(
        &self,
        budget: ProjectionBudget,
    ) -> Result<ProjectionResult, ProjectionError> {
        project::project_document(&self.document.inner, budget)
    }
}

impl NormalizedDocument {
    /// Project plain text from an already-validated opaque handle.
    ///
    /// Prefer [`ValidatedDocument::project_text`] when the full validated result
    /// is in hand. This method exists so callers that already hold
    /// `&NormalizedDocument` from [`ValidatedDocument::document`] need not keep
    /// the outer wrapper. It is still capability-safe: unchecked KWDJ cannot
    /// construct `NormalizedDocument`.
    pub fn project_text(&self) -> Result<ProjectionResult, ProjectionError> {
        self.project_text_with_budget(ProjectionBudget::default())
    }

    /// Apply tighter operational limits without changing document admission.
    pub fn project_text_with_budget(
        &self,
        budget: ProjectionBudget,
    ) -> Result<ProjectionResult, ProjectionError> {
        project::project_document(&self.inner, budget)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NormalizationEvent {
    EmptyMarksRemoved,
    OrderedStartDefaultRemoved,
    UnitSpanRemoved,
    VerseIndentDefaultRemoved,
}

impl NormalizationEvent {
    pub fn code(self) -> &'static str {
        match self {
            Self::EmptyMarksRemoved => "kwdj.normalized_empty_marks_removed",
            Self::OrderedStartDefaultRemoved => "kwdj.normalized_ordered_start_default_removed",
            Self::UnitSpanRemoved => "kwdj.normalized_unit_spans_removed",
            Self::VerseIndentDefaultRemoved => "kwdj.normalized_verse_indent_default_removed",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KwdjErrorCode {
    InvalidJson,
    InvalidEnvelope,
    UnsupportedSchema,
    UnsupportedSchemaVersion,
    InvalidStructure,
    UnknownNode,
    UnknownMark,
    UnknownAttribute,
    NonNormalized,
    NonNormalizedEmptyMarks,
    NonNormalizedOrderedStartDefault,
    NonNormalizedUnitSpan,
    DuplicateMarkType,
    IncompatibleMarks,
    InvalidProfileContent,
    InvalidVerse,
    RecursiveSpoiler,
    RecursiveWarning,
    RecursiveDisclosure,
    NestedTable,
    TableNotRectangular,
    InvalidUuid,
    UnsafeUrl,
    InvalidMediaAccessibility,
    MissingMediaIdentity,
    MissingReferenceIdentity,
    IdentityResolutionFailed,
    ResourceLimitExceeded,
    OperationalBudgetExceeded,
    CommandSelectionRequired,
    CommandUnsupportedContext,
    ClipboardInvalidContext,
    TableCellOperationUnsupported,
    CommandUnknown,
    CommandPoetryUnavailable,
    CommandTableUnavailable,
    CommandHostRequired,
    CommandLossyTransform,
    CommandReferenceProtected,
    CommandQueryMismatch,
    CommandOrderedOverflow,
    CommandInvalidTarget,
}

impl KwdjErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidJson => "kwdj.invalid_json",
            Self::InvalidEnvelope => "kwdj.invalid_envelope",
            Self::UnsupportedSchema => "kwdj.unsupported_schema",
            Self::UnsupportedSchemaVersion => "kwdj.unsupported_schema_version",
            Self::InvalidStructure => "kwdj.invalid_structure",
            Self::UnknownNode => "kwdj.unknown_node",
            Self::UnknownMark => "kwdj.unknown_mark",
            Self::UnknownAttribute => "kwdj.unknown_attribute",
            Self::NonNormalized => "kwdj.non_normalized",
            Self::NonNormalizedEmptyMarks => "kwdj.non_normalized_empty_marks",
            Self::NonNormalizedOrderedStartDefault => "kwdj.non_normalized_ordered_start_default",
            Self::NonNormalizedUnitSpan => "kwdj.non_normalized_unit_span",
            Self::DuplicateMarkType => "kwdj.duplicate_mark_type",
            Self::IncompatibleMarks => "kwdj.incompatible_marks",
            Self::InvalidProfileContent => "kwdj.invalid_profile_content",
            Self::InvalidVerse => "kwdj.invalid_verse",
            Self::RecursiveSpoiler => "kwdj.recursive_spoiler",
            Self::RecursiveWarning => "kwdj.recursive_warning",
            Self::RecursiveDisclosure => "kwdj.recursive_disclosure",
            Self::NestedTable => "kwdj.nested_table",
            Self::TableNotRectangular => "kwdj.table_not_rectangular",
            Self::InvalidUuid => "kwdj.invalid_uuid",
            Self::UnsafeUrl => "kwdj.unsafe_url",
            Self::InvalidMediaAccessibility => "kwdj.invalid_media_accessibility",
            Self::MissingMediaIdentity => "kwdj.media_identity_unresolved",
            Self::MissingReferenceIdentity => "kwdj.reference_identity_unresolved",
            Self::IdentityResolutionFailed => "kwdj.identity_resolution_failed",
            Self::ResourceLimitExceeded => "kwdj.resource_limit_exceeded",
            Self::OperationalBudgetExceeded => "kwdj.admission_budget_exceeded",
            Self::CommandSelectionRequired => "kwdj.command_selection_required",
            Self::CommandUnsupportedContext => "kwdj.command_unsupported_context",
            Self::ClipboardInvalidContext => "clipboard.invalid_context",
            Self::TableCellOperationUnsupported => "kwdj.table_cell_operation_unsupported",
            Self::CommandUnknown => "kwdj.command_unknown",
            Self::CommandPoetryUnavailable => "kwdj.command_poetry_unavailable",
            Self::CommandTableUnavailable => "kwdj.command_table_unavailable",
            Self::CommandHostRequired => "kwdj.command_host_required",
            Self::CommandLossyTransform => "kwdj.command_lossy_transform",
            Self::CommandReferenceProtected => "kwdj.command_reference_protected",
            Self::CommandQueryMismatch => "kwdj.command_query_mismatch",
            Self::CommandOrderedOverflow => "kwdj.command_ordered_overflow",
            Self::CommandInvalidTarget => "kwdj.command_invalid_target",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ErrorContext {
    pub category: Option<&'static str>,
    pub limit: Option<&'static str>,
    pub maximum: Option<u64>,
    pub observed: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{code} at {path}", code = .code.as_str())]
pub struct KwdjError {
    pub code: KwdjErrorCode,
    pub path: String,
    pub context: ErrorContext,
}

impl KwdjError {
    pub(crate) fn operational(error: editor_core::limits::LimitExceeded) -> Self {
        Self {
            code: KwdjErrorCode::OperationalBudgetExceeded,
            path: String::new(),
            context: ErrorContext {
                category: Some("operational_admission"),
                limit: Some(error.name),
                maximum: Some(error.maximum),
                observed: Some(error.observed),
            },
        }
    }

    pub(crate) fn new(code: KwdjErrorCode, path: impl Into<String>) -> Self {
        Self {
            code,
            path: path.into(),
            context: ErrorContext::default(),
        }
    }

    pub(crate) fn categorized(
        code: KwdjErrorCode,
        path: impl Into<String>,
        category: &'static str,
    ) -> Self {
        Self {
            code,
            path: path.into(),
            context: ErrorContext {
                category: Some(category),
                ..ErrorContext::default()
            },
        }
    }

    pub(crate) fn limit(
        path: impl Into<String>,
        limit: &'static str,
        maximum: u64,
        observed: u64,
    ) -> Self {
        Self {
            code: KwdjErrorCode::ResourceLimitExceeded,
            path: path.into(),
            context: ErrorContext {
                limit: Some(limit),
                maximum: Some(maximum),
                observed: Some(observed),
                ..ErrorContext::default()
            },
        }
    }
}

/// Parse, preflight, and prove that an input uses only KWDJ v1 closed shapes.
/// Canonical defaults may still be present and are preserved in the opaque input.
pub fn decode_candidate(input: &[u8]) -> Result<CandidateDocument, KwdjError> {
    decode_candidate_with_limits(input, Limits::default())
}

pub fn decode_candidate_with_limits(
    input: &[u8],
    limits: Limits,
) -> Result<CandidateDocument, KwdjError> {
    decode_candidate_with_limits_and_budget(input, limits, AdmissionBudget::default())
}

pub fn decode_candidate_with_limits_and_budget(
    input: &[u8],
    limits: Limits,
    budget: AdmissionBudget,
) -> Result<CandidateDocument, KwdjError> {
    let value = admission::parse_raw(input, budget)?;
    decode_candidate_owned(value, limits, budget, KwdjProfileVersion::V1_1)
}

fn decode_candidate_owned(
    value: Value,
    limits: Limits,
    budget: AdmissionBudget,
    version: KwdjProfileVersion,
) -> Result<CandidateDocument, KwdjError> {
    check_candidate_shape(&value, budget, version)?;
    decode_checked_value(value, limits, version)
}

/// Admit an already-parsed borrowed value without serializing and parsing it
/// again. Operational accounting precedes every snapshot copy. Raw-byte policy
/// belongs to the caller's transport; this route has no raw input bytes.
pub fn decode_candidate_value(input: &Value) -> Result<CandidateDocument, KwdjError> {
    decode_candidate_value_with_limits_and_budget(
        input,
        Limits::default(),
        AdmissionBudget::default(),
    )
}

pub fn decode_candidate_value_with_limits_and_budget(
    input: &Value,
    limits: Limits,
    budget: AdmissionBudget,
) -> Result<CandidateDocument, KwdjError> {
    check_candidate_shape(input, budget, KwdjProfileVersion::V1_1)?;
    decode_checked_value(input.clone(), limits, KwdjProfileVersion::V1_1)
}

fn check_candidate_shape(
    value: &Value,
    budget: AdmissionBudget,
    version: KwdjProfileVersion,
) -> Result<(), KwdjError> {
    admission::check_value(value, budget)?;
    preflight(value)?;
    let null_path = explicit_null_path(value);
    candidate_validate::check_original_headers(value, budget.effective().preflight, version)?;
    reject_explicit_null(null_path)
}

// Opaque candidates cannot be constructed or mutated outside this module.
fn decode_checked_value(
    value: Value,
    limits: Limits,
    version: KwdjProfileVersion,
) -> Result<CandidateDocument, KwdjError> {
    let mut probe = value.clone();
    let mut ignored = Vec::new();
    normalize::normalize_value(&mut probe, "", &mut ignored)?;
    decode_document(&mut probe, version)?;
    drop(probe);
    Ok(CandidateDocument {
        version,
        value,
        limits: limits.effective(),
    })
}

/// Normalize and validate a previously decoded candidate atomically.
pub fn normalize_and_validate(
    candidate: CandidateDocument,
    identities: &dyn IdentityResolver,
) -> Result<ValidatedDocument, KwdjError> {
    let mut value = candidate.value;
    let mut events = Vec::new();
    normalize::normalize_value(&mut value, "", &mut events)?;
    let document = decode_document(&mut value, candidate.version)?;
    drop(value);
    finish_validation(document, events, identities, candidate.limits)
}

/// Convenience entry point for untrusted pre-normalized input.
pub fn decode_normalize_validate(
    input: &[u8],
    identities: &dyn IdentityResolver,
) -> Result<ValidatedDocument, KwdjError> {
    decode_normalize_validate_with_limits_and_budget(
        input,
        identities,
        Limits::default(),
        AdmissionBudget::default(),
    )
}

pub fn decode_normalize_validate_with_limits_and_budget(
    input: &[u8],
    identities: &dyn IdentityResolver,
    limits: Limits,
    budget: AdmissionBudget,
) -> Result<ValidatedDocument, KwdjError> {
    normalize_and_validate(
        decode_candidate_with_limits_and_budget(input, limits, budget)?,
        identities,
    )
}

/// Decode a value that already claims to be normalized canonical KWDJ.
/// Canonical defaults or other normalizable spellings are rejected, not repaired.
pub fn validate_normalized_json(
    input: &[u8],
    identities: &dyn IdentityResolver,
) -> Result<ValidatedDocument, KwdjError> {
    validate_normalized_json_with_limits(input, identities, Limits::default())
}

pub fn validate_normalized_json_with_limits(
    input: &[u8],
    identities: &dyn IdentityResolver,
    limits: Limits,
) -> Result<ValidatedDocument, KwdjError> {
    validate_normalized_json_with_limits_and_budget(
        input,
        identities,
        limits,
        AdmissionBudget::default(),
    )
}

pub fn validate_normalized_json_with_limits_and_budget(
    input: &[u8],
    identities: &dyn IdentityResolver,
    limits: Limits,
    budget: AdmissionBudget,
) -> Result<ValidatedDocument, KwdjError> {
    let value = admission::parse_raw(input, budget)?;
    validate_normalized_value(value, identities, limits, budget, KwdjProfileVersion::V1_1)
}

pub(crate) fn validate_normalized_value(
    mut value: Value,
    identities: &dyn IdentityResolver,
    limits: Limits,
    budget: AdmissionBudget,
    version: KwdjProfileVersion,
) -> Result<ValidatedDocument, KwdjError> {
    admission::check_value(&value, budget)?;
    preflight(&value)?;
    let null_check = reject_explicit_null(explicit_null_path(&value));
    normalize::ensure_normalized(&value, "")?;
    let document = decode_document(&mut value, version)?;
    null_check?;
    drop(value);
    finish_validation(document, Vec::new(), identities, limits.effective())
}

pub fn canonical_json(document: &NormalizedDocument) -> Vec<u8> {
    canonical_value(&document.to_json_value()).into_bytes()
}

fn finish_validation(
    normalized: NormalizedDocument,
    events: Vec<NormalizationEvent>,
    identities: &dyn IdentityResolver,
    limits: Limits,
) -> Result<ValidatedDocument, KwdjError> {
    for caption in &normalized.table_captions {
        if caption.text.len() as u64 > limits.authored_attribute_bytes {
            validate::check_attribute(
                &caption.text,
                &caption.path(),
                limits.authored_attribute_bytes,
            )?;
        }
    }
    let canonical_json = canonical_json(&normalized);
    let manifests = validate::validate(
        &normalized.inner,
        canonical_json.len() as u64,
        identities,
        limits,
    )?;
    Ok(ValidatedDocument {
        document: normalized,
        canonical_json,
        media_manifest: manifests.media,
        reference_manifest: manifests.references,
        normalization_events: events,
    })
}

fn preflight(value: &Value) -> Result<(), KwdjError> {
    let root = value
        .as_object()
        .ok_or_else(|| KwdjError::new(KwdjErrorCode::InvalidEnvelope, ""))?;
    match root.get("schema").and_then(Value::as_str) {
        Some("klenwriter.document") => {}
        Some(_) => return Err(KwdjError::new(KwdjErrorCode::UnsupportedSchema, "/schema")),
        None => return Err(KwdjError::new(KwdjErrorCode::InvalidEnvelope, "/schema")),
    }
    match root.get("schema_version").and_then(Value::as_u64) {
        Some(1) => Ok(()),
        Some(_) => Err(KwdjError::new(
            KwdjErrorCode::UnsupportedSchemaVersion,
            "/schema_version",
        )),
        None => Err(KwdjError::new(
            KwdjErrorCode::InvalidEnvelope,
            "/schema_version",
        )),
    }
}

enum NullPathSegment<'a> {
    Field(&'a str),
    Index(usize),
}

// Resource preflight bounds this walk. Inspect the original wire values before
// normalization or Serde can erase them. Existing shape diagnostics retain
// precedence, so the diagnostic pointer is built only if the null is refused.
fn explicit_null_path(value: &Value) -> Option<Vec<NullPathSegment<'_>>> {
    match value {
        Value::Null => Some(Vec::new()),
        Value::Array(values) => values.iter().enumerate().find_map(|(index, value)| {
            let mut path = explicit_null_path(value)?;
            path.push(NullPathSegment::Index(index));
            Some(path)
        }),
        Value::Object(fields) => fields.iter().find_map(|(key, value)| {
            let mut path = explicit_null_path(value)?;
            path.push(NullPathSegment::Field(key));
            Some(path)
        }),
        _ => None,
    }
}

fn reject_explicit_null(path: Option<Vec<NullPathSegment<'_>>>) -> Result<(), KwdjError> {
    if let Some(path) = path {
        let mut pointer = String::new();
        for segment in path.into_iter().rev() {
            pointer.push('/');
            match segment {
                NullPathSegment::Field(key) => pointer.push_str(&pointer_escape(key)),
                NullPathSegment::Index(index) => pointer.push_str(&index.to_string()),
            }
        }
        return Err(KwdjError::new(KwdjErrorCode::InvalidStructure, pointer));
    }
    Ok(())
}

fn decode_document(
    value: &mut Value,
    version: KwdjProfileVersion,
) -> Result<NormalizedDocument, KwdjError> {
    scan_known_types(value, "")?;
    let table_captions = match version {
        KwdjProfileVersion::V1_0 => Vec::new(),
        KwdjProfileVersion::V1_1 => table_captions::take_captions(value)?,
    };
    let inner = decode_document_shape(value)?;
    Ok(NormalizedDocument {
        inner,
        table_captions,
    })
}

// Shared closed Document authority. A shallow original envelope has no child
// payload to scan and must refuse its own unknown fields before interpreting
// their contents as node metadata.
fn decode_document_shape(value: &Value) -> Result<Document, KwdjError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|_| KwdjError::new(KwdjErrorCode::InvalidStructure, ""))?;
    let mut deserializer = serde_json::Deserializer::from_slice(&bytes);
    serde_path_to_error::deserialize(&mut deserializer).map_err(|error| {
        let path = serde_path_to_pointer(error.path());
        let message = error.inner().to_string();
        let code = if message.contains("unknown variant") {
            if path.contains("/marks/") {
                KwdjErrorCode::UnknownMark
            } else {
                KwdjErrorCode::UnknownNode
            }
        } else if message.contains("unknown field") {
            KwdjErrorCode::UnknownAttribute
        } else {
            KwdjErrorCode::InvalidStructure
        };
        let path = if code == KwdjErrorCode::UnknownAttribute {
            unknown_field_name(&message)
                .map(|field| key_path(&path, field))
                .unwrap_or(path)
        } else {
            path
        };
        KwdjError::new(code, path)
    })
}

fn unknown_field_name(message: &str) -> Option<&str> {
    let tail = message.strip_prefix("unknown field `")?;
    tail.split('`').next()
}

// Serde's internally tagged unit variants ignore extra fields even with
// deny_unknown_fields on the enum. Preserve the public model's unit variants,
// but close their wire objects before typed decoding can discard authored data.
fn check_empty_variant_fields(
    object: &serde_json::Map<String, Value>,
    path: &str,
) -> Result<(), KwdjError> {
    if let Some(key) = object.keys().find(|key| key.as_str() != "type") {
        return Err(KwdjError::new(
            KwdjErrorCode::UnknownAttribute,
            key_path(path, key),
        ));
    }
    Ok(())
}

fn scan_known_types(value: &Value, path: &str) -> Result<(), KwdjError> {
    match value {
        Value::Array(values) => {
            for (index, value) in values.iter().enumerate() {
                scan_known_types(value, &index_path(path, index))?;
            }
        }
        Value::Object(object) => {
            if let Some(marks) = object.get("marks").and_then(Value::as_array) {
                for (index, mark) in marks.iter().enumerate() {
                    if let Some(kind) = mark.get("type").and_then(Value::as_str)
                        && !matches!(
                            kind,
                            "strong"
                                | "emphasis"
                                | "strike"
                                | "code"
                                | "subscript"
                                | "superscript"
                                | "text_color"
                                | "highlight"
                                | "link"
                                | "reference_link"
                        )
                    {
                        return Err(KwdjError::new(
                            KwdjErrorCode::UnknownMark,
                            key_path(&index_path(&key_path(path, "marks"), index), "type"),
                        ));
                    }
                    if matches!(
                        mark.get("type").and_then(Value::as_str),
                        Some(
                            "strong" | "emphasis" | "strike" | "code" | "subscript" | "superscript"
                        )
                    ) && let Some(fields) = mark.as_object()
                    {
                        check_empty_variant_fields(
                            fields,
                            &index_path(&key_path(path, "marks"), index),
                        )?;
                    }
                }
            }
            if let Some(kind) = object.get("type").and_then(Value::as_str)
                && !matches!(
                    kind,
                    "text"
                        | "paragraph"
                        | "heading"
                        | "hard_break"
                        | "scene_break"
                        | "code_block"
                        | "blockquote"
                        | "list_item"
                        | "task_item"
                        | "bullet_list"
                        | "ordered_list"
                        | "task_list"
                        | "table_header"
                        | "table_cell"
                        | "table_row"
                        | "table"
                        | "media_image"
                        | "literary_block"
                        | "warning"
                        | "spoiler"
                        | "disclosure"
                        | "verse_line"
                        | "stanza_break"
                        | "verse"
                )
            {
                return Err(KwdjError::new(
                    KwdjErrorCode::UnknownNode,
                    key_path(path, "type"),
                ));
            }
            if matches!(
                object.get("type").and_then(Value::as_str),
                Some("hard_break" | "scene_break")
            ) {
                check_empty_variant_fields(object, path)?;
            }
            for (key, value) in object {
                if key != "marks" {
                    scan_known_types(value, &key_path(path, key))?;
                }
            }
        }
        _ => {}
    }
    Ok(())
}

fn serde_path_to_pointer(path: &serde_path_to_error::Path) -> String {
    use serde_path_to_error::Segment;
    let mut out = String::new();
    for segment in path {
        out.push('/');
        match segment {
            Segment::Seq { index } => out.push_str(&index.to_string()),
            Segment::Map { key } | Segment::Enum { variant: key } => {
                out.push_str(&pointer_escape(key));
            }
            Segment::Unknown => out.push('?'),
        }
    }
    out
}

pub(crate) use editor_core::json::{canonical_value, index_path, key_path, pointer_escape};

pub const PROFILE_ID: &str = "org.klenwriter.kwdj";
pub const PACKAGE_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const CORE_PACKAGE_VERSION: &str = editor_core::PACKAGE_VERSION;
