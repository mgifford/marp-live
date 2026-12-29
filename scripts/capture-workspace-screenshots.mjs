/**
 * Capture the Phase 2A workspace states used in docs/workspace-design.md.
 * Usage: pnpm build && node scripts/capture-workspace-screenshots.mjs
 */
import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SCREENSHOT_PORT || 4182);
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

async function waitForDeck(page) {
  await page.waitForFunction(() => {
    const position = document.querySelector('#slide-position');
    return position !== null && /^Slide \d+ of \d+$/.test(position.textContent?.trim() ?? '');
  }, null, { timeout: 30000 });
}


async function addCallouts(page, callouts) {
  await page.evaluate(items => {
    for (const [label, left, top] of items) {
      const badge = document.createElement('div');
      badge.textContent = String(label);
      badge.setAttribute('aria-hidden', 'true');
      badge.dataset.screenshotAnnotation = 'true';
      badge.style.cssText = [
        'position:fixed',
        `left:${left}px`,
        `top:${top}px`,
        'z-index:2147483647',
        'display:inline-flex',
        'align-items:center',
        'justify-content:center',
        'width:1.65rem',
        'height:1.65rem',
        'border-radius:50%',
        'background:#111827',
        'color:#ffffff',
        'border:2px solid #ffffff',
        'font:700 0.85rem/1 system-ui,sans-serif',
        'box-shadow:0 1px 4px rgba(0,0,0,.55)',
        'pointer-events:none',
        'forced-color-adjust:none',
      ].join(';');
      document.body.appendChild(badge);
    }
  }, callouts);
}

const browser = await chromium.launch();
try {
  await waitForServer();

  // Desktop: the outline/support rail is open and the second slide is active.
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const desktopPage = await desktop.newPage();
  await desktopPage.goto(url);
  await waitForDeck(desktopPage);
  await desktopPage.getByRole('button', { name: 'Show outline', exact: true }).click();
  await desktopPage.locator('.outline-slide-button').nth(1).click();
  await desktopPage.frameLocator('iframe[title="Slide preview"]').locator('.marpit > svg.active h2').filter({ hasText: 'Start with the source' }).waitFor({ state: 'visible' });
  await desktopPage.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await addCallouts(desktopPage, [[1, 1400, 8], [2, 360, 134], [3, 690, 132], [4, 1400, 130], [5, 551, 360]]);
  await desktopPage.screenshot({ path: path.join(outputDir, 'workspace-desktop.png') });
  await desktop.close();

  // Narrow: the pane switcher with the Preview tab selected.
  const narrow = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const narrowPage = await narrow.newPage();
  await narrowPage.goto(url);
  await waitForDeck(narrowPage);
  await narrowPage.getByRole('tab', { name: 'Preview' }).click();
  await narrowPage.frameLocator('iframe[title="Slide preview"]').locator('.marpit > svg.active').waitFor({ state: 'visible' });
  await narrowPage.waitForTimeout(150);
  await addCallouts(narrowPage, [[1, 358, 5], [2, 360, 352], [3, 360, 424]]);
  await narrowPage.screenshot({ path: path.join(outputDir, 'workspace-narrow.png') });
  await narrow.close();

  // High contrast: forced colors, outline open, dark OS preference and reduced motion.
  const contrast = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: 'dark',
    forcedColors: 'active',
    reducedMotion: 'reduce',
  });
  const contrastPage = await contrast.newPage();
  await contrastPage.goto(url);
  await waitForDeck(contrastPage);
  await contrastPage.getByRole('button', { name: 'Show outline', exact: true }).click();
  await contrastPage.locator('.outline-slide-button').nth(1).click();
  await contrastPage.frameLocator('iframe[title="Slide preview"]').locator('.marpit > svg.active h2').filter({ hasText: 'Start with the source' }).waitFor({ state: 'visible' });
  await contrastPage.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await addCallouts(contrastPage, [[1, 1240, 8], [2, 1240, 145], [3, 1246, 606]]);
  await contrastPage.screenshot({ path: path.join(outputDir, 'workspace-high-contrast.png') });
  await contrast.close();

  console.log('Wrote docs/screenshots/workspace-{desktop,narrow,high-contrast}.png');
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
