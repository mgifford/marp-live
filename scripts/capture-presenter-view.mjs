/**
 * Capture the Phase 4B presenter workspace.
 * Usage: pnpm build && node scripts/capture-presenter-view.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4188);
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => /^Slide \d+ of \d+$/.test(document.querySelector('#slide-position')?.textContent?.trim() ?? ''), null, { timeout: 30000 });
  const source = page.getByRole('textbox', { name: 'Markdown source' });
  await source.fill(markdown);
  await source.evaluate(element => {
    const textarea = element;
    textarea.focus();
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector('#slide-position')?.textContent?.trim() === 'Slide 1 of 4', null, { timeout: 30000 });
  await page.locator('details.file-menu summary').click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open presenter view', exact: true }).click();
  const presenter = await popupPromise;
  await presenter.locator('.presenter-status').filter({ hasText: 'Slide 1 of 4 — Accessible workshop' }).waitFor({ state: 'visible', timeout: 30000 });
  await presenter.locator('iframe').first().waitFor({ state: 'visible' });
  await presenter.waitForTimeout(900);
  await presenter.screenshot({ path: path.join(outputDir, 'presenter-view.png'), fullPage: true });
  console.log('Wrote docs/screenshots/presenter-view.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
