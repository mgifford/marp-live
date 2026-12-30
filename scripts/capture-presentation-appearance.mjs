/**
 * Capture the Phase 3.1 presentation appearance states.
 * Usage: pnpm build && node scripts/capture-presentation-appearance.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4183);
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
marp: true
theme: default
paginate: true
---

# Presentation appearance

Choose a comfortable view for this room.

- **Original** keeps the authored design.
- **Light / Dark** choose the base brightness.
- **Light enhanced** keeps white and raises contrast toward AAA.
- **Dark enhanced** uses black, white and yellow at the higher target.

[Read the guidance](https://example.com/docs)
`;

const browser = await chromium.launch();
try {
  await waitForServer();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => /^Slide \d+ of \d+$/.test(document.querySelector('#slide-position')?.textContent?.trim() ?? ''), null, { timeout: 30000 });
  await page.getByRole('textbox', { name: 'Markdown source' }).fill(markdown);
  await page.waitForFunction(() => document.querySelector('#slide-position')?.textContent?.trim() === 'Slide 1 of 1', null, { timeout: 30000 });
  await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await frame.locator('body.presentation-mode').waitFor({ state: 'visible', timeout: 10000 });
  const appearance = frame.getByLabel('Presentation appearance');

  for (const value of ['original', 'light', 'light-enhanced', 'dark', 'dark-enhanced']) {
    await appearance.selectOption(value);
    await frame.locator(`body[data-presentation-appearance="${value}"]`).waitFor({ state: 'visible', timeout: 5000 });
    await sleep(120);
    await page.screenshot({ path: path.join(outputDir, `presentation-appearance-${value}.png`) });
  }
  console.log('Wrote docs/screenshots/presentation-appearance-{original,light,light-enhanced,dark,dark-enhanced}.png');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
