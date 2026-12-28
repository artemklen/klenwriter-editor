# klenwriter-editor-core

Use these document primitives when implementing a profile or constructing a
typed selection. A text position identifies a leaf, a UTF-16 offset and an
affinity. Document admission and editing are separate operations.

Start with the native example below. Follow the `Position::Text` at offset 5
in `Hello`, then see how `klenwriter-editor-engine` checks the selection and
executes the edit using the KWDJ profile.

**Stable Rust API** · Rust 1.89.0 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
