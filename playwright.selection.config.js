import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./tests',testMatch:'**/selection-workspace-browser.spec.js',outputDir:'artifacts/selection/browser-results',
  workers:1,retries:0,timeout:90000,
  reporter:[['list'],['json',{outputFile:'artifacts/selection/browser.json'}]],
  use:{baseURL:'http://127.0.0.1:4174',viewport:{width:1024,height:768},trace:'off',screenshot:'off',video:'off'},
  projects:['chromium','webkit','firefox'].map(name=>({
    name,
    use:{
      browserName:name,
      // Linux Headless Shell rounds the S40 fixture's 9.6px glyph advance to 10px.
      ...(name==='chromium' && process.platform==='linux' ? {channel:'chromium'} : {}),
    },
  })),
  webServer:{command:'node scripts/workspace-server.mjs',url:'http://127.0.0.1:4174/selection',reuseExistingServer:false},
});
