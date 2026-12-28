# Native Rust quickstart

Open a KWDJ document, insert a character through the typed editor command, and export canonical JSON. The same example checks the typed refusal for an unsupported schema.

## Run with crates.io

From the root of the [1.5.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.5.0),
use Rust `1.97.1` to run the example. Its [Cargo manifest](https://github.com/artemklen/klenwriter-editor/blob/v1.5.0/examples/native-quickstart/Cargo.toml)
pins the editor crates to `1.5.0`.

```sh
cargo +1.97.1 run --manifest-path examples/native-quickstart/Cargo.toml --example quickstart
```

### Run with just the example files

With Bash, curl and Rust `1.97.1`, you can run the same published example in
a fresh directory. Cargo downloads the three pinned editor crates and their
dependencies, including `klenwriter-editor-registry`, from crates.io.

```bash
work="$(mktemp -d)" && cd "$work" && mkdir examples || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/examples/native-quickstart
for file in Cargo.toml examples/quickstart.rs; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
cargo +1.97.1 run --example quickstart || exit 1
cargo +1.97.1 run --locked --offline --example quickstart
```

Both runs print a document containing `Hello!` and then
`kwdj.unsupported_schema at /schema`. Keep the generated `Cargo.lock` to
repeat the exact dependency resolution. Check the [Rust package matrix](versioning.md#rust-package-matrix)
for compiler versions. For the browser, the [npm quickstart](quickstart-vanilla.md#start-with-npm)
loads the prebuilt WASM and SDK v2 without Cargo.

## Package and run

To test the local `1.6.0` candidate, use the [example](../examples/native-quickstart/Cargo.toml)
from the same checkout. The archive helper needs Python 3.12 or later.
Prepare the locked public Cargo dependencies once with
`cargo +1.97.1 fetch --locked` from the repository root. The helper runs offline.

From the repository root, choose a fresh output directory for the local archives.

```sh
archive_root="$(mktemp -d)"
python3 examples/native-quickstart/run.py pack "$archive_root/crates"
python3 examples/native-quickstart/run.py run "$archive_root/crates"
```

If you already have the verified archive directory, start with `run`. The helper checks its archive hashes and resolves all four editor crates from those archives in a separate Cargo project. It then runs `cargo +1.97.1 run --offline --locked --example quickstart`.

The example uses the current session key, document revision and selection epoch for a command. Its caret is a UTF-16 offset into the admitted text leaf. The sample contains plain text, so its host reports media and reference IDs as missing.

```rust
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
use klenwriter_editor_core::positions::{Affinity, Position, Selection, Utf16Offset};
use klenwriter_editor_core::profile::{AdmissionMode, FrozenProfile};
use klenwriter_editor_engine::{
    AccessMode, CommandOutcome, CommandRequest, DispatchOutcome, Session, SessionError,
};
use klenwriter_editor_kwdj::commands::KwdjIntent;
use klenwriter_editor_kwdj::{
    AdmissionBudget, IdentityResolver, IdentityResolverError, IdentityStatus, KwdjErrorCode,
    KwdjProfile, KwdjProfileError, Limits,
};
use uuid::Uuid;

struct NoIdentities;

impl IdentityResolver for NoIdentities {
    fn resolve_media(&self, _: &Uuid) -> Result<IdentityStatus, IdentityResolverError> {
        Ok(IdentityStatus::Missing)
    }

    fn resolve_reference(&self, _: &Uuid) -> Result<IdentityStatus, IdentityResolverError> {
        Ok(IdentityStatus::Missing)
    }
}

fn main() {
    let input = br#"{"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":[{"type":"paragraph","content":[{"type":"text","text":"Hello"}]}]}"#;
    let open = |bytes: &[u8]| {
        let profile =
            KwdjProfile::new(&NoIdentities, Limits::default(), AdmissionBudget::default());
        let binding = profile.binding().clone();
        Session::open(
            profile,
            &binding,
            bytes,
            AdmissionMode::Strict,
            AccessMode::Editable,
        )
    };

    let mut session = open(input).expect("admit the valid KWDJ document");
    let key = session.key();
    let root = session.root(key).unwrap();
    let paragraph = session.node(key, root).unwrap().children()[0];
    let leaf = session.node(key, paragraph).unwrap().children()[0];
    let caret = Position::Text {
        leaf,
        utf16: Utf16Offset::new(5),
        affinity: Affinity::After,
    };
    session
        .set_selection(
            key,
            session.revision(),
            Selection {
                anchor: caret,
                focus: caret,
            },
        )
        .unwrap();
    let request = CommandRequest::new(
        key,
        session.revision(),
        session.selection_epoch(),
        KwdjIntent::InsertText { text: "!".into() },
    );
    assert!(matches!(
        session.execute_command(&request),
        CommandOutcome::Completed {
            outcome: DispatchOutcome::Changed(_),
            ..
        }
    ));

    let exported = session.export_snapshot(key, session.revision()).unwrap();
    let expected = br#"{"content":[{"content":[{"text":"Hello!","type":"text"}],"type":"paragraph"}],"profile":"prose","schema":"klenwriter.document","schema_version":1}"#;
    assert_eq!(exported, expected);
    println!("{}", std::str::from_utf8(&exported).unwrap());

    let invalid =
        br#"{"schema":"other.document","schema_version":1,"profile":"prose","content":[]}"#;
    let Err(SessionError::Profile(KwdjProfileError::Document(error))) = open(invalid) else {
        panic!("expected a typed KWDJ admission refusal");
    };
    assert_eq!(error.code, KwdjErrorCode::UnsupportedSchema);
    assert_eq!(error.path, "/schema");
    println!("{} at {}", error.code.as_str(), error.path);
}
```

The first output line is the canonical KWDJ document containing `Hello!`. The second line is `kwdj.unsupported_schema at /schema`. When using local archives, the helper also reports the producer revision, crate versions and archive SHA-256 hashes.

[Runnable example](../examples/native-quickstart/examples/quickstart.rs) · [Native command contract](commands.md)
