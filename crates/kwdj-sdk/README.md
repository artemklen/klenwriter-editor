# klenwriter-editor-kwdj-sdk

Use this adapter to include KWDJ in an SDK distribution. It handles KWDJ
command payloads and host identity facts. `KwdjFactory` supplies the profile
for SDK v2. The legacy SDK v1 adapter remains available.

For a custom build, see the [Rust factory boundary](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extensions.md#a-compiled-rust-module).
For a web application, use the [JavaScript SDK](https://github.com/artemklen/klenwriter-editor/blob/main/packages/sdk/README.md)
with the matching KWDJ registry. The npm runtime already includes KWDJ.

**Stable Rust API** · Rust 1.97.1 or later · [Version matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#rust-package-matrix)

- [Native Rust with crates.io](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-rust.md#run-with-cratesio) — open, edit and export a KWDJ document.
- [Browser with npm](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md#start-with-npm) — run the prebuilt WASM and SDK v2 without a Rust toolchain.
