// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkCrateLicense, readArtifactLicenses } from '../scripts/release/licenses.mjs';

const input = path => readFileSync(new URL('../' + path, import.meta.url));
const catalogue = JSON.parse(input('package-map.json'));
const corpus = 'contracts/kwdj/v1';

test('crate, npm and standalone WASM SPDX entries carry the full repository license', () => {
  const license = input('LICENSE');
  const artifacts = [
    ...Object.values(catalogue.rust).map(entry => ({ ...entry, kind: 'crate' })),
    ...Object.values(catalogue.web).map(entry => ({ ...entry, kind: 'npm' })),
    { ...catalogue.web.wasm, kind: 'wasm' },
  ];
  for (const artifact of artifacts) {
    const read = file => input(artifact.path + '/' + file);
    const result = readArtifactLicenses(artifact, read, input, artifact.path);
    assert.equal(result.license, 'LicenseRef-MITNC-1.0');
    assert.equal(result.extracted.licenseId, result.license);
    assert.deepEqual(Buffer.from(result.extracted.extractedText), license);
    assert.deepEqual([...result.notices.keys()], ['LICENSE', 'NOTICE']);
  }
});

test('provenance rejects license drift in the archive or in both the archive and package source', () => {
  const entry = { ...catalogue.web.wasm, kind: 'npm' };
  const altered = input('LICENSE').subarray(0, -1);
  const read = file => file === 'LICENSE' ? altered : input(entry.path + '/' + file);
  const changed = path => path === entry.path + '/LICENSE' ? altered : input(path);
  assert.throws(() => readArtifactLicenses(entry, read, input, entry.path), /packaged LICENSE drift/);
  assert.throws(() => readArtifactLicenses(entry, read, changed, entry.path), /differs from the project license/);
});

test('KWDJ v1 keeps its original two licenses and notice, including byte checks', () => {
  const artifact = { kind: 'corpus', name: 'kwdj' };
  const read = file => input(corpus + '/' + file);
  const result = readArtifactLicenses(artifact, read, input, corpus);
  assert.equal(result.license, 'MIT OR Apache-2.0');
  assert.equal(result.extracted, undefined);
  assert.deepEqual([...result.notices.keys()], ['LICENSE-APACHE', 'LICENSE-MIT', 'NOTICE']);
  for (const file of result.notices.keys()) {
    const changed = name => name === file ? input('LICENSE') : read(name);
    assert.throws(() => readArtifactLicenses(artifact, changed, input, corpus), /packaged .* drift/);
  }
});

test('Cargo metadata must point only to the package-local license', () => {
  const pkg = { name: 'example', license: null, license_file: 'LICENSE' };
  checkCrateLicense(pkg);
  assert.throws(() => checkCrateLicense({ ...pkg, license: 'MIT OR Apache-2.0' }), /file-only/);
  assert.throws(() => checkCrateLicense({ ...pkg, license_file: '../../LICENSE' }), /package-local/);
});
