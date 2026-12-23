// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkRobotsSource, verifySiteContent } from './site-content.mjs';
import { readRegistryArtifact } from './registry-readback.mjs';

const [version, digest, mode, deployment] = process.argv.slice(2);
assert(process.argv.length === 4 || (process.argv.length === 6 && mode === '--live'),
  'Usage: node scripts/release/check-site.mjs VERSION MANIFEST_SHA256 [--live SITE_MERGE_SHA]');
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(digest, /^[0-9a-f]{64}$/);
assert.equal(JSON.parse(readFileSync('package-map.json')).versions.packageSemver, version, 'Workspace version');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const repo = 'https://github.com/artemklen/klenwriter-editor';
const site = 'https://wasm.aklen.me/';
const tag = 'v' + version;
const source = git('rev-parse', 'refs/tags/' + tag + '^{commit}');
const download = repo + '/releases/download/' + tag + '/';
const preview = 'preview.png?v=' + version;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function get(url) {
  const response = await fetch(url, {
    redirect: url.startsWith(download) ? 'follow' : 'error',
    headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, 200, url + ' returned HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}

const manifestBytes = await get(download + 'release-manifest.json');
assert.equal(sha256(manifestBytes), digest, 'GitHub manifest differs from the approved digest');
const manifest = JSON.parse(manifestBytes);
assert.equal(manifest.version, version);
assert.equal(manifest.source.commit, source);
const receipt = JSON.parse(await get(download + 'registry-readback.json'));
assert.equal(receipt.status, 'verified');
assert.equal(receipt.manifestSha256, digest);
assert.equal(receipt.version, version);
assert.deepEqual(receipt.source, manifest.source);

checkRobotsSource(readFileSync('site/robots.txt'));
const html = readFileSync('site/index.html', 'utf8');
const markdown = readFileSync('site/content.md', 'utf8');
const llms = readFileSync('site/llms.txt', 'utf8');
const metadata = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
assert(metadata, 'Missing JSON-LD');
assert.equal(JSON.parse(metadata[1]).version, version);
assert(html.includes('property="og:image" content="' + site + preview + '"'), 'Missing versioned preview');
const alt = html.match(/property="og:image:alt" content="([^"]+)"/)?.[1];
assert(alt?.includes(version + ' released.'), 'Stale preview description');
assert(html.includes('href="' + repo + '/releases/tag/' + tag + '">' + version + ' released</a>'), 'Stale badge');
assert(markdown.includes('[' + version + ' released](' + repo + '/releases/tag/' + tag + ')'), 'Stale Markdown badge');
assert(html.includes('Facts verified at <code>' + source + '</code>'), 'Stale HTML source commit');
assert(markdown.includes('Facts verified at `' + source + '`'), 'Stale Markdown source commit');
const install = 'npm install @klenwriter/editor@' + version + ' @klenwriter/editor-kwdj@' + version;
for (const [file, text] of Object.entries({ html, markdown, llms })) {
  assert(text.includes('Version ' + version + ' is published'), file + ': stale release announcement');
  assert(text.replaceAll(/<\/?span>/g, '').includes(install), file + ': stale install command');
  assert(text.includes(repo + '/releases/tag/' + tag), file + ': missing release link');
  assert(text.includes(repo + '/blob/' + source + '/docs/quickstart-vanilla.md'), file + ': stale quickstart');
  for (const [, pin] of text.matchAll(/\/blob\/([^/]+)\//g)) assert.equal(pin, source, file + ': source');
  for (const [, ref] of text.matchAll(/\/(?:releases\/(?:download|tag)|tree)\/(v[\w.-]+)/g)) {
    assert.equal(ref, tag, file + ': release');
  }
}

const packages = manifest.artifacts.filter(a => a.kind === 'crate' || a.kind === 'npm');
assert(packages.length > 0 && packages.length === receipt.registry.length);
for (const text of [html, markdown]) {
  assert(text.includes('@' + source.slice(0, 8)), 'Missing source references');
  for (const [, pin] of text.matchAll(/:\d+(?:-\d+)?@([0-9a-f]+)\b/g)) assert.equal(pin, source.slice(0, 8));
  assert(text.includes(download + 'registry-readback.json'), 'Missing registry checksums');
  assert.equal(text.match(/\.(?:tgz|crate)\b/g)?.length, packages.length, 'Archive count');
}
for (const artifact of packages) {
  const { name, kind } = artifact;
  assert.equal(artifact.version, version);
  const record = receipt.registry.find(row => row.kind === kind && row.name === name);
  assert.equal(record?.status, 'verified', name);
  assert.equal(record.version, version);
  assert.equal(record.sha256, artifact.sha256);
  const url = record.links.archive;
  assert(html.includes('<a href="' + url + '"><code>' + name + '</code></a></td><td>' + version + '</td>'), name);
  assert(markdown.includes('[`' + name + '`](' + url + ') | ' + version + ' |'), name);
}
console.log(tag, source, packages.length, 'archives match the public release');

if (mode === '--live') {
  assert.match(deployment, /^[a-f0-9]{40}$/);
  assert.equal(git('rev-parse', 'HEAD'), deployment, 'Check out the site merge commit first');
  assert.equal(git('status', '--porcelain', '--', 'site'), '', 'Dirty site directory');
  assert.equal((await get(site + 'version.txt')).toString().trim(), deployment, 'Deployment SHA');
  const paths = git('ls-files', '--', 'site').split('\n');
  for (const path of [...paths, 'site/', 'site/' + preview]) {
    const file = path === 'site/' ? 'site/index.html' : path.split('?')[0];
    const expected = execFileSync('git', ['show', deployment + ':' + file], { maxBuffer: 16 * 1024 * 1024 });
    const actual = await get(site + path.slice('site/'.length));
    verifySiteContent(path, expected, actual);
    console.log('HTTP 200', path, sha256(actual));
  }
  for (const artifact of packages) {
    const result = await readRegistryArtifact(artifact);
    assert.equal(result.status, 'verified', artifact.name);
    const record = receipt.registry.find(row => row.name === artifact.name && row.kind === artifact.kind);
    assert.equal(result.links.archive, record.links.archive);
    console.log('Verified', result.links.archive, result.sha256);
  }
  console.log(deployment, paths.length, 'files match', site, 'and', packages.length, 'archives verified');
}
