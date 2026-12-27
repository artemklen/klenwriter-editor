// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import {defineConfig} from '@playwright/test';
import clipboard from './playwright.clipboard.config.js';

export default defineConfig({
  ...clipboard,
  webServer:{
    ...clipboard.webServer,
    command:'node scripts/prepare-typography-fixture.mjs && node scripts/workspace-server.mjs',
  },
  testMatch:'**/clipboard-x11.browser.mjs',
  outputDir:'artifacts/clipboard-x11/results',
  reporter:[['list'],['json',{outputFile:'artifacts/clipboard-x11/browser.json'}]],
  use:{...clipboard.use,headless:false},
  projects:clipboard.projects.filter(p => ['chromium','webkit'].includes(p.name)),
});
