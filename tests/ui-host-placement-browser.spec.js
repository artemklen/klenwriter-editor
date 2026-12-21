// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import { frames, moved, openPanels, visibleButton } from './support/ui-panels.mjs';

async function clearOfNavigation(page, { gutter, move, drag }) {
  const nav = await page.locator('nav').boundingBox();
  expect(nav).toMatchObject({ x: 0, width: 264 });
  expect((await gutter.boundingBox()).x).toBeGreaterThanOrEqual(nav.x + nav.width);
  await visibleButton(move);
  await visibleButton(drag);
}

test('OSR-320 a narrow sidebar behind the gutter still occupies space, removing it restores the float', async ({ page }) => {
  const { id, gutter, move, drag } = await openPanels(page, { width: 1440, theme: 'cream' });
  async function sidebar(width, top = 0) {
    await page.evaluate(({ id, width, top }) => {
      const nav = document.querySelector('nav');
      nav.style.width = width + 'px';
      nav.style.top = top + 'px';
      nav.style.zIndex = '1';
      nav.hidden = width === 0;
      window.ui42.refresh(id);
    }, { id, width, top });
    await frames(page);
  }
  await sidebar(0);
  await expect(gutter).toHaveCSS('position', 'fixed');
  const original = await gutter.boundingBox();
  expect(original.x).toBe(18.5);
  await sidebar(20);
  expect((await gutter.boundingBox()).x).toBeGreaterThanOrEqual(20);
  await visibleButton(move);
  await visibleButton(drag);
  await sidebar(0);
  expect(await gutter.boundingBox()).toEqual(original);
  await sidebar(264, original.y + original.height - 24);
  await clearOfNavigation(page, { gutter, move, drag });
});

for (const width of [1024, 1280, 1440, 1920]) for (const theme of ['cream', 'dark']) {
  test(`OSR-320 block controls clear host navigation at ${width} in ${theme}`, async ({ page }) => {
    for (const empty of [true, false]) {
      const panels = await openPanels(page, { width, theme, empty });
      await clearOfNavigation(page, panels);
      await page.keyboard.press('Tab');
      await visibleButton(panels.move, true);
      await page.keyboard.press('Tab');
      await visibleButton(panels.drag, true);
      await page.keyboard.press('Shift+Tab');
      await visibleButton(panels.move, true);
      if (!empty) {
        await page.keyboard.press('Enter');
        await page.keyboard.press('Home');
        await visibleButton(panels.up, true);
        await page.keyboard.press('Enter');
        await moved(page, panels);
      }
    }

    const menu = await openPanels(page, { width, theme });
    await menu.move.click();
    await menu.up.click();
    await moved(page, menu);

    const panels = await openPanels(page, { width, theme });
    const paragraphs = panels.editor.locator('p');
    await paragraphs.last().hover();
    await frames(page);
    await clearOfNavigation(page, panels);
    const target = await paragraphs.first().boundingBox();
    await panels.drag.hover();
    await page.mouse.down();
    await page.mouse.move(target.x + target.width - 32, target.y + target.height / 8, { steps: 8 });
    await frames(page);
    await page.mouse.up();
    await moved(page, panels);
  });
}
