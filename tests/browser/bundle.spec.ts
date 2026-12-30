import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const SOURCE = [
  '---', 'marp: true', 'lang: en', 'title: Bundle test', 'date: 2026-03-22', '---',
  '# Bundle test', '',
  'Public text with ![Remote illustration](https://example.com/remote.png) and ![Local illustration](images/local.png).', '',
  '<!-- notes: BUNDLE_PRIVATE_NOTES -->',
  '<!-- resources: BUNDLE_PRIVATE_RESOURCES -->',
  '<!-- script: BUNDLE_PRIVATE_SCRIPT -->', '',
  '---', '', '## Closing slide', '', 'Public closing.',
].join('\n');

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function openHandoutDialog(page: Page): Promise<void> {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Handout and notes…', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Handout and speaker notes' })).toBeVisible();
}

function zipText(path: string, file: string): string {
  return execFileSync('unzip', ['-p', path, file], { encoding: 'utf8' });
}

function zipListing(path: string): string {
  return execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).trim().split('\n').sort().join('\n');
}

async function downloadBundle(page: Page, path: string): Promise<void> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save offline bundle (.zip)', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('bundle-test-2026-03-22-bundle.zip');
  await download.saveAs(path);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
  await page.getByRole('textbox', { name: 'Markdown source' }).fill(SOURCE);
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 2', { timeout: 20000 });
  await openHandoutDialog(page);
});

test('public ZIP validates, excludes speaker artifacts and reports unfetched references', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('public.zip');
  await downloadBundle(page, path);
  expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
  expect(zipListing(path)).toBe(['audience.html', 'deck.md', 'handout.html', 'manifest.json'].sort().join('\n'));
  const manifest = JSON.parse(zipText(path, 'manifest.json')) as {
    format: string; scope: string;
    artifacts: { path: string; mimeType: string; bytes: number; sha256: string; audience: string }[];
    unbundledReferences: { url: string; status: string }[];
  };
  expect(manifest).toMatchObject({ format: 'marp-live-bundle', scope: 'public' });
  expect(manifest.artifacts.every(artifact => artifact.audience === 'public')).toBe(true);
  expect(manifest.artifacts.map(artifact => artifact.path)).toEqual(['audience.html', 'deck.md', 'handout.html']);
  expect(manifest.unbundledReferences).toEqual(expect.arrayContaining([
    expect.objectContaining({ url: 'https://example.com/remote.png', status: 'not-bundled' }),
    expect.objectContaining({ url: 'images/local.png', status: 'not-bundled' }),
  ]));
  for (const file of ['audience.html', 'deck.md', 'handout.html']) expect(zipText(path, file)).not.toContain('BUNDLE_PRIVATE_');
});

test('speaker opt-in adds separately labelled speaker files and leaves public files clean', async ({ page }, testInfo) => {
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await dialog.getByLabel('Include speaker notes').check();
  await dialog.getByLabel('Include references and resources').check();
  await dialog.getByLabel('Include presentation script').check();
  await expect(dialog).toContainText('With a speaker option selected above it adds speaker-only files under speaker/');
  const path = testInfo.outputPath('speaker.zip');
  await downloadBundle(page, path);
  expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
  expect(zipListing(path)).toBe([
    'audience.html', 'deck.md', 'handout.html', 'manifest.json', 'speaker/handout.html', 'speaker/speaker-notes.md',
  ].sort().join('\n'));
  const manifest = JSON.parse(zipText(path, 'manifest.json')) as { scope: string; artifacts: { path: string; audience: string }[] };
  expect(manifest.scope).toBe('speaker');
  expect(manifest.artifacts.filter(artifact => artifact.audience === 'speaker').map(artifact => artifact.path)).toEqual([
    'speaker/handout.html', 'speaker/speaker-notes.md',
  ]);
  for (const file of ['audience.html', 'deck.md', 'handout.html']) expect(zipText(path, file)).not.toContain('BUNDLE_PRIVATE_');
  expect(zipText(path, 'speaker/speaker-notes.md')).toContain('BUNDLE_PRIVATE_NOTES');
  expect(zipText(path, 'speaker/speaker-notes.md')).toContain('BUNDLE_PRIVATE_SCRIPT');
  expect(zipText(path, 'speaker/handout.html')).toContain('BUNDLE_PRIVATE_RESOURCES');
});

test('the file picker explicitly allowlists a local asset and public references are rewritten', async ({ page }, testInfo) => {
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  await dialog.locator('#handout-bundle-assets').setInputFiles({ name: 'local.png', mimeType: 'image/png', buffer: bytes });
  await expect(dialog).toContainText('Selected: local.png');
  const path = testInfo.outputPath('asset.zip');
  await downloadBundle(page, path);
  expect(zipListing(path)).toContain('assets/local.png');
  const manifest = JSON.parse(zipText(path, 'manifest.json')) as {
    artifacts: { path: string; audience: string; kind: string; mimeType: string }[];
    unbundledReferences: { url: string }[];
  };
  expect(manifest.artifacts.find(artifact => artifact.path === 'assets/local.png')).toMatchObject({
    audience: 'public', kind: 'asset', mimeType: 'image/png',
  });
  expect(zipText(path, 'deck.md')).toContain('(assets/local.png)');
  expect(zipText(path, 'audience.html')).toContain('src="assets/local.png"');
  expect(manifest.unbundledReferences.map(reference => reference.url)).toEqual(['https://example.com/remote.png']);
});
