// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Native-only trusted witnesses for the two explicitly supported DOM bindings.
//! Candidate IDs come from selected public registrations, then every descriptor
//! and owner is resolved through the same FrozenRegistry used by SDK2 factories.
#[cfg(not(target_arch = "wasm32"))]
fn inventory(
    descriptor: &editor_registry::RegistryDescriptor,
    mandatory: &[editor_registry::ExtensionDescriptor],
) -> serde_json::Value {
    use editor_core::transaction::{WorkLimits, WorkMeter};
    use editor_registry::{CompilerLimits, compile_descriptor};
    use serde_json::json;
    use std::collections::BTreeSet;

    assert!(
        descriptor.extensions.is_empty(),
        "exact base composition only"
    );
    let registry = compile_descriptor(
        descriptor,
        mandatory,
        CompilerLimits::default(),
        &mut WorkMeter::new(WorkLimits::default()),
    )
    .expect("shipped composition must compile");
    let selected: BTreeSet<_> = descriptor
        .selected_extensions
        .iter()
        .map(|value| value.id.as_str())
        .collect();
    let mut nodes = Vec::new();
    let mut marks = Vec::new();
    for extension in mandatory {
        assert!(selected.contains(extension.id.as_str()));
        for candidate in &extension.nodes {
            let actual = registry.node(&candidate.id).expect("compiled node");
            assert_eq!(actual.owner, extension.id);
            assert_eq!(
                serde_json::to_value(actual.descriptor).unwrap(),
                serde_json::to_value(candidate).unwrap()
            );
            nodes.push(json!({
                "id": actual.descriptor.id,
                "owner": actual.owner,
                "primitive": actual.descriptor.primitive,
                "attributes": actual.descriptor.attrs.keys().collect::<Vec<_>>(),
                "attributeSchemas": actual.descriptor.attrs,
                "children": actual.descriptor.children,
                "allowedMarks": actual.allowed_marks(),
            }));
        }
        for candidate in &extension.marks {
            let actual = registry.mark(&candidate.id).expect("compiled mark");
            assert_eq!(actual.owner, extension.id);
            assert_eq!(
                serde_json::to_value(actual.descriptor).unwrap(),
                serde_json::to_value(candidate).unwrap()
            );
            marks.push(json!({
                "id": actual.descriptor.id,
                "owner": actual.owner,
                "attributes": actual.descriptor.attrs.keys().collect::<Vec<_>>(),
                "attributeSchemas": actual.descriptor.attrs,
                "excludes": actual.descriptor.excludes,
            }));
        }
    }
    nodes.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    marks.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    let command_witnesses: Vec<_> = registry
        .catalog_ids()
        .iter()
        .map(|id| {
            let actual = registry.command(id).expect("compiled command");
            assert!(selected.contains(actual.owner));
            assert!(registry.compiled_catalog_ids().contains(id));
            json!({"id": id, "owner": actual.owner, "descriptor": actual.descriptor})
        })
        .collect();
    json!({
        "profile": editor_bridge::convert::profile_out(registry.binding()),
        "registryDigest": registry.digest().to_hex(),
        "extensions": registry.extension_order().iter().map(|value| json!({
            "id": value.id(), "version": value.version(),
        })).collect::<Vec<_>>(),
        "inventory": {"nodes": nodes, "marks": marks, "commands": registry.catalog_ids()},
        "commandWitnesses": command_witnesses,
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    use editor_kwdj::{KwdjProfileVersion, registry};
    let kwdj_inventories = |version| {
        let descriptor = registry::registry_descriptor_for(version);
        let basic = inventory(&descriptor, &[registry::base_registration_v2_for(version)]);
        let typing_descriptor = registry::typing_registry_descriptor_for(version);
        let typing = inventory(
            &typing_descriptor,
            &[
                registry::base_registration_v2_for(version),
                registry::typing_registration_for(version),
            ],
        );
        (descriptor, basic, typing_descriptor, typing)
    };
    let (kwdj_descriptor, kwdj, typing_descriptor, kwdj_typing) =
        kwdj_inventories(KwdjProfileVersion::V1_0);
    let (kwdj11_descriptor, kwdj11, typing11_descriptor, kwdj_typing11) =
        kwdj_inventories(KwdjProfileVersion::V1_1);
    // Static catalog comes from native command targets and the same compiled
    // registration witness; no JavaScript target registry is authored here.
    for id in [
        "org.klenwriter.kwdj/command/insert-block",
        "org.klenwriter.kwdj/command/accept-slash",
    ] {
        assert!(
            kwdj["commandWitnesses"]
                .as_array()
                .unwrap()
                .iter()
                .any(|w| w["id"] == id)
        );
    }
    let insertions: Vec<_> = editor_kwdj::commands::KWDJ_SLASH_CANDIDATES.iter().map(|candidate| {
        serde_json::json!({"id": candidate.id, "target": editor_kwdj_sdk::target_out(&candidate.target)})
    }).collect();
    let additions: Vec<_> = editor_kwdj_sdk::wire_v2::KWDJ_SLASH_ADDITIONS_V2
        .iter()
        .map(|(id, target)| serde_json::json!({"id": id, "target": target}))
        .collect();
    let text_types: Vec<_> = editor_kwdj::commands::KWDJ_SLASH_TEXT_BLOCK_TYPES
        .iter()
        .map(|id| {
            let actual = kwdj["inventory"]["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .find(|node| node["id"] == *id)
                .expect("eligible native type is compiled");
            assert_eq!(actual["primitive"], "text_block");
            *id
        })
        .collect();
    let notes_descriptor =
        serde_json::from_slice(include_bytes!("../../../examples/notes-extension/d0.json"))
            .expect("shipped Notes D0 descriptor");
    let notes = inventory(
        &notes_descriptor,
        &[editor_notes::base_registration(&[
            editor_notes::PARAGRAPH.into()
        ])],
    );
    serde_json::to_writer_pretty(
        std::io::stdout(),
        &serde_json::json!({"format": "klenwriter-editor-dom-inventory/1", "kwdj": kwdj, "kwdjRegistry": kwdj_descriptor, "kwdjTyping": kwdj_typing, "kwdjTypingRegistry": typing_descriptor, "kwdj11": kwdj11, "kwdjTyping11": kwdj_typing11, "kwdj11Registry": kwdj11_descriptor, "kwdjTyping11Registry": typing11_descriptor, "notesD0": notes, "kwdjInsertions": {"candidates": insertions, "additions": additions, "textBlockTypes": text_types}}),
    )
    .unwrap();
    println!();
}

#[cfg(target_arch = "wasm32")]
fn main() {}
