import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { identity } from './package-identity.mjs';
import { checkCrateReadme } from './release/crate-readme.mjs';
import { checkCrateLicense, npmLicense, projectLicenseRef } from './release/licenses.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const result = spawnSync('cargo', ['metadata', '--no-deps', '--locked', '--format-version=1'], { encoding: 'utf8' });
assert.equal(result.status, 0, result.stderr);
const cargo = JSON.parse(result.stdout);
const root = readJson('package.json');
assert.equal(identity.productName, 'KlenWriter Editor');
assert.equal(identity.license, projectLicenseRef);
const license = readFileSync('LICENSE');
assert(license.includes(`SPDX-License-Identifier: ${projectLicenseRef}`));
const lock = readJson('package-lock.json').packages;
assert.equal(root.license, npmLicense);
assert.equal(lock[''].license, npmLicense);
for (const path of ['examples/notes-extension', 'scripts/angular-build']) {
  assert.equal(readJson(`${path}/package.json`).license, npmLicense);
  assert.deepEqual(readFileSync(`${path}/LICENSE`), license);
}
assert.equal(readJson('scripts/angular-build/package-lock.json').packages[''].license, npmLicense);
assert.equal(identity.stage, 'release-candidate');
assert.equal(identity.publishingGate, 'OSR-71');
assert.equal(root.version, identity.versions.packageSemver);
assert.equal(root.private, true);
assert.equal(identity.versions.kwdjSchemaVersion, 1);
assert.equal(identity.versions.kwdjProfileId, 'org.klenwriter.kwdj');
// OSR-63 defines editor-sdk/1 separately from package SemVer/KWDJ schema.
// A server native RPC protocol remains undefined; the shared DTO harness is not RPC.
assert.equal(identity.versions.publicHostApiRevision, 1);
assert.deepEqual(identity.versions.supportedPublicHostApiRevisions, [1, 2]);
assert.equal(identity.versions.nativeWireProtocolRevision, null);
assert.equal(identity.versions.wasmBindgenAbi, '0.2.129');
const originalRust = ['core', 'engine', 'kwdj', 'wasm'];
const extensionRust = ['bridge', 'extensions', 'kwdj-sdk', 'notes', 'notes-sdk', 'protocol', 'registry'];
assert.deepEqual(Object.keys(identity.rust).sort(), [...originalRust, ...extensionRust].sort());
assert.deepEqual(Object.keys(identity.web).sort(), ['angular', 'dom', 'kwdj', 'sdk', 'ui', 'vanilla', 'wasm']);
assert.deepEqual(cargo.packages.map(pkg => pkg.name).sort(),
  Object.values(identity.rust).map(entry => entry.name).sort(), 'Each workspace crate has one distribution identity');

const names = new Set();
const nativeInventory = [];
for (const [kind, entries] of Object.entries({ rust: identity.rust, web: identity.web })) {
  for (const [id, entry] of Object.entries(entries)) {
    assert(!names.has(entry.name), `duplicate distribution identity ${entry.name}`);
    names.add(entry.name);
    const expected = kind === 'rust' ? `klenwriter-editor-${id}`
      : id === 'vanilla' ? '@klenwriter/editor' : `@klenwriter/editor-${id}`;
    assert.equal(entry.name, expected);
    if (kind === 'rust') {
      const pkg = cargo.packages.find(pkg => pkg.name === entry.name);
      assert(pkg, `Cargo package missing: ${entry.name}`);
      assert.equal(pkg.version, identity.versions.packageSemver);
      assert(pkg.description?.trim(), `Cargo package description missing: ${entry.name}`);
      checkCrateLicense(pkg);
      checkCrateReadme(pkg, entry.path);
      assert.equal(pkg.repository, identity.repository);
      assert.deepEqual(pkg.publish, [], 'Registry publication needs OSR-71');
      const policy = pkg.metadata['klenwriter-editor'];
      assert.equal(policy.role, id);
      assert.equal(policy['source-provenance'], 'SOURCE-PROVENANCE.json');
      assert.equal(policy['public-api-stability'], 'stable');
      assert.equal(policy['stored-schema-version'], id === 'kwdj' ? 1 : undefined);
      assert.equal(policy['profile-id'], id === 'kwdj' ? identity.versions.kwdjProfileId : undefined);
      const listing = spawnSync('cargo', ['package', '--list', '--allow-dirty', '--offline', '--locked', '-p', entry.name], { encoding: 'utf8' });
      assert.equal(listing.status, 0, listing.stderr);
      const files = listing.stdout.trim().split('\n');
      for (const file of ['LICENSE', 'NOTICE', 'SOURCE-PROVENANCE.json', 'README.md']) {
        assert(files.includes(file), `${entry.name}: missing source-package ${file}`);
      }
      assert(!files.includes('LICENSE-MIT') && !files.includes('LICENSE-APACHE'), entry.name);
      nativeInventory.push({ name: entry.name, files });
    } else {
      const pkg = readJson(`${entry.path}/package.json`);
      assert.equal(pkg.name, entry.name);
      assert.equal(pkg.version, identity.versions.packageSemver);
      assert.equal(pkg.license, npmLicense);
      assert.equal(lock[entry.path].license, npmLicense);
      assert(pkg.files.includes('LICENSE'));
      assert.equal(pkg.repository.url.replace(/\.git$/, ''), identity.repository);
      assert.equal(pkg.repository.directory, entry.path);
      assert.equal(pkg.private, true, 'Registry publication needs OSR-71');
      assert(pkg.files.includes('SOURCE-PROVENANCE.json'));
      assert.equal(pkg.klenwriterEditor.role, id);
      assert.equal(pkg.klenwriterEditor.sourceProvenance, 'SOURCE-PROVENANCE.json');
      assert.equal(pkg.klenwriterEditor.publicApiStability, 'stable');
      assert.equal(pkg.klenwriterEditor.storedSchemaVersion, id === 'kwdj' ? 1 : undefined);
      assert.equal(pkg.klenwriterEditor.profileId, id === 'kwdj' ? identity.versions.kwdjProfileId : undefined);
    }
    assert.deepEqual(readFileSync(`${entry.path}/LICENSE`), license, `${entry.name}: LICENSE drift`);
    assert.deepEqual(readFileSync(`${entry.path}/SOURCE-PROVENANCE.json`), readFileSync('provenance/source-files.json'),
      `${entry.name}: stale or missing bundled source provenance`);
    const notice = readFileSync(`${entry.path}/NOTICE`, 'utf8');
    assert(notice.includes(identity.productName) && notice.includes(identity.license));
    assert(notice.includes('Copyright 2026 Artem Klen'));
    assert(notice.includes('SOURCE-PROVENANCE.json'));
  }
}
// Preserve the original ten-name observation; later additions have their own dated receipt.
const observations = [
  [readJson('evidence/osr-54/availability.json'),
    [...originalRust.map(id => identity.rust[id].name), ...['wasm','sdk','dom','vanilla','angular','kwdj'].map(id => identity.web[id].name)]],
  [readJson('evidence/osr-64/package-name-availability.json'), extensionRust.map(id => identity.rust[id].name)],
  [readJson('evidence/osr-42/package-name-availability.json'), [identity.web.ui.name]],
];
const observedNames = [];
for (const [observation, expectedNames] of observations) {
  assert.deepEqual(observation.records.map(item => item.name).sort(), expectedNames.sort());
  assert(observation.records.every(item => item.status === 404));
  assert(Number.isFinite(Date.parse(observation.observedAt)));
  observedNames.push(...observation.records.map(item => item.name));
}
assert.equal(new Set(observedNames).size, observedNames.length, 'Name observations must not overlap');
assert.deepEqual(observedNames.sort(), [...names].sort());
mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/native-package-inventory.json', JSON.stringify(nativeInventory, null, 2) + '\n');
console.log(`${names.size} distribution identities (11 Rust, 7 web): original 10 plus 7 extension and 1 optional UI separately observed names, independent version namespaces, SPDX, license texts and bundled provenance verified; publishing remains gated`);
