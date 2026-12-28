// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use super::*;

pub(super) fn leaves(session: &mut DistributionSession) -> Vec<Value> {
    let current = state(session);
    let mut children = |node: &Value| {
        let response = call(
            session,
            json!({"kind":"node","node":node,"stamp":current["stamp"]}),
        );
        assert_eq!(response["status"], "ok", "{response}");
        response["value"]["node"]["children"]
            .as_array()
            .unwrap()
            .clone()
    };
    children(&current["root"])
        .iter()
        .flat_map(children)
        .collect()
}

fn request(before: &Value, edits: &[Value]) -> Value {
    json!({
        "kind": "command", "stamp": before["stamp"], "history_hint": {"kind":"isolated"},
        "command": {
            "id": "org.klenwriter.kwdj/command/replace-ranges",
            "payload_json": json!({"kind":"replace_ranges","edits":edits}).to_string()
        }
    })
}

fn edit(node: &Value) -> Value {
    json!({"node":node,"from":0,"to":1,"text":"x"})
}

#[test]
fn replace_batch_keeps_one_undo_past_the_typing_member_cap() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let chapter = |text: &str| {
        let paragraph = json!({"type":"paragraph","content":[{"type":"text","text":text}]});
        json!({"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":vec![paragraph;33]})
    };
    let mut session = distribution.open(
        chapter("a").to_string().as_bytes(),
        &options(false).to_string(),
    );
    let original = snapshot(&mut session);
    let before = state(&mut session);
    let edits: Vec<_> = leaves(&mut session).iter().map(edit).collect();
    assert_eq!(edits.len(), 33);
    let batch = request(&before, &edits);
    let result = call(&mut session, batch.clone());
    assert_eq!(result["value"]["effect"], "changed", "{result}");
    let after = state(&mut session);
    assert_eq!(after["stamp"]["revision"], "1");
    assert_eq!(after["history"]["undo_entries"], "1");
    let changed = snapshot(&mut session);
    assert_eq!(
        serde_json::from_str::<Value>(&changed).unwrap(),
        chapter("x")
    );
    assert_eq!(
        call(&mut session, batch)["diagnostic"]["code"],
        "session.stale_revision"
    );
    assert_eq!(state(&mut session), after);
    for (direction, expected) in [("undo", original), ("redo", changed)] {
        let current = state(&mut session);
        let reply = call(
            &mut session,
            json!({"kind":"history","stamp":current["stamp"],"direction":direction}),
        );
        assert_eq!(reply["value"]["effect"], "changed", "{reply}");
        assert_eq!(snapshot(&mut session), expected);
    }
}

#[test]
fn replace_batch_refuses_protected_and_malformed_edits_before_any_change() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let id = "550e8400-e29b-41d4-a716-446655440006";
    let input = json!({
        "schema":"klenwriter.document","schema_version":1,"profile":"prose",
        "content":[{"type":"paragraph","content":[
            {"type":"text","text":"a"},
            {"type":"text","text":"ref","marks":[{"type":"reference_link","attrs":{"reference_entity_id":id}}]},
            {"type":"text","text":"😀"}
        ]}]
    });
    let mut opts = options(false);
    opts["profile_options_json"] =
        json!({"identities":{"media":[],"references":[{"id":id,"status":"exists"}]},"limits":null})
            .to_string()
            .into();
    let mut session = distribution.open(input.to_string().as_bytes(), &opts.to_string());
    let before = state(&mut session);
    let original = snapshot(&mut session);
    let nodes = leaves(&mut session);
    let first = edit(&nodes[0]);
    let mut wrong_type = first.clone();
    wrong_type["from"] = "0".into();
    let mut extra = first.clone();
    extra["force"] = true.into();
    for (edits, code) in [
        (
            vec![first.clone(), edit(&nodes[1])],
            "command.protected_text",
        ),
        (vec![first.clone(), edit(&nodes[2])], "position.invalid"),
        (vec![first.clone(), first.clone()], "command.invalid_target"),
        (vec![], "command.invalid_target"),
        (vec![first.clone(); 257], "resource_limit_exceeded"),
        (vec![wrong_type], "sdk.invalid_dto"),
        (vec![json!([nodes[0], 0, 1, "x"])], "sdk.invalid_dto"),
        (vec![extra], "sdk.invalid_dto"),
    ] {
        let forecast = call(&mut session, preview(request(&before, &edits)));
        assert_eq!(forecast["value"]["available"], false, "{forecast}");
        assert_eq!(forecast["value"]["diagnostic"]["code"], code);
        assert_eq!(state(&mut session), before);
        let failed = call(&mut session, request(&before, &edits));
        assert_eq!(failed["status"], "refused", "{failed}");
        assert_eq!(failed["diagnostic"]["code"], code, "{failed}");
        assert_eq!(failed["diagnostic"]["stamp"], before["stamp"]);
        assert_eq!(state(&mut session), before);
        assert_eq!(snapshot(&mut session), original);
    }
}

#[test]
fn replace_batch_respects_read_only_access() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let mut opts = options(false);
    opts["access"] = "read_only".into();
    let mut session = distribution.open(INPUT, &opts.to_string());
    let before = state(&mut session);
    let batch = request(&before, &[edit(&leaves(&mut session)[0])]);
    let forecast = call(&mut session, preview(batch.clone()));
    assert_eq!(forecast["value"]["available"], false);
    assert_eq!(forecast["value"]["diagnostic"]["code"], "session.read_only");
    let failed = call(&mut session, batch);
    assert_eq!(
        failed["diagnostic"]["code"], "session.read_only",
        "{failed}"
    );
    assert_eq!(state(&mut session), before);
}

#[test]
fn replace_batch_preserves_marks_and_undo_restores_a_removed_leaf_selection() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let input = json!({
        "schema":"klenwriter.document","schema_version":1,"profile":"prose",
        "content":[{"type":"paragraph","content":[
            {"type":"text","text":"Кл","marks":[{"type":"strong"}]},
            {"type":"text","text":"ён"}
        ]}]
    });
    let mut session = distribution.open(input.to_string().as_bytes(), &options(false).to_string());
    let original = snapshot(&mut session);
    let ids = leaves(&mut session);
    let point = json!({"kind":"text","node":ids[1],"offset":1,"affinity":"after"});
    let selection = json!({"anchor":point,"focus":point});
    let initial = state(&mut session);
    let selected = call(
        &mut session,
        json!({"kind":"set_selection","stamp":initial["stamp"],"selection":selection}),
    );
    assert_eq!(selected["status"], "ok", "{selected}");
    let before = state(&mut session);
    let batch = request(
        &before,
        &[
            json!({"node":ids[0],"from":0,"to":2,"text":"Дуб"}),
            json!({"node":ids[1],"from":0,"to":2,"text":""}),
        ],
    );
    let result = call(&mut session, batch);
    assert_eq!(result["value"]["effect"], "changed", "{result}");
    let changed = serde_json::from_str::<Value>(&snapshot(&mut session)).unwrap();
    assert_eq!(
        changed["content"][0]["content"],
        json!([{"type":"text","text":"Дуб","marks":[{"type":"strong"}]}])
    );
    let undone = call(
        &mut session,
        json!({"kind":"history","stamp":result["value"]["state"]["stamp"],"direction":"undo"}),
    );
    assert_eq!(undone["value"]["effect"], "changed", "{undone}");
    assert_eq!(state(&mut session)["selection"], selection);
    assert_eq!(snapshot(&mut session), original);
}

#[test]
fn a_registered_recipe_keeps_its_command_id_and_cannot_be_bypassed() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let id = super::super::replace_ranges::ID;
    let opts = options(true)
        .to_string()
        .replace("org.example.kwdj/command/replace-first", id);
    let mut session = distribution.open(INPUT, &opts);
    let before = state(&mut session);
    let leaf = leaves(&mut session).remove(0);
    let command = json!({
        "id":id,
        "payload_json":json!({"kind":"recipe","arguments":{"nodes":{"leaf":leaf},"values":{}}}).to_string()
    });
    let query = call(
        &mut session,
        json!({"kind":"query_command","stamp":before["stamp"],"command":command}),
    );
    assert_eq!(query["value"]["available"], true, "{query}");
    let conflict = call(&mut session, preview(request(&before, &[edit(&leaf)])));
    assert_eq!(conflict["status"], "refused", "{conflict}");
    let batch = call(&mut session, request(&before, &[edit(&leaf)]));
    assert_eq!(batch["status"], "refused", "{batch}");
    assert_eq!(state(&mut session), before);
    let applied = call(
        &mut session,
        json!({"kind":"command","stamp":before["stamp"],"command":command,"history_hint":{"kind":"isolated"}}),
    );
    assert_eq!(applied["value"]["effect"], "changed", "{applied}");
    assert_eq!(
        serde_json::from_str::<Value>(&snapshot(&mut session)).unwrap(),
        serde_json::from_str::<Value>(EXPECT_X).unwrap()
    );
}

#[test]
fn whole_graphemes_cross_marks_without_losing_adjacent_text_or_undo() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    let input = json!({
        "schema":"klenwriter.document","schema_version":1,"profile":"prose",
        "content":[{"type":"paragraph","content":[
            {"type":"text","text":"1e"},
            {"type":"text","text":"\u{301} e","marks":[{"type":"strong"}]},
            {"type":"text","text":"\u{301}2"}
        ]}]
    });
    let mut session = distribution.open(input.to_string().as_bytes(), &options(false).to_string());
    let original = snapshot(&mut session);
    let ids = leaves(&mut session);
    let before = state(&mut session);
    let edits = [
        json!({"node":ids[0],"from":1,"to":2,"text":"a"}),
        json!({"node":ids[1],"from":0,"to":3,"text":" a"}),
        json!({"node":ids[2],"from":0,"to":1,"text":""}),
    ];
    let partial = call(&mut session, request(&before, &edits[..1]));
    assert_eq!(partial["status"], "refused", "{partial}");
    assert_eq!(state(&mut session), before);
    let result = call(&mut session, request(&before, &edits));
    assert_eq!(result["value"]["effect"], "changed", "{result}");
    let changed = serde_json::from_str::<Value>(&snapshot(&mut session)).unwrap();
    assert_eq!(
        changed["content"][0]["content"],
        json!([{"type":"text","text":"1a"},{"type":"text","text":" a","marks":[{"type":"strong"}]},{"type":"text","text":"2"}])
    );
    let undone = call(
        &mut session,
        json!({"kind":"history","stamp":result["value"]["state"]["stamp"],"direction":"undo"}),
    );
    assert_eq!(undone["value"]["effect"], "changed", "{undone}");
    assert_eq!(snapshot(&mut session), original);
}

#[test]
fn hard_breaks_are_removed_only_between_verified_text_endpoints() {
    use editor_kwdj::KwdjProfileVersion::{V1_0, V1_1};
    let input = osr183_literal(json!([
        {"type":"paragraph","content":[
            {"type":"text","text":"🌿кл"},{"type":"hard_break"},{"type":"hard_break"},
            {"type":"text","text":"ён!"},{"type":"text","text":"Б","marks":[{"type":"strong"}]}
        ]},
        {"type":"paragraph","content":[{"type":"text","text":"Я"}]}
    ]));
    for version in [V1_0, V1_1] {
        let mut session = open_profile(&input, version, "editable");
        let ids = leaves(&mut session);
        let before = state(&mut session);
        let left = json!({"node":ids[0],"from":2,"to":4,"text":"дуб"});
        let right = json!({"node":ids[3],"from":0,"to":2,"text":"","hard_breaks_before":2});
        let mut short = left.clone();
        short["to"] = json!(3);
        for edits in [
            vec![right.clone()],
            vec![short, right.clone()],
            vec![
                left.clone(),
                json!({"from":1,"to":2,"node":ids[3],"text":"","hard_breaks_before":2}),
            ],
            vec![
                left.clone(),
                json!({"from":0,"to":1,"node":ids[3],"text":"","hard_breaks_before":1}),
            ],
            vec![
                left.clone(),
                json!({"from":0,"to":1,"node":ids[4],"text":"","hard_breaks_before":3}),
            ],
            vec![
                left.clone(),
                json!({"from":0,"to":1,"node":ids[5],"text":"","hard_breaks_before":2}),
            ],
            vec![
                left.clone(),
                json!({"from":0,"to":1,"node":ids[3],"text":"","hard_breaks_before":4294967295u32}),
            ],
        ] {
            let reply = call(&mut session, request(&before, &edits));
            assert_eq!(reply["status"], "refused", "{reply}");
            assert_eq!(state(&mut session), before);
            assert_eq!(snapshot(&mut session), input);
        }
        let batch = request(&before, &[left, right]);
        let forecast = call(&mut session, preview(batch.clone()));
        assert_eq!(forecast["value"]["effect"], "changed");
        assert_eq!(state(&mut session), before);
        assert_eq!(snapshot(&mut session), input);
        let reply = call(&mut session, batch);
        assert_eq!(reply["value"]["effect"], "changed", "{reply}");
        assert_eq!(state(&mut session)["history"]["undo_entries"], "1");
        let result: Value = serde_json::from_str(&snapshot(&mut session)).unwrap();
        assert_eq!(
            result["content"][0]["content"],
            json!([
                {"type":"text","text":"🌿дуб!"},{"type":"text","text":"Б","marks":[{"type":"strong"}]}
            ])
        );
        osr183_history(&mut session, "undo", &input);
    }
}

fn preview(mut batch: Value) -> Value {
    batch["kind"] = "query_command".into();
    batch.as_object_mut().unwrap().remove("history_hint");
    batch
}

#[test]
fn range_query_and_dispatch_share_limits_without_publishing_preview() {
    let distribution = Distribution::new(BUILD, vec![Box::new(KwdjFactory)]).unwrap();
    for count in [255, 256, 257] {
        let paragraph = json!({"type":"paragraph","content":[{"type":"text","text":"a"}]});
        let chapter = json!({"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":vec![paragraph;count]});
        let mut session =
            distribution.open(chapter.to_string().as_bytes(), &options(false).to_string());
        let before = state(&mut session);
        let original = snapshot(&mut session);
        let nodes = leaves(&mut session);
        let edits: Vec<_> = nodes.iter().map(edit).collect();
        let batch = request(&before, &edits);
        let query = preview(batch.clone());
        let forecast = call(&mut session, query.clone());
        assert_eq!(forecast["value"]["kind"], "availability", "{forecast}");
        assert_eq!(forecast["value"]["available"], count <= 256);
        assert_eq!(forecast, call(&mut session, query.clone()));
        assert_eq!(state(&mut session), before);
        assert_eq!(snapshot(&mut session), original);
        let result = call(&mut session, batch);
        if count > 256 {
            assert_eq!(
                forecast["value"]["diagnostic"]["code"],
                "resource_limit_exceeded"
            );
            assert_eq!(
                forecast["value"]["diagnostic"]["code"],
                result["diagnostic"]["code"]
            );
            assert_eq!(state(&mut session), before);
            assert_eq!(snapshot(&mut session), original);
        } else {
            assert_eq!(forecast["value"]["effect"], "changed");
            assert_eq!(forecast["value"]["effect"], result["value"]["effect"]);
            let changed = state(&mut session);
            assert_eq!(changed["history"]["undo_entries"], "1");
            let stale = call(&mut session, query);
            assert_eq!(stale["value"]["available"], false);
            assert_eq!(
                stale["value"]["diagnostic"]["code"],
                "session.stale_revision"
            );
            assert_eq!(state(&mut session), changed);
            call(
                &mut session,
                json!({"kind":"history","stamp":changed["stamp"],"direction":"undo"}),
            );
            assert_eq!(snapshot(&mut session), original);
        }
    }
}
