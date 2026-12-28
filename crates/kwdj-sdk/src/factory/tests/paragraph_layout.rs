// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use super::*;
use editor_kwdj::KwdjProfileVersion::{V1_0, V1_1};

const ID: &str = "org.klenwriter.kwdj/command/transform-block";

fn alignment(value: Option<&str>) -> Value {
    json!({"kind":"set_paragraph_align","align":value})
}
fn indent(enabled: bool) -> Value {
    json!({"kind":"set_first_line_indent","enabled":enabled})
}
fn toggle() -> Value {
    json!({"kind":"toggle_first_line_indent"})
}
fn apply(s: &mut DistributionSession, payload: Value, active: &str, effect: &str) {
    let before = state(s);
    let query = osr183_command(s, ID, &payload, true);
    assert_eq!(query["value"]["available"], true, "{query}");
    assert_eq!(query["value"]["presentation"]["active"], active, "{query}");
    assert_eq!(query["value"]["effect"], effect, "{query}");
    assert_eq!(state(s), before);
    let reply = osr183_command(s, ID, &payload, false);
    assert_eq!(reply["value"]["effect"], effect, "{reply}");
    let after = state(s);
    assert_eq!(after["selection"], before["selection"]);
    assert_eq!(after["stored_marks"], before["stored_marks"]);
    if effect == "unchanged" {
        assert_eq!(after, before);
    }
}
fn deny(s: &mut DistributionSession, payload: Value, code: &str) {
    let before = state(s);
    let original = snapshot(s);
    let reply = osr183_command(s, ID, &payload, true);
    assert!(
        reply["status"] == "refused" || reply["value"]["available"] == false,
        "{reply}"
    );
    assert_eq!(state(s), before);
    osr183_denied(s, ID, payload, &original, code);
}
fn blocks(s: &mut DistributionSession) -> Value {
    let root = state(s)["root"].clone();
    osr183_node(s, &root)["children"].clone()
}

#[test]
fn paragraph_layout_preserves_heading_level_inline_marks_and_direction_in_one_step() {
    let content = json!([
        {"type":"heading","attrs":{"level":6,"align":"right","first_line_indent":true},
         "content":[{"type":"text","text":"Title","marks":[{"type":"strong"}]}]},
        {"type":"paragraph","content":[]},
        {"type":"paragraph","attrs":{"align":"center"},"content":[{"type":"text","text":"End"}]},
        {"type":"paragraph","content":[]}
    ]);
    let original = osr144_document("prose", content.clone());
    for version in [V1_0, V1_1] {
        let mut s = open_profile(&original, version, "editable");
        let ids = blocks(&mut s);
        osr184_select(&mut s, &ids[2], 1, &ids[0], 0);
        let selection = state(&mut s)["selection"].clone();
        apply(&mut s, alignment(Some("center")), "mixed", "changed");
        let mut next = content.clone();
        for n in 0..3 {
            next[n]["attrs"]["align"] = "center".into();
        }
        let aligned = osr144_document("prose", next.clone());
        assert_eq!(snapshot(&mut s), aligned);
        apply(&mut s, alignment(Some("center")), "on", "unchanged");
        assert_eq!(state(&mut s)["history"]["undo_entries"], "1");
        osr183_history(&mut s, "undo", &original);
        osr183_history(&mut s, "redo", &aligned);
        assert_eq!(state(&mut s)["selection"], selection);
        apply(&mut s, toggle(), "mixed", "changed");
        for n in 0..3 {
            next[n]["attrs"]["first_line_indent"] = true.into();
        }
        let indented = osr144_document("prose", next.clone());
        assert_eq!(snapshot(&mut s), indented);
        open_profile(&indented, version, "editable");
        apply(&mut s, indent(true), "on", "unchanged");
        apply(&mut s, toggle(), "on", "changed");
        for n in 0..3 {
            next[n]["attrs"]
                .as_object_mut()
                .unwrap()
                .remove("first_line_indent");
        }
        assert_eq!(snapshot(&mut s), osr144_document("prose", next));
        assert_eq!(blocks(&mut s), ids);
        osr183_history(&mut s, "undo", &indented);
        osr183_history(&mut s, "undo", &aligned);
    }
}

#[test]
fn paragraph_layout_preserves_link_and_distinguishes_parent_gap_from_next_block_start() {
    let mut content = json!([
        {"type":"paragraph","content":[{"type":"text","text":"Guide",
            "marks":[{"type":"link","attrs":{"href":"https://example.org"}}]}]},
        {"type":"paragraph","content":[{"type":"text","text":"Next"}]}
    ]);
    let original = osr144_document("prose", content.clone());
    let mut s = open_profile(&original, V1_1, "editable");
    let root = state(&mut s)["root"].clone();
    let ids = blocks(&mut s);
    osr184_select(&mut s, &ids[0], 0, &root, 1);
    apply(&mut s, indent(true), "off", "changed");
    content[0]["attrs"] = json!({"first_line_indent":true});
    assert_eq!(snapshot(&mut s), osr144_document("prose", content.clone()));
    osr183_history(&mut s, "undo", &original);
    osr184_select(&mut s, &ids[0], 0, &ids[1], 0);
    apply(&mut s, indent(true), "off", "changed");
    content[1]["attrs"] = json!({"first_line_indent":true});
    assert_eq!(snapshot(&mut s), osr144_document("prose", content));
    osr183_history(&mut s, "undo", &original);
}

#[test]
fn paragraph_layout_empty_caret_can_set_and_clear_independent_properties() {
    let original = osr144_document("prose", json!([{"type":"paragraph","content":[]}]));
    let mut s = open_profile(&original, V1_1, "editable");
    let ids = blocks(&mut s);
    osr184_select(&mut s, &ids[0], 0, &ids[0], 0);
    apply(&mut s, alignment(None), "on", "unchanged");
    apply(&mut s, indent(true), "off", "changed");
    for align in ["left", "center", "right", "justify"] {
        apply(&mut s, alignment(Some(align)), "off", "changed");
        assert_eq!(
            snapshot(&mut s),
            osr144_document(
                "prose",
                json!([
        {"type":"paragraph","attrs":{"align":align,"first_line_indent":true},"content":[]}])
            )
        );
    }
    apply(&mut s, alignment(None), "off", "changed");
    assert_eq!(
        snapshot(&mut s),
        osr144_document(
            "prose",
            json!([
        {"type":"paragraph","attrs":{"first_line_indent":true},"content":[]}])
        )
    );
    apply(&mut s, indent(false), "off", "changed");
    assert_eq!(snapshot(&mut s), original);
    apply(&mut s, indent(false), "on", "unchanged");
}

#[test]
fn paragraph_layout_rejects_unsupported_blocks_and_mixed_ranges_atomically() {
    let paragraph = json!({"type":"paragraph","content":[]});
    let code = json!({"type":"code_block","content":[{"type":"text","text":"fn"}]});
    let verse = json!({"type":"verse","content":[osr144_fixture()["plain_line"]]});
    for (profile, other) in [("prose", code), ("poetry", verse)] {
        let input = osr144_document(profile, json!([paragraph, other]));
        let mut s = open_profile(&input, V1_0, "editable");
        let ids = blocks(&mut s);
        let target = if profile == "poetry" {
            osr183_node(&mut s, &ids[1])["children"][0].clone()
        } else {
            ids[1].clone()
        };
        for start in [&target, &ids[0]] {
            osr184_select(&mut s, start, 0, &target, 0);
            for op in [alignment(Some("justify")), toggle(), indent(false)] {
                deny(&mut s, op, "kwdj.command_unsupported_context");
            }
        }
    }
}

#[test]
fn paragraph_layout_rejects_wire_aliases_and_read_only_noops() {
    let input = osr144_document("prose", json!([{"type":"paragraph","content":[]}]));
    let mut s = open_profile(&input, V1_1, "editable");
    let ids = blocks(&mut s);
    osr184_select(&mut s, &ids[0], 0, &ids[0], 0);
    for bad in [
        json!(["set_paragraph_align", "left"]),
        json!({"kind":"set_paragraph_align","align":0}),
        json!({"kind":"set_paragraph_align"}),
        json!({"kind":"set_paragraph_align","align":"start"}),
        json!({"kind":"set_paragraph_align","align":null,"enabled":true}),
        json!({"kind":"toggle_first_line_indent","enabled":true}),
        json!(["toggle_first_line_indent"]),
        json!({"kind":"set_first_line_indent","enabled":1}),
        json!({"kind":"set_first_line_indent","enabled":null}),
    ] {
        deny(&mut s, bad, "sdk.invalid_dto");
    }
    let mut s = open_profile(&input, V1_0, "read_only");
    let ids = blocks(&mut s);
    osr184_select(&mut s, &ids[0], 0, &ids[0], 0);
    for op in [
        alignment(None),
        alignment(Some("left")),
        indent(false),
        toggle(),
    ] {
        deny(&mut s, op, "session.read_only");
    }
}

#[test]
fn paragraph_layout_charges_changed_blocks_only_and_refuses_overflow_without_partial_edits() {
    let paragraph = json!({"type":"paragraph","content":[]});
    let mut content = vec![paragraph; 257];
    for existing in [false, true] {
        if existing {
            content[0]["attrs"] = json!({"align":"left"});
        }
        let input = osr144_document("prose", json!(content));
        let mut s = open_profile(&input, V1_0, "editable");
        let ids = blocks(&mut s);
        osr184_select(&mut s, &ids[0], 0, &ids[256], 0);
        if existing {
            apply(&mut s, alignment(Some("left")), "mixed", "changed");
            assert_eq!(
                snapshot(&mut s),
                osr144_document("prose", json!(vec![content[0].clone(); 257]))
            );
            osr183_history(&mut s, "undo", &input);
        } else {
            let result = osr183_command(&mut s, ID, &alignment(Some("left")), true);
            assert_eq!(
                result["value"]["diagnostic"]["details"],
                json!({"limit":"command_operations","maximum":"256","observed":"257"}),
                "{result}"
            );
            deny(
                &mut s,
                alignment(Some("left")),
                "kwdj.admission_budget_exceeded",
            );
        }
    }
}
