# klenwriter-editor-bridge

Use the generic session bridge to connect a typed Rust profile to the SDK.
It maps host requests to the engine and manages session and snapshot handles.

Follow the [compiled module example](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extensions.md#a-compiled-rust-module)
to construct a `Distribution` from `SessionFactory` instances. For a native
application that only needs to edit KWDJ, start with `Session` in
`klenwriter-editor-engine`.

**Stable Rust API** · Rust 1.97.1 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
