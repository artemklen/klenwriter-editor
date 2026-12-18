// SPDX-License-Identifier: MIT OR Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { pinnedNpmCli } from '../scripts/vanilla-alpha/pack.mjs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import timers from 'node:timers/promises';

const execFileSync = childProcess.execFileSync;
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
function registry(t, { visibleAt = 1, present = false, reject, fault, dryRun } = {}) {
  const scratch = mkdtempSync(join(tmpdir(), 'publisher-'));
  const candidate = join(scratch, 'candidate');
  mkdirSync(candidate);
  writeFileSync(join(candidate, artifact.path), bytes);
  const state = { promotions: 0, uploads: 0, attempts: 0, elapsed: 0, pauses: [], log: [] };
  const project = join(scratch, 'project');
  mkdirSync(project);
  writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
  const workspace = join(project, 'packages', 'widget');
  mkdirSync(workspace, { recursive: true });
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'widget' }));
  const config = join(scratch, 'user.npmrc');
  writeFileSync(config, dryRun === 'user' ? 'dry-run=true\n' : '');
  if (['project', 'workspace', 'receipt'].includes(dryRun)) writeFileSync(join(project, '.npmrc'), 'dry-run=true\n');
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
  const originalCwd = process.cwd();
  const prefix = join(scratch, 'prefix');
  mkdirSync(join(prefix, 'etc'), { recursive: true });
  if (dryRun === 'global') writeFileSync(join(prefix, 'etc', 'npmrc'), 'dry-run=true\n');
  if (dryRun === 'project') process.chdir(project);
  if (dryRun === 'workspace') process.chdir(workspace);
  t.after(() => {
    process.argv = argv;
    process.chdir(originalCwd);
    hook.deregister();
    t.mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(scratch, { recursive: true, force: true });
  });
  t.mock.method(childProcess, 'execFileSync', (command, args, options) => {
    if (command === 'git') return args[0] === 'rev-parse' ? 'tree' : '';
    if (command === 'tar') return JSON.stringify({ name, version });
    assert.equal(command, process.execPath);
    if (args[0].endsWith('npm-dry-run.mjs')) {
      // Use the pinned npm configuration loader with isolated fixture files.
      assert.equal(args[1], pinnedNpmCli(originalCwd).cli);
      assert(!Object.hasOwn(options.env, 'CARGO_REGISTRY_TOKEN'));
      const env = { HOME: scratch, PATH: process.env.PATH, npm_config_userconfig: config, npm_config_prefix: prefix,
        npm_config_offline: 'true', npm_config_update_notifier: 'false' };
      if (dryRun === 'env') env.npm_config_dry_run = 'true';
      return execFileSync(command, args, { ...options, env });
    }
    if (args[1] === 'whoami') return;
    if (args[1] === 'dist-tag') {
      state.promotions++;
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
    const output = join(dryRun === 'receipt' ? workspace : scratch, operation + '.json');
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

for (const dryRun of ['env', 'user', 'project', 'workspace', 'receipt', 'global']) {
  for (const operation of ['publish', 'resume']) {
    test(`OSR-325 ${operation} stops before any write with dry-run from ${dryRun}`, async t => {
      const r = registry(t, { dryRun });
      await assert.rejects(r.run(operation), /dry-run/);
      assert.equal(r.receipt.status, 'stopped');
      assert.match(r.receipt.failure, /dry-run/);
      assert.equal(r.uploads, 0);
      assert.equal(r.promotions, 0);
      assert.doesNotMatch(r.log.join('\n'), /npm accepted/);
      assert.deepEqual(r.pauses, []);
    });
  }
}

test('OSR-325 workspace subdirectory permits a normal publish with dry-run off', async t => {
  const r = registry(t);
  process.chdir(join(process.cwd(), 'packages', 'ui'));
  await r.run('publish');
  assert.equal(r.receipt.status, 'published');
  assert.equal(r.uploads, 1);
  assert.equal(r.promotions, 1);
});

test('OSR-325 dry-run blocks promotion-only resume', async t => {
  const r = registry(t, { dryRun: 'user', present: true });
  await assert.rejects(r.run('resume'), /dry-run/);
  assert.equal(r.receipt.registry[0].status, 'verified');
  assert.equal(r.receipt.status, 'stopped');
  assert.equal(r.uploads, 0);
  assert.equal(r.promotions, 0);
});

test('OSR-325 check can still read registry states under dry-run', async t => {
  const r = registry(t, { dryRun: 'env' });
  await r.run('check');
  assert.equal(r.receipt.status, 'incomplete');
  assert.equal(r.receipt.registry[0].status, 'absent');
  assert.equal(r.uploads + r.promotions, 0);
});

test('OSR-325 pinned npm dist-tag add can write under dry-run on loopback', async t => {
  const writes = [];
  const server = createServer((req, res) => {
    if (req.method === 'PUT') writes.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ latest: '1.2.2' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const cwd = mkdtempSync(join(tmpdir(), 'npm-tag-'));
  t.after(() => { server.close(); rmSync(cwd, { recursive: true, force: true }); });
  const host = '127.0.0.1:' + server.address().port;
  writeFileSync(join(cwd, '.npmrc'), '//' + host + '/:_authToken=fixture-only\n');
  const { cli } = pinnedNpmCli(process.cwd());
  await promisify(childProcess.execFile)(process.execPath, [cli, 'dist-tag', 'add', 'widget@1.2.3', 'latest',
    '--registry=http://' + host, '--fetch-retries=0', '--ignore-scripts'], {
    cwd, timeout: 15_000, env: { HOME: cwd, PATH: process.env.PATH, npm_config_dry_run: 'true',
      npm_config_update_notifier: 'false' },
  });
  assert.deepEqual(writes, ['/-/package/widget/dist-tags/latest']);
});
