// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! OSR-240. This private test target exercises D13 on a synthetic note format.
//! It does not register any conversion for KWDJ or implement DOC-024.

use klenwriter_editor_kwdj::{KwdjErrorCode, decode_candidate};
use serde::{Deserialize, Serialize};

const ORIGINAL: &[u8] = "{ \"text\" : \"Лист 🍁\", \"schema_version\" : 1 }\r\n".as_bytes();

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoteV1 {
    schema_version: u64,
    text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct NoteV2 {
    schema_version: u64,
    text: String,
    scalars: usize,
}

fn load_v1(bytes: &[u8]) -> Result<NoteV1, &'static str> {
    let note: NoteV1 = serde_json::from_slice(bytes).map_err(|_| "invalid v1 note")?;
    if note.schema_version != 1 || note.text.is_empty() {
        return Err("invalid v1 note");
    }
    Ok(note)
}

fn validate_v2(bytes: &[u8]) -> Result<NoteV2, &'static str> {
    let note: NoteV2 = serde_json::from_slice(bytes).map_err(|_| "invalid v2 note")?;
    if note.schema_version != 2 || note.text.is_empty() {
        return Err("invalid v2 note");
    }
    if note.scalars != note.text.chars().count() {
        return Err("invalid scalar count");
    }
    Ok(note)
}

struct Step {
    from: u64,
    to: u64,
    convert: fn(&NoteV1) -> Vec<u8>,
    diagnostic: &'static str,
}

const STEPS: &[Step] = &[Step {
    from: 1,
    to: 2,
    convert: count_scalars,
    diagnostic: "1 -> 2: counted Unicode scalars",
}];

thread_local! {
    static CONVERSIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn count_scalars(source: &NoteV1) -> Vec<u8> {
    CONVERSIONS.set(CONVERSIONS.get() + 1);
    serde_json::to_vec(&NoteV2 {
        schema_version: 2,
        text: source.text.clone(),
        scalars: source.text.chars().count(),
    })
    .unwrap()
}

#[derive(Debug)]
struct Rollback {
    version: u64,
    original: Vec<u8>,
}

#[derive(Debug)]
struct Upgraded {
    bytes: Vec<u8>,
    diagnostic: &'static str,
    rollback: Rollback,
}

fn upgrade(original: &[u8], target: u64, steps: &[Step]) -> Result<Upgraded, &'static str> {
    let source = load_v1(original)?;
    let step = steps
        .iter()
        .find(|s| (s.from, s.to) == (source.schema_version, target))
        .ok_or("unregistered upgrade")?;
    let bytes = (step.convert)(&source);
    let note = validate_v2(&bytes)?;
    if note.schema_version != target || note.text != source.text {
        return Err("unexpected upgrade result");
    }
    Ok(Upgraded {
        bytes,
        diagnostic: step.diagnostic,
        rollback: Rollback {
            version: source.schema_version,
            original: original.to_vec(),
        },
    })
}

#[test]
fn ordinary_load_never_upgrades() {
    let before = CONVERSIONS.get();
    let note = load_v1(ORIGINAL).unwrap();
    assert_eq!(note.schema_version, 1);
    assert_eq!(note.text, "Лист 🍁");
    assert!(load_v1(br#"{"schema_version":2,"text":"other"}"#).is_err());

    // Exercise the actual production loader alongside the synthetic reader.
    let current = br#"{"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":[{"type":"paragraph","content":[]}]}"#;
    let future = br#"{"schema":"klenwriter.document","schema_version":2,"profile":"prose","content":[{"type":"paragraph","content":[]}]}"#;
    decode_candidate(current).unwrap();
    assert_eq!(
        decode_candidate(future).unwrap_err().code,
        KwdjErrorCode::UnsupportedSchemaVersion
    );
    assert_eq!(CONVERSIONS.get(), before);
}

#[test]
fn explicit_upgrade_validates_and_reports_the_step() {
    let before = CONVERSIONS.get();
    let result = upgrade(ORIGINAL, 2, STEPS).unwrap();
    assert_eq!(CONVERSIONS.get(), before + 1);
    assert_eq!(result.diagnostic, "1 -> 2: counted Unicode scalars");
    let note = validate_v2(&result.bytes).unwrap();
    assert_eq!(note.text, "Лист 🍁");
    assert_eq!(note.scalars, 6);
    assert!(upgrade(ORIGINAL, 3, STEPS).is_err());
    assert!(upgrade(&result.bytes, 2, STEPS).is_err());
}

#[test]
fn invalid_output_never_reaches_the_caller() {
    let broken = Step {
        convert: |_| br#"{"schema_version":2,"text":"abc","scalars":2}"#.to_vec(),
        ..STEPS[0]
    };
    assert_eq!(
        upgrade(ORIGINAL, 2, &[broken]).unwrap_err(),
        "invalid scalar count"
    );
    // A structurally valid note with the same length can still lose the text.
    let lossy = Step {
        convert: |_| br#"{"schema_version":2,"text":"abcdef","scalars":6}"#.to_vec(),
        ..STEPS[0]
    };
    assert_eq!(
        upgrade(ORIGINAL, 2, &[lossy]).unwrap_err(),
        "unexpected upgrade result"
    );
}

#[test]
fn rollback_restores_exact_bytes_and_source_version() {
    let mut input = ORIGINAL.to_vec();
    let result = upgrade(&input, 2, STEPS).unwrap();
    input.fill(0);
    assert_eq!(result.rollback.version, 1);
    let restored = result.rollback.original;
    assert_eq!(restored, ORIGINAL);
    assert_eq!(load_v1(&restored).unwrap().text, "Лист 🍁");
}
