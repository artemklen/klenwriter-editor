# Build a release candidate

Use the [pinned tools and build prerequisites](../CONTRIBUTING.md) and the
source revision chosen for the coordinated release. The candidate builder
assembles Rust and npm archives, prebuilt WASM, the KWDJ registry, and the
versioned corpus. Its manifest binds the exact source, versions, and hashes.
Each archive has a corresponding SPDX inventory and NOTICE.

Include the [landing page check](#verify-the-release-landing-page) in the
acceptance criteria for every release, including patches. Assign it to the
release owner when opening the release ticket.

In a clean checkout, install the build dependencies. Create the bundle in a
new directory outside the checkout.

```sh
npm ci --ignore-scripts
cargo fetch --locked
output_parent="$(mktemp -d)"
node scripts/release/build-candidate.mjs "$output_parent/candidate"
node scripts/release/verify-candidate.mjs "$output_parent/candidate"
```

The builder records the pinned language tools and build platform. It sets the
archive epoch from the source commit and normalizes Rust source paths during
compilation. Package manifests are staged in scratch space for archive creation.
Rust archive staging also copies referenced public test fixtures and adjusts
their paths so the packaged tests and examples can run outside the checkout.

Run `npm run check:metadata` for a quick check of the Cargo package lists
and crate guides. The candidate builder also opens each `.crate`, checks
that Cargo selects the packaged `README.md` and compares its bytes with the
source. Each guide links to the [Rust package matrix](versioning.md#rust-package-matrix)
and both quickstarts. Use inline Markdown links with full HTTPS URLs so
readers can follow them from crates.io. The checks run without publication.

For reproducibility, run the same commands from two independent clean checkouts
of the exact revision on the same build platform. Verify both output directories
together.

```sh
node scripts/release/verify-candidate.mjs /absolute/path/to/first/candidate /absolute/path/to/second/candidate
```

For a cross-check of the CLI, use the official `wasm-bindgen` release binary
in one checkout and `cargo install wasm-bindgen-cli --version 0.2.129 --locked
--root .tools` in the other. Place the official executable at
`.tools/bin/wasm-bindgen` and confirm that both report the pinned version
(0.2.129). Starting with editor 1.1.1, both installation methods produce
identical sealed WASM. On Linux x64 the two 1.1.1 builds matched across all
20 artifact hashes and the manifest.

Sealing removes the `producers` section, where a prebuilt CLI can include a
commit suffix in its version string. For candidates with the separate function
names file (1.1.1 onward), the verifier rejects either `producers` or `name`
in the sealed module.

The two-directory check verifies every file against its recorded bytes and
compares the two manifests. Record the manifest SHA-256 with the candidate's local checks and
independent review. The GitHub candidate workflow provides the archives from the
pull request's exact head. [Versioning policy](versioning.md)

## Install and exercise the candidate

Prepare the pinned toolchain, the Playwright Chromium browser and the npm
cache for the two web quickstarts. The check uses separate scratch projects
and installs only the candidate's editor archives. The browser projects run
without Cargo, workspace packages or a CMS.

```sh
npx playwright install chromium
node scripts/release/check-consumers.mjs "$output_parent/candidate"
```

The JSON receipt records Rust installation and typed admission, Vanilla JS
and Angular edit/save/reopen, and the WASM bytes loaded by each browser
example. The Angular example also runs its production build. Installed
browser qualification has its own checks in the [support matrix](support.md).

Check the [Vite quickstart](../examples/vite-quickstart/README.md) separately
with `node scripts/test-vite.mjs --candidate "$output_parent/candidate"`.
After npm publication, run `node scripts/test-vite.mjs` to install from the
public registry. Both runs exercise development and production at `/` and
`/cms/`, then remove the built snippets to verify the load failure.

## Look up a WASM stack frame

The builder saves the function names emitted by wasm-bindgen, removes only the
`name` and `producers` sections and seals the remaining bytes. The deployed
module keeps its target features and SDK metadata. The name map is shipped
separately in the release bundle, outside the npm packages.

For a stack frame such as `wasm-function[12]`, unpack the release bundle and
run this command from its root. Replace `12` with the frame's function index
and use the exact WASM file from the affected application.

```sh
node --input-type=module - wasm/editor_wasm_bg.wasm wasm/editor_wasm_bg.names.json 12 <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const [wasm, map, index] = process.argv.slice(2);
const { wasmSha256, functions } = JSON.parse(readFileSync(map));
assert.equal(createHash('sha256').update(readFileSync(wasm)).digest('hex'), wasmSha256);
console.log(Object.hasOwn(functions, index) ? functions[index] : 'No name recorded for this index');
JS
```

For a local `npm run build`, use `packages/wasm/dist/editor_wasm_bg.wasm` and
`artifacts/editor_wasm_bg.names.json` from the same run. The SHA-256 covers the
entire sealed file. A matching package version alone cannot identify the build.

## Publish an approved release

Keep the independently reproduced candidate and its receipt after merge. The
release owner authorizes the exact version and manifest SHA-256. The publisher
checks current npm scope permissions, crates.io publishing rights and name
availability. Creating new crates requires a verified crates.io account and a
token with permission to publish new crates. Configure credentials in the
publisher environment and keep them out of logs and release assets.
[npm organization roles](https://docs.npmjs.com/organization-roles-and-permissions/),
[crates.io credentials](https://doc.rust-lang.org/cargo/reference/registry-authentication.html)

Run the publisher from a clean checkout after the candidate source reaches
public `main`. Pass the approved values and a new receipt path outside the
checkout. The default `check` operation reads both public registries without
publishing.

```sh
node scripts/release/publish-candidate.mjs "$candidate" "$version" "$manifest_sha256" "$receipt" check
node scripts/release/publish-candidate.mjs "$candidate" "$version" "$manifest_sha256" "$publish_receipt" publish
```

Use `check` for a read-only inspection. Both `publish` and `resume` stop before
any registry write if npm reports `dry-run` in the calling project, the checkout
or the publication directory. Check `npm config get dry-run`, the environment
and your npm configuration files. The pinned npm can skip a package upload
while still writing a distribution tag.

### Be ready for npm confirmation

Before starting `publish` or `resume`, check the account, organization and
token policy. Plan for a challenge on **each package and tag change** unless
the credential is authorized for unattended publication. Only the registry
response to that operation determines the actual challenge. Neither `check`
nor a successful `npm whoami` can predict it.

Use a private, unrecorded terminal with stdin, stdout and stderr attached.
Keep the authenticator and the browser configured by npm ready. Before any
upload the publisher announces the mode, then names each npm write as it
starts. The **180-second limit covers the entire command**, including network
time. On the npm prompt, enter the OTP in the terminal or press Enter to open
the browser and approve the named operation. If the browser window is missed
or the npm `browser` setting is false, open the same active link shown in the
private terminal while the command is still running. Check the npm origin
and request first. Never capture, share or reuse the link or OTP. Redirecting
any of the three streams disables interaction. An OTP challenge then stops
the command.

If an npm write fails, preserve the stopped receipt. It records the package,
phase, elapsed time, exit status or signal, and a fresh public read. A timeout
alone does not imply a missed challenge. A `verified` version will be skipped
on resume. Check `distTags.latest` separately after a tag failure. An `absent`
version could still be propagating. Treat `unavailable` as unknown and resolve
any `conflict` before proceeding. Repeat read-only `check` with a fresh receipt
and resolve any pending upload before requesting approval for `resume`.
Never retry the upload on the strength of a timeout.

### Verify every upload

Publication uploads the original archives in dependency order and compares
each downloaded archive against the manifest. It promotes npm `latest` after
the complete registry set is readable. A partial release retains its receipt.
Resolve uncertain outcomes through public readback before continuing. Follow
the [recovery procedure](release-rollback.md) for approval to `resume` with
the same manifest and a new receipt. The resume operation skips versions it
has verified in the registry. Allow for crates.io rate limits on new names.
[Cargo upload protocol](https://doc.rust-lang.org/cargo/reference/registry-web-api.html#publish),
[npm tarball publication](https://docs.npmjs.com/cli/v11/commands/npm-publish/)

A successful `npm publish` can mean that npm accepted the upload (HTTP 202)
and is still scanning it. The publisher checks public metadata and the
tarball immediately, then waits 5, 10, 20 and at most 30 seconds between
checks, with a final check at the 15-minute deadline. Each attempt logs the
package, attempt number and elapsed time. Only visibility delays are retried.
A failed upload, authorization error or conflicting version or digest stops
publication immediately.

If visibility times out, preserve the stopped receipt. The upload was
accepted. Do not run `publish` again. Use `check` with a fresh receipt to
read both registries and wait until the accepted archive is verified.
Follow the [recovery procedure](release-rollback.md) for owner approval,
then use only `resume` with the same candidate, version and manifest SHA-256
and another new receipt. A still-invisible upload cannot be distinguished
from a missing version by a fresh process.

After registry readback and npm promotion, create the `v<version>` GitHub
release at the accepted source commit. Attach the manifest and preserved
candidate bundle, including the standalone WASM, KWDJ registry, corpus and
provenance. Attach the final verified public registry receipt as
`registry-readback.json` alongside `release-manifest.json`. Include verified
registry links and checksums in the release notes. Confirm the public
tag target and downloaded release assets match the receipt.
[GitHub releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## Verify the release landing page

Every release stays open until the release owner has verified the public
landing page at `wasm.aklen.me` over HTTPS. This includes patch releases.

1. **Prepare the update.** After the public registries, npm `latest`, tag
   and GitHub assets are verified, update `site/` in a follow-up PR to
   `main`. Keep the approved tag and artifacts intact. Use the tag's full
   commit for documentation links, facts and source line references. Check
   the line ranges at that revision. Keep `index.html` and `content.md` in
   sync, including release highlights, limitations, package tables, archive
   URLs, checksums link and install commands. Update `llms.txt`, JSON-LD,
   the Open Graph image URL (`preview.png?v=<version>`) and its alt text.
   Match the license name and links in all these surfaces to the tagged
   revision and its packaged notices. Releases through 1.4.0 retain their
   original terms. For the first release under MITNC-1.0, explain the change
   in the release notes and link to Section 2 of the tagged license.
2. **Check the PR.** From the repository root with the release tag fetched,
   the pinned dependencies installed and Playwright Chromium available,
   regenerate the preview. Use the approved version and manifest digest.

   ```sh
   node scripts/release/render-site-preview.mjs
   node scripts/release/check-site.mjs "$version" "$manifest_sha256"
   ```

   Inspect the image and commit it with the page. Check the page on mobile
   and desktop, follow the quickstarts and try the npm command in an empty
   directory. Complete the normal local checks, independent review and CI.
3. **Verify deployment.** After merge, check out the landing page merge
   commit. Set `site_merge_sha` to its full SHA. The deployment service
   writes this revision to `/version.txt` separately from the release tag.
   Wait for it to appear, then run the public check.

   ```sh
   node scripts/release/check-site.mjs "$version" "$manifest_sha256" --live "$site_merge_sha"
   ```

   The check reads the public release assets, compares the homepage, every
   tracked file in `site/` and the versioned preview byte for byte, and
   verifies each linked registry archive against the approved manifest.
   For `/robots.txt`, nginx appends a fixed policy to the deployed file
   (OPS-742). The check requires the complete source bytes followed by
   exactly two LF bytes and the five server-managed `Disallow: /` groups
   defined in [the site check](../scripts/release/site-content.mjs).
   Keep those groups out of `site/robots.txt`. If the policy changes,
   confirm the change with the deployment owner before updating the
   expected response and its tests.

   Open the public page in a fresh browser and check the release badge,
   install command, documentation and downloads.
4. **Record the result.** Attach the PR, tag and merge SHAs, verification
   time, command output and browser results to the release ticket. A stale
   page, broken link or mismatch blocks closure. Correct the page or the
   deployment and repeat verification. Leave published packages untouched.
