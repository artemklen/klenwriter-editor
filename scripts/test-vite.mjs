// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { verifyCandidate } from './release/verify-candidate.mjs';
import { pinnedNpmCli } from './vanilla-alpha/pack.mjs';

const root = resolve(import.meta.dirname, '..');
const readJson = path => JSON.parse(readFileSync(path));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const map = readJson(join(root, 'package-map.json'));
const [flag, directory, ...rest] = process.argv.slice(2);
assert(!flag || (flag === '--candidate' && directory && !rest.length),
  'Usage: node scripts/test-vite.mjs [--candidate <directory>]');
const candidate = directory && verifyCandidate(directory, map);
const packs = new Map(candidate?.manifest.artifacts.filter(item => item.kind === 'npm')
  .map(pack => [pack.name, pack]));
const { cli, version } = pinnedNpmCli(root);
const project = mkdtempSync(join(realpathSync(tmpdir()), 'klenwriter-vite-'));
const file = path => join(project, path);
const npm = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd: project, timeout: 180_000 });

function install() {
  const example = join(root, 'examples/vite-quickstart');
  for (const name of ['package.json', 'index.html', 'app.mjs', 'vite.config.mjs']) {
    copyFileSync(join(example, name), file(name));
  }
  const manifest = readJson(file('package.json'));
  const names = Object.keys(manifest.dependencies);
  for (const name of names) {
    assert.equal(manifest.dependencies[name], map.versions.packageSemver, name);
    if (candidate) manifest.dependencies[name] = 'file:' + resolve(directory, packs.get(name).path);
  }
  if (candidate) writeFileSync(file('package.json'), JSON.stringify(manifest));
  npm('install', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org');
  const { packages } = readJson(file('package-lock.json'));
  const installed = Object.keys(packages).filter(path => path.includes('node_modules/@klenwriter/'));
  assert.deepEqual(installed.sort(), names.map(name => 'node_modules/' + name).sort());
  for (const path of installed) {
    const { name, version } = readJson(file(path + '/package.json'));
    assert.equal(path, 'node_modules/' + name);
    assert.equal(realpathSync(file(path)), file(path));
    assert.equal(version, map.versions.packageSemver);
    if (candidate) {
      assert.match(packages[path].resolved, /^file:/);
      assert.equal(packages[path].integrity, packs.get(name).integrity);
    } else {
      assert.equal(new URL(packages[path].resolved).origin, 'https://registry.npmjs.org');
    }
  }
  return import(pathToFileURL(createRequire(file('package.json')).resolve('vite')));
}

async function check(browser, vite, base, mode) {
  const listen = { host: '127.0.0.1', port: 0, open: false };
  const config = { root: project, base, logLevel: 'error', server: listen, preview: listen };
  const server = mode === 'dev' ? await vite.createServer(config) : await vite.preview(config);
  let page;
  try {
    if (mode === 'dev') await server.listen();
    const address = server.resolvedUrls.local[0];
    assert.equal(new URL(address).pathname, base);
    page = await browser.newPage();
    const errors = [];
    await page.route('**/*', route => route.request().url().startsWith(address) ? route.continue() : route.abort());
    const responses = new Map();
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => errors.push(request.url()));
    page.on('response', response => {
      const { pathname } = new URL(response.url());
      if (!response.ok()) errors.push(response.status() + ' ' + pathname);
      responses.set(pathname, response);
    });
    await page.goto(address);
    const status = page.getByRole('status');
    await expect(status).not.toHaveText('Opening editor');
    if (mode === 'missing-snippets') {
      await expect(status).toHaveText('Editor error (sdk.load_failed)');
      const failed = [...responses].filter(([, response]) => !response.ok());
      assert(failed.length > 0);
      for (const [path, response] of failed) {
        assert(path.startsWith(base + 'assets/snippets/'), path);
        assert.equal(response.status(), 404);
      }
      console.log(base, mode, 'detected 404 and sdk.load_failed');
      return;
    }
    assert.deepEqual(errors, []);
    await expect(status).toHaveText('Editor ready');

    const runtime = file('node_modules/@klenwriter/editor-wasm/dist');
    const assets = [
      [/\/editor_wasm_bg[-\w]*\.wasm$/, 'editor_wasm_bg.wasm'],
      [/\/editor_wasm[-\w]*\.js$/, 'editor_wasm.js'],
      [/\/(snippets\/.+\/inline0\.js)$/],
    ];
    for (const [pattern, name] of assets) {
      const path = [...responses.keys()].find(path => pattern.test(path));
      assert(path?.startsWith(base), 'Missing runtime response for ' + pattern);
      // Vite transforms JavaScript in development. Preview must serve the installed bytes unchanged.
      if (mode === 'dev' && path.endsWith('.js')) continue;
      const source = join(runtime, name ?? path.match(pattern)[1]);
      assert.equal(sha256(await responses.get(path).body()), sha256(readFileSync(source)), path);
    }

    const editor = page.getByRole('textbox', { name: 'Document' });
    const canonical = page.locator('#canonical');
    const text = ' Привет, мир!';
    await editor.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(text);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(status).toHaveText('Saved in this browser');
    const saved = await canonical.textContent();
    assert.equal(JSON.parse(saved).content[0].content[0].text, 'Hello, editor.' + text);
    await page.reload();
    await expect(status).toHaveText('Editor ready');
    await expect(editor).toHaveText('Hello, editor.');
    await page.getByRole('button', { name: 'Reopen saved' }).click();
    await expect(status).toHaveText('Reopened saved document');
    await expect(editor).toHaveText('Hello, editor.' + text);
    assert.equal(await canonical.textContent(), saved);
    assert.deepEqual(errors, []);
    console.log(base, mode, 'saved and reopened without network errors, SHA-256', sha256(saved));
  } finally {
    try { await page?.close(); }
    finally { await server.close(); }
  }
}

let browser;
try {
  const vite = await install();
  browser = await chromium.launch();
  console.log('Editor', map.versions.packageSemver, candidate?.manifestSha256 ?? 'npm registry',
    'npm', version, 'Vite', vite.version, 'Chromium', browser.version());
  for (const base of ['/', '/cms/']) {
    await check(browser, vite, base, 'dev');
    npm('run', 'build', '--', '--base', base);
    await check(browser, vite, base, 'preview');
    rmSync(file('dist/assets/snippets'), { recursive: true });
    await check(browser, vite, base, 'missing-snippets');
  }
} finally {
  try { await browser?.close(); }
  finally { rmSync(project, { recursive: true, force: true }); }
}
