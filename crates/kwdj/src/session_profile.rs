// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Frozen KWDJ adapter for explicit session admission and snapshot export.
//!
//! Profile 1.0 is the default binding. Profile 1.1 opts into table captions
//! while retaining the same persisted schema and codec wire version.

use std::rc::Rc;
use std::sync::Arc;

use editor_core::candidate::CandidateRead;
use editor_core::document::Document;
use editor_core::profile::{AdmissionMode, BindingError, FrozenProfile, ProfileBinding};
use editor_core::transaction::{Operation, TransactionProfile, ValidationStats, WorkMeter};
use editor_registry::{CompilerLimits, FrozenRegistry, RegistryDescriptor, RegistryDiagnostic};
use thiserror::Error;

use crate::{
    AdmissionBudget, IdentityResolver, KwdjError, Limits, PROFILE_ID, Profile, ValidatedDocument,
};

pub const KWDJ_PROFILE_VERSION: &str = "1.0.0";
pub const KWDJ_CODEC_ID: &str = "org.klenwriter.kwdj/json";
pub const KWDJ_BASE_EXTENSION_ID: &str = "org.klenwriter.kwdj/base";
pub const KWDJ_BASE_EXTENSION_VERSION: &str = "1.0.0";

/// Compiled KWDJ contracts, each bound to its exact base extension.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum KwdjProfileVersion {
    V1_0,
    V1_1,
}

impl KwdjProfileVersion {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::V1_0 => KWDJ_PROFILE_VERSION,
            Self::V1_1 => "1.1.0",
        }
    }
    pub const fn base_version(self) -> &'static str {
        match self {
            Self::V1_0 => KWDJ_BASE_EXTENSION_VERSION,
            Self::V1_1 => "1.1.0",
        }
    }
}

enum ResolverBacking<'a> {
    Borrowed(&'a dyn IdentityResolver),
    OwnedRc(Rc<dyn IdentityResolver>),
}

/// Trusted compiled KWDJ semantics with borrowed or owned synchronous services.
///
/// Its public frozen schema is compiled through the same registration API used
/// by external profiles. The normative codec still owns all KWDJ domain rules.
pub type KwdjProfile<'a> = ProfileWithCommands<'a, false>;

/// The SDK2 adapter owns additive wire metadata alongside the original
/// exhaustive native intent. Both use the same frozen profile and planner.
pub type KwdjSdkProfile<'a> = ProfileWithCommands<'a, true>;

pub struct ProfileWithCommands<'a, const SDK: bool> {
    version: KwdjProfileVersion,
    binding: ProfileBinding,
    registry: Arc<FrozenRegistry>,
    identities: ResolverBacking<'a>,
    limits: Limits,
    budget: AdmissionBudget,
    clipboard_v2: bool,
    typing_rules: Option<crate::typing::TypingRules>,
}

impl<'a, const SDK: bool> ProfileWithCommands<'a, SDK> {
    pub fn new(
        identities: &'a dyn IdentityResolver,
        limits: Limits,
        budget: AdmissionBudget,
    ) -> Self {
        Self::new_for(KwdjProfileVersion::V1_0, identities, limits, budget)
    }

    pub fn new_for(
        version: KwdjProfileVersion,
        identities: &'a dyn IdentityResolver,
        limits: Limits,
        budget: AdmissionBudget,
    ) -> Self {
        Self::with_resolver(
            version,
            ResolverBacking::Borrowed(identities),
            limits,
            budget,
        )
    }

    fn with_resolver(
        version: KwdjProfileVersion,
        identities: ResolverBacking<'a>,
        limits: Limits,
        budget: AdmissionBudget,
    ) -> Self {
        let registry = crate::registry::default_registry(version);
        let binding = registry.binding().clone();
        Self {
            version,
            binding,
            registry,
            identities,
            limits: limits.effective(),
            budget: budget.effective(),
            clipboard_v2: false,
            typing_rules: None,
        }
    }

    pub(crate) fn identities(&self) -> &dyn IdentityResolver {
        match &self.identities {
            ResolverBacking::Borrowed(identities) => *identities,
            ResolverBacking::OwnedRc(identities) => identities.as_ref(),
        }
    }

    pub fn version(&self) -> KwdjProfileVersion {
        self.version
    }

    pub fn limits(&self) -> Limits {
        self.limits
    }

    pub fn budget(&self) -> AdmissionBudget {
        self.budget
    }

    pub fn registry(&self) -> &FrozenRegistry {
        &self.registry
    }
    pub fn registry_handle(&self) -> Arc<FrozenRegistry> {
        Arc::clone(&self.registry)
    }
    pub(crate) fn clipboard_v2(&self) -> bool {
        self.clipboard_v2
    }

    pub fn typing_rules(&self) -> Option<crate::typing::TypingRules> {
        self.typing_rules
    }

    /// Optional compiled registration and effective rules are frozen together.
    pub fn with_typing_registry_json(
        self,
        rules: crate::typing::TypingRules,
        input: &[u8],
        limits: CompilerLimits,
        work: &mut WorkMeter,
    ) -> Result<Self, KwdjProfileError> {
        let registry = editor_registry::compile_json(
            input,
            &[
                crate::registry::base_registration_v2_for(self.version),
                crate::registry::typing_registration_for(self.version),
            ],
            limits,
            work,
        )?;
        let mut profile = self.with_compiled_registry(registry)?;
        profile.clipboard_v2 = true;
        profile.typing_rules = Some(rules);
        Ok(profile)
    }

    pub fn with_clipboard_registry_json(
        self,
        input: &[u8],
        limits: CompilerLimits,
        work: &mut WorkMeter,
    ) -> Result<Self, KwdjProfileError> {
        let registry = editor_registry::compile_json(
            input,
            &[crate::registry::base_registration_v2_for(self.version)],
            limits,
            work,
        )?;
        let mut profile = self.with_compiled_registry(registry)?;
        profile.clipboard_v2 = true;
        Ok(profile)
    }

    /// Consumes an unmounted profile. Mandatory KWDJ definitions always come
    /// from this compiled module; host JSON cannot replace them. No Session
    /// exposes its owned profile for reconfiguration.
    pub fn with_registry_json(
        self,
        input: &[u8],
        limits: CompilerLimits,
        work: &mut WorkMeter,
    ) -> Result<Self, KwdjProfileError> {
        let registry = editor_registry::compile_json(
            input,
            &[crate::registry::base_registration_for(self.version)],
            limits,
            work,
        )?;
        self.with_compiled_registry(registry)
    }

    pub fn with_registry_descriptor(
        self,
        descriptor: &RegistryDescriptor,
        limits: CompilerLimits,
        work: &mut WorkMeter,
    ) -> Result<Self, KwdjProfileError> {
        let registry = editor_registry::compile_descriptor(
            descriptor,
            &[crate::registry::base_registration_for(self.version)],
            limits,
            work,
        )?;
        self.with_compiled_registry(registry)
    }

    fn with_compiled_registry(
        mut self,
        registry: FrozenRegistry,
    ) -> Result<Self, KwdjProfileError> {
        let expected = ProfileBinding::new(
            PROFILE_ID,
            self.version.as_str(),
            KWDJ_CODEC_ID,
            1,
            registry.binding().extensions(),
        )?;
        expected.ensure_matches(registry.binding())?;
        self.binding = registry.binding().clone();
        self.registry = Arc::new(registry);
        Ok(self)
    }
}

impl<const SDK: bool> ProfileWithCommands<'static, SDK> {
    /// Own the shared resolver without a self-reference or leaked lifetime.
    /// The resolver must not call host JavaScript during native preparation; its
    /// current facts may be updated by its owner outside active Session calls.
    pub fn new_owned(
        identities: Rc<dyn IdentityResolver>,
        limits: Limits,
        budget: AdmissionBudget,
    ) -> Self {
        Self::new_owned_for(KwdjProfileVersion::V1_0, identities, limits, budget)
    }

    pub fn new_owned_for(
        version: KwdjProfileVersion,
        identities: Rc<dyn IdentityResolver>,
        limits: Limits,
        budget: AdmissionBudget,
    ) -> Self {
        Self::with_resolver(
            version,
            ResolverBacking::OwnedRc(identities),
            limits,
            budget,
        )
    }
}

impl<const SDK: bool> std::fmt::Debug for ProfileWithCommands<'_, SDK> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("KwdjProfile")
            .field("binding", &self.binding)
            .field("limits", &self.limits)
            .field("budget", &self.budget)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum KwdjProfileError {
    #[error("{0}")]
    Binding(#[from] BindingError),
    #[error("{0}")]
    Document(#[from] KwdjError),
    #[error("{0}")]
    Registry(#[from] RegistryDiagnostic),
}

impl<const SDK: bool> FrozenProfile for ProfileWithCommands<'_, SDK> {
    type Context = Profile;
    type Admitted = ValidatedDocument;
    type Error = KwdjProfileError;
    type Cache<I: Copy + Eq + Ord> = crate::registry::KwdjProfileCache<I>;

    fn admission_cache_work_limits(&self) -> editor_core::transaction::WorkLimits {
        editor_core::transaction::ADMISSION_CACHE_WORK_LIMITS
    }

    fn seed_cache<V: CandidateRead>(
        &self,
        admitted: &Self::Admitted,
        view: &V,
        work: &mut WorkMeter,
    ) -> Result<Self::Cache<V::Id>, Self::Error> {
        let domain = crate::candidate_cache::seed(
            admitted.document().profile(),
            view,
            self.limits,
            self.budget,
            work,
        )?;
        let prepared = self.registry.validate_full(view, work)?;
        let mut schema = Default::default();
        prepared.cache.publish(&mut schema);
        Ok(crate::registry::KwdjProfileCache { domain, schema })
    }

    fn binding(&self) -> &ProfileBinding {
        &self.binding
    }

    fn admit_bytes(
        &self,
        requested: &ProfileBinding,
        input: &[u8],
        mode: AdmissionMode,
    ) -> Result<Self::Admitted, Self::Error> {
        self.binding.ensure_matches(requested)?;
        let value = crate::admission::parse_raw(input, self.budget)?;
        Ok(match mode {
            AdmissionMode::Strict => crate::validate_normalized_value(
                value,
                self.identities(),
                self.limits,
                self.budget,
                self.version,
            )?,
            AdmissionMode::Import => {
                let candidate =
                    crate::decode_candidate_owned(value, self.limits, self.budget, self.version)?;
                let mut work = WorkMeter::new(editor_core::transaction::WorkLimits::default());
                crate::registry_guards::imported(
                    &self.registry,
                    &candidate.value,
                    self.budget,
                    &mut work,
                )?;
                crate::normalize_and_validate(candidate, self.identities())?
            }
        })
    }

    fn context(&self, admitted: &Self::Admitted) -> Self::Context {
        admitted.document().profile()
    }

    fn to_document(&self, admitted: &Self::Admitted) -> Document {
        admitted.document().to_core_document()
    }

    fn admit_snapshot(
        &self,
        context: &Self::Context,
        document: &Document,
    ) -> Result<Self::Admitted, Self::Error> {
        Ok(crate::core_bridge::admit_core_document_for(
            document,
            *context,
            self.identities(),
            self.limits,
            self.budget,
            self.version,
        )?)
    }

    fn canonical<'a>(&self, admitted: &'a Self::Admitted) -> &'a [u8] {
        admitted.canonical_json()
    }
}

impl<const SDK: bool> TransactionProfile for ProfileWithCommands<'_, SDK> {
    fn normalize_scoped<V: editor_core::candidate::CandidateChanges>(
        &self,
        context: &Self::Context,
        view: &V,
        cache: &Self::Cache<V::Id>,
        work: &mut WorkMeter,
    ) -> Result<Vec<Operation<V::Id>>, Self::Error> {
        let ops = crate::candidate_cache::normalize(
            *context,
            view,
            &cache.domain,
            self.identities(),
            self.limits,
            self.budget,
            work,
        )?;
        let cached = cache
            .domain
            .matches(*context, view, self.limits, self.budget);
        crate::registry_guards::discarded(
            &self.registry,
            view,
            &ops,
            self.budget,
            work,
            |id, work| {
                if cached {
                    crate::candidate_cache::current_path(view, &cache.domain, id, work)
                } else {
                    crate::registry_guards::uncached_path(view, id, work)
                }
            },
        )?;
        Ok(ops)
    }
    fn validate_scoped<V: editor_core::candidate::CandidateChanges>(
        &self,
        context: &Self::Context,
        view: &V,
        cache: &Self::Cache<V::Id>,
        work: &mut WorkMeter,
    ) -> Result<editor_core::cache::PreparedValidation<Self::Cache<V::Id>>, Self::Error> {
        let domain = crate::candidate_cache::validate(
            *context,
            view,
            &cache.domain,
            self.identities(),
            self.limits,
            self.budget,
            work,
        )?;
        let schema = self.registry.validate_scoped(view, &cache.schema, work)?;
        Ok(editor_core::cache::PreparedValidation {
            stats: domain.stats,
            cache: editor_core::cache::CacheUpdate::Patch(crate::registry::KwdjProfileCachePatch {
                domain: domain.cache,
                schema: schema.cache,
            }),
        })
    }
    fn normalize_candidate<V: CandidateRead>(
        &self,
        context: &Self::Context,
        candidate: &V,
        work: &mut WorkMeter,
    ) -> Result<Vec<Operation<V::Id>>, Self::Error> {
        let operations = crate::edit_normalize::normalize_candidate(*context, candidate, work)?;
        crate::candidate_validate::check_discarded_metadata(
            candidate,
            &operations,
            self.identities(),
            self.limits,
            self.budget,
            work,
        )?;
        crate::registry_guards::discarded(
            &self.registry,
            candidate,
            &operations,
            self.budget,
            work,
            |id, work| crate::registry_guards::uncached_path(candidate, id, work),
        )?;
        Ok(operations)
    }

    fn validate_candidate<V: CandidateRead>(
        &self,
        context: &Self::Context,
        candidate: &V,
        work: &mut WorkMeter,
    ) -> Result<ValidationStats, Self::Error> {
        let stats = crate::candidate_validate::validate_candidate(
            *context,
            candidate,
            self.identities(),
            self.limits,
            self.budget,
            work,
        )?;
        self.registry.validate_full(candidate, work)?;
        Ok(stats)
    }
}

#[cfg(test)]
mod owned_tests {
    use super::*;
    use crate::{IdentityResolverError, IdentityStatus, KwdjErrorCode};
    use std::cell::Cell;
    use uuid::Uuid;

    struct Facts {
        current: Cell<Result<IdentityStatus, IdentityResolverError>>,
        calls: Cell<usize>,
        drops: Rc<Cell<usize>>,
    }
    impl Facts {
        fn new(drops: Rc<Cell<usize>>) -> Self {
            Self {
                current: Cell::new(Ok(IdentityStatus::Exists)),
                calls: Cell::new(0),
                drops,
            }
        }
    }
    impl IdentityResolver for Facts {
        fn resolve_media(&self, _: &Uuid) -> Result<IdentityStatus, IdentityResolverError> {
            panic!("reference-only fixture must not consult media")
        }
        fn resolve_reference(&self, _: &Uuid) -> Result<IdentityStatus, IdentityResolverError> {
            self.calls.set(self.calls.get() + 1);
            self.current.get()
        }
    }
    impl Drop for Facts {
        fn drop(&mut self) {
            self.drops.set(self.drops.get() + 1);
        }
    }
    fn reference() -> Vec<u8> {
        br#"{"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":[{"type":"paragraph","content":[{"type":"text","text":"reference","marks":[{"type":"reference_link","attrs":{"reference_entity_id":"00000000-0000-4000-8000-000000000001"}}]}]}]}"#.to_vec()
    }

    #[test]
    fn owned_profile_retains_resolver_after_external_owner_drops_then_releases_it() {
        let drops = Rc::new(Cell::new(0));
        let resolver = Rc::new(Facts::new(drops.clone()));
        let weak = Rc::downgrade(&resolver);
        let profile: KwdjProfile<'static> = KwdjProfile::new_owned(
            resolver.clone(),
            Limits::default(),
            AdmissionBudget::default(),
        );
        drop(resolver);
        assert!(weak.upgrade().is_some());
        let admitted = profile
            .admit_bytes(profile.binding(), &reference(), AdmissionMode::Strict)
            .unwrap();
        let canonical = profile.canonical(&admitted).to_vec();
        assert_eq!(weak.upgrade().unwrap().calls.get(), 1);
        drop(profile);
        assert!(weak.upgrade().is_none());
        assert_eq!(drops.get(), 1);
        assert_eq!(admitted.canonical_json(), canonical);
    }

    #[test]
    fn owned_profile_rechecks_current_facts_for_snapshot_and_retries_without_answer_cache() {
        let resolver = Rc::new(Facts::new(Rc::new(Cell::new(0))));
        let profile = KwdjProfile::new_owned(
            resolver.clone(),
            Limits::default(),
            AdmissionBudget::default(),
        );
        let admitted = profile
            .admit_bytes(profile.binding(), &reference(), AdmissionMode::Strict)
            .unwrap();
        let document = profile.to_document(&admitted);
        for (fact, code) in [
            (
                Ok(IdentityStatus::Missing),
                KwdjErrorCode::MissingReferenceIdentity,
            ),
            (
                Err(IdentityResolverError::Unavailable),
                KwdjErrorCode::IdentityResolutionFailed,
            ),
        ] {
            resolver.current.set(fact);
            let KwdjProfileError::Document(error) = profile
                .admit_snapshot(&Profile::Prose, &document)
                .unwrap_err()
            else {
                panic!("existing typed domain error must survive owned resolver")
            };
            assert_eq!(error.code, code);
            assert!(error.path.ends_with("/attrs/reference_entity_id"));
        }
        resolver.current.set(Ok(IdentityStatus::Exists));
        let retried = profile.admit_snapshot(&Profile::Prose, &document).unwrap();
        assert_eq!(retried.canonical_json(), admitted.canonical_json());
        assert_eq!(resolver.calls.get(), 4);
    }

    #[test]
    fn owned_and_borrowed_admission_share_binding_limits_and_strict_import_semantics() {
        let resolver = Rc::new(Facts::new(Rc::new(Cell::new(0))));
        let owned = KwdjProfile::new_owned(
            resolver.clone(),
            Limits {
                node_count: u64::MAX,
                ..Limits::default()
            },
            AdmissionBudget::default(),
        );
        let borrowed = KwdjProfile::new(
            resolver.as_ref(),
            Limits::default(),
            AdmissionBudget::default(),
        );
        assert_eq!(owned.binding(), borrowed.binding());
        assert_eq!(owned.limits(), borrowed.limits());
        assert_eq!(owned.budget(), borrowed.budget());
        let plain=br#"{"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":[{"type":"paragraph","content":[{"type":"text","text":"x","marks":[]}]}]}"#;
        for input in [reference(), plain.to_vec()] {
            for mode in [AdmissionMode::Strict, AdmissionMode::Import] {
                let actual = owned.admit_bytes(owned.binding(), &input, mode);
                let expected = borrowed.admit_bytes(borrowed.binding(), &input, mode);
                match (actual, expected) {
                    (Ok(a), Ok(b)) => {
                        assert_eq!(a.canonical_json(), b.canonical_json());
                        assert_eq!(a.reference_manifest(), b.reference_manifest());
                        assert_eq!(a.normalization_events(), b.normalization_events());
                    }
                    (Err(a), Err(b)) => assert_eq!(a, b),
                    _ => panic!("owned resolver must not alter codec semantics"),
                }
            }
        }
        resolver.calls.set(0);
        let mismatch = ProfileBinding::new(
            "org.other/profile",
            "1.0.0",
            KWDJ_CODEC_ID,
            1,
            owned.binding().extensions(),
        )
        .unwrap();
        assert_eq!(
            owned
                .admit_bytes(&mismatch, b"malformed document", AdmissionMode::Strict)
                .unwrap_err(),
            KwdjProfileError::Binding(BindingError::ProfileMismatch)
        );
        assert_eq!(resolver.calls.get(), 0);
    }
}
