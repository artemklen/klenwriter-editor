# Choose a browser editor

The [1.6.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0)
supports prose, verse and tables through Vanilla `mountKwdj` and DOM
`mountEditor`. The Angular directive exposes the same DOM editor to a
component. Hosts upgrading from 1.5.0 can keep using the DOM entry point
for mixed chapters.

| Document | Plain JavaScript | Angular | KWDJ registry |
| --- | --- | --- | --- |
| Simple paragraph | Vanilla `mount`, `mountKwdj` or DOM `mountEditor` | `[kwEditor]` | 1.0.0 |
| Verse with verse lines | Vanilla `mountKwdj` or DOM `mountEditor` | `[kwEditor]` | 1.0.0 |
| Table without a caption | Vanilla `mountKwdj` or DOM `mountEditor` | `[kwEditor]` | 1.0.0 |
| Table with a caption | Vanilla `mountKwdj` or DOM `mountEditor` | `[kwEditor]` | 1.1.0 |

The registry column gives the minimum profile for each example. Keep the
profile already selected for an existing document. The npm package version,
KWDJ profile and stored document schema have separate [version numbers](identity.md).

## Packages to import

- **Vanilla** — import [`mountKwdj`](../packages/vanilla/README.md#full-kwdj) from
  `@klenwriter/editor` and use the KWDJ renderers and SDK below.
  The original `mount` keeps its [alpha list](../packages/vanilla/README.md#alpha-node-types)
  on open and replacement. A table or verse returns `dom.renderer_missing`.
  Keep the original bytes, destroy the refused host and pass those bytes to
  `mountKwdj` or `mountEditor`. See the [Vanilla example](quickstart-vanilla.md).
- **DOM** — import `mountEditor` from `@klenwriter/editor-dom`, the renderer
  and registry from `@klenwriter/editor-kwdj`, and the loader from
  `@klenwriter/editor-sdk`. The SDK brings in the [WASM assets](../packages/wasm/README.md).
- **Angular** — import `KlenwriterEditorDirective` from
  `@klenwriter/editor-angular`. Pass the same renderer and editor options to
  `[kwEditor]`. Angular supplies the element and manages the lifecycle.
  The directive uses the DOM adapter directly. See the
  [Angular quickstart](quickstart-angular.md) for the compiler and runtime pins.
- **Toolbar and author tools** — add `@klenwriter/editor-ui` and its
  stylesheet for [optional controls](ui.md). The application owns the actions
  and the UI slots. For a headless application, start with the
  [SDK](../packages/sdk/README.md).

## Open a table with a caption

This example expects a bundler that can load JSON and CSS, a connected
element with the `editor-surface` class, and KWDJ bytes as a `Uint8Array`.
It uses an empty set of media and reference identities. Supply your
application's identities if the document uses them.

```js
import { mountEditor } from '@klenwriter/editor-dom';
import '@klenwriter/editor-dom/style.css';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';
import registry from '@klenwriter/editor-kwdj/registry-1.1.json';
import { loadSdkV2, sdkAbiV2, sdkBuildId } from '@klenwriter/editor-sdk';

export async function openDocument(element, input) {
  const renderers = createKwdjRenderers({ profileVersion: '1.1.0' });
  const mounted = mountEditor({
    element,
    renderers,
    editor: {
      input,
      loader: () => loadSdkV2(),
      options: {
        abi: sdkAbiV2, build_id: sdkBuildId,
        profile: renderers.definition.binding.profile,
        registry_json: JSON.stringify(registry),
        admission: 'validate', access: 'editable',
        profile_options_json: JSON.stringify({
          identities: { media: [], references: [] }, limits: null,
        }),
      },
    },
  });
  const result = await mounted.ready;
  if (result.status !== 'ready') {
    mounted.destroy();
    throw new Error('Cannot open document', { cause: result });
  }
  return mounted;
}
```

For Vanilla 1.6.0, import `mountKwdj` and `@klenwriter/editor/style.css` from the
Vanilla package in place of the DOM imports. Call `mountKwdj` with the same
object as `mountEditor`. Both use the supplied renderer and registry on
`replace()`. Open a fresh host to switch profiles.

Starting with 1.6.0, TypeScript hosts can pass
`renderers.definition.binding.profile` directly to `mountEditor`, Vanilla
`mount`, `mountKwdj` and SDK `createEditor`. For a separate options object, use
`satisfies CreateEditorInputV2['options']` from `@klenwriter/editor-sdk`.
Use `MountEditorInput` or `VanillaMountInput` for the corresponding mount
configuration. Angular has a [configuration helper](quickstart-angular.md#let-the-angular-directive-own-the-toolbar).
Existing `*Options` types and `Parameters<typeof mountEditor>` keep their
original mutable profile for hosts that forward it to other APIs.
The input accepts readonly extensions. The generated `OpenOptionsV2` wire
type still describes a mutable array. Use a matching registry and profile
options for the selected extensions.

Call `mounted.destroy()` when closing the editor. For KWDJ 1.0.0, change
both the renderer option to `profileVersion: '1.0.0'` and the registry import
to `@klenwriter/editor-kwdj/registry.json`.

## Direct dependencies

<!-- npm-map:start -->

All `@klenwriter/` packages and their internal dependencies in this checkout use `1.6.0`.

| Package | Direct runtime dependencies | Peer |
| --- | --- | --- |
| [`@klenwriter/editor-wasm`](../packages/wasm/README.md) | — | — |
| [`@klenwriter/editor-sdk`](../packages/sdk/README.md) | `@klenwriter/editor-wasm` | — |
| [`@klenwriter/editor-dom`](../packages/dom/README.md) | `@klenwriter/editor-sdk` | — |
| [`@klenwriter/editor`](../packages/vanilla/README.md) | `@klenwriter/editor-dom`, `@klenwriter/editor-ui` | — |
| [`@klenwriter/editor-angular`](../packages/angular/README.md) | `@klenwriter/editor-dom` | `@angular/core@22.3.0` |
| [`@klenwriter/editor-kwdj`](../packages/kwdj/README.md) | `@klenwriter/editor-dom`, `@klenwriter/editor-sdk`, `parse5@8.1.1` | — |
| [`@klenwriter/editor-ui`](../packages/ui/README.md) | `@klenwriter/editor-dom`, `@klenwriter/editor-sdk` | — |

<!-- npm-map:end -->

The table comes from the seven package manifests and [package map](../package-map.json).
Run `node scripts/workspace-map.mjs --write` after changing the versions or
dependencies. `npm run check:workspace` checks the result.

### Check the clipboard parser after an upgrade

The published `@klenwriter/editor-kwdj@1.5.0` contains `parse5@8.0.1`.
Reinstalling 1.5.0 keeps that parser. Upgrade to
[`@klenwriter/editor-kwdj@1.6.0`](https://www.npmjs.com/package/@klenwriter/editor-kwdj/v/1.6.0)
for the parser update described in [ADR-006](adr/006-clipboard-parser-boundary.md).

Update the Editor packages together and refresh the application lockfile.
For a host such as KlenWriter CMS, run these commands in the application
directory after installing the updated packages.

```sh
npm ls --all --omit=dev @klenwriter/editor-kwdj parse5 entities
npm explain parse5
npm audit --omit=dev
```

Follow the branch under `@klenwriter/editor-kwdj`, including any deduplicated
entries. The 1.6.0 browser bundle includes `parse5@8.1.1` and `entities@9.0.0`.
Other dependencies may install their own copies. Check that
[GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84)
is absent from the Editor branch. Inspect any other reported paths separately.

The browser uses the parser bundled in the KWDJ package. Verify
`runtimePackages` in its `dist/clipboard-parser.manifest.json` too.
A host override cannot replace those bundled bytes. Use the updated package
without a local fork.

---

## Historical snapshot of M1 (0.0.0)

The original workspace notes below describe the bootstrap stage. The package
choices, dependency graph and CI instructions in this archive are historical.
Use the guide above and the current [contribution instructions](../CONTRIBUTING.md).

### Workspace M1 / OSR-28–29

Статус: автономная build foundation и извлечённые native semantics ([границы](extraction.md)).
[OSR-33 session foundation](session-foundation.md) добавляет Rust admission/lifecycle,
адресуемое дерево и unadmitted preparation/maps. Public dispatch/SDK/browser editing
остаются в своих задачах; `0.0.0` не является публичной совместимостью или alpha.
OSR-54 закрепляет [имена и version namespaces](identity.md); [`package-map.json`](../package-map.json)
связывает public distribution names с каталогами. Publish/private guards сохраняются.

| Пакет | Владелец ответственности | Прямая внутренняя зависимость |
| --- | --- | --- |
| `crates/core` | Generic document kernel | — |
| `crates/engine` | Sessions/transactions/history | core |
| `crates/kwdj` | KWDJ profile/codec | core |
| `crates/wasm` | Matching WASM distribution | core, engine, kwdj |
| `packages/wasm` | Prebuilt web artifact + glue | compiled Rust bridge |
| `packages/sdk` | Future typed lifecycle SDK | wasm |
| `packages/dom` | DOM/input adapter + static CSS | sdk |
| `packages/vanilla` | Framework-free binding | dom |
| `packages/angular` | Angular binding boundary | vanilla |
| `packages/kwdj` | Host-facing profile boundary | sdk |

Engine не импортирует KWDJ. WASM distribution связывает профиль с generic engine;
это допустимый composition root. Core/profile можно использовать native из другого
Cargo проекта по source path/git pin; public registry packages появятся после OSR-54/71.
Angular runtime/peer пока не добавлен: binding implementation и version matrix — OSR-49.
`contracts/kwdj/v1` — принятая в OSR-30 единственная corpus authority; CMS использует
проверенную generated copy с точным source pin.

#### Зависимости

Exact direct versions находятся в `Cargo.toml`/`package.json`, transitive versions
и integrity — в `Cargo.lock`/`package-lock.json`. `npm run check:workspace` генерирует
полный report из Cargo metadata/lock и package-lock, проверяет public sources и
native dependency closure и фиксирует фактические raw/gzip/SHA-256 артефактов.
`unicode-segmentation = 1.13.3` (Unicode 17.0.0) подключён в generic core для OSR-33.
Плановые зависимости отдельно помечены не установленными: parse5, ts-rs, Angular
и property/fuzz/benchmark tooling подключаются там, где нужны.
`wasm-bindgen-cli` закреплён тем же exact version, что Rust ABI crate, и устанавливается
с upstream `--locked`; это build tool, не импорт DOM runtime.

Для собственного кода и документации в текущей ветке действует
[MIT + NO CLAUDE (MITNC-1.0)](../LICENSE). Область действия и исключения
описаны в [NOTICE](../NOTICE). Для уже опубликованных версий вплоть до 1.4.0
сохраняется выбор между MIT и Apache-2.0.

Пакеты Cargo и npm включают `LICENSE` и `NOTICE`. В пакет WASM также входят
лицензии сторонних зависимостей. [Реестр происхождения файлов](../provenance/source-files.json)
сохраняет условия переноса кода из CMS в OSR-29. Аудит, оценка времени чтения
и серверный рендерер остались в CMS.
Выбранная схема workspace опирается на [Cargo workspaces](https://doc.rust-lang.org/cargo/reference/workspaces.html),
web glue — на [wasm-bindgen deployment](https://wasm-bindgen.github.io/wasm-bindgen/reference/deployment.html).

#### Чеки и доставка

Команды чистой сборки и interpretation evidence — [CONTRIBUTING](../CONTRIBUTING.md).
CI использует pinned Node/Rust/CLI, запускает весь bootstrap и M0 regression suite,
публикует только CI artifacts. Revert PR возвращает исходный M0 layout.
