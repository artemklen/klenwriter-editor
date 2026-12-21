// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import { frames, moved, openPanels, refocus, visibleButton } from './support/ui-panels.mjs';

async function separatePanels({ editor, toolbar, gutter, move, drag }) {
  await expect(gutter).toHaveCSS('position', 'relative');
  const [a, b] = await Promise.all([toolbar.boundingBox(), gutter.boundingBox()]);
  const dx = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const dy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  expect(dx * dy, 'panel intersection in square CSS pixels').toBe(0);
  const caret = await editor.evaluate(node => {
    const selection = document.getSelection();
    const second = node.querySelectorAll('p')[1].querySelector('span').firstChild;
    if (!selection.isCollapsed || selection.focusNode !== second || selection.focusOffset !== 6) return null;
    const { top, bottom } = selection.getRangeAt(0).getBoundingClientRect();
    return { top, bottom };
  });
  expect(caret).not.toBeNull();
  const gap = Math.max(caret.top - a.y - a.height, a.y - caret.bottom);
  expect(gap).toBeGreaterThanOrEqual(3.5);
  expect(gap).toBeLessThanOrEqual(24.5);
  const actions = toolbar.getByRole('button');
  await expect(actions).toHaveCount(2);
  for (const button of [move, drag, actions.first(), actions.last()]) await visibleButton(button);
}

test('OSR-321 changing the preceding gutter slot between fixed and flow keeps the toolbar near the caret', async ({ page }) => {
  const panels = await openPanels(page, { width: 1440, theme: 'cream', compact: true });
  await separatePanels(panels);
  for (const hidden of [true, false]) {
    const sample = await page.evaluate(async ({ id, hidden }) => {
      document.querySelector('nav').hidden = hidden;
      window.ui42.refresh(id);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const root = document.getElementById(id);
      const toolbar = root.querySelector('.kw-ui-toolbar').getBoundingClientRect();
      const gutter = root.querySelector('.kw-ui-gutter');
      const caret = document.getSelection().getRangeAt(0).getBoundingClientRect();
      return { position: getComputedStyle(gutter).position, gap: Math.max(caret.top - toolbar.bottom, toolbar.top - caret.bottom) };
    }, { id: panels.id, hidden });
    expect(sample.position).toBe(hidden ? 'fixed' : 'relative');
    expect(sample.gap).toBeGreaterThanOrEqual(3.5);
    expect(sample.gap).toBeLessThanOrEqual(24.5);
  }
  await separatePanels(panels);
});

test('OSR-321 a short editor keeps both block controls and Add reachable', async ({ page }) => {
  const { id, editor, toolbar, strong, drag, move } = await openPanels(page, {
    width: 375, theme: 'cream', compact: true, expanded: false,
  });
  await page.evaluate(id => {
    document.querySelector('link[href="/ui-fixture.css"]').sheet.insertRule('#ui-mounts .ui-fixture-editor { min-height:0 }');
    window.ui42.refresh(id);
  }, id);
  await frames(page);
  const add = page.locator('[data-editor-ui-control=add]');
  for (const button of [strong, move, drag, add]) await visibleButton(button);
  const box = await toolbar.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual((await move.boundingBox()).y);
  await expect(editor).toBeFocused();
  await add.click();
  await expect(add).toHaveAttribute('aria-expanded', 'true');
  await visibleButton(page.getByRole('option').first());
});

test('OSR-321 a tight viewport uses a smaller gap, then the original slot when neither side fits', async ({ page }) => {
  const panels = await openPanels(page, { width: 375, theme: 'dark', compact: true, expanded: false });
  const { toolbar, gutter, strong } = panels;
  const bottom = await page.evaluate(() => document.getSelection().getRangeAt(0).getBoundingClientRect().bottom);
  const height = Math.ceil(bottom + (await toolbar.boundingBox()).height + 8);
  await page.setViewportSize({ width: 375, height: height + 5 });
  await frames(page);
  await separatePanels(panels);
  await page.setViewportSize({ width: 375, height: height - 8 });
  await frames(page);
  const box = await toolbar.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual((await gutter.boundingBox()).y);
  await visibleButton(strong);
  await expect(panels.editor).toBeFocused();
});

async function exercise(page, panels, input) {
  const { id, editor, drag, move, strong, up } = panels;
  const keyboard = input === 'keyboard';
  const read = () => page.evaluate(id => window.ui42.inspect(id), id);
  const before = await read();
  async function reverseTab(button) {
    await page.keyboard.press('Shift+Tab');
    await visibleButton(button, true);
  }
  if (keyboard) {
    await reverseTab(drag);
    await reverseTab(move);
    await reverseTab(strong);
    await page.keyboard.press('Enter');
  } else await strong.click();
  await expect(strong).toHaveAttribute('aria-pressed', 'true');
  await expect(editor).toBeFocused();
  const formatted = await read();
  expect(formatted.canonical).toBe(before.canonical);
  expect(formatted.state.selection).toEqual(before.state.selection);
  expect(formatted.state.stored_marks).toEqual([{ type_id: 'org.klenwriter.kwdj/strong', attributes: {} }]);
  await frames(page);
  await separatePanels(panels);
  if (keyboard) {
    await reverseTab(drag);
    await reverseTab(move);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Home');
    await visibleButton(up, true);
    await page.keyboard.press('Enter');
  } else if (input === 'drag') {
    const target = await editor.locator('p').first().boundingBox();
    await drag.hover();
    await page.mouse.down();
    await page.mouse.move(target.x + target.width - 32, target.y + target.height / 8, { steps: 8 });
    await frames(page);
    await page.mouse.up();
  } else {
    await move.click();
    await up.click();
  }
  await moved(page, panels);
}

for (const width of [375, 390, 1440]) for (const theme of ['cream', 'dark']) {
  for (const repeat of [false, true]) {
    test(`OSR-321 ${width} ${theme} ${repeat ? 'refocus' : 'initial focus'}: format and move`, async ({ page }) => {
      for (const input of ['menu', 'keyboard', 'drag']) {
        const panels = await openPanels(page, { width, theme, compact: true, expanded: false });
        if (repeat) await refocus(page, panels);
        await separatePanels(panels);
        await exercise(page, panels, input);
      }
    });
  }
}
