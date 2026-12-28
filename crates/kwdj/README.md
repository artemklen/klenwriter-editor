# klenwriter-editor-kwdj

Use `KwdjProfile` for KlenWriter Document JSON v1. It owns admission,
normalization, canonical JSON and KWDJ editing commands. The host provides
an `IdentityResolver` for media and reference IDs.

Run the native example below to open a prose paragraph with
`klenwriter-editor-engine`, insert text and check a typed refusal for an
unsupported schema. Table captions use profile 1.1.0. Both 1.0.0 and 1.1.0
store documents with `schema_version: 1`.

**Stable Rust API** · Rust 1.89.0 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
