// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkCrateReadme } from '../scripts/release/crate-readme.mjs';

const name = 'klenwriter-editor-core';
const original = () => readFileSync(new URL('../crates/core/README.md', import.meta.url), 'utf8');

test('OSR-423 Cargo archives must expose a package-local README with portable links', t => {
  const dir = mkdtempSync(join(tmpdir(), 'editor-crate-readme-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Package a standalone crate so the negative cases need no registry or workspace edits.
  const source = join(dir, 'source');
  const src = join(source, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'lib.rs'), '');
  const run = (cwd, program, args) => execFileSync(program, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  const pack = (suffix, readme) => {
    const version = '1.0.' + suffix;
    const manifest = ['[package]', 'name = "' + name + '"', 'version = "' + version + '"',
      'edition = "2021"', '[workspace]', ''].join('\n');
    writeFileSync(join(source, 'Cargo.toml'), manifest);
    if (readme !== null) writeFileSync(join(source, 'README.md'), readme);
    const target = join(dir, 'target');
    run(source, 'cargo', ['+1.97.1', 'package', '--no-verify', '--offline', '--allow-dirty', '--target-dir', target]);
    const root = join(dir, name + '-' + version);
    run(dir, 'tar', ['-xzf', join(target, 'package', name + '-' + version + '.crate')]);
    const [pkg] = JSON.parse(run(root, 'cargo', ['+1.97.1', 'metadata', '--no-deps', '--offline', '--format-version=1'])).packages;
    return () => checkCrateReadme(pkg, root);
  };
  assert.throws(pack(0, null), /README\.md/);
  pack(1, original())();
  assert.throws(pack(2, original() + '\n[more](../docs/support.md)\n'), /link/);
});

test('OSR-423 reject ignored files, local destinations and missing routes before release', t => {
  const dir = mkdtempSync(join(tmpdir(), 'editor-crate-links-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const check = (content, readme = 'README.md') => {
    writeFileSync(join(dir, 'README.md'), content);
    checkCrateReadme({ name, readme }, dir);
  };
  const source = original();
  assert.throws(() => check(source, null), /README\.md/);
  assert.throws(() => check(source, '../README.md'), /README\.md/);
  for (const extra of [
    '[guide](./local.md)', '![image](/docs/image.png)', '[guide](<file:///tmp/file.md>)',
    '[guide](https://localhost/guide)', '[guide](http://127.0.0.1/)', '[x](//example.org)',
    'http://localhost:4000/docs', '[x](blob:https://docs.rs/local)', '[x](https://docs.rs@localhost/)',
    '[missing heading](https://github.com/artemklen/klenwriter-editor/blob/main/docs/versioning.md#missing)',
    '[guide][id]\n\n[id]: ../local.md', '<a href="./guide">link</a>', '<img src="/local.png">',
    '[guide](\n../local.md)', '[x](https://github.com/artemklen/klenwriter-editor/blob/main/docs/missing.md)',
  ]) assert.throws(() => check(source + '\n' + extra + '\n'), /link/, extra);
  const imageOnly = source.replace('[Native Rust with crates.io]', '![Native Rust with crates.io]');
  assert.throws(() => check(imageOnly), /missing link/);
  for (const needle of [name, 'Stable Rust API', 'versioning.md', 'quickstart-rust.md', 'quickstart-vanilla.md']) {
    const reduced = source.split('\n').filter(line => !line.includes(needle)).join('\n');
    assert.throws(() => check(reduced), /README\.md/, needle);
  }
});
