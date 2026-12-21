# KlenWriter Editor · KWDJ document profile

Build typed editing commands for KWDJ documents. This package also exports
renderer catalogs, clipboard support and the JSON registries for KWDJ
profiles 1.0.0 and 1.1.0.

## Install

```sh
npm install --save-exact @klenwriter/editor-kwdj
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Build a toolbar command for bold text and submit it through a mounted
editor with its current selection.

```ts
import { kwdjCommand } from '@klenwriter/editor-kwdj';

const bold = kwdjCommand({
  kind: 'toggle_mark',
  mark: { type_id: 'org.klenwriter.kwdj/strong', attributes: {} },
});
```

The [Angular example](https://github.com/artemklen/klenwriter-editor/blob/main/examples/angular-quickstart/main.ts) connects this
command to a toolbar. Match the renderer and registry to the profile when
opening a document. See [KWDJ commands](https://github.com/artemklen/klenwriter-editor/blob/main/docs/command-parity.md) and the
[document contract](https://github.com/artemklen/klenwriter-editor/blob/main/contracts/kwdj/v1/README.md).

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
