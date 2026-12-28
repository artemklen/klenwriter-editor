# klenwriter-editor-protocol

Use the shared request and response types when implementing an SDK adapter.
The crate defines data for `editor-sdk/1` and `editor-sdk/2`. These messages
describe in-process editor operations. There is no server RPC contract.

Start with [SDK v2 negotiation](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extensions.md)
to match the profile, extension versions and build identity. JavaScript
applications can use the [typed SDK](https://github.com/artemklen/klenwriter-editor/blob/main/packages/sdk/README.md)
directly.

**Stable Rust API** · Rust 1.89.0 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
