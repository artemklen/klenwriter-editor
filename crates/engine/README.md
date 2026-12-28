# klenwriter-editor-engine

Use `Session<P>` to edit a document in Rust. It runs validated transactions,
tracks selections and history, and exports snapshots. The profile supplies
the document format and command semantics.

In the native example below, pass a `KwdjProfile` to `Session::open`. Capture
the current session key, revision and selection epoch before executing the
insert command. Check the resulting snapshot for `Hello!`.

**Stable Rust API** · Rust 1.97.1 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
