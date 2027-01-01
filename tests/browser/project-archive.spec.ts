import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const LOCAL_THEME_CSS = `/* @theme project-browser
 * @author Project Test Author
 * @license MIT
 */
@import 'default';
section {
  --project-browser-marker: #13579b;
}
`;
const ASSET_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Project mark</title><rect width="10" height="10"/></svg>';
const SOURCE = [
  '---',
  'marp: true',
  'theme: project-browser',
  'title: Project export test',
  'date: 2026-04-02',
  'lang: en',
  '---',
  '',
  '# Project export test',
  '',
  'A slide with ![Accessibility mark](assets/accessibility-mark.svg).',
  '',
  '<!-- notes: PROJECT_NOTES_SENTINEL -->',
  '<!-- resources: [Guide](https://example.com/guide) -->',
  '<!-- script: PROJECT_SCRIPT_SENTINEL -->',
  '<!-- unlabelled PROJECT_UNLABELLED_SENTINEL -->',
].join('\n');

function readZip(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('No ZIP end-of-central-directory record');
  const count = view.getUint16(eocd + 10, true);
  let position = view.getUint32(eocd + 16, true);
  const files: Record<string, Uint8Array> = {};
  for (let index = 0; index < count; index += 1) {
    const size = view.getUint32(position + 24, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const offset = view.getUint32(position + 42, true);
    const name = new TextDecoder().decode(bytes.slice(position + 46, position + 46 + nameLength));
    const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    files[name] = bytes.slice(dataStart, dataStart + size);
    position += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function openDesign(page: Page) {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Deck design…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deck design' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function importProjectTheme(page: Page): Promise<void> {
  const dialog = await openDesign(page);
  await dialog.getByLabel('Import theme CSS (.css)').setInputFiles({
    name: 'project-browser.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(dialog.getByRole('status')).toContainText('Registered local theme “project-browser”');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
}

async function openProject(page: Page) {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Save authoring project…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Authoring project archive' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Authoring project exports exact source, local theme CSS and an inferred relative asset path', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(SOURCE);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  await importProjectTheme(page);

  const dialog = await openProject(page);
  await expect(dialog.getByRole('heading', { name: 'Authoring project archive' })).toBeFocused();
  await expect(dialog).toContainText('including speaker notes, resources, scripts and private or unlabelled comments');
  const consent = dialog.getByRole('checkbox', { name: /I understand this authoring project includes exact private source and notes/ });
  const save = dialog.getByRole('button', { name: 'Save authoring project (.zip)', exact: true });
  await expect(consent).not.toBeChecked();
  await expect(save).toBeDisabled();

  await dialog.getByLabel('Local assets to include (optional)').setInputFiles({
    name: 'accessibility-mark.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(ASSET_SVG),
  });
  await expect(dialog).toContainText('Selected: accessibility-mark.svg');
  await consent.check();
  await expect(save).toBeEnabled();

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  const downloadPromise = page.waitForEvent('download');
  await save.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('project-export-test-2026-04-02-project.zip');
  const path = await download.path();
  expect(path).toBeTruthy();
  const zip = readZip(new Uint8Array(await readFile(path as string)));
  expect(Object.keys(zip).sort()).toEqual([
    '.marprc.yml',
    '.vscode/settings.json',
    'README.md',
    'assets/accessibility-mark.svg',
    'deck.md',
    'manifest.json',
    'themes/project-browser.css',
  ]);
  expect(new TextDecoder().decode(zip['deck.md'])).toBe(SOURCE);
  expect(Array.from(zip['deck.md'])).toEqual(Array.from(new TextEncoder().encode(SOURCE)));
  expect(new TextDecoder().decode(zip['themes/project-browser.css'])).toBe(LOCAL_THEME_CSS);
  expect(new TextDecoder().decode(zip['assets/accessibility-mark.svg'])).toBe(ASSET_SVG);
  expect(new TextDecoder().decode(zip['.marprc.yml'])).toBe('themeSet: ./themes\nhtml: false\n');

  const manifest = JSON.parse(new TextDecoder().decode(zip['manifest.json'])) as {
    scope: string;
    sourceBytes: number;
    themePaths: { name: string; path: string }[];
    assets: { path: string }[];
    unbundledReferences: string[];
    privacy: string;
  };
  expect(manifest.scope).toBe('authoring');
  expect(manifest.sourceBytes).toBe(new TextEncoder().encode(SOURCE).length);
  expect(manifest.themePaths).toEqual([expect.objectContaining({ name: 'project-browser', path: 'themes/project-browser.css' })]);
  expect(manifest.assets).toEqual([expect.objectContaining({ path: 'assets/accessibility-mark.svg' })]);
  expect(manifest.unbundledReferences).toEqual([]);
  expect(manifest.privacy).toContain('Exact Markdown source is included');
  expect(JSON.parse(new TextDecoder().decode(zip['.vscode/settings.json']))).toEqual({
    'markdown.marp.themes': ['./themes/project-browser.css'],
  });
  const readme = new TextDecoder().decode(zip['README.md']);
  expect(readme).toContain('@marp-team/marp-cli@4.5.1');
  expect(readme).toContain('Marp Core 5.1.0');
  expect(readme).toContain('curated MathJax + Shiki setup');
  expect(readme).toContain('--theme-set ./themes');
  expect(readme).toContain('.marprc.yml');
  expect(readme).toContain('private authoring material');
  expect(readme).not.toContain('PROJECT_NOTES_SENTINEL');
  expect(await editor.inputValue()).toBe(SOURCE);
  await expect(dialog.getByRole('status')).toContainText('with 1 local asset and 1 theme file.');
  await expect(dialog.getByRole('status')).not.toContainText('Not included');

  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('details.file-menu summary')).toBeFocused();
  expect(await editor.inputValue()).toBe(SOURCE);
});

test('Authoring project warns about unselected relative assets and never rewrites exact source', async ({ page }) => {
  const source = [
    '---',
    'marp: true',
    'theme: default',
    'title: Missing project asset',
    'date: 2026-04-03',
    '---',
    '',
    '# Missing project asset',
    '',
    'A slide with ![Missing image](images/missing.png).',
    '',
    '<!-- notes: MISSING_PROJECT_NOTE -->',
  ].join('\n');
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(source);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });

  const dialog = await openProject(page);
  await dialog.getByRole('checkbox', { name: /I understand this authoring project includes exact private source and notes/ }).check();
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save authoring project (.zip)', exact: true }).click();
  const download = await downloadPromise;
  const path = await download.path();
  const zip = readZip(new Uint8Array(await readFile(path as string)));
  expect(Object.keys(zip).sort()).toEqual(['.marprc.yml', 'README.md', 'deck.md', 'manifest.json']);
  expect(new TextDecoder().decode(zip['.marprc.yml'])).toBe('html: false\n');
  expect(new TextDecoder().decode(zip['deck.md'])).toBe(source);
  const manifest = JSON.parse(new TextDecoder().decode(zip['manifest.json'])) as { unbundledReferences: string[]; themeWarning: string | null };
  expect(manifest.unbundledReferences).toEqual(['images/missing.png']);
  expect(manifest.themeWarning).toBeNull();
  await expect(dialog.getByRole('status')).toContainText('Not included: images/missing.png.');
  await expect(dialog.getByRole('status')).toContainText('0 local assets and 0 theme files.');
  expect(await editor.inputValue()).toBe(source);
});

test('Authoring project reports unsafe asset selections without changing the deck', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  const before = await editor.inputValue();
  const dialog = await openProject(page);
  await dialog.getByRole('checkbox', { name: /I understand this authoring project includes exact private source and notes/ }).check();
  await dialog.getByLabel('Local assets to include (optional)').setInputFiles({
    name: 'script.js',
    mimeType: 'text/javascript',
    buffer: Buffer.from('console.log("not an asset")'),
  });
  await dialog.getByRole('button', { name: 'Save authoring project (.zip)', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('not a supported image, font, audio or video asset');
  await expect(dialog.getByRole('status')).toHaveText('');
  expect(await editor.inputValue()).toBe(before);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('details.file-menu summary')).toBeFocused();
});
