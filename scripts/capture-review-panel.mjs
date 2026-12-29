/**
 * Capture the deterministic review panel and explicit repair preview (3.4/3.5).
 * Usage: pnpm build && node scripts/capture-review-panel.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4186);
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
const markdown = `---
marp: true
lang: en
---

# First slide

### Skipped heading

[click here](https://example.com/guide)

---

# Second slide

![](https://example.com/photo.png)

![decorative](https://example.com/rule.png)
`;

const browser = await chromium.launch();
try {
  await waitForServer();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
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
  await page.waitForFunction(() => document.querySelector('#slide-position')?.textContent?.trim() === 'Slide 1 of 2', null, { timeout: 30000 });
  await page.getByRole('button', { name: 'Show outline', exact: true }).click();
  const summary = page.locator('#support-pane .review-summary');
  await summary.filter({ hasText: '3 active findings' }).waitFor({ state: 'visible', timeout: 10000 });
  await sleep(150);
  await page.screenshot({ path: path.join(outputDir, 'review-panel-findings.png') });
  console.log('Wrote docs/screenshots/review-panel-findings.png');

  const headingFinding = page.locator('.review-finding').filter({ hasText: 'Heading jumps from H1 to H3' });
  await headingFinding.getByRole('button', { name: /Preview fix/ }).click();
  const repairDialog = page.getByRole('dialog', { name: 'Preview suggested fix' });
  await repairDialog.waitFor({ state: 'visible' });
  await repairDialog.locator('.migration-diff').waitFor({ state: 'visible' });
  await sleep(150);
  await page.screenshot({ path: path.join(outputDir, 'review-repair-preview.png') });
  console.log('Wrote docs/screenshots/review-repair-preview.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
