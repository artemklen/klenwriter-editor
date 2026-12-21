// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pinnedNpmCli } from '../vanilla-alpha/pack.mjs';
import { prepareCrateUpload, publishCrate } from './crates-publish.mjs';
import { readRegistryArtifact } from './registry-readback.mjs';
import { verifyCandidate } from './verify-candidate.mjs';

const npmRegistry = 'https://registry.npmjs.org';
const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const packageMap = JSON.parse(readFileSync(join(root, 'package-map.json'), 'utf8'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

function mergedSource(source) {
  assert.equal(git('status', '--porcelain'), '', 'Run publication from a clean checkout');
  assert.equal(git('rev-parse', source.commit + '^{tree}'), source.tree);
  git('fetch', '--no-tags', packageMap.repository + '.git', 'refs/heads/main');
  const canonical = git('rev-parse', 'FETCH_HEAD');
  git('merge-base', '--is-ancestor', source.commit, canonical);
  return canonical;
}

const scanLimitMs = 15 * 60_000;
const initialPauseMs = 5_000;
const maxPauseMs = 30_000;

// The pinned CLI reports a successful PUT (including HTTP 202) by exit
// status. Only poll public reads after it returns, never retry the upload.
async function awaitNpmScan(artifact) {
  const started = performance.now();
  const id = artifact.name + '@' + artifact.version;
  let pause = initialPauseMs;
  for (let attempt = 1; ; attempt++) {
    const elapsed = performance.now() - started;
    console.error(`npm accepted ${id}, checking visibility: attempt ${attempt}, ${Math.floor(elapsed / 1000)}s elapsed`);
    try {
      const result = await readRegistryArtifact(artifact);
      if (result.status === 'verified') return result;
    } catch (error) {
      if (error.code !== 'REGISTRY_PROPAGATION') throw error;
      // A missing peer or tarball can coexist with a known bad digest.
      const metadata = error.observation?.observed?.metadata;
      if (Object.values(metadata ?? {}).some(row => row && row.digest !== artifact.integrity)) {
        throw Object.assign(new Error('Registry metadata differs for ' + id, { cause: error }), {
          code: 'REGISTRY_CONFLICT', observation: { ...error.observation, status: 'conflict' },
        });
      }
    }
    const remaining = scanLimitMs - (performance.now() - started);
    if (remaining <= 0) break;
    await delay(Math.min(pause, Math.ceil(remaining)));
    pause = Math.min(pause * 2, maxPauseMs);
  }
  throw new Error(`npm accepted ${id} but the verified version is not visible after ${scanLimitMs / 60_000} minutes. ` +
    'Read both registries before an owner-approved resume with the same manifest and a new receipt. Do not republish.');
}

async function awaitRegistry(artifact, tag) {
  if (artifact.kind === 'npm' && !tag) return awaitNpmScan(artifact);
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      const result = await readRegistryArtifact(artifact);
      if (result.status === 'verified' && (!tag || result.distTags?.[tag] === artifact.version)) return result;
    } catch (error) {
      if (error.code !== 'REGISTRY_PROPAGATION') throw error;
    }
    await delay(5_000);
  }
  throw new Error('Timed out waiting for public registry readback for ' + artifact.name);
}

function npmEnvironment() {
  const env = { ...process.env };
  delete env.CARGO_REGISTRY_TOKEN;
  return env;
}

// npm publish can exit successfully without sending a PUT under dry-run,
// whereas dist-tag add can still write. Resolve npm's actual configuration
// in the caller's project and in the isolated publication directory.
function requireNpmWrites(cli, scratch) {
  const probe = fileURLToPath(new URL('./npm-dry-run.mjs', import.meta.url));
  for (const cwd of new Set([process.cwd(), root, scratch])) {
    let setting;
    try {
      setting = execFileSync(process.execPath, [probe, cli], {
        cwd, env: npmEnvironment(), encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      throw new Error('Cannot determine npm dry-run configuration. No npm write attempted.');
    }
    assert(setting === 'off',
      'npm dry-run is enabled or ambiguous. Use check for a read-only registry inspection.');
  }
}

const interactive = !!(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
const confirmationObserver = new URL('./npm-confirmation.mjs', import.meta.url).href;
const npmTimeout = 180_000;

function npmCommand(cli, args, cwd, id) {
  const phase = args[0];
  const terminal = id && interactive ? 'inherit' : 'ignore';
  if (id) console.error(`npm ${phase} ${id}: watch for confirmation now (${npmTimeout / 1000}s command limit).`);
  const started = performance.now();
  try {
    execFileSync(process.execPath, ['--import=' + confirmationObserver, cli, ...args, '--registry', npmRegistry,
      '--@klenwriter:registry=' + npmRegistry, '--fetch-retries=0', '--ignore-scripts', '--no-update-notifier',
      '--no-json', '--no-color', '--no-timing', '--logs-max=0', '--logs-dir=' + join(cwd, 'logs')], {
      cwd, env: npmEnvironment(), stdio: [terminal, terminal, 'ignore', 'pipe'], timeout: npmTimeout,
    });
  } catch (error) {
    // Discard npm output (including private URLs), even from the error object.
    const events = error.output?.[3]?.toString().split('\n') ?? [];
    const timeout = error.code === 'ETIMEDOUT';
    const web = events.includes('web-start');
    const http = events.find(code => ['E400', 'E401', 'E403'].includes(code));
    const result = timeout ? 'timed out' : http ? 'failed with HTTP ' + http.slice(1) : 'failed';
    let reason = 'command ' + result;
    if (events.includes('EOTP')) reason = 'confirmation required (OTP). Use a private interactive terminal';
    else if (events.includes('web-done')) reason = 'browser confirmation completed, command ' + result;
    else if (web) reason = 'browser confirmation incomplete, command ' + result;
    else if (events.lastIndexOf('otp-start') > events.lastIndexOf('otp-end')) reason = 'OTP confirmation incomplete, command ' + result;
    throw Object.assign(new Error(`npm ${phase} ${id ?? 'preflight'}: ${reason}.`), {
      npmFailure: { phase, timeout, elapsedMs: Math.round(performance.now() - started),
        exitCode: error.status ?? null, signal: error.signal ?? null },
    });
  }
}

async function writeNpm(cli, args, artifact, index) {
  try {
    npmCommand(cli, args, receiptScratch, artifact.name + '@' + artifact.version);
  } catch (error) {
    receipt.npmFailure = error.npmFailure;
    // The request may have reached npm. The pre-write observation is stale.
    try { receipt.registry[index] = await readRegistryArtifact(artifact); }
    catch (readError) { receipt.registry[index] = failedObservation(artifact, readError); }
    throw new Error(error.message + ' Public readback: ' + receipt.registry[index].status +
      '. Run check before an owner-approved resume with the same manifest and a new receipt.');
  }
}

function npmArchive(candidateRoot, artifact, scratch) {
  const bytes = readFileSync(join(candidateRoot, artifact.path));
  assert.equal(bytes.length, artifact.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.sha256);
  const archive = join(scratch, basename(artifact.path));
  writeFileSync(archive, bytes, { flag: 'wx', mode: 0o400 });
  const pkg = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { encoding: 'utf8' }));
  assert.equal(pkg.name, artifact.name);
  assert.equal(pkg.version, artifact.version);
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.publishConfig, undefined, 'Expected an archive with default publish configuration');
  return archive;
}

function assertUsable(row) {
  assert(!row.yanked && !row.deprecated, 'The registry marks the accepted version as withdrawn: ' + row.name);
}

function failedObservation(artifact, error) {
  return {
    name: artifact.name, kind: artifact.kind, version: artifact.version, status: 'unavailable',
    ...error.observation, diagnostic: { code: error.code ?? null, message: error.message,
      ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}) },
  };
}

const [input, version, approvedHash, output, operation = 'check', ...extra] = process.argv.slice(2);
assert(input && version && approvedHash && output && !extra.length && ['check', 'publish', 'resume'].includes(operation),
  'Usage: node scripts/release/publish-candidate.mjs <candidate> <version> <manifest-sha256> <new-receipt> [check|publish|resume]');
const candidate = realpathSync(input);
const { manifest, manifestSha256 } = verifyCandidate(candidate, packageMap);
assert.equal(manifest.version, version);
assert.equal(manifestSha256, approvedHash);
const registryArtifacts = manifest.artifacts.filter(row => ['crate', 'npm'].includes(row.kind));
const receiptPath = join(realpathSync(dirname(resolve(output))), basename(output));
assert(relative(candidate, receiptPath).startsWith('..' + sep), 'Write the receipt outside the candidate bundle');
const receiptScratch = mkdtempSync(join(dirname(receiptPath), '.kwe-registry-receipt-'));
const receipt = { version, source: manifest.source, manifestSha256, operation, status: 'checking', registry: [] };
const temporaryReceipt = join(receiptScratch, 'receipt.json');
function saveReceipt() {
  writeFileSync(temporaryReceipt, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  renameSync(temporaryReceipt, receiptPath);
}

try {
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    if (operation !== 'check') receipt.canonical = mergedSource(manifest.source);
    for (const artifact of registryArtifacts) {
      receipt.current = artifact.name;
      try { receipt.registry.push(await readRegistryArtifact(artifact)); }
      catch (error) { receipt.registry.push(failedObservation(artifact, error)); }
      saveReceipt();
    }
    delete receipt.current;
    assert(receipt.registry.every(row => ['absent', 'verified'].includes(row.status)),
      'Resolve public registry conflicts or unavailable observations before publication');
    if (operation === 'check') {
      receipt.status = receipt.registry.every(row => row.status === 'verified') ? 'verified' : 'incomplete';
    } else {
      assert(operation === 'resume' || receipt.registry.every(row => row.status === 'absent'),
        'Registry already contains part or all of this version. Review the receipt before an authorized resume.');
      receipt.registry.forEach(assertUsable);
      const { cli } = pinnedNpmCli(root);
      if (registryArtifacts.some(row => row.kind === 'npm')) {
        requireNpmWrites(cli, receiptScratch);
      }
      const pending = registryArtifacts.filter((_, index) => receipt.registry[index].status === 'absent');
      const crateArchives = new Map(pending.filter(row => row.kind === 'crate').map(row =>
        [row.name, prepareCrateUpload(candidate, row, manifest.tools.rust)]));
      const npmArchives = new Map(pending.filter(row => row.kind === 'npm').map(row =>
        [row.name, npmArchive(candidate, row, receiptScratch)]));
      const token = process.env.CARGO_REGISTRY_TOKEN;
      assert(!crateArchives.size || token, 'Configure the authorized crates.io token in the publisher environment');
      const npmNeeded = receipt.registry.some(row => row.kind === 'npm' && row.distTags?.latest !== version);
      if (npmNeeded) {
        console.error('npm may require confirmation in a private terminal or browser for each write ' +
          `(${npmTimeout / 1000}s per command). ` + (interactive
            ? 'Watch this terminal. Enter opens your configured browser. Keep the challenge link private.'
            : 'No interactive terminal. Use credentials authorized for unattended writes for this run.'));
        npmCommand(cli, ['whoami'], receiptScratch);
      }
      receipt.status = 'publishing';
      for (const [index, artifact] of registryArtifacts.entries()) {
        if (receipt.registry[index].status === 'verified') continue;
        receipt.current = artifact.name;
        receipt.registry[index] = await readRegistryArtifact(artifact);
        assertUsable(receipt.registry[index]);
        saveReceipt();
        if (receipt.registry[index].status === 'verified') continue;
        if (artifact.kind === 'crate') {
          await publishCrate(crateArchives.get(artifact.name), token);
        } else {
          await writeNpm(cli, ['publish', npmArchives.get(artifact.name), '--access', 'public', '--tag', 'candidate'],
            artifact, index);
        }
        receipt.registry[index] = await awaitRegistry(artifact);
        assertUsable(receipt.registry[index]);
        saveReceipt();
      }

      receipt.status = 'promoting';
      for (const [index, artifact] of registryArtifacts.entries()) {
        if (artifact.kind !== 'npm' || receipt.registry[index].distTags?.latest === version) continue;
        receipt.current = artifact.name;
        saveReceipt();
        await writeNpm(cli, ['dist-tag', 'add', `${artifact.name}@${version}`, 'latest'], artifact, index);
        receipt.registry[index] = await awaitRegistry(artifact, 'latest');
        assertUsable(receipt.registry[index]);
        saveReceipt();
      }
      receipt.status = 'published';
    }
    delete receipt.current;
    saveReceipt();
  } catch (error) {
    const index = registryArtifacts.findIndex(row => row.name === receipt.current);
    if (index !== -1 && error.observation) receipt.registry[index] = failedObservation(registryArtifacts[index], error);
    receipt.status = 'stopped';
    receipt.failure = error.message;
    saveReceipt();
    throw error;
  }
} finally {
  rmSync(receiptScratch, { recursive: true, force: true });
}
console.log(receiptPath);
