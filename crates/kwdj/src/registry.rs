// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Public schema registration complements the normative KWDJ validator. Context,
//! identity services, normalization, URL policy and seven domain limits remain
//! in that validator; schema admission cannot grant those capabilities.

use std::collections::BTreeMap;
use std::sync::{Arc, OnceLock};

use crate::KwdjProfileVersion;
use editor_core::cache::{CacheUpdate, CandidateCache};
use editor_core::transaction::{WorkLimits, WorkMeter};
use editor_registry::{
    CompilerLimits, ExtensionDescriptor, ExtensionIdentity, FrozenRegistry, Grammar,
    ProfileDescriptor, RegistryDescriptor, SchemaCache, compile_descriptor,
};

/// Trusted module registration. Supplying this value as an ordinary raw host
/// extension never confers permission to replace the mandatory KWDJ module.
pub fn base_registration() -> ExtensionDescriptor {
    base_registration_for(KwdjProfileVersion::V1_0)
}

pub fn base_registration_for(version: KwdjProfileVersion) -> ExtensionDescriptor {
    let mut registration: ExtensionDescriptor =
        serde_json::from_slice(include_bytes!("registry-base-v1.json"))
            .expect("shipped KWDJ registration is a closed descriptor");
    if version == KwdjProfileVersion::V1_1 {
        registration.version = version.base_version().into();
        let table = registration
            .nodes
            .iter_mut()
            .find(|node| node.id == "org.klenwriter.kwdj/table")
            .expect("shipped KWDJ registration includes the table node");
        table.attrs.insert(
            "caption".into(),
            editor_registry::AttributeField {
                required: false,
                value: editor_registry::AttributeSchema::String {
                    max_bytes: crate::MAX_AUTHORED_ATTRIBUTE_BYTES,
                },
            },
        );
    }
    registration.commands = crate::commands::KWDJ_COMMANDS
        .iter()
        .map(|command| editor_registry::CommandDescriptor::Compiled {
            id: command.id.into(),
        })
        .collect();
    registration
}

/// Additional ABI2 commands are absent from the legacy static catalog.
pub fn base_registration_v2() -> ExtensionDescriptor {
    base_registration_v2_for(KwdjProfileVersion::V1_0)
}

pub fn base_registration_v2_for(version: KwdjProfileVersion) -> ExtensionDescriptor {
    let mut registration = base_registration_for(version);
    registration.commands.extend(
        [
            crate::commands::CLIPBOARD_COMMAND_ID,
            crate::commands::MEDIA_COMMAND_ID,
            crate::commands::SET_LITERARY_KIND_COMMAND_ID,
            crate::commands::WRAP_LITERARY_BLOCK_COMMAND_ID,
            crate::commands::UNWRAP_LITERARY_BLOCK_COMMAND_ID,
            crate::commands::SET_WARNING_KIND_COMMAND_ID,
            crate::commands::WRAP_WARNING_COMMAND_ID,
            crate::commands::UNWRAP_WARNING_COMMAND_ID,
            crate::commands::SET_CONTAINER_LABEL_COMMAND_ID,
            crate::commands::WRAP_LABELED_CONTAINER_COMMAND_ID,
            crate::commands::UNWRAP_LABELED_CONTAINER_COMMAND_ID,
            crate::commands::DELETE_FORWARD_COMMAND_ID,
            crate::commands::INSERT_ROW_ABOVE_COMMAND_ID,
            crate::commands::INSERT_ROW_BELOW_COMMAND_ID,
            crate::commands::DELETE_ROW_COMMAND_ID,
            crate::commands::INCREASE_VERSE_INDENT_COMMAND_ID,
            crate::commands::DECREASE_VERSE_INDENT_COMMAND_ID,
            crate::commands::SET_TABLE_CELL_ALIGN_COMMAND_ID,
            crate::commands::INSERT_COLUMN_LEFT_COMMAND_ID,
            crate::commands::INSERT_COLUMN_RIGHT_COMMAND_ID,
            crate::commands::DELETE_COLUMN_COMMAND_ID,
            crate::commands::MERGE_CELLS_COMMAND_ID,
            crate::commands::SPLIT_CELL_COMMAND_ID,
            crate::commands::MOVE_CELL_COMMAND_ID,
        ]
        .map(|id| editor_registry::CommandDescriptor::Compiled { id: id.into() }),
    );
    if version == KwdjProfileVersion::V1_1 {
        registration
            .commands
            .push(editor_registry::CommandDescriptor::Compiled {
                id: crate::commands::SET_TABLE_CAPTION_COMMAND_ID.into(),
            });
    }
    registration
}

pub const TYPING_EXTENSION_ID: &str = "org.klenwriter.kwdj/typing-rules";
pub const TYPING_EXTENSION_VERSION: &str = "1.0.0";

/// The two input-only commands have compiled provenance, not host recipes.
pub fn typing_registration() -> ExtensionDescriptor {
    typing_registration_for(KwdjProfileVersion::V1_0)
}

pub fn typing_registration_for(version: KwdjProfileVersion) -> ExtensionDescriptor {
    ExtensionDescriptor {
        id: TYPING_EXTENSION_ID.into(),
        version: TYPING_EXTENSION_VERSION.into(),
        dependencies: vec![ExtensionIdentity {
            id: crate::KWDJ_BASE_EXTENSION_ID.into(),
            version: version.base_version().into(),
        }],
        nodes: vec![],
        marks: vec![],
        commands: [
            crate::commands::TYPED_INPUT_COMMAND_ID,
            crate::commands::RESTORE_INPUT_COMMAND_ID,
        ]
        .into_iter()
        .map(|id| editor_registry::CommandDescriptor::Compiled { id: id.into() })
        .collect(),
    }
}

pub fn typing_registry_descriptor() -> RegistryDescriptor {
    typing_registry_descriptor_for(KwdjProfileVersion::V1_0)
}

pub fn typing_registry_descriptor_for(version: KwdjProfileVersion) -> RegistryDescriptor {
    let mut descriptor = registry_descriptor_for(version);
    descriptor.selected_extensions.push(ExtensionIdentity {
        id: TYPING_EXTENSION_ID.into(),
        version: TYPING_EXTENSION_VERSION.into(),
    });
    descriptor
}

/// The codec accepts prose and poetry; the contextual domain validator owns
/// their distinct root policies. This common schema describes their union.
pub fn registry_descriptor() -> RegistryDescriptor {
    registry_descriptor_for(KwdjProfileVersion::V1_0)
}

pub fn registry_descriptor_for(version: KwdjProfileVersion) -> RegistryDescriptor {
    let blocks = [
        "paragraph",
        "heading",
        "blockquote",
        "bullet_list",
        "ordered_list",
        "task_list",
        "code_block",
        "scene_break",
        "table",
        "media_image",
        "literary_block",
        "warning",
        "spoiler",
        "disclosure",
        "verse",
    ];
    RegistryDescriptor {
        format: "editor-registry/1".into(),
        profile: ProfileDescriptor {
            id: crate::PROFILE_ID.into(),
            version: version.as_str().into(),
            codec_id: crate::KWDJ_CODEC_ID.into(),
            wire_version: 1,
        },
        selected_extensions: vec![ExtensionIdentity {
            id: crate::KWDJ_BASE_EXTENSION_ID.into(),
            version: version.base_version().into(),
        }],
        root: Grammar::Repeat {
            item: Box::new(Grammar::Choice {
                items: blocks
                    .into_iter()
                    .map(|name| Grammar::Type {
                        id: format!("{}/{name}", crate::PROFILE_ID),
                    })
                    .collect(),
            }),
            min: 1,
            max: crate::MAX_NODE_COUNT,
        },
        mark_policy: BTreeMap::new(),
        extensions: vec![],
    }
}

pub(crate) fn default_registry(version: KwdjProfileVersion) -> Arc<FrozenRegistry> {
    static LEGACY: OnceLock<Arc<FrozenRegistry>> = OnceLock::new();
    static CAPTIONS: OnceLock<Arc<FrozenRegistry>> = OnceLock::new();
    let registry = match version {
        KwdjProfileVersion::V1_0 => &LEGACY,
        KwdjProfileVersion::V1_1 => &CAPTIONS,
    };
    Arc::clone(registry.get_or_init(|| {
        let mut work = WorkMeter::new(WorkLimits::default());
        Arc::new(
            compile_descriptor(
                &registry_descriptor_for(version),
                &[base_registration_for(version)],
                CompilerLimits::default(),
                &mut work,
            )
            .expect("shipped KWDJ registration fits the distribution compiler"),
        )
    }))
}

impl<const SDK: bool> editor_registry::RegistryProfile for crate::ProfileWithCommands<'_, SDK> {
    fn registry(&self) -> &FrozenRegistry {
        self.registry()
    }
}

/// Both proofs are prepared under one budget and published together, after the
/// domain and schema validators succeed. Empty Default provides no reuse proof.
pub struct KwdjProfileCache<I: Copy + Eq + Ord> {
    pub(crate) domain: crate::KwdjCache<I>,
    pub(crate) schema: SchemaCache<I>,
}
impl<I: Copy + Eq + Ord> Default for KwdjProfileCache<I> {
    fn default() -> Self {
        Self {
            domain: Default::default(),
            schema: Default::default(),
        }
    }
}
pub struct KwdjProfileCachePatch<I: Copy + Eq + Ord> {
    pub(crate) domain: CacheUpdate<crate::KwdjCache<I>>,
    pub(crate) schema: CacheUpdate<SchemaCache<I>>,
}
impl<I: Copy + Eq + Ord> CandidateCache for KwdjProfileCache<I> {
    type Patch = KwdjProfileCachePatch<I>;
    fn publish(&mut self, patch: Self::Patch) {
        patch.domain.publish(&mut self.domain);
        patch.schema.publish(&mut self.schema);
    }
}
