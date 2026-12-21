# KlenWriter Editor · Headless SDK

Control a KlenWriter document session from JavaScript or TypeScript.
`createEditor` accepts a document, a loader and profile options. The
controller exposes typed submissions, event subscriptions and snapshots.

## Install

```sh
npm install --save-exact @klenwriter/editor-sdk
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

To configure a browser host for SDK2, use the loader and build identity
from the same installation.

```ts
import { loadSdkV2, sdkAbiV2, sdkBuildId } from '@klenwriter/editor-sdk';

const loader = () => loadSdkV2();
const identity = { abi: sdkAbiV2, build_id: sdkBuildId };
```

The [Vanilla example](https://github.com/artemklen/klenwriter-editor/blob/main/examples/vanilla-quickstart/app.mjs) shows how to
combine these with KWDJ input, registry and access settings. See the
[extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/main/docs/extension-tutorial.md) for a custom profile.

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
