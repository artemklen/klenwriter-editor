// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use super::{replace_ranges::leaves, *};

const ID: &str = "aaaaaaaa-1111-4111-8111-111111111111";

fn selected(blocks: Value, from: (usize, usize), to: (usize, usize)) -> DistributionSession {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let input = json!({"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":blocks});
    let mut opts = options(false);
    opts["profile_options_json"] =
        json!({"identities":{"media":[],"references":[{"id":ID,"status":"exists"}]},"limits":null})
            .to_string()
            .into();
    let mut session = distribution.open(input.to_string().as_bytes(), &opts.to_string());
    let ids = leaves(&mut session);
    let point = |(index, offset): (usize, usize)| json!({"kind":"text","node":ids[index],"offset":offset,"affinity":"after"});
    let stamp = state(&mut session)["stamp"].clone();
    let reply = call(
        &mut session,
        json!({"kind":"set_selection","stamp":stamp,"selection":{"anchor":point(from),"focus":point(to)}}),
    );
    assert_eq!(reply["status"], "ok", "{reply}");
    session
}

fn command(id: &str) -> Value {
    json!({"id":"org.klenwriter.kwdj/command/set-link","payload_json":json!({"kind":"set_reference_link","reference_entity_id":id}).to_string()})
}

fn refused(session: &mut DistributionSession, command: Value) {
    let before = state(session);
    let original = snapshot(session);
    let query = call(
        session,
        json!({"kind":"query_command","stamp":before["stamp"],"command":command}),
    );
    assert!(
        query["status"] == "refused" || query["value"]["available"] == false,
        "{query}"
    );
    let result = call(
        session,
        json!({"kind":"command","stamp":before["stamp"],"command":command,"history_hint":{"kind":"isolated"}}),
    );
    assert_eq!(result["status"], "refused", "{result}");
    assert_eq!(state(session), before);
    assert_eq!(snapshot(session), original);
}

#[test]
fn reference_link_preserves_direction_formatting_and_one_history_entry() {
    let mut session = selected(
        json!([{"type":"paragraph","content":[
            {"type":"text","text":"!Ми","marks":[{"type":"strong"}]},
            {"type":"text","text":"ра Мира"}
        ]}]),
        (1, 2),
        (0, 1),
    );
    let original = snapshot(&mut session);
    let before = state(&mut session);
    let query = call(
        &mut session,
        json!({"kind":"query_command","stamp":before["stamp"],"command":command(ID)}),
    );
    assert_eq!(query["value"]["available"], true, "{query}");
    assert_eq!(state(&mut session), before);
    let request = json!({"kind":"command","stamp":before["stamp"],"command":command(ID),"history_hint":{"kind":"isolated"}});
    let result = call(&mut session, request.clone());
    assert_eq!(result["value"]["effect"], "changed", "{result}");
    let after = state(&mut session);
    assert_eq!(after["history"]["undo_entries"], "1");
    let changed = snapshot(&mut session);
    let first: Value = serde_json::from_str(&changed).unwrap();
    let reference = json!({"type":"reference_link","attrs":{"reference_entity_id":ID}});
    assert_eq!(
        first["content"][0]["content"],
        json!([
            {"type":"text","text":"!","marks":[{"type":"strong"}]},
            {"type":"text","text":"Ми","marks":[{"type":"strong"},reference]},
            {"type":"text","text":"ра","marks":[reference]},
            {"type":"text","text":" Мира"}
        ])
    );
    assert_eq!(call(&mut session, request)["status"], "refused");
    assert_eq!(state(&mut session), after);
    refused(&mut session, command(ID));
    osr183_history(&mut session, "undo", &original);
    osr183_history(&mut session, "redo", &changed);
    let mut reopened = selected(first["content"].clone(), (1, 0), (2, 2));
    assert_eq!(snapshot(&mut reopened), changed);
    refused(&mut reopened, command(ID));
}

#[test]
fn reference_link_requires_exact_id_payload_and_authority() {
    let mut session = selected(
        json!([{"type":"paragraph","content":[{"type":"text","text":"Мира"}]}]),
        (0, 0),
        (0, 4),
    );
    for id in [
        "missing",
        &ID.to_uppercase(),
        &ID.replace('-', ""),
        "00000000-0000-0000-0000-000000000000",
        "11111111-1111-4111-8111-111111111111",
    ] {
        refused(&mut session, command(id));
    }
    let mut unexpected = command(ID);
    unexpected["payload_json"] =
        json!({"kind":"set_reference_link","reference_entity_id":ID,"href":"https://example.org"})
            .to_string()
            .into();
    refused(&mut session, unexpected);
    for payload in [
        json!(["set_reference_link", ID]),
        json!({"kind":0,"reference_entity_id":ID}),
        json!({"kind":"set_reference_link","reference_entity_id":[ID]}),
    ] {
        let mut malformed = command(ID);
        malformed["payload_json"] = payload.to_string().into();
        refused(&mut session, malformed);
    }
    let mut wrong = command(ID);
    wrong["id"] = "org.klenwriter.kwdj/command/unset-link".into();
    refused(&mut session, wrong);
}

#[test]
fn reference_link_requires_one_nonempty_contiguous_unlinked_text_range() {
    let text = json!({"type":"text","text":"Мира"});
    let paragraph = json!({"type":"paragraph","content":[text]});
    let linked = json!({"type":"text","text":"Мира","marks":[{"type":"link","attrs":{"href":"https://example.org"}}]});
    for (blocks, end) in [
        (json!([paragraph]), (0, 0)),
        (json!([paragraph, paragraph]), (1, 1)),
        (
            json!([{"type":"paragraph","content":[text,{"type":"hard_break"},text]}]),
            (2, 2),
        ),
        (
            json!([{"type":"paragraph","content":[text,linked]}]),
            (1, 2),
        ),
    ] {
        refused(&mut selected(blocks, (0, 0), end), command(ID));
    }
}
