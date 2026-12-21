// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use editor_bridge::{CreatedEndpoint, Distribution, Endpoint, SessionFactory};
use editor_protocol::v2::{CompiledProfileV2, OpenOptionsV2};
use editor_protocol::{DiagnosticDto, SdkResponse};
use klenwriter_editor_kwdj_sdk::KwdjFactory;
use serde_json::json;

struct HostFactory(CompiledProfileV2);

impl SessionFactory for HostFactory {
    fn capability(&self) -> CompiledProfileV2 {
        self.0.clone()
    }
    fn open(&self, _: &[u8], _: &OpenOptionsV2) -> Result<CreatedEndpoint, DiagnosticDto> {
        Err(editor_bridge::convert::diagnostic(
            "fixture.host_factory",
            "",
        ))
    }
}

#[test]
fn kwdj_additional_version_uses_only_unreserved_slots() {
    let mut expected = vec![KwdjFactory.capability()];
    for index in 1..16 {
        expected.push(CompiledProfileV2 {
            profile_id: format!("org.example.host{index}"),
            profile_version: "1.0.0".into(),
            codec_id: "org.example.host/json".into(),
            wire_version: 1,
            compiled_extensions: vec![],
        });
    }
    let caption_offer = KwdjFactory.additional_capabilities().remove(0);
    for primary_count in [15, 16] {
        let mut factories: Vec<Box<dyn SessionFactory>> = vec![Box::new(KwdjFactory)];
        for capability in &expected[1..primary_count] {
            factories.push(Box::new(HostFactory(capability.clone())));
        }
        let profiles = Distribution::new("capacity", factories)
            .unwrap()
            .manifest()
            .profiles;
        assert_eq!(profiles.len(), 16);
        assert!(
            expected[..primary_count]
                .iter()
                .all(|p| profiles.contains(p))
        );
        assert_eq!(profiles.contains(&caption_offer), primary_count == 15);
    }
}

#[test]
fn explicit_factory_handles_its_primary_even_if_kwdj_offers_it_optionally() {
    let caption_offer = KwdjFactory.additional_capabilities().remove(0);
    let binding = json!({"profile_id":caption_offer.profile_id, "profile_version":caption_offer.profile_version,
        "codec_id":caption_offer.codec_id, "wire_version":caption_offer.wire_version, "extensions":[]});
    let options = json!({"abi":"editor-sdk/2","build_id":"capacity","profile":binding,
        "access":"read_only","admission":"validate","registry_json":"{}","profile_options_json":"{}"});
    for reverse in [false, true] {
        let mut factories: Vec<Box<dyn SessionFactory>> = vec![
            Box::new(KwdjFactory),
            Box::new(HostFactory(caption_offer.clone())),
        ];
        if reverse {
            factories.reverse();
        }
        let distribution = Distribution::new("capacity", factories).unwrap();
        assert_eq!(distribution.manifest().profiles.len(), 2);
        let session = distribution.open(b"", &options.to_string());
        let SdkResponse::Refused { diagnostic } = session.initialization() else {
            panic!("expected sentinel from explicitly registered factory");
        };
        assert_eq!(diagnostic.code, "fixture.host_factory");
    }
}
