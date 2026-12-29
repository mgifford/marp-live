import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function openLayoutDialog(page: Page) {
  await page.locator('details.advanced:not(.file-menu) > summary').click();
  const open = page.getByRole('button', { name: 'Check slide layout…', exact: true });
  await expect(open).toBeEnabled({ timeout: 20000 });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Slide layout check' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const CLEAN_DECK = [
  '# Clean slide',
  '',
  'A short paragraph that leaves plenty of room.',
  '',
  '- First point',
  '- Second point',
  '',
  '---',
  '',
  '# Second clean slide',
  '',
  'A second page of short content.',
].join('\n');

const OVERFLOW_DECK = [
  '# Overflowing slide',
  '',
  ...Array.from({ length: 30 }, (_, index) =>
    `Paragraph ${index + 1}: This is a deliberately long sentence intended to push content beyond the bottom of a 16:9 slide and keep going for several lines of text.`),
].join('\n\n');

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Slide layout check reports clean geometry and returns focus to the Advanced menu', async ({ page }) => {
  const input = await editor(page);
  await input.fill(CLEAN_DECK);
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 2$/, { timeout: 20000 });
  const dialog = await openLayoutDialog(page);
  await expect(dialog.getByRole('heading', { name: 'Slide layout check' })).toBeFocused();
  await expect(dialog.getByRole('status')).toContainText('No geometry warnings found in 2 measured slides.', { timeout: 10000 });
  await expect(dialog).toContainText('actual scroll and content-box bounds');
  await expect(dialog).toContainText('never changes, shrinks or clips');
  await expect(dialog).toContainText('layout heuristic, not a correctness check');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('details.advanced:not(.file-menu) > summary')).toBeFocused();
  await expect(input).toHaveValue(CLEAN_DECK);
});

test('Slide layout check reports rendered overflow as a heuristic and lets the author navigate without editing', async ({ page }) => {
  const input = await editor(page);
  await input.fill(OVERFLOW_DECK);
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 1$/, { timeout: 20000 });
  const dialog = await openLayoutDialog(page);
  await expect(dialog.getByRole('status')).toContainText('1 geometry warning across 1 slide.', { timeout: 10000 });
  await expect(dialog.locator('.layout-warnings')).toContainText('Slide 1: Overflowing slide — Overflow');
  await expect(dialog.locator('.layout-warnings')).toContainText('Content extends beyond the slide:');
  await expect(dialog.locator('.layout-warnings')).toContainText(/\d+px of rendered content in a 720px-high slide/);
  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);
  await expect(input).toHaveValue(OVERFLOW_DECK);
  await dialog.getByRole('button', { name: 'Show slide 1', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(OVERFLOW_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1');
});
