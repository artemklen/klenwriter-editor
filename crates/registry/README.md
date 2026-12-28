# klenwriter-editor-registry

Compile a descriptor with `compile_json` to create a `FrozenRegistry`. It
records selected extensions, schemas and command registrations for a profile.
The profile still controls its codec and admission rules.

Try the [Generic Notes descriptor](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extensions.md#a-descriptor-without-rebuilding-wasm)
to add a callout without rebuilding WebAssembly. Use the original registry
JSON bytes so numeric constraints keep their precision.

**Stable Rust API** · Rust 1.89.0 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
