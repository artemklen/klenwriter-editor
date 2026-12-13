// SPDX-License-Identifier: MIT OR Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import timers from 'node:timers/promises';

const name = '@example/widget';
const version = '1.2.3';
const bytes = Buffer.from('test tarball');
const artifact = {
  kind: 'npm', name, version, path: 'widget.tgz', bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64'),
};
const tarball = 'https://registry.npmjs.org/@example/widget/-/widget-1.2.3.tgz';
const metadata = { name, version, dist: { tarball, integrity: artifact.integrity } };
const manifest = { version, source: { commit: 'main', tree: 'tree' }, artifacts: [artifact] };

// Exercise the publisher, receipts and actual registry checks. Replace the
// candidate fixture, external commands, network and passage of time only.
function registry(t, { visibleAt = 1, present = false, reject, fault } = {}) {
  const scratch = mkdtempSync(join(tmpdir(), 'publisher-'));
  const candidate = join(scratch, 'candidate');
  mkdirSync(candidate);
  writeFileSync(join(candidate, artifact.path), bytes);
  const state = { uploads: 0, attempts: 0, elapsed: 0, pauses: [], log: [] };
  let accepted = present;
  let latest;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== './verify-candidate.mjs') return next(specifier, context);
      const source = 'export const verifyCandidate = () => (' + JSON.stringify({ manifest, manifestSha256: 'approved' }) + ')';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    },
  });
  const argv = process.argv;
  t.after(() => {
    process.argv = argv;
    hook.deregister();
    t.mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(scratch, { recursive: true, force: true });
  });
  t.mock.method(childProcess, 'execFileSync', (command, args) => {
    if (command === 'git') return args[0] === 'rev-parse' ? 'tree' : '';
    if (command === 'tar') return JSON.stringify({ name, version });
    assert.equal(command, process.execPath);
    if (args[1] === 'whoami') return;
    if (args[1] === 'dist-tag') {
      latest = version;
      return;
    }
    assert.equal(args[1], 'publish');
    state.uploads++;
    if (reject) throw new Error('npm publish failed: HTTP ' + reject);
    accepted = true; // npm CLI exited successfully after the PUT.
  });
  t.mock.method(timers, 'setTimeout', async ms => {
    state.pauses.push(ms);
    state.elapsed += ms;
  });
  syncBuiltinESMExports();
  t.mock.method(performance, 'now', () => state.elapsed);
  t.mock.method(console, 'error', line => state.log.push(line));
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'GET');
    const missing = () => new Response(null, { status: 404 });
    if (!accepted) return missing();
    const exact = url.endsWith('/' + version);
    if (exact) state.attempts++;
    if (typeof fault === 'number') return new Response(null, { status: fault });
    if (url === tarball) {
      if (state.attempts < visibleAt) return missing();
      return new Response(fault === 'bytes' ? Buffer.from('bad!tarball!') : bytes);
    }
    const row = structuredClone(metadata);
    if (fault === 'version') row.version = '1.2.4';
    if (fault === 'partial' && !exact) return missing();
    if (fault === 'integrity' || fault === 'partial') row.dist.integrity = 'sha512-wrong';
    if (state.attempts < visibleAt && fault !== 'integrity' && state.attempts !== 2) return missing();
    return Response.json(exact ? row : { name, versions: { [version]: row }, 'dist-tags': { latest } });
  });
  state.run = async operation => {
    const output = join(scratch, operation + '.json');
    process.argv = [process.execPath, 'publish-candidate.mjs', candidate, version, 'approved', output, operation];
    try {
      await import('../scripts/release/publish-candidate.mjs?run=' + encodeURIComponent(output));
    } finally {
      state.receipt = JSON.parse(readFileSync(output));
    }
  };
  return state;
}

test('accepted npm upload becomes readable on attempt 3 after absent metadata and a pending tarball', async t => {
  const r = registry(t, { visibleAt: 3 });
  await r.run('publish');
  assert.equal(r.uploads, 1);
  assert.deepEqual(r.pauses, [5000, 10000]);
  assert.match(r.log.join('\n'), /attempt 3.*15s/);
  assert.equal(r.receipt.status, 'published');
  assert.equal(r.receipt.registry[0].distTags.latest, version);
});

test('a scan longer than two minutes succeeds without another upload', async t => {
  const r = registry(t, { visibleAt: 9 });
  await r.run('publish');
  assert(r.elapsed > 120_000);
  assert.equal(r.uploads, 1);
  assert.equal(r.receipt.status, 'published');
});

test('scan timeout stops after 15 minutes with readback instructions and no second upload', async t => {
  const r = registry(t, { visibleAt: Infinity });
  await assert.rejects(r.run('publish'), /accepted.*not visible.*read.*registries.*resume/i);
  assert.equal(r.receipt.status, 'stopped');
  assert.equal(r.elapsed, 900_000);
  assert(Math.max(...r.pauses) <= 30_000);
  assert.equal(r.uploads, 1);
});

test('resume after interruption verifies an already visible version without republishing', async t => {
  const r = registry(t, { present: true });
  await r.run('resume');
  assert.equal(r.uploads, 0);
  assert.equal(r.receipt.registry[0].status, 'verified');
  assert.equal(r.receipt.status, 'published');
});

for (const reject of [400, 401, 403]) {
  test('npm publish HTTP ' + reject + ' never starts a scan wait', async t => {
    const r = registry(t, { reject });
    await assert.rejects(r.run('publish'), new RegExp('HTTP ' + reject));
    assert.equal(r.elapsed, 0);
    assert.equal(r.receipt.status, 'stopped');
  });
}
for (const [fault, reason] of [[401, /401/], [403, /403/], ['version', /version/],
  ['bytes', /differs/], ['integrity', /conflict|differs/i], ['partial', /conflict|differs/i]]) {
  test('readback stops immediately on ' + fault, async t => {
    const r = registry(t, { fault, visibleAt: fault === 'integrity' ? Infinity : 1 });
    await assert.rejects(r.run('publish'), reason);
    assert.equal(r.attempts, 1);
    assert.equal(r.elapsed, 0);
    assert.equal(r.receipt.status, 'stopped');
  });
}
