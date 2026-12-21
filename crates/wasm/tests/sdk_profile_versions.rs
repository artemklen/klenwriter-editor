// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use klenwriter_editor_wasm::{sdk, sdk_v2};
use serde_json::{Value, json};

#[test]
fn both_abis_keep_the_published_table_contract_and_negotiate_captions() {
    use editor_kwdj::{KwdjProfileVersion, registry::registry_descriptor_for};

    let mut table = json!({"type":"table","content":[{"type":"table_row","content":[
        {"type":"table_cell","content":[{"type":"paragraph","content":[]}]}
    ]}]});
    for caption in [None, Some(""), Some("Synthetic caption")] {
        if let Some(caption) = caption {
            table["attrs"] = json!({"caption":caption});
        }
        let document = json!({"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":[table]});
        let source = serde_json::to_vec(&document).unwrap();
        for version in [KwdjProfileVersion::V1_0, KwdjProfileVersion::V1_1] {
            let legacy = sdk::manifest();
            let binding = legacy
                .profiles
                .iter()
                .find(|p| p.profile_version == version.as_str())
                .unwrap();
            assert_eq!(binding.extensions[0].version, version.as_str());
            let compiled = sdk_v2::manifest()
                .profiles
                .into_iter()
                .find(|p| {
                    p.profile_id == binding.profile_id
                        && p.profile_version == binding.profile_version
                })
                .unwrap();
            assert!(
                compiled
                    .compiled_extensions
                    .contains(&binding.extensions[0])
            );
            for admission in ["validate", "normalize"] {
                let facts = json!({"media":[],"references":[]});
                let options = json!({"abi":legacy.abi,"build_id":legacy.build_id,"profile":binding,
                    "admission":admission,"access":"read_only","identities":facts,"limits":null});
                let mut one = sdk::BridgeSession::new(&source, &options.to_string());
                let options = json!({"abi":"editor-sdk/2","build_id":legacy.build_id,"profile":binding,
                    "admission":admission,"access":"read_only","profile_options_json":json!({"identities":facts,"limits":null}).to_string(),
                    "registry_json":serde_json::to_string(&registry_descriptor_for(version)).unwrap()});
                let mut two = sdk_v2::BridgeSession::new(&source, &options.to_string());
                let init = serde_json::to_value(one.initialization()).unwrap();
                let init_two = serde_json::to_value(two.initialization()).unwrap();
                if version == KwdjProfileVersion::V1_0 && caption.is_some() {
                    for refused in [init, init_two] {
                        assert_eq!(refused["diagnostic"]["code"], "kwdj.unknown_attribute");
                        assert_eq!(refused["diagnostic"]["path"], "/content/0/attrs");
                        assert_eq!(refused["diagnostic"]["may_have_committed"], false);
                    }
                    assert!(two.context().is_none());
                } else {
                    assert_eq!(&two.context().unwrap().profile, binding);
                    let snapshot = |init: &Value| {
                        assert_eq!(init["status"], "ok", "{init}");
                        json!({"kind":"snapshot","stamp":init["value"]["state"]["stamp"],"max_bytes":8192}).to_string()
                    };
                    for response in [
                        one.call_json(&snapshot(&init)),
                        two.call_json(&snapshot(&init_two)),
                    ] {
                        let value: Value = serde_json::from_str(&response).unwrap();
                        assert_eq!(value["value"]["canonical_json"], document.to_string());
                    }
                }
                one.destroy();
                two.destroy();
            }
        }
    }
}
