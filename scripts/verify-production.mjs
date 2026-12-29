/**
 * Verify the actually deployed GitHub Pages revision, then smoke-test it.
 *
 * Usage:
 *   EXPECTED_REVISION=<sha> PRODUCTION_URL=https://mgifford.github.io/marp-live/ \
 *     pnpm verify:production
 *
 * `revision.json`, index.html, and the hashed assets are requested with a
 * cache-busting query. A just-finished Pages deployment can briefly serve the
 * previous revision, so revision polling retries until the configurable
 * deadline (default 120 s). A matching revision is required before any
 * browser smoke assertions run.
 */
import { chromium, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const DEFAULT_URL = 'https://mgifford.github.io/marp-live/';
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_INTERVAL_MS = 5_000;

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

const productionUrl = new URL(option('--url', process.env.PRODUCTION_URL || DEFAULT_URL));
productionUrl.hash = '';
productionUrl.search = '';
if (!productionUrl.pathname.endsWith('/')) productionUrl.pathname += '/';
const basePath = productionUrl.pathname;
const expectedRevision = option('--expected-revision', process.env.EXPECTED_REVISION || '').trim();
const timeoutMs = positiveNumber(option('--timeout-ms', process.env.PRODUCTION_VERIFY_TIMEOUT_MS), DEFAULT_TIMEOUT_MS);
const intervalMs = positiveNumber(option('--interval-ms', process.env.PRODUCTION_VERIFY_INTERVAL_MS), DEFAULT_INTERVAL_MS);

if (!expectedRevision) {
  throw new Error('Set EXPECTED_REVISION (or --expected-revision) to the exact revision that should be deployed.');
}

function cacheBusted(url) {
  const result = new URL(url);
  result.searchParams.set('verify', `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  return result.href;
}

async function request(url, label) {
  let response;
  try {
    response = await fetch(cacheBusted(url), {
      redirect: 'follow',
      headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(`${label} could not be fetched: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}.`);
  return response;
}

async function readManifest() {
  const response = await request(new URL('revision.json', productionUrl).href, 'revision.json');
  let manifest;
  try {
    manifest = await response.json();
  } catch {
    throw new Error('revision.json is not valid JSON.');
  }
  if (!manifest || manifest.schemaVersion !== 1 || typeof manifest.revision !== 'string' || !manifest.revision) {
    throw new Error('revision.json has an unexpected shape or schemaVersion.');
  }
  if (typeof manifest.basePath === 'string' && manifest.basePath !== basePath) {
    throw new Error(`revision.json basePath is ${manifest.basePath}; expected ${basePath}.`);
  }
  return manifest;
}

async function waitForExpectedRevision() {
  const deadline = Date.now() + timeoutMs;
  let last = 'no response yet';
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      const manifest = await readManifest();
      if (manifest.revision === expectedRevision) {
        console.log(`✓ revision.json reports the expected revision ${manifest.revision} (attempt ${attempts}).`);
        return manifest;
      }
      last = `revision.json reports ${manifest.revision}, not ${expectedRevision}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `The deployed revision did not match ${expectedRevision} within ${timeoutMs} ms. Last result: ${last}`,
      );
    }
    console.log(`Waiting for Pages to serve ${expectedRevision}: ${last}`);
    await sleep(Math.max(100, Math.min(intervalMs, deadline - Date.now())));
  }
}

function assetUrlsFromIndex(html) {
  const urls = new Set();
  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) urls.add(match[1]);
  for (const match of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["']/gi)) urls.add(match[1]);
  return [...urls].filter(url => !url.startsWith('data:'));
}

async function checkDocumentAndAssets(documentUrl, label) {
  const html = await (await request(documentUrl.href, label)).text();
  const assets = assetUrlsFromIndex(html);
  if (assets.length < 2) throw new Error(`${label} did not expose the expected script and stylesheet assets.`);

  for (const asset of assets) {
    const assetUrl = new URL(asset, documentUrl);
    if (assetUrl.origin !== productionUrl.origin) {
      throw new Error(`${label} references an off-origin asset: ${assetUrl.href}`);
    }
    if (!assetUrl.pathname.startsWith(basePath)) {
      throw new Error(`${label} asset is outside the deployed base path ${basePath}: ${assetUrl.pathname}`);
    }
    const response = await request(assetUrl.href, assetUrl.pathname);
    const bytes = (await response.arrayBuffer()).byteLength;
    if (bytes === 0) throw new Error(`${assetUrl.pathname} returned an empty body.`);
    const contentType = response.headers.get('content-type') || '';
    if (assetUrl.pathname.endsWith('.js') && !/javascript/i.test(contentType)) {
      throw new Error(`${assetUrl.pathname} did not have a JavaScript content type (${contentType}).`);
    }
    if (assetUrl.pathname.endsWith('.css') && !/text\/css/i.test(contentType)) {
      throw new Error(`${assetUrl.pathname} did not have a CSS content type (${contentType}).`);
    }
  }
  console.log(`✓ ${label} references ${assets.length} same-origin assets under ${basePath}; all returned content.`);
}

async function checkIndexAndAssets() {
  await checkDocumentAndAssets(productionUrl, 'index.html');
  await checkDocumentAndAssets(new URL('audience/', productionUrl), 'audience/index.html');
}

async function checkBrowserSmoke(revision) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const pageErrors = [];
    const failedResponses = [];
    const externalRequests = [];
    page.on('pageerror', error => pageErrors.push(error.message || String(error)));
    page.on('response', response => {
      if (response.status() < 400) return;
      const url = new URL(response.url());
      if (url.origin === productionUrl.origin && !url.pathname.endsWith('/favicon.ico')) {
        failedResponses.push(`${response.status()} ${response.url()}`);
      }
    });
    page.on('request', request => {
      try {
        const url = new URL(request.url());
        if (url.protocol.startsWith('http') && url.origin !== productionUrl.origin) {
          externalRequests.push(request.url());
        }
      } catch {
        // Ignore non-HTTP request URLs.
      }
    });

    await page.goto(productionUrl.href, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    const editor = page.getByRole('textbox', { name: 'Markdown source' });
    await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30_000 });
    await expect(editor).toBeVisible();
    await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 30_000 });
    await expect(page.getByRole('separator', { name: 'Resize editor and preview' })).toBeVisible();

    // Workspace outline and File menu functionality.
    await page.getByRole('button', { name: 'Show outline', exact: true }).click();
    await expect(page.locator('.outline-slide-button').first()).toBeVisible();
    await page.locator('details.file-menu summary').click();
    for (const label of [
      'New deck…',
      'Open Markdown or JSON…',
      'Convert legacy deck…',
      'Deck settings…',
      'Export Markdown (.md)',
      'Export JSON (.json)',
      'Export audience HTML (.html)',
    ]) {
      await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');

    const editorMenus = await page.locator('details.editor-menu > summary').allTextContents();
    for (const menu of ['Format', 'Insert', 'Templates']) {
      if (!editorMenus.some(text => text.trim() === menu)) {
        throw new Error(`The editor toolbar is missing the ${menu} menu.`);
      }
    }

    // Local draft save and reload with a synthetic source, including Unicode.
    const marker = `Production smoke ${revision.slice(0, 12)}`;
    const smokeMarkdown = `# ${marker}\n\nThis is a synthetic production smoke draft — café ✓.\n\n<!-- notes: Synthetic note for production smoke. -->\n\n---\n\n## Second slide\n\n- First point\n- Second point\n`;
    await editor.fill(smokeMarkdown);
    await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', /^(dirty|saving)$/, { timeout: 5_000 });
    await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'saved', { timeout: 15_000 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30_000 });
    await expect(page.locator('#save-status')).toHaveText('Draft restored from this device', { timeout: 15_000 });
    await expect(editor).toHaveValue(smokeMarkdown);
    await expect(page.locator('.presenter-support')).toContainText('Synthetic note for production smoke.');

    // Native source tool insertion + undo after the restored draft.
    await editor.evaluate((element, target) => {
      const textarea = element;
      const start = textarea.value.indexOf(target);
      if (start === -1) throw new Error('Smoke source target not found.');
      textarea.focus();
      textarea.setSelectionRange(start, start + target.length);
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
    }, 'synthetic');
    await page.locator('details.editor-menu > summary').filter({ hasText: 'Format' }).click();
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(editor).toHaveValue(/\*\*synthetic\*\* production smoke draft/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(editor).toHaveValue(smokeMarkdown);
    await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'saved', { timeout: 15_000 });

    // The opt-in legacy conversion path runs in the deployed browser, not just as a menu label.
    const legacyFixture = await readFile(new URL('../tests/fixtures/legacy-deck.md', import.meta.url), 'utf8');
    await page.locator('details.file-menu summary').click();
    const legacyChooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Convert legacy deck…', exact: true }).click();
    const legacyChooser = await legacyChooserPromise;
    await legacyChooser.setFiles({ name: 'legacy-deck.md', mimeType: 'text/markdown', buffer: Buffer.from(legacyFixture) });
    const legacyDialog = page.getByRole('dialog', { name: 'Review legacy deck conversion' });
    await expect(legacyDialog).toBeVisible({ timeout: 10_000 });
    await expect(legacyDialog.locator('.migration-warnings')).toContainText('Flattened legacy ::media-left');
    await expect(legacyDialog.locator('.migration-diff')).toContainText('+ <!-- _class: lead -->');
    await expect(editor).toHaveValue(smokeMarkdown);
    await legacyDialog.getByRole('button', { name: 'Apply converted deck', exact: true }).click();
    await expect(legacyDialog).toBeHidden();
    await expect(editor).toHaveValue(/# Legacy migration fixture/);
    await expect(page.locator('.draft-banner--recovery')).toContainText('before the legacy deck was converted');
    await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'saved', { timeout: 15_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30_000 });
    await expect(editor).toHaveValue(/# Legacy migration fixture/);
    await expect(page.locator('.draft-banner--recovery')).toBeVisible();

    // Presentation controls and focus restoration.
    await editor.evaluate(element => {
      const textarea = element;
      textarea.focus();
      textarea.setSelectionRange(0, 0);
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
    });
    await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/);
    const present = page.getByRole('button', { name: 'Present fullscreen', exact: true });
    await expect(present).toBeEnabled();
    await present.click();
    const frame = page.frameLocator('iframe[title="Slide preview"]');
    await expect(frame.locator('body')).toHaveClass(/presentation-mode/, { timeout: 10_000 });
    const smokeSlideCount = (await page.locator('#slide-position').textContent())?.match(/of (\d+)/)?.[1];
    if (!smokeSlideCount) throw new Error('Could not read the migrated slide count.');
    await expect(frame.getByRole('status')).toHaveText(`Slide 1 of ${smokeSlideCount}`);
    await page.keyboard.press('End');
    await expect(frame.getByRole('status')).toHaveText(`Slide ${smokeSlideCount} of ${smokeSlideCount}`);
    await page.keyboard.press('Escape');
    await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
    await expect(present).toBeFocused();

    // Clean audience snapshot route: base path, keyboard/status, deep-link hash and TOC.
    const audienceMarkdown = '# Audience smoke\n\nAudience body.\n\n---\n\n## Second audience slide\n\nSecond body.';
    await editor.fill(audienceMarkdown);
    await editor.evaluate(element => {
      const textarea = element;
      textarea.focus();
      textarea.setSelectionRange(0, 0);
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
    });
    await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 2', { timeout: 20_000 });
    await page.locator('details.file-menu summary').click();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Open audience view', exact: true }).click();
    const audiencePage = await popupPromise;
    const audienceErrors = [];
    audiencePage.on('pageerror', error => audienceErrors.push(error.message || String(error)));
    await expect(audiencePage.locator('.audience-status')).toHaveText('Slide 1 of 2 — Audience smoke', { timeout: 30_000 });
    const audienceUrl = new URL(audiencePage.url());
    if (audienceUrl.pathname !== `${basePath}audience/`) {
      throw new Error(`Audience route did not use the deployed base path: ${audienceUrl.pathname}`);
    }
    if (!audienceUrl.searchParams.get('session') || audienceUrl.hash !== '#slide=1') {
      throw new Error(`Audience deep link was not canonical: ${audiencePage.url()}`);
    }
    await expect(audiencePage.locator('main.audience-stage')).toBeFocused();
    await audiencePage.keyboard.press('ArrowRight');
    await expect(audiencePage.locator('.audience-status')).toHaveText('Slide 2 of 2 — Second audience slide');
    await expect(audiencePage.locator('.audience-button', { hasText: 'Show controls' })).toBeVisible();
    await audiencePage.locator('.audience-button', { hasText: 'Show controls' }).click();
    await audiencePage.getByRole('button', { name: 'Slide contents', exact: true }).click();
    const audienceToc = audiencePage.getByRole('dialog', { name: 'Slides' });
    await expect(audienceToc).toBeVisible();
    await audienceToc.getByRole('button', { name: /Audience smoke/ }).click();
    await expect(audienceToc).toBeHidden();
    await expect(audiencePage.locator('.audience-status')).toHaveText('Slide 1 of 2 — Audience smoke');
    if (audienceErrors.length > 0) throw new Error(`Audience page errors during smoke: ${audienceErrors.join(' | ')}`);
    await audiencePage.close();

    if (pageErrors.length > 0) throw new Error(`Page errors during smoke: ${pageErrors.join(' | ')}`);
    if (failedResponses.length > 0) throw new Error(`Failed same-origin responses during smoke: ${failedResponses.join(' | ')}`);
    if (externalRequests.length > 0) throw new Error(`The smoke flow made third-party requests: ${externalRequests.join(' | ')}`);
    console.log('✓ workspace outline, File menu, local draft save/reload, source tool/undo, legacy migration/recovery, presentation controls and audience route work.');
    await context.close();
  } finally {
    await browser.close();
  }
}

try {
  const manifest = await waitForExpectedRevision();
  console.log(`Deployment metadata: ${manifest.application} ${manifest.version} ${manifest.ref ?? '(no ref)'} built ${manifest.builtAt}.`);
  await checkIndexAndAssets();
  await checkBrowserSmoke(manifest.revision);
  console.log(`\nProduction verification passed for ${manifest.revision}.`);
} catch (error) {
  console.error(`\nProduction verification failed: ${error instanceof Error ? error.message : String(error)}`);
  console.error('Diagnose: compare this revision with the latest successful Pages deployment and the Checks deploy job log;');
  console.error('confirm the github-pages environment approval, then fetch revision.json and the index.html asset paths with a cache-busting query.');
  process.exitCode = 1;
}
