import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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
  const theme = dialog.getByLabel('Theme');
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
  await dialog.getByLabel('Theme').selectOption('gaia');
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
  const theme = dialog.getByLabel('Theme');
  await expect(theme).toHaveValue('partner-theme');
  await expect(theme.locator('option')).toContainText(['partner-theme']);
  await expect(dialog.getByRole('button', { name: 'Apply design', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(input).toHaveValue(custom);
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
