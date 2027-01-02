import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const LOCAL_THEME_CSS = `/* @theme import-browser
 * @author Import Test Author
 * @license MIT
 */
@import 'default';
section {
  --import-browser-marker: #13579b;
}
`;
const ASSET_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><title>Import mark</title><rect width="10" height="10"/></svg>';
const PROJECT_SOURCE = [
  '---',
  'marp: true',
  'theme: import-browser',
  'title: Import export round trip',
  'date: 2026-05-02',
  'lang: en',
  '---',
  '',
  '# Import export round trip',
  '',
  'A slide with ![Import mark](assets/import-mark.svg).',
  '',
  '<!-- notes: PROJECT_IMPORT_PRIVATE_NOTES -->',
].join('\n');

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

async function importTheme(page: Page): Promise<void> {
  const dialog = await openDesign(page);
  await dialog.getByLabel('Import theme CSS (.css)').setInputFiles({
    name: 'import-browser.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(dialog.getByRole('status')).toContainText('Registered local theme “import-browser”');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
}

async function removeTheme(page: Page): Promise<void> {
  const dialog = await openDesign(page);
  await dialog.getByRole('button', { name: 'Remove local theme import-browser', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Removed local theme “import-browser”');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
}

async function exportProjectArchive(page: Page, includeAsset: boolean): Promise<{ name: string; buffer: Buffer }> {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Save authoring project…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Authoring project archive' });
  await expect(dialog).toBeVisible();
  if (includeAsset) {
    await dialog.getByLabel('Local assets to include (optional)').setInputFiles({
      name: 'import-mark.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(ASSET_SVG),
    });
  }
  await dialog.getByRole('checkbox', { name: /I understand this authoring project includes exact private source and notes/ }).check();
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save authoring project (.zip)', exact: true }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).toBeTruthy();
  const result = {
    name: download.suggestedFilename(),
    buffer: await readFile(path as string),
  };
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  return result;
}

async function chooseProjectFile(page: Page, payload: { name: string; buffer: Buffer }): Promise<void> {
  await page.locator('details.file-menu summary').click();
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open authoring project (.zip)…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: payload.name,
    mimeType: 'application/zip',
    buffer: payload.buffer,
  });
}

async function projectAssetSetCount(page: Page): Promise<number> {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('marp-live-project-assets');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('asset-sets', 'readonly');
      const count = transaction.objectStore('asset-sets').count();
      count.onerror = () => reject(count.error);
      count.onsuccess = () => {
        database.close();
        resolve(count.result);
      };
    };
  }));
}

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

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Authoring project import stores assets, registers its theme and restores relative images without rewriting source', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(PROJECT_SOURCE);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  await importTheme(page);
  const archive = await exportProjectArchive(page, true);
  await removeTheme(page);

  const before = '# Before import\n\nAn existing draft that must be replaced.\n';
  await editor.fill(before);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });

  await chooseProjectFile(page, archive);
  const dialog = page.getByRole('dialog', { name: 'Review authoring project import' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Review authoring project import' })).toBeFocused();
  await expect(dialog).toContainText(archive.name);
  await expect(dialog).toContainText('assets/import-mark.svg');
  await expect(dialog).toContainText('themes/import-browser.css');
  await expect(dialog).toContainText('archive assets are stored in this browser');
  await expect(dialog.getByRole('group', { name: 'Preview of archived Markdown source' })).toContainText('PROJECT_IMPORT_PRIVATE_NOTES');
  const apply = dialog.getByRole('button', { name: 'Apply imported project', exact: true });

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue(PROJECT_SOURCE);
  await expect(page.getByRole('alert')).toContainText('Imported');
  await expect(page.getByRole('alert')).toContainText('theme file registered');
  await expect(page.getByRole('alert')).toContainText('1 local asset stored in this browser');

  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect.poll(() => frame.locator('section').first().evaluate(element =>
    getComputedStyle(element).getPropertyValue('--import-browser-marker').trim(),
  )).toBe('#13579b');
  await expect.poll(() => frame.locator('section img').first().evaluate(element =>
    (element as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);
  await expect(frame.locator('section img').first()).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);

  const reopened = await openDesign(page);
  await expect(reopened.getByRole('list', { name: 'Registered local themes' })).toContainText('import-browser');
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(reopened).toBeHidden();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveValue(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor).toHaveValue(PROJECT_SOURCE);
  await expect.poll(() => frame.locator('section img').first().evaluate(element =>
    (element as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);

  await page.reload();
  await waitForDeck(page);
  await expect(editor).toHaveValue(PROJECT_SOURCE);
  await expect.poll(() => frame.locator('section img').first().evaluate(element =>
    (element as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);

  const [audience] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open audience view', exact: true }).click(),
  ]);
  await expect(audience.locator('.audience-status')).toHaveText(/^Slide \d+ of \d+/, { timeout: 30000 });
  const audienceFrame = audience.frameLocator('iframe.audience-frame');
  await expect.poll(() => audienceFrame.locator('section img').first().evaluate(element =>
    (element as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);
  await expect(audienceFrame.locator('section img').first()).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
  await audience.close();

  const [presenter] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open presenter view', exact: true }).click(),
  ]);
  await expect(presenter.locator('.presenter-status')).toHaveText(/^Slide \d+ of \d+/, { timeout: 30000 });
  const presenterFrame = presenter.frameLocator('iframe[title^="Current slide:"]');
  await expect.poll(() => presenterFrame.locator('section img').first().evaluate(element =>
    (element as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);
  await expect(presenterFrame.locator('section img').first()).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
  await presenter.close();

  await page.locator('details.advanced:not(.file-menu) summary').click();
  await page.getByRole('button', { name: 'Clear all local data…' }).click();
  const clearDialog = page.getByRole('dialog', { name: 'Clear all local data?' });
  await clearDialog.getByRole('button', { name: 'Clear all local data', exact: true }).click();
  await expect(editor).toHaveValue(/^# Marp Live$/m, { timeout: 15000 });
  await waitForDeck(page);
  expect(await page.evaluate(() => localStorage.getItem('marp-live:current-project-assets:v1'))).toBeNull();
  expect(await projectAssetSetCount(page)).toBe(0);
});

test('Authoring project import applies an asset-free exact source without requiring rebasing consent', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  const exactSource = [
    '---',
    'marp: true',
    'theme: default',
    'title: Exact project import',
    'date: 2026-05-03',
    '---',
    '',
    '# Exact project import',
    '',
    'No images, only exact text.',
    '',
    '<!-- notes: EXACT_IMPORT_NOTE -->',
  ].join('\n');
  await editor.fill(exactSource);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  const archive = await exportProjectArchive(page, false);
  await editor.fill('# Replacement target\n');
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });

  await chooseProjectFile(page, archive);
  const dialog = page.getByRole('dialog', { name: 'Review authoring project import' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Exact Markdown will be applied unchanged.');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  const apply = dialog.getByRole('button', { name: 'Apply imported project', exact: true });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue(exactSource);
  await expect(page.getByRole('alert')).toContainText('exact Markdown applied');
  await expect(page.getByRole('alert')).toContainText('Imported');
});

test('Unreadable project archives announce an error and leave the current source unchanged', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  const before = await editor.inputValue();
  await chooseProjectFile(page, {
    name: 'broken.zip',
    buffer: Buffer.from([1, 2, 3, 4]),
  });
  await expect(page.getByRole('alert')).toContainText('ZIP');
  await expect(page.getByRole('dialog', { name: 'Review authoring project import' })).toHaveCount(0);
  expect(await editor.inputValue()).toBe(before);
});

test('Authoring project folder import reads supported local files and resolves relative images', async ({ page }) => {
  const folder = path.resolve('tests/fixtures/compatibility/project');
  await page.locator('input[webkitdirectory]').setInputFiles(folder);
  const dialog = page.getByRole('dialog', { name: 'Review authoring project import' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('deck.md');
  await expect(dialog).toContainText('theme.css');
  await expect(dialog).toContainText('assets/accessibility-mark.svg');
  await expect(dialog.getByRole('button', { name: 'Apply imported project', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Apply imported project', exact: true }).click();
  await expect(dialog).toBeHidden();

  const source = await readFile(path.join(folder, 'deck.md'), 'utf8');
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await expect(editor).toHaveValue(source);
  await expect(page.getByRole('alert')).toContainText('Imported');
  await expect(page.getByRole('alert')).toContainText('1 local asset stored in this browser');
  await waitForDeck(page);
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section img').first()).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
  expect(await projectAssetSetCount(page)).toBe(1);

  await page.locator('input[webkitdirectory]').setInputFiles(folder);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Apply imported project', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Apply imported project', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('1 local asset stored in this browser');
  expect(await projectAssetSetCount(page)).toBe(1);

  const [audience] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open audience view', exact: true }).click(),
  ]);
  await expect(audience.locator('.audience-status')).toHaveText(/^Slide \d+ of \d+/, { timeout: 30000 });
  await audience.close();

  await page.locator('input[webkitdirectory]').setInputFiles(folder);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Apply imported project', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Apply imported project', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await projectAssetSetCount(page)).toBe(2);
});

test('Authoring project import resolves theme-relative assets and exports stored assets without rewriting theme CSS', async ({ page }) => {
  const folder = path.resolve('tests/fixtures/compatibility/theme-assets');
  await page.locator('input[webkitdirectory]').setInputFiles(folder);
  const dialog = page.getByRole('dialog', { name: 'Review authoring project import' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('themes/asset-fixture.css');
  await expect(dialog).toContainText('assets/accessibility-mark.svg');
  await expect(dialog.getByRole('button', { name: 'Apply imported project', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Apply imported project', exact: true }).click();
  await expect(dialog).toBeHidden();

  const source = await readFile(path.join(folder, 'deck.md'), 'utf8');
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await expect(editor).toHaveValue(source);
  await expect(page.getByRole('alert')).toContainText('1 local asset stored in this browser');
  await waitForDeck(page);
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1')).toHaveText('Theme asset fixture', { timeout: 30000 });
  await expect(frame.locator('section').first()).toHaveAttribute('data-theme', 'asset-fixture');
  expect(await frame.locator('section').first().evaluate(element => getComputedStyle(element).backgroundImage))
    .toContain('data:image/svg+xml;base64,');

  await page.locator('details.file-menu summary').click();
  const htmlDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export audience HTML (.html)', exact: true }).click();
  const htmlDownload = await htmlDownloadPromise;
  const exportedHtml = await readFile(await htmlDownload.path() as string, 'utf8');
  expect(exportedHtml).toContain('data:image/svg+xml;base64,');
  expect(exportedHtml).not.toContain("url('../assets/accessibility-mark.svg')");

  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Save authoring project…', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Authoring project archive' });
  await expect(exportDialog).toBeVisible();
  await expect(exportDialog).toContainText('1 stored project asset from the current browser project will be included automatically');
  await exportDialog.getByLabel(/I understand this authoring project/).check();
  const downloadPromise = page.waitForEvent('download');
  await exportDialog.getByRole('button', { name: 'Save authoring project (.zip)' }).click();
  const download = await downloadPromise;
  const zip = readZip(new Uint8Array(await readFile(await download.path() as string)));
  const themeCss = await readFile(path.join(folder, 'themes', 'asset-fixture.css'), 'utf8');
  const asset = await readFile(path.join(folder, 'assets', 'accessibility-mark.svg'));
  expect(new TextDecoder().decode(zip['themes/asset-fixture.css'])).toBe(themeCss);
  expect(new TextDecoder().decode(zip['assets/accessibility-mark.svg'])).toBe(asset.toString('utf8'));
  expect(new TextDecoder().decode(zip['deck.md'])).toBe(source);
  expect(new TextDecoder().decode(zip['.marprc.yml'])).toBe('themeSet: ./themes\nhtml: false\n');
  const manifest = JSON.parse(new TextDecoder().decode(zip['manifest.json'])) as {
    assets: { path: string }[];
    unbundledReferences: string[];
  };
  expect(manifest.assets).toEqual([expect.objectContaining({ path: 'assets/accessibility-mark.svg' })]);
  expect(manifest.unbundledReferences).toEqual([]);
});
