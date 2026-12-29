/**
 * Capture the Phase 3.2 Deck design dialog with a source preview.
 * Usage: pnpm build && node scripts/capture-design-system.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4184);
const basePath = process.env.BASE_URL || '/';
const url = new URL(basePath.endsWith('/') ? basePath : `${basePath}/`, `http://${host}:${port}`).href;
const outputDir = path.join(root, 'docs/screenshots');

await access(path.join(root, 'dist/index.html')).catch(() => {
  throw new Error('No production build found. Run pnpm build first.');
});
await mkdir(outputDir, { recursive: true });

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', host, '--port', String(port), '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // The preview server is still starting.
    }
    await sleep(100);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

const markdown = `---
# keep this comment
marp: true
theme: default
size: 16:9
customThing: keep
---

# Deck design

Choose a theme, slide size and slide numbering.

The deck body stays untouched.
`;

const browser = await chromium.launch();
try {
  await waitForServer();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => /^Slide \d+ of \d+$/.test(document.querySelector('#slide-position')?.textContent?.trim() ?? ''), null, { timeout: 30000 });
  await page.getByRole('textbox', { name: 'Markdown source' }).fill(markdown);
  await page.waitForFunction(() => document.querySelector('#slide-position')?.textContent?.trim() === 'Slide 1 of 1', null, { timeout: 30000 });
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Deck design…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deck design' });
  await dialog.waitFor({ state: 'visible' });
  await dialog.getByLabel('Theme').selectOption('gaia');
  await dialog.getByLabel('Slide size').selectOption('4:3');
  await dialog.getByLabel('Slide numbers').selectOption('on');
  await dialog.locator('.design-diff').waitFor({ state: 'visible' });
  await sleep(120);
  await page.screenshot({ path: path.join(outputDir, 'design-dialog.png') });
  console.log('Wrote docs/screenshots/design-dialog.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
