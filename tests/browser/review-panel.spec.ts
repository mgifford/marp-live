import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const REVIEW_DECK = [
  '---',
  'marp: true',
  'lang: en',
  '---',
  '# First slide',
  '',
  '### Skipped heading',
  '',
  '[click here](https://example.com/guide)',
  '',
  '---',
  '',
  '# Second slide',
  '',
  '![](https://example.com/photo.png)',
  '',
  '![decorative](https://example.com/rule.png)',
].join('\n');

const CLEAN_DECK = '---\nmarp: true\nlang: en-CA\n---\n# Clean slide\n\n## Clear section\n\n[Read the workshop guide](https://example.com/guide)\n\n![A labelled diagram](https://example.com/diagram.png)';

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function showSupport(page: Page) {
  const show = page.getByRole('button', { name: 'Show outline', exact: true });
  if (await show.isVisible()) await show.click();
  const review = page.locator('#support-pane .review-section');
  await expect(review.getByRole('heading', { name: 'Review findings', exact: true })).toBeVisible();
  return review;
}

async function caretLine(page: Page): Promise<number> {
  return editor(page).then(input => input.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;
  }));
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Review panel shows grouped per-slide counts, visible basis/severity and navigates to exact source without edits', async ({ page }) => {
  const input = await editor(page);
  await input.fill(REVIEW_DECK);
  await expect(input).toHaveValue(REVIEW_DECK);
  const review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('3 active findings', { timeout: 10000 });
  await expect(review.locator('.review-summary')).toContainText('across 2 slides');
  await expect(review.locator('.review-summary')).toContainText('0 errors');
  await expect(review.locator('.review-summary')).toContainText('3 warnings');
  await expect(review.locator('.review-summary')).toContainText('2 heuristics');

  await expect(review.locator('.review-group-heading h4')).toHaveText([
    'Slide 1: First slide', 'Slide 2: Second slide',
  ]);
  await expect(review.locator('.review-group-count')).toHaveText(['2 findings', '1 finding']);
  const headingFinding = review.locator('.review-finding').filter({ hasText: 'Heading jumps from H1 to H3' });
  await expect(headingFinding).toContainText('Heuristic — needs review');
  await expect(headingFinding).toContainText('Warning');
  await expect(headingFinding).toContainText('Suggestion:');
  const linkFinding = review.locator('.review-finding').filter({ hasText: 'Link text “click here” is generic' });
  const imageFinding = review.locator('.review-finding').filter({ hasText: 'Image has no text alternative' });
  await expect(linkFinding).toContainText('Heuristic — needs review');
  await expect(imageFinding).toContainText('Detected pattern');
  await expect(review.locator('.review-finding')).toHaveCount(3);
  await expect(review.locator('.review-finding').filter({ hasText: 'rule.png' })).toHaveCount(0);

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  await headingFinding.getByRole('button', { name: /Go to source/ }).click();
  await expect(input).toBeFocused();
  expect(await caretLine(page)).toBe(REVIEW_DECK.split('\n').indexOf('### Skipped heading'));
  await expect(input).toHaveValue(REVIEW_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 2');
});

test('Ignoring a finding persists locally, moves focus to Restore, and can be reversed', async ({ page }) => {
  const input = await editor(page);
  const source = '---\nmarp: true\nlang: en\n---\n# One\n\n[here](https://example.com/guide)';
  await input.fill(source);
  const review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('1 active finding', { timeout: 10000 });
  const finding = review.locator('.review-finding').filter({ hasText: 'Link text “here” is generic' });
  await finding.getByRole('button', { name: /Ignore finding/ }).click();
  await expect(review.locator('.review-summary')).toContainText('No active findings; 1 ignored on this device.');
  await expect(review.locator('.review-ignored')).toContainText('1 ignored');
  const restore = review.getByRole('button', { name: /Restore finding/ });
  await expect(restore).toBeFocused();
  await expect(review.locator('.review-finding')).toHaveCount(0);

  await page.reload();
  await waitForDeck(page);
  const afterReload = await showSupport(page);
  await expect(afterReload.locator('.review-summary')).toContainText('No active findings; 1 ignored on this device.', { timeout: 10000 });
  await afterReload.getByRole('button', { name: /Restore finding/ }).click();
  await expect(afterReload.locator('.review-summary')).toContainText('1 active finding');
  await expect(afterReload.locator('.review-ignored')).toHaveCount(0);
  const ignore = afterReload.getByRole('button', { name: /Ignore finding/ });
  await expect(ignore).toBeFocused();
  await expect(input).toHaveValue(source);
});

test('Review panel has a clean empty state and surfaces malformed metadata as an error finding', async ({ page }) => {
  const input = await editor(page);
  await input.fill(CLEAN_DECK);
  let review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('No active review findings for this render.', { timeout: 10000 });
  await expect(review).toContainText('This does not mean the deck is accessible.');
  await expect(page.getByRole('button', { name: /Go to source/ })).toHaveCount(0);

  await input.fill('---\ntitle: [broken\n---\n# Broken metadata');
  const malformed = await review.locator('.review-finding').filter({ hasText: 'Front matter is not valid YAML' });
  await expect(malformed).toContainText('Error');
  await expect(malformed).toContainText('Detected pattern');
  await expect(malformed).toContainText('Fix the YAML syntax');
  await malformed.getByRole('button', { name: /Go to source/ }).click();
  await expect(input).toBeFocused();
});

test('Review panel reflows in the compact Support tab and its highlighted finding navigates back to the editor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const input = await editor(page);
  await input.fill(REVIEW_DECK);
  await page.getByRole('tab', { name: 'Support', exact: true }).click();
  const review = page.locator('#support-pane .review-section');
  await expect(review.locator('.review-summary')).toContainText('3 active findings', { timeout: 10000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);
  await review.getByRole('button', { name: /Go to source/ }).first().click();
  await expect(page.getByRole('tab', { name: 'Edit', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(REVIEW_DECK);
});

test('Review panel exposes its loading state while the preview chunk is held and then shows the report', async ({ page }) => {
  await page.evaluate(() => {
    const key = 'marp-live:layout:v1';
    const current = JSON.parse(localStorage.getItem(key) ?? '{}');
    current.outlineOpen = true;
    localStorage.setItem(key, JSON.stringify(current));
  });
  await page.route(/\/assets\/Preview-.*\.js$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const review = page.locator('#support-pane .review-section');
  await expect(review).toBeVisible();
  await expect(review.getByText('Preparing review findings…')).toBeVisible();
  await expect(review.locator('.review-summary')).toContainText('active', { timeout: 30000 });
});
