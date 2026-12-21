// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { identity } from './package-identity.mjs';

const file = new URL('../docs/workspace.md', import.meta.url);
const start = '<!-- npm-map:start -->';
const end = '<!-- npm-map:end -->';
function dependencies(entries = {}) {
  return Object.entries(entries).map(([name, version]) =>
    '`' + name + (name.startsWith('@klenwriter/') ? '' : '@' + version) + '`'
  ).join(', ') || '—';
}

export function checkWorkspaceMap(write = false) {
  const version = identity.versions.packageSemver;
  const rows = Object.values(identity.web).map(({ path, name }) => {
    const manifest = JSON.parse(readFileSync(new URL('../' + path + '/package.json', import.meta.url), 'utf8'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version, name);
    for (const [dep, pin] of Object.entries(manifest.dependencies ?? {})) {
      if (dep.startsWith('@klenwriter/')) assert.equal(pin, version, name + ' → ' + dep);
    }
    return '| [`' + name + '`](../' + path + '/README.md) | ' +
      dependencies(manifest.dependencies) + ' | ' + dependencies(manifest.peerDependencies) + ' |';
  });
  const table = [
    start, '',
    'All `@klenwriter/` packages and their internal dependencies in this checkout use `' + version + '`.',
    '',
    '| Package | Direct runtime dependencies | Peer |',
    '| --- | --- | --- |',
    ...rows, '', end,
  ].join('\n');
  const doc = readFileSync(file, 'utf8');
  const from = doc.indexOf(start);
  const to = doc.indexOf(end);
  assert(from >= 0 && to > from, 'Missing npm map in docs/workspace.md');
  const updated = doc.slice(0, from) + table + doc.slice(to + end.length);
  if (write) writeFileSync(file, updated);
  else assert.equal(doc, updated, 'Refresh docs/workspace.md with node scripts/workspace-map.mjs --write');
}

if (import.meta.main) checkWorkspaceMap(process.argv[2] === '--write');
