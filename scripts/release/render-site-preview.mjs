// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const site = new URL('../../site/', import.meta.url);
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
  await page.goto(new URL('index.html', site).href);
  await page.evaluate(async () => {
    const hero = document.querySelector('#overview');
    const group = hero.firstElementChild;
    const brand = document.querySelector('nav > a');
    const badge = group.querySelector('p');
    const title = group.querySelector('h1');
    const illustration = hero.querySelector('[aria-hidden]');
    const icon = new Image(48, 48);
    icon.src = 'mark.svg';
    brand.prepend(icon);
    badge.replaceChildren(badge.textContent);
    group.replaceChildren(brand, title, badge);
    hero.replaceChildren(group, illustration);
    document.body.replaceChildren(hero);
    hero.style.cssText = 'margin:0 56px; padding:0; height:630px; grid-template-columns:1fr 1fr';
    illustration.style.gridArea = '1 / 2';
    group.style.gap = '42px';
    brand.style.cssText = 'font-weight:700; letter-spacing:-1px; font-size:30px; color:var(--ink); gap:14px';
    title.style.fontSize = '80px';
    badge.style.cssText = 'font:20px var(--mono); color:var(--accent); margin:0';
    await icon.decode();
    await document.fonts.ready;
  });
  assert(await page.evaluate(() => [...document.fonts].every(font => font.status === 'loaded')),
    'The landing page fonts must load before rendering the preview');
  await page.screenshot({ path: fileURLToPath(new URL('preview.png', site)) });
} finally {
  await browser.close();
}
