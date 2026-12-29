/**
 * Capture the Phase 3.3 geometry warning, custom theme and print review states.
 * Usage: pnpm build && node scripts/capture-layout-examples.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4185);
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
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await sleep(100);
  }
  throw new Error(`Preview server did not start at ${url}`);
}
async function waitForDeck(page) {
  await page.waitForFunction(() => /^Slide \d+ of \d+$/.test(document.querySelector('#slide-position')?.textContent?.trim() ?? ''), null, { timeout: 30000 });
}
async function load(page, file) {
  const source = await readFile(path.join(root, 'docs/examples', file), 'utf8');
  await page.getByRole('textbox', { name: 'Markdown source' }).fill(source);
  await waitForDeck(page);
  await page.locator('#slide-position').waitFor({ state: 'visible' });
  await sleep(500);
}
async function openFileMenu(page) {
  await page.locator('details.file-menu > summary').click();
}

const browser = await chromium.launch();
try {
  await waitForServer();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(url);
  await waitForDeck(page);

  await load(page, 'overflow-warning.md');
  await page.locator('details.advanced:not(.file-menu) > summary').click();
  await page.getByRole('button', { name: 'Check slide layout…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Slide layout check' });
  await dialog.getByRole('status').filter({ hasText: 'geometry warning' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.screenshot({ path: path.join(outputDir, 'layout-check-overflow.png') });
  await page.keyboard.press('Escape');

  await load(page, 'custom-theme.md');
  await page.screenshot({ path: path.join(outputDir, 'example-custom-theme.png') });

  const workshop = await readFile(path.join(root, 'docs/examples/accessible-workshop.md'), 'utf8');
  for (const theme of ['default', 'gaia', 'uncover']) {
    await page.getByRole('textbox', { name: 'Markdown source' }).fill(workshop.replace('theme: default', `theme: ${theme}`));
    await waitForDeck(page);
    await page.getByRole('textbox', { name: 'Markdown source' }).evaluate(element => {
      const textarea = element;
      textarea.focus();
      textarea.setSelectionRange(0, 0);
      textarea.scrollTop = 0;
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
    });
    await sleep(500);
    await page.screenshot({ path: path.join(outputDir, `example-theme-${theme}.png`) });
  }

  await openFileMenu(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export HTML (.html)', exact: true }).click();
  const html = await readFile(await (await downloadPromise).path(), 'utf8');
  await page.goto('about:blank');
  await page.setContent(html);
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: path.join(outputDir, 'example-print.png'), fullPage: true });
  console.log('Wrote docs/screenshots/{layout-check-overflow,example-custom-theme,example-theme-default,example-theme-gaia,example-theme-uncover,example-print}.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
