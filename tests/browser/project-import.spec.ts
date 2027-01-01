import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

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

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Authoring project import warns about unapplied assets, registers its theme and preserves exact source', async ({ page }) => {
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
  await expect(dialog).toContainText('asset files are not imported yet');
  await expect(dialog).toContainText('assets/import-mark.svg');
  await expect(dialog).toContainText('themes/import-browser.css');
  await expect(dialog.getByRole('group', { name: 'Preview of archived Markdown source' })).toContainText('PROJECT_IMPORT_PRIVATE_NOTES');
  const apply = dialog.getByRole('button', { name: 'Apply imported project', exact: true });
  const consent = dialog.getByRole('checkbox', { name: /I understand that 1 local asset file will not be imported/ });
  await expect(apply).toBeDisabled();
  await expect(consent).not.toBeChecked();

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  await consent.check();
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue(PROJECT_SOURCE);
  await expect(page.getByRole('alert')).toContainText('Imported');
  await expect(page.getByRole('alert')).toContainText('theme file registered');
  await expect(page.getByRole('alert')).toContainText('1 local asset was not imported');

  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect.poll(() => frame.locator('section').first().evaluate(element =>
    getComputedStyle(element).getPropertyValue('--import-browser-marker').trim(),
  )).toBe('#13579b');

  const reopened = await openDesign(page);
  await expect(reopened.getByRole('list', { name: 'Registered local themes' })).toContainText('import-browser');
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(reopened).toBeHidden();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveValue(before);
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
  await expect(dialog).toContainText('Exact Markdown and local theme CSS will be imported.');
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
