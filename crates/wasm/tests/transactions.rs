// SPDX-License-Identifier: LicenseRef-MITNC-1.0
#[path = "../examples/support/transaction_observer.rs"]
mod transaction_observer;
#[test]
fn real_kwdj_dispatch_preserves_literal_outputs_and_refusal_state() {
    let report: serde_json::Value = serde_json::from_str(&transaction_observer::observe()).unwrap();
    assert_eq!(report["task"], "OSR-34");
    let groups = report["groups"].as_object().unwrap();
    assert_eq!(groups.len(), 6);
    assert_eq!(
        groups["verse_edge_trimming"]["cases"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    let edge_refusals = groups["verse_edge_trimming"]["edge_refusals"]
        .as_array()
        .unwrap();
    assert_eq!(edge_refusals.len(), 8);
    assert!(
        edge_refusals
            .iter()
            .all(|row| row["code"] == "kwdj.invalid_verse")
    );
    assert!(groups.values().all(|g| g["status"] == "passed"));
    assert_eq!(
        groups["atomic_refusals"]["cases"].as_array().unwrap().len(),
        11
    );
    assert_eq!(groups["normalization_noops"]["crlf_mapping_after"], 2);
    let repeated = &groups["attributes_marks_spans"]["repeated_metadata"];
    assert_eq!(repeated["commits"], 512);
    assert_eq!(repeated["canonical_bytes"], 159);
    assert_eq!(repeated["work_cap_bytes"], 32768);
    assert_eq!(repeated["journal_entry_limit"], 1);
    assert_eq!(repeated["history_action_limit"], 1);
    assert_eq!(repeated["allocation_warmup_commits"], 2);
    assert_eq!(repeated["steady_commits"], 510);
    for property in [
        "canonical_restored",
        "all_changed",
        "steady_work_and_retained_bytes_stable",
        "identities_preserved",
    ] {
        assert_eq!(repeated[property], true);
    }
    assert_eq!(
        groups["fragments_local_references"]["local_reference_text"],
        "Z"
    );
}
