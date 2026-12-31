import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DESIGN_SOURCE = [
  '---',
  '# keep this comment',
  'marp: true',
  'theme: default',
  'size: 16:9',
  'customThing: keep',
  '---',
  '',
  '# Original title',
  '',
  'Body text stays unchanged.',
].join('\n');
const LOCAL_THEME_CSS = `/* @theme browser-local
 * @author Test Author
 * @license MIT
 * @size 16:9 1280px 720px
 */
@import 'default';
section {
  --browser-local-marker: #13579b;
}
`;

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function openDesign(page: Page) {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Deck design…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deck design' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Deck design previews real Marp theme changes and applies one undoable source edit', async ({ page }) => {
  const input = await editor(page);
  await input.fill(DESIGN_SOURCE);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });

  let dialog = await openDesign(page);
  const theme = dialog.getByLabel('Theme', { exact: true });
  await expect(theme).toBeFocused();
  await expect(theme.locator('option')).toHaveText(['default', 'gaia', 'uncover']);
  await expect(theme).toHaveValue('default');
  const size = dialog.getByLabel('Slide size');
  await expect(size).toHaveValue('16:9');
  await expect(size.locator('option')).toContainText(['Theme default', '16:9 (1280 × 720)', '4:3 (960 × 720)']);
  const pagination = dialog.getByLabel('Slide numbers');
  await expect(pagination).toHaveValue('inherit');
  const apply = dialog.getByRole('button', { name: 'Apply design', exact: true });
  await expect(apply).toBeDisabled();

  await theme.selectOption('gaia');
  await expect(dialog.locator('.design-diff')).toBeVisible();
  await expect(dialog.locator('.design-diff')).toContainText('- theme: default');
  await expect(dialog.locator('.design-diff')).toContainText('+ theme: gaia');
  await size.selectOption('4:3');
  await pagination.selectOption('on');
  await expect(dialog.locator('.design-diff')).toContainText('+ size: 4:3');
  await expect(dialog.locator('.design-diff')).toContainText('+ paginate: true');
  await expect(apply).toBeEnabled();
  await expect(input).toHaveValue(DESIGN_SOURCE);

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('details.file-menu > summary')).toBeFocused();
  await expect(input).toHaveValue(DESIGN_SOURCE);

  dialog = await openDesign(page);
  await dialog.getByLabel('Theme', { exact: true }).selectOption('gaia');
  await dialog.getByLabel('Slide size').selectOption('4:3');
  await dialog.getByLabel('Slide numbers').selectOption('on');
  await dialog.getByRole('button', { name: 'Apply design', exact: true }).click();
  await expect(dialog).toBeHidden();

  const changed = await input.inputValue();
  expect(changed).toContain('# keep this comment');
  expect(changed).toContain('customThing: keep');
  expect(changed).toContain('theme: gaia');
  expect(changed).toContain('size: 4:3');
  expect(changed).toContain('paginate: true');
  expect(changed).toContain('# Original title');
  expect(changed).toContain('Body text stays unchanged.');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(DESIGN_SOURCE);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(input).toHaveValue(changed);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(changed);
});

test('Deck design rejects malformed YAML and preserves an unknown theme name without changing it', async ({ page }) => {
  const input = await editor(page);
  const malformed = '---\ntheme: [broken\n---\n# Keep this deck';
  await input.fill(malformed);
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Deck design…', exact: true }).click();
  await expect(page.locator('.draft-banner--error')).toContainText('not valid YAML');
  await expect(page.getByRole('dialog', { name: 'Deck design' })).toHaveCount(0);
  await expect(input).toHaveValue(malformed);

  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  const custom = '---\nmarp: true\ntheme: partner-theme\n---\n\n# Partner theme stay';
  await input.fill(custom);
  const dialog = await openDesign(page);
  const theme = dialog.getByLabel('Theme', { exact: true });
  await expect(theme).toHaveValue('partner-theme');
  await expect(theme.locator('option')).toContainText(['partner-theme']);
  await expect(dialog.getByRole('button', { name: 'Apply design', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(input).toHaveValue(custom);
});

test('Local theme CSS imports into the design picker, renders, persists for the session and removes without rewriting source', async ({ page }) => {
  const input = await editor(page);
  const dialog = await openDesign(page);
  const fileInput = dialog.getByLabel('Import theme CSS (.css)');
  await expect(fileInput).toHaveAttribute('accept', '.css,text/css');
  await fileInput.setInputFiles({
    name: 'browser-local.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });

  await expect(dialog.getByRole('status')).toHaveText('Registered local theme “browser-local”. Select it in the Theme list.');
  const localList = dialog.getByRole('list', { name: 'Registered local themes' });
  await expect(localList).toContainText('browser-local');
  await expect(localList).toContainText('Author: Test Author. License: MIT.');
  await expect(localList).toContainText('Imports: default.');
  await expect(localList).toContainText('Sizes: 16:9');

  const theme = dialog.getByLabel('Theme', { exact: true });
  await expect(theme.locator('option[value="browser-local"]')).toHaveText('browser-local (local)');
  await expect(dialog.getByLabel('Slide size').locator('option')).toContainText(['Theme default', '16:9 (1280 × 720)']);
  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  await theme.selectOption('browser-local');
  await dialog.getByRole('button', { name: 'Apply design', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await input.inputValue()).toContain('theme: browser-local');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const marker = () => frame.locator('section').first().evaluate(element =>
    getComputedStyle(element).getPropertyValue('--browser-local-marker').trim(),
  );
  await expect.poll(marker).toBe('#13579b');

  const reopened = await openDesign(page);
  await expect(reopened.getByRole('list', { name: 'Registered local themes' })).toContainText('browser-local');
  await expect(reopened.getByLabel('Theme', { exact: true })).toHaveValue('browser-local');
  await reopened.getByRole('button', { name: 'Remove local theme browser-local', exact: true }).click();
  await expect(reopened.getByRole('status')).toContainText('Removed local theme “browser-local”.');
  await expect(reopened.getByRole('list', { name: 'Registered local themes' })).toHaveCount(0);
  await expect(reopened.getByLabel('Theme', { exact: true })).toHaveValue('browser-local');
  await expect(reopened.getByLabel('Theme', { exact: true }).locator('option[value="browser-local"]')).toHaveText('browser-local');
  await expect(reopened.getByLabel('Import theme CSS (.css)')).toBeFocused();
  expect(await input.inputValue()).toContain('theme: browser-local');
  await expect.poll(marker).toBe('');

  await reopened.getByLabel('Import theme CSS (.css)').setInputFiles({
    name: 'browser-local.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(reopened.getByRole('status')).toContainText('Registered local theme “browser-local”');
  await expect.poll(marker).toBe('#13579b');
  expect(await input.inputValue()).toContain('theme: browser-local');
});

test('Local theme CSS errors are announced, associated with the file input and recoverable', async ({ page }) => {
  const dialog = await openDesign(page);
  const fileInput = dialog.getByLabel('Import theme CSS (.css)');
  await fileInput.setInputFiles({
    name: 'remote-theme.css',
    mimeType: 'text/css',
    buffer: Buffer.from(
      "/* @theme remote-test */\nsection { background: url('https://example.com/background.png'); }",
    ),
  });
  await expect(dialog.getByRole('alert')).toContainText('remote resources, which are blocked');
  await expect(dialog.getByRole('status')).toHaveText('');
  await expect(fileInput).toHaveAttribute('aria-invalid', 'true');
  await expect(fileInput).toHaveAttribute('aria-describedby', /local-theme-import-error/);
  await expect(dialog.getByRole('list', { name: 'Registered local themes' })).toHaveCount(0);

  await fileInput.setInputFiles({
    name: 'browser-local.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(dialog.getByRole('status')).toContainText('Registered local theme “browser-local”');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(fileInput).not.toHaveAttribute('aria-invalid', 'true');
  expect(await fileInput.getAttribute('aria-describedby')).not.toContain('local-theme-import-error');
});

test('Local themes persist across reload, load in the audience window, and removal stays removed', async ({ page }) => {
  const input = await editor(page);
  let dialog = await openDesign(page);
  await dialog.getByLabel('Import theme CSS (.css)').setInputFiles({
    name: 'browser-local.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(dialog.getByRole('status')).toContainText('Registered local theme “browser-local”');
  await dialog.getByLabel('Theme', { exact: true }).selectOption('browser-local');
  await dialog.getByRole('button', { name: 'Apply design', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await input.inputValue()).toContain('theme: browser-local');

  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const marker = () => frame.locator('section').first().evaluate(element =>
    getComputedStyle(element).getPropertyValue('--browser-local-marker').trim(),
  );
  await expect.poll(marker).toBe('#13579b');

  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open audience view', exact: true }).click(),
  ]);
  await expect(popup.locator('.audience-status')).toHaveText(/^Slide \d+ of \d+/, { timeout: 30000 });
  const audienceFrame = popup.frameLocator('iframe.audience-frame');
  const audienceMarker = () => audienceFrame.locator('section').first().evaluate(element =>
    getComputedStyle(element).getPropertyValue('--browser-local-marker').trim(),
  );
  await expect.poll(audienceMarker).toBe('#13579b');
  await popup.close();

  await page.reload();
  await waitForDeck(page);
  await expect.poll(marker).toBe('#13579b');

  dialog = await openDesign(page);
  const theme = dialog.getByLabel('Theme', { exact: true });
  await expect(theme.locator('option[value="browser-local"]')).toHaveText('browser-local (local)');
  await expect(dialog.getByRole('list', { name: 'Registered local themes' })).toContainText('browser-local');
  await dialog.getByRole('button', { name: 'Remove local theme browser-local', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Removed local theme “browser-local”');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  expect(await input.inputValue()).toContain('theme: browser-local');
  await expect.poll(marker).toBe('');

  await page.reload();
  await waitForDeck(page);
  await expect.poll(marker).toBe('');
  dialog = await openDesign(page);
  await expect(dialog.getByRole('list', { name: 'Registered local themes' })).toHaveCount(0);
  await expect(dialog.getByLabel('Theme', { exact: true })).toHaveValue('browser-local');
});

test('Local theme CSS exports exact source with an identifiable filename', async ({ page }) => {
  const dialog = await openDesign(page);
  await dialog.getByLabel('Import theme CSS (.css)').setInputFiles({
    name: 'browser-local.css',
    mimeType: 'text/css',
    buffer: Buffer.from(LOCAL_THEME_CSS),
  });
  await expect(dialog.getByRole('status')).toContainText('Registered local theme “browser-local”');

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save CSS for local theme browser-local', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('browser-local.css');
  const path = await download.path();
  expect(path).toBeTruthy();
  expect(await readFile(path as string, 'utf8')).toBe(LOCAL_THEME_CSS);
  await expect(dialog.getByRole('status')).toHaveText('Downloaded “browser-local” as browser-local.css.');
});

test('Templates menu exposes native Markdown templates and inserts an undoable block', async ({ page }) => {
  const input = await editor(page);
  await input.fill('# Base slide\n\nExisting content.');
  const before = await input.inputValue();
  const templates = page.locator('details.editor-menu > summary').filter({ hasText: 'Templates' });
  await templates.click();
  const panel = page.locator('details.editor-menu[open] .editor-menu-panel');
  await expect(panel.getByRole('button')).toHaveText([
    'Title slide', 'Section heading', 'Standard content', 'Text + image', 'Two-column layout',
    'Comparison table', 'Quote', 'Callout', 'Chart or diagram', 'Code example', 'Math example',
    'References', 'Closing slide',
  ]);
  await panel.getByRole('button', { name: 'Quote', exact: true }).click();
  const quoted = await input.inputValue();
  expect(quoted).toContain('> A short quotation that supports your message.');
  expect(quoted).toContain('— Attribution');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(before);
  await templates.click();
  await panel.getByRole('button', { name: 'Chart or diagram', exact: true }).click();
  const chart = await input.inputValue();
  expect(chart).toContain('```mermaid');
  expect(chart).toContain('accTitle: Two-step process');
  expect(chart).toContain('accDescr: The first step leads to the second.');
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/);
});
