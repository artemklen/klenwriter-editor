# klenwriter-editor-wasm

This crate builds the WebAssembly distribution of KlenWriter Editor.
It includes KWDJ and enables Generic Notes by default through the `notes`
feature. Use it when [compiling a custom module](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extensions.md#a-compiled-rust-module).

For a web application, start with the prebuilt module below. For Node.js,
[load the packaged WASM bytes](https://github.com/artemklen/klenwriter-editor/blob/main/packages/wasm/README.md)
with `loadSdkV2`. The [session SDK](https://github.com/artemklen/klenwriter-editor/blob/main/packages/sdk/README.md)
provides `createEditor`. The separate low-level
[`kwdj-codec/1` transport](https://github.com/artemklen/klenwriter-editor/blob/main/docs/codec-v1.md) is experimental.

**Stable Rust API** · Rust 1.97.1 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
