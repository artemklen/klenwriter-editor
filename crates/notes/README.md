# klenwriter-editor-notes

Use Generic Notes to try a registry-backed JSON document profile with its
own codec and commands. A Notes document has a different schema from KWDJ.

Start with [a saved note and a callout](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extension-tutorial.md#use-the-published-bundle).
In Rust, compile the same descriptor with `NotesProfile::compile_json`.
Keep the selected extensions with the note so it reopens under the same
schema.

**Stable Rust API** · Rust 1.89.0 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
