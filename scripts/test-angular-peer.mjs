// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Run after npm run check. Optionally pass an extracted candidate's npm/ directory.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { identity } from './package-identity.mjs';

const archives = resolve(process.argv[2] ?? 'artifacts/packages');
const work = mkdtempSync(join(tmpdir(), 'editor-angular-peer-'));
const peer = identity.versions.angularPeer;
const app = join(work, 'quickstart');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const editorDeps = {};
const install = ['install', '--ignore-scripts', '--no-audit', '--no-fund'];
function npm(cwd, args) {
  const result = spawnSync('npm', args, {
    cwd, encoding: 'utf8',
    env: { ...process.env, npm_config_force: 'false', npm_config_legacy_peer_deps: 'false' },
  });
  if (result.error) throw result.error;
  return result;
}

async function checkApp() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', event => { if (event.type() === 'error') errors.push(event.text()); });
    const dist = join(app, 'dist/quickstart/browser');
    const files = new Set(readdirSync(dist, { recursive: true }));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) || 'index.html';
      return url.origin === 'http://localhost' && files.has(file)
        ? route.fulfill({ path: join(dist, file) }) : route.abort();
    });
    await page.goto('http://localhost/');
    const status = page.locator('p[role=status]');
    const editor = page.locator('#editor');
    await expect(status).toHaveText('Editor ready');
    await editor.click();
    await page.keyboard.press('End');
    await editor.evaluate(element => {
      window.composition = [];
      // Chromium may deliver an untrusted compositionend after a CDP commit.
      element.addEventListener('compositionstart', event => {
        if (event.isTrusted) window.composition.push(event.type);
      });
      element.addEventListener('input', event => {
        if (event.isTrusted && event.isComposing) window.composition.push(event.data);
      });
      element.addEventListener('compositionend', event => window.composition.push(event.type));
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'ж', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: 'Ж' });
    await expect(editor).toHaveText('Hello, editor.Ж');
    assert.deepEqual(await page.evaluate(() => window.composition), ['compositionstart', 'ж', 'Ж', 'compositionend']);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(status).toHaveText('Saved in this browser');
    const saved = await page.locator('#canonical').textContent();
    assert.equal(JSON.parse(saved).content[0].content[0].text, 'Hello, editor.Ж');
    // Use the public Reopen button to load another chapter, then switch back.
    const other = JSON.parse(saved);
    other.content[0].content[0].text = 'Другая глава';
    const reopen = async (bytes, text) => {
      await page.evaluate(value => localStorage.setItem('klenwriter-angular-quickstart', value), bytes);
      await page.getByRole('button', { name: 'Reopen saved' }).click();
      await expect(editor).toHaveText(text);
      await expect(status).toHaveText('Reopened saved document');
    };
    await reopen(JSON.stringify(other), 'Другая глава');
    await reopen(saved, 'Hello, editor.Ж');
    await expect.poll(() => page.locator('#canonical').textContent()).toBe(saved);
    const toolbar = page.getByRole('toolbar');
    await expect(toolbar).toHaveCount(1);
    await editor.locator('p').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(editor.locator('strong')).toHaveText('Hello, editor.Ж');
    await page.reload();
    await expect(status).toHaveText('Editor ready');
    await expect(toolbar).toHaveCount(1);
    await page.getByRole('button', { name: 'Reopen saved' }).click();
    await expect(status).toHaveText('Reopened saved document');
    await expect.poll(() => page.locator('#canonical').textContent()).toBe(saved);
    assert.deepEqual(errors, []);
    console.log(`Angular ${peer}, Chromium ${browser.version()}: AOT, IME, switch, toolbar after replace, reload and reopen passed`);
  } finally {
    await browser.close();
  }
}

try {
  mkdirSync(app);
  for (const file of ['package.json', 'angular.json', 'tsconfig.json', 'index.html', 'main.ts']) {
    copyFileSync(join('examples/angular-quickstart', file), join(app, file));
  }
  mkdirSync(join(app, 'vendor'));
  const manifest = json(join(app, 'package.json'));
  assert.equal(manifest.dependencies['@angular/core'], peer);
  for (const [name, spec] of Object.entries(manifest.dependencies)) {
    if (!name.startsWith('@klenwriter/')) continue;
    const file = name.slice(1).replace('/', '-') + '-' + identity.versions.packageSemver + '.tgz';
    assert.equal(spec, 'file:./vendor/' + file);
    copyFileSync(join(archives, file), join(app, 'vendor', file));
    editorDeps[name] = 'file:../quickstart/vendor/' + file;
  }
  for (const version of ['22.0.8', '22.1.8', '22.2.3', '22.3.4']) {
    const dir = join(work, version);
    mkdirSync(dir);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      private: true, name: 'angular-probe', version: '1.0.0', dependencies: { ...editorDeps, '@angular/core': version },
    }));
    const result = npm(dir, install);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /ERESOLVE/);
    assert(result.stderr.includes(`peer @angular/core@"${peer}" from @klenwriter/editor-angular@`), result.stderr);
    console.log(`Angular ${version}: peer rejected before compilation`);
  }
  const installed = npm(app, install);
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(json(join(app, 'node_modules/@angular/core/package.json')).version, peer);
  for (const name of Object.keys(editorDeps)) {
    assert.equal(json(join(app, 'node_modules', name, 'package.json')).version, identity.versions.packageSemver);
  }
  // A generic directive can infer a wider configuration from DI and view queries
  // even if reading an explicitly annotated directive looks compatible.
  writeFileSync(join(app, 'legacy.ts'), `
import { inject, viewChild } from '@angular/core';
import { KlenwriterEditorDirective, type KlenwriterEditorOptions } from '@klenwriter/editor-angular';
declare function save(binding: KlenwriterEditorDirective): void;
declare const instance: InstanceType<typeof KlenwriterEditorDirective>;
const injected = inject(KlenwriterEditorDirective);
const queried = viewChild.required(KlenwriterEditorDirective)();
save(injected);
save(queried);
save(instance);
const options: KlenwriterEditorOptions = injected.kwEditor();
options.editor.options.profile.extensions.push({ id: 'example', version: '1.0.0' });
`);
  writeFileSync(join(app, 'tsconfig.legacy.json'), JSON.stringify({
    extends: './tsconfig.json', compilerOptions: { noEmit: true, exactOptionalPropertyTypes: true }, files: ['legacy.ts'],
  }));
  const legacy = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.legacy.json'],
    { cwd: app, encoding: 'utf8' });
  assert.equal(legacy.status, 0, legacy.stdout + legacy.stderr);
  const built = npm(app, ['run', 'build', '--', '--aot']);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  await checkApp();
} finally {
  rmSync(work, { recursive: true, force: true });
}
