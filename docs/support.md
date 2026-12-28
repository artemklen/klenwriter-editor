# Compatibility and limitations

## KlenWriter Editor 1.6.0 candidate

Use the [local archives](release-candidate.md) to test `1.6.0`.
The [upgrade notes](versioning.md#testing-160) cover host integration.
Installed-browser results for earlier versions apply only to those builds.

## KlenWriter Editor 1.5.0

[`1.5.0`](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0)
is the latest stable release under the [maintenance policy](support-policy.md).
It targets the desktop environments below. There is no separately maintained
older line. The `1.3.1` build was internal.

Use the [Vanilla](quickstart-vanilla.md) or [Angular](quickstart-angular.md)
quickstart to try published packages from npm. To test a [local candidate](release-candidate.md),
use the matching [package map](../package-map.json), native crates, npm
archives and prebuilt WASM together. See [release manifests and acceptance records](https://github.com/artemklen/klenwriter-editor/releases)
for each published build.

## Desktop browser targets

**Supported** identifies the browser and OS combinations targeted for
installed-browser qualification. The versions in this table describe
runs on earlier builds. Qualification for a particular build applies
only to the versions and scenarios in its own acceptance record.

| Environment | Tier | Scope and evidence |
| --- | --- | --- |
| Chrome stable on macOS | Supported | Prior run with Chrome 158.0.8127.88 on macOS 27.0.1. Editing, Russian and English input, ordinary dead keys, keyboard navigation, focus and semantics. |
| Chrome stable on Windows 11 | Supported | Prior run with Chrome 158.0.8127.89 on Windows 11 Pro 26H2 for the same editing and input scope. |
| Safari stable on macOS | Supported | Prior run with Safari 27.0.1 on macOS 27.0.1 for the same scope. The verse regression below was exercised in automated engines only. |
| Desktop Firefox | Experimental | Included in automated testing. Promotion requires installed Firefox qualification on the production adapter. |
| Chrome on Linux | Experimental | Requires separate installed-browser qualification on Linux. |
| Mobile editing, CJK input and real assistive technology | Deferred | Unicode storage is available. Touch editing, CJK composition and real screen-reader acceptance remain outside the qualified scope. |

See the [desktop scope decision](m0/decision-register.md#compatibility-matrix),
[installed input protocol](m0/native-protocol.md) and [accessibility guide](accessibility.md)
for the distinction between automated checks and installed applications.

## Verse layout in 1.4.0

The [DOM editor](dom.md) uses fixed selectors for the eight indent steps
and a validated line count for the height of stanza breaks. Both the DOM
and Vanilla stylesheets work without typed CSS `attr()`. Use the DOM editor
with KWDJ renderers for verse. Starting with 1.6.0, Vanilla also accepts verse
through [`mountKwdj`](../packages/vanilla/README.md#full-kwdj).
The original [`mount`](../packages/vanilla/README.md#alpha-node-types)
keeps its smaller set of admitted nodes.

The [verse layout regression](../tests/dom-workspace-browser.spec.js) ran in
Playwright Chromium 156.0.8078.4, Firefox 157.0 and WebKit 27.2 on Linux.
The test removes declarations that require typed `attr()`, measures text
positions and stanza heights, and checks Undo and Redo. This exercises the
fallback needed by Safari versions without that feature. Installed Safari
27.0.1 on macOS has not been retested for this change. Automated Chromium
and WebKit results do not confer installed Chrome or Safari qualification.

## Known browser behavior

- The early Firefox single-host trial stopped at the atomic card during a
  selection that should have reached a nested paragraph. This is an experimental
  compatibility gap to recheck on installed Firefox.
- A selection endpoint can reach its target while the caret stays outside the
  visible scroll area. The early Chromium edge-hold trial had a clipped caret,
  and the short installed Chrome and Safari drags reached the paragraph with
  the caret still below the viewport. The editor's
  [selection controller](selection.md) owns bounded edge autoscroll. Acceptance
  measures the endpoint and its visibility.
- The [single-host experiment](m0/editing-host-decision.md) records the original
  gestures and results. The [mounted corpus](mounted-corpus.md) covers the
  packaged adapter. Each result applies to its recorded build, gesture and
  environment.

## Local documents and network use

The [standalone playground](../examples/vanilla-alpha/README.md) uses
`0.1.0-alpha.1` archives. The [archived Angular example](https://github.com/artemklen/klenwriter-editor/blob/6843463a05969cb44466e72e06501a140ec140d0/docs/quickstart-angular.md)
uses `0.0.0` bootstrap packages. These examples document historical builds.

The standalone playground loads its JS, CSS, WASM and public demo fixtures from the
serving origin. The import control reads local JSON and the export control
returns canonical JSON on the device. Save stores the sample document in this
browser's local storage for the current origin and selected profile. Clear
that site's storage to remove saved samples. The included media picker and
reference lookup use sample data.

An integrating application owns persistence, media, references, link dialogs,
identity and server policy. Review its host services and network requests
separately when handling private documents. The
[failure-state contract](failure-states.md) describes bounded admission,
typed refusals and recovery. Use [KWDJ v1](../contracts/kwdj/v1/README.md)
to identify the schema and validation rules for KWDJ JSON.

## Scope

Collaborative editing, a mobile authoring surface and integrated real
screen-reader acceptance are deferred. The editor provides public host
interfaces for application-specific persistence and recovery. See the
[roadmap](roadmap.md) for released features and remaining browser work.
