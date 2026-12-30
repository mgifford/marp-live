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


test('Review header summary is visible before opening support and opens focused review content', async ({ page }) => {
  const entry = page.getByRole('button', { name: /^Review / });
  await expect(entry).toContainText('No active findings', { timeout: 10000 });
  await expect(page.locator('#contrast-warning')).toHaveCount(0);
  await expect(page.locator('#support-pane')).toBeHidden();
  expect(await entry.getAttribute('aria-live')).toBeNull();
  await expect(entry).toHaveAttribute('aria-expanded', 'false');

  const input = await editor(page);
  await input.fill(REVIEW_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 2', { timeout: 20000 });
  await expect(entry).toContainText('3 active · 0 errors · 3 warnings · 2 heuristics', { timeout: 10000 });
  await expect(page.locator('#support-pane')).toBeHidden();
  await entry.click();
  await expect(page.locator('#support-pane')).toBeVisible();
  const heading = page.getByRole('heading', { name: 'Review findings', exact: true });
  await expect(heading).toBeFocused();
  await expect(entry).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#support-pane .review-summary')).not.toHaveAttribute('role');
});

test('Review header summary opens the focused review heading at a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const entry = page.getByRole('button', { name: /^Review / });
  await entry.click();
  await expect(page.getByRole('heading', { name: 'Review findings', exact: true })).toBeFocused();
  await expect(page.locator('#support-pane')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const review = page.locator('#support-pane .review-section');
  await expect(review).toBeVisible();
  await expect(review.getByText('Preparing review findings…')).toBeVisible();
  await expect(review.locator('.review-summary')).toContainText('active', { timeout: 30000 });
});

const REPAIR_HEADING_SOURCE = ['---', 'marp: true', 'lang: en', '---', '# Slide', '', '### Deeper'].join('\n');

test('Preview fix shows a before/after source diff, Cancel restores focus, and Apply is one undoable edit', async ({ page }) => {
  const input = await editor(page);
  await input.fill(REPAIR_HEADING_SOURCE);
  const review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('1 active finding', { timeout: 10000 });
  const finding = review.locator('.review-finding').filter({ hasText: 'Heading jumps from H1 to H3' });
  const trigger = finding.getByRole('button', { name: /Preview fix/ });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Preview suggested fix' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Preview suggested fix' })).toBeFocused();
  await expect(dialog).toContainText('Change this heading from H3 to H2');
  await expect(dialog).toContainText('This changes only the leading hashes');
  await expect(dialog.locator('.migration-diff')).toContainText('- ### Deeper');
  await expect(dialog.locator('.migration-diff')).toContainText('+ ## Deeper');
  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(input).toHaveValue(REPAIR_HEADING_SOURCE);

  await trigger.click();
  await dialog.getByRole('button', { name: 'Apply fix', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(input).toBeFocused();
  const fixed = await input.inputValue();
  expect(fixed).toBe(REPAIR_HEADING_SOURCE.replace('### Deeper', '## Deeper'));
  await expect(review.locator('.review-summary')).toContainText('No active review findings', { timeout: 10000 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(REPAIR_HEADING_SOURCE);
  await expect(review.locator('.review-summary')).toContainText('1 active finding', { timeout: 10000 });
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(input).toHaveValue(fixed);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(fixed);
});

test('Editable link-text repair validates input, previews the replacement and changes only the link label', async ({ page }) => {
  const input = await editor(page);
  const source = '---\nmarp: true\nlang: en\n---\n# Links\n\n[click here](https://example.com/guide)';
  await input.fill(source);
  const review = await showSupport(page);
  const finding = review.locator('.review-finding').filter({ hasText: 'Link text “click here” is generic' });
  await finding.getByRole('button', { name: /Preview fix/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Preview suggested fix' });
  const field = dialog.getByLabel('Link text');
  await expect(field).toHaveValue('Read the guide');
  await expect(dialog.locator('.migration-diff')).toContainText('+ [Read the guide](https://example.com/guide)');
  await field.fill('');
  await expect(dialog.getByRole('alert')).toContainText('Enter text that names the destination or action');
  await expect(dialog.getByRole('button', { name: 'Apply fix', exact: true })).toBeDisabled();
  await field.fill('Read the accessibility guide');
  await expect(dialog.locator('.migration-diff')).toContainText('+ [Read the accessibility guide](https://example.com/guide)');
  await dialog.getByRole('button', { name: 'Apply fix', exact: true }).click();
  await expect(input).toHaveValue(source.replace('click here', 'Read the accessibility guide'));
  await expect(input).toBeFocused();
  await expect(review.locator('.review-summary')).toContainText('No active review findings', { timeout: 10000 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(source);
});

test('An empty image alt needs an authored description before its repair can be applied', async ({ page }) => {
  const input = await editor(page);
  const source = '---\nmarp: true\nlang: en\n---\n# Images\n\n![](https://example.com/photo.png)';
  await input.fill(source);
  const review = await showSupport(page);
  const finding = review.locator('.review-finding').filter({ hasText: 'Image has no text alternative' });
  await finding.getByRole('button', { name: /Preview fix/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Preview suggested fix' });
  const field = dialog.getByLabel('Image alt text');
  const apply = dialog.getByRole('button', { name: 'Apply fix', exact: true });
  await expect(field).toHaveValue('');
  await expect(apply).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('Enter text that describes what the image contributes');
  await field.fill('A red bridge at sunset');
  await expect(dialog.locator('.migration-diff')).toContainText('+ ![A red bridge at sunset](https://example.com/photo.png)');
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(input).toHaveValue(source.replace('![]', '![A red bridge at sunset]'));
  await expect(review.locator('.review-summary')).toContainText('No active review findings', { timeout: 10000 });
});

test('Contrast heuristic warns on a solid low-contrast slide and sends Go to source to its heading', async ({ page }) => {
  const input = await editor(page);
  const source = [
    '---', 'marp: true', 'lang: en', 'style: |',
    '  section, section * { color: #222 !important; }',
    '  section { background: #111 !important; }',
    '---', '# Low contrast title', '', 'Body text for this slide.',
  ].join('\n');
  await input.fill(source);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  const banner = page.locator('aside[aria-label="Contrast check"]');
  await expect(banner).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#contrast-warning')).toContainText('Contrast warning: sampled text is below WCAG 2.2 AA');
  await expect(page.locator('#contrast-warning')).toContainText('Light — enhanced contrast (AAA target)');
  await expect(page.locator('#contrast-warning')).toContainText('Dark — enhanced contrast (AAA target)');
  await expect(page.getByRole('button', { name: 'Present fullscreen', exact: true })).toHaveAttribute('aria-describedby', 'contrast-warning');
  await banner.getByRole('button', { name: 'Open Review findings', exact: true }).click();
  const review = page.locator('#support-pane .review-section');
  await expect(review.getByRole('heading', { name: 'Review findings', exact: true })).toBeVisible();
  const finding = review.locator('.review-finding').filter({ hasText: 'Text contrast below the WCAG 2.2 AA sampled threshold' });
  await expect(finding).toContainText('Heuristic — needs review', { timeout: 10000 });
  await expect(finding).toContainText('computed-style sample');
  await expect(finding).toContainText('4.5:1');
  await finding.getByRole('button', { name: /Go to source/ }).click();
  await expect(input).toBeFocused();
  const caret = await input.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;
  });
  expect(caret).toBe(source.split('\n').indexOf('# Low contrast title'));
  await expect(input).toHaveValue(source);
});

test('Contrast heuristic reports gradient/image uncertainty instead of claiming a pass', async ({ page }) => {
  const input = await editor(page);
  const source = [
    '---', 'marp: true', 'lang: en', 'style: |',
    '  section { background: linear-gradient(135deg, #ffffff, #eeeeee); color: #333333; }',
    '---', '# Gradient title', '', 'Body text on a gradient background.',
  ].join('\n');
  await input.fill(source);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  await expect(page.locator('#contrast-warning')).toContainText('Contrast needs manual review', { timeout: 10000 });
  const review = await showSupport(page);
  const finding = review.locator('.review-finding').filter({ hasText: 'Contrast cannot be verified automatically' });
  await expect(finding).toContainText('Heuristic — needs review', { timeout: 10000 });
  await expect(finding).toContainText('reported as uncertainty rather than a pass');
  await expect(finding).toContainText('gradient');
  await expect(review.locator('.review-finding').filter({ hasText: 'Text contrast below the WCAG 2.2 AA sampled threshold' })).toHaveCount(0);
});


test('Starter deck is a clean five-slide native example with language, notes and an accessible image', async ({ page }) => {
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 5');
  const input = await editor(page);
  const starter = await input.inputValue();
  expect(starter).toContain('lang: en');
  expect(starter).toContain('theme: default');
  expect(starter).toContain('paginate: true');
  expect(starter).not.toContain('style: |');
  await expect(page.getByRole('button', { name: /^Review No active findings/ })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#support-pane')).toBeHidden();
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('#slide-position')).toHaveText('Slide 3 of 5');
  const image = frame.locator('svg.active img');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('alt', 'A three-step path: Write, Review, Present');
  await expect(frame.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('#slide-position')).toHaveText('Slide 4 of 5');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('#slide-position')).toHaveText('Slide 5 of 5');
  const review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('No active review findings for this render.', { timeout: 10000 });
});

test('Heading order starts at H1 and leaves missing-space hashes as plain text', async ({ page }) => {
  const input = await editor(page);
  const source = '---\nmarp: true\nlang: en\n---\nwhat will happen here\n## testing\nfishing fly\n# bigger\n#### jumping\n#####asdfewf';
  await input.fill(source);
  const review = await showSupport(page);
  await expect(review.locator('.review-summary')).toContainText('2 active findings', { timeout: 10000 });
  await expect(review.locator('.review-summary')).toContainText('2 heuristics');
  const firstFinding = review.locator('.review-finding').filter({ hasText: 'First heading is H2 instead of H1' });
  await expect(firstFinding).toContainText('Heuristic — needs review');
  await expect(firstFinding).toContainText('Warning');
  await expect(review.locator('.review-finding').filter({ hasText: 'Heading jumps from H1 to H4' })).toBeVisible();
  await expect(review.locator('.review-finding').filter({ hasText: 'asdfewf' })).toHaveCount(0);

  const preview = page.frameLocator('iframe[title="Slide preview"]');
  await expect(preview.locator('p').filter({ hasText: '#####asdfewf' })).toHaveCount(1);
  await expect(preview.locator('h5')).toHaveCount(0);

  await firstFinding.getByRole('button', { name: /Preview fix/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Preview suggested fix' });
  await expect(dialog).toContainText('Change this heading from H2 to H1');
  await expect(dialog.locator('.migration-diff')).toContainText('- ## testing');
  await expect(dialog.locator('.migration-diff')).toContainText('+ # testing');
  await dialog.getByRole('button', { name: 'Apply fix', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(source.replace('## testing', '# testing'));
  await expect(review.locator('.review-summary')).toContainText('1 active finding', { timeout: 10000 });

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(source);
});
