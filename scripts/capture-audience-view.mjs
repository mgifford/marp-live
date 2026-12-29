/**
 * Capture the Phase 4A audience snapshot route.
 * Usage: pnpm build && node scripts/capture-audience-view.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4187);
const basePath = process.env.BASE_URL || '/';
const url = new URL(basePath.endsWith('/') ? basePath : `${basePath}/`, `http://${host}:${port}`).href;
const outputDir = path.join(root, 'docs/screenshots');
await access(path.join(root, 'dist/index.html')).catch(() => { throw new Error('No production build found. Run pnpm build first.'); });
await mkdir(outputDir, { recursive: true });

const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', host, '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt++) {
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await sleep(100);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

const markdown = await readFile(path.join(root, 'docs/examples/accessible-workshop.md'), 'utf8');
const browser = await chromium.launch();
try {
  await waitForServer();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => /^Slide \d+ of \d+$/.test(document.querySelector('#slide-position')?.textContent?.trim() ?? ''), null, { timeout: 30000 });
  const source = page.getByRole('textbox', { name: 'Markdown source' });
  await source.fill(markdown);
  await source.evaluate(element => {
    const textarea = element;
    textarea.focus();
    textarea.setSelectionRange(0, 0);
    textarea.scrollTop = 0;
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector('#slide-position')?.textContent?.trim() === 'Slide 1 of 4', null, { timeout: 30000 });
  await page.locator('details.file-menu summary').click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open audience view', exact: true }).click();
  const audience = await popupPromise;
  await audience.locator('.audience-status').filter({ hasText: 'Slide 1 of 4 — Accessible workshop' }).waitFor({ state: 'visible', timeout: 30000 });
  await audience.waitForTimeout(500);
  await audience.screenshot({ path: path.join(outputDir, 'audience-view.png') });
  await audience.getByRole('button', { name: 'Show controls', exact: true }).click();
  await audience.getByRole('button', { name: 'Next slide', exact: true }).waitFor({ state: 'visible' });
  await audience.waitForTimeout(150);
  await audience.screenshot({ path: path.join(outputDir, 'audience-view-controls.png') });
  await audience.getByRole('button', { name: 'Slide contents', exact: true }).click();
  await audience.getByRole('dialog', { name: 'Slides' }).waitFor({ state: 'visible' });
  await audience.waitForTimeout(150);
  await audience.screenshot({ path: path.join(outputDir, 'audience-view-toc.png') });
  console.log('Wrote docs/screenshots/{audience-view,audience-view-controls,audience-view-toc}.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
