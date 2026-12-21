// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { expect } from '@playwright/test';
import { observeFocusedVisibility } from '../../scripts/accessibility/supplement-measure.mjs';

export const frames = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));

export async function openPanels(page, { width, theme, empty = false, compact = false, expanded = true }) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/ui');
  await page.waitForFunction(() => !!window.ui42);
  const id = await page.evaluate(async ({ theme, empty, compact, expanded }) => {
    const dark = theme === 'dark';
    const paper = dark ? '#28272a' : '#fff9ec';
    const ink = dark ? '#f7f1e8' : '#342c23';
    const nav = document.createElement('nav');
    nav.textContent = 'Главы';
    Object.assign(nav.style, { position: 'fixed', inset: '0 auto 0 0', width: '264px',
      zIndex: '10', textAlign: 'center', paddingTop: '32px', background: dark ? '#141417' : '#e8dcc4' });
    Object.assign(document.body.style, { margin: '0', background: paper, color: ink });
    const mobile = innerWidth < 400;
    if (!expanded) nav.style.width = '64px';
    if (!mobile) document.body.prepend(nav);
    // Establish the host geometry before mount, including the editor's first geometry read.
    const sheet = document.querySelector('link[href="/ui-fixture.css"]').sheet;
    const left = mobile ? 34.59375 : !expanded ? 114.59375 : innerWidth <= 1280 ? 306.5 : 314.59375;
    const column = mobile ? innerWidth - 2 * left : 672;
    sheet.insertRule(`#ui-mounts .ui-fixture { width:${column}px; margin:80px 0 0 ${left}px; padding:0; border:0; background:${paper} }`);
    sheet.insertRule('#ui-mounts .ui-fixture-editor { padding-inline:0 }');
    if (compact) {
      sheet.insertRule('#ui-mounts .ui-fixture-editor { padding-block:0 }');
      sheet.insertRule('#ui-mounts .ui-fixture-editor p { margin-block:0 }');
      sheet.insertRule('#ui-mounts [id$="-toolbar"] { width:160px }');
    }
    const point = empty ? { kind: 'child', parent: 'A', index: 0, affinity: 'after' }
      : { kind: 'text', node: 'BT', offset: 6, affinity: 'after' };
    const content = (empty ? [''] : ['Первый', 'Второй']).map(text => ({
      content: text ? [{ text, type: 'text' }] : [], type: 'paragraph',
    }));
    const { id } = await window.ui42.mount({
      locale: 'ru', drag: true, source: { content, profile: 'prose', schema: 'klenwriter.document', schema_version: 1 },
      sourceRoles: empty ? { A: [0] } : { A: [0], B: [1], BT: [1, 0] },
      selection: { anchor: point, focus: point },
    });
    const root = document.getElementById(id);
    if (compact) document.getElementById(id + '-editor').before(document.getElementById(id + '-gutter'));
    for (const node of root.querySelectorAll('.kw-ui-gutter, .kw-ui-toolbar, .kw-ui-entry, .kw-ui-button')) {
      Object.assign(node.style, { backgroundColor: paper, color: ink });
    }
    await window.ui42.editorFocus(id);
    window.ui42.refresh(id);
    return id;
  }, { theme, empty, compact, expanded });
  await frames(page);
  const root = page.locator('#' + id);
  const editor = root.locator('.ui-fixture-editor');
  await expect(editor).toBeFocused();
  return { id, editor, toolbar: root.getByRole('toolbar'), strong: root.locator('[data-editor-ui-action=strong]'),
    gutter: root.locator('.kw-ui-gutter'), move: root.locator('[data-editor-ui-control=move]'),
    drag: root.locator('[data-editor-ui-control=drag]'), up: root.locator('[data-editor-ui-action=up]') };
}

export async function refocus(page, { id, editor }) {
  const outside = page.locator('#ui-after');
  await outside.focus();
  await expect(outside).toBeFocused();
  await page.evaluate(id => window.ui42.editorFocus(id), id);
  await expect(editor).toBeFocused();
  await frames(page);
}

export async function visibleButton(button, focused = false) {
  const { rect, visible, hits, outline, focused: active } = await button.evaluate(observeFocusedVisibility);
  expect(visible).toMatchObject({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
  expect(hits).toHaveLength(5);
  expect(hits.every(hit => hit.inside)).toBe(true);
  if (focused) {
    expect(active).toBe(true);
    expect(outline.width).toBeGreaterThan(0);
    expect(outline.style).not.toBe('none');
  }
}

export async function moved(page, { id, editor }) {
  await expect(editor.locator('p')).toHaveText(['Второй', 'Первый']);
  const { canonical } = await page.evaluate(id => window.ui42.inspect(id), id);
  expect(JSON.parse(canonical).content.map(p => p.content[0].text)).toEqual(['Второй', 'Первый']);
}
