import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading');
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  await (await editor(page)).fill(markdown);
}

async function waitForNextSave(page: Page): Promise<void> {
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', /^(dirty|saving)$/, { timeout: 5000 });
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'saved', { timeout: 10000 });
}

async function openFileMenu(page: Page): Promise<void> {
  const menu = page.locator('details.file-menu');
  if (!(await menu.evaluate(element => (element as HTMLDetailsElement).open))) {
    await menu.locator('summary').click();
  }
}

async function chooseEditorMenu(page: Page, menuLabel: string, actionLabel: string): Promise<void> {
  const summary = page.locator('details.editor-menu > summary').filter({ hasText: menuLabel });
  await summary.click();
  await page.getByRole('button', { name: actionLabel, exact: true }).click();
}

async function selectText(page: Page, text: string): Promise<void> {
  await (await editor(page)).evaluate((element, target) => {
    const textarea = element as HTMLTextAreaElement;
    const start = textarea.value.indexOf(target);
    if (start === -1) throw new Error(`Could not find ${target}`);
    textarea.focus();
    textarea.setSelectionRange(start, start + target.length);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
  }, text);
}

async function selectionText(page: Page): Promise<string> {
  return await (await editor(page)).evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
  });
}

async function collapseSelection(page: Page): Promise<void> {
  await (await editor(page)).evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
}

async function openSettings(page: Page): Promise<ReturnType<Page['getByRole']>> {
  await openFileMenu(page);
  await page.getByRole('button', { name: 'Deck settings…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deck settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Deck settings edits optional metadata, keeps unknown YAML and drives language spellcheck', async ({ page }) => {
  const original = '---\nmarp: true\ntheme: default\ncustomThing: keep-this\n---\n\n# Base title\n\nBody text.\n';
  await fillMarkdown(page, original);
  await waitForNextSave(page);

  const dialog = await openSettings(page);
  await expect(dialog.getByLabel('Deck title', { exact: true })).toBeFocused();
  await dialog.getByLabel('Deck title', { exact: true }).fill('My accessible deck');
  await dialog.getByLabel('Subtitle', { exact: true }).fill('A subtitle');
  await dialog.getByLabel('Display date', { exact: true }).fill('22 March 2026');
  await dialog.getByLabel('Location', { exact: true }).fill('Toronto');
  await dialog.getByLabel('Speakers', { exact: true }).fill('Alice; Bob');
  await dialog.getByLabel('Language (BCP 47)', { exact: true }).fill('not a tag');
  await dialog.getByRole('button', { name: 'Save deck settings' }).click();
  await expect(dialog.locator('.metadata-error')).toContainText('valid BCP 47');
  await expect(dialog.getByLabel('Language (BCP 47)', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog).toBeVisible();
  await expect(await editor(page)).toHaveValue(original);

  await dialog.getByLabel('Language (BCP 47)', { exact: true }).fill('fr-CA');
  await dialog.getByLabel('Presentation length (minutes)', { exact: true }).fill('20');
  await dialog.getByLabel('Closing heading', { exact: true }).fill('Merci');
  await dialog.getByLabel('Closing message', { exact: true }).fill('Merci de votre attention.');
  await dialog.getByLabel('Contact email', { exact: true }).fill('hello@example.com');
  await dialog.getByLabel('Contact URL', { exact: true }).fill('https://example.com');
  await dialog.getByLabel('Presentation URL', { exact: true }).fill('https://example.com/slides');
  await dialog.getByLabel('Social links or handles', { exact: true }).fill('Mastodon @example');
  await dialog.getByLabel('Check spelling in the editor', { exact: true }).uncheck();
  await dialog.getByRole('button', { name: 'Save deck settings' }).click();
  await expect(dialog).toBeHidden();
  await waitForNextSave(page);

  const input = await editor(page);
  const saved = await input.inputValue();
  expect(saved).toContain('title: My accessible deck');
  expect(saved).toContain('subtitle: A subtitle');
  expect(saved).toContain('lang: fr-CA');
  expect(saved).toContain('durationMinutes: 20');
  expect(saved).toContain('closingTitle: Merci');
  expect(saved).toContain('contactEmail: hello@example.com');
  expect(saved).toContain('customThing: keep-this');
  expect(saved).toContain('theme: default');
  expect(saved).toContain('marp: true');
  await expect(page.locator('.deck-title')).toHaveText('My accessible deck');
  await expect(input).toHaveAttribute('lang', 'fr-CA');
  await expect(input).toHaveAttribute('spellcheck', 'false');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(input).toHaveValue(original);
  await waitForNextSave(page);
  await expect(page.locator('.deck-title')).toHaveText('Base title');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(input).toHaveValue(saved);
  await waitForNextSave(page);
  await expect(page.locator('.deck-title')).toHaveText('My accessible deck');

  await page.reload();
  await waitForDeck(page);
  await expect(page.locator('.deck-title')).toHaveText('My accessible deck');
  await expect(await editor(page)).toHaveValue(saved);
  await expect(await editor(page)).toHaveAttribute('lang', 'fr-CA');
  await expect(await editor(page)).toHaveAttribute('spellcheck', 'false');
});

test('toolbar inserts formatting and support comments with selection, live support and undo', async ({ page }) => {
  const source = '# Heading\n\nHello world\n\nSecond paragraph';
  await fillMarkdown(page, source);
  await waitForNextSave(page);

  const summaries = page.locator('details.editor-menu > summary');
  const formatSummary = summaries.filter({ hasText: 'Format' });
  const insertSummary = summaries.filter({ hasText: 'Insert' });
  const templatesSummary = summaries.filter({ hasText: 'Templates' });
  await formatSummary.focus();
  await page.keyboard.press('ArrowRight');
  await expect(insertSummary).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(templatesSummary).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeFocused();
  await page.keyboard.press('End');
  await expect(templatesSummary).toBeFocused();
  await formatSummary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('details.editor-menu[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('details.editor-menu[open]')).toHaveCount(0);
  await expect(formatSummary).toBeFocused();

  await selectText(page, 'world');
  await chooseEditorMenu(page, 'Format', 'Bold');
  const input = await editor(page);
  const bold = '# Heading\n\nHello **world**\n\nSecond paragraph';
  await expect(input).toHaveValue(bold);
  expect(await selectionText(page)).toBe('world');
  await expect(page.locator('details.editor-menu[open]')).toHaveCount(0);

  await page.keyboard.press(undoKey);
  await expect(input).toHaveValue(source);
  await waitForNextSave(page);
  await page.keyboard.press(redoKey);
  await expect(input).toHaveValue(bold);

  const withSupport = '# Slide\n\nVisible text';
  await fillMarkdown(page, withSupport);
  await waitForNextSave(page);
  await collapseSelection(page);
  await chooseEditorMenu(page, 'Insert', 'Speaker notes');
  await expect(input).toHaveValue(/# Slide\n\nVisible text\n\n<!-- notes:\nSpeaker notes go here\.\n-->/);
  await collapseSelection(page);
  await chooseEditorMenu(page, 'Insert', 'Resources');
  await collapseSelection(page);
  await chooseEditorMenu(page, 'Insert', 'Script');
  const filled = await input.inputValue();
  expect(filled).toContain('<!-- notes:\nSpeaker notes go here.\n-->');
  expect(filled).toContain('<!-- resources:\n- [Reference title](https://example.com)\n-->');
  expect(filled).toContain('<!-- script:\nAdd fuller delivery text here.\n-->');

  await page.getByRole('button', { name: 'Show outline', exact: true }).click();
  const support = page.locator('.presenter-support');
  await expect(support.getByRole('heading', { name: 'Resources', level: 4 })).toBeVisible();
  await expect(support.getByRole('heading', { name: 'Script', level: 4 })).toBeVisible();
  await expect(support).toContainText('Speaker notes go here.');
  await expect(support).toContainText('- [Reference title](https://example.com)');
  await expect(support).toContainText('Add fuller delivery text here.');
});

test('Templates generated from metadata are explicit normal Markdown slides', async ({ page }) => {
  const source = '---\nmarp: true\ntitle: Template Deck\nsubtitle: Subtitle\ndate: 2026-03-22\nlocation: Toronto\nspeakers: Alice; Bob\nclosingTitle: Thanks\nclosingPrompt: See you next time.\ncontactEmail: hello@example.com\ncontactUrl: https://example.com\npresentationUrl: https://example.com/slides\nsocialLinks: Mastodon @example\n---\n\n# First\n';
  await fillMarkdown(page, source);
  await waitForNextSave(page);
  await expect(page.locator('.deck-title')).toHaveText('Template Deck');

  await collapseSelection(page);
  const beforeTitle = await (await editor(page)).inputValue();
  await chooseEditorMenu(page, 'Templates', 'Title slide');
  const input = await editor(page);
  await expect(input).toHaveValue(/# Template Deck/);
  await waitForNextSave(page);
  const afterTitle = await input.inputValue();
  expect(afterTitle).toContain('<!-- _class: lead -->\n\n# Template Deck\n\n## Subtitle\n\n2026-03-22 · Toronto\n\nAlice · Bob');
  expect(afterTitle.indexOf('# Template Deck')).toBeLessThan(afterTitle.indexOf('# First'));
  expect(afterTitle).not.toBe(beforeTitle);
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 2$/, { timeout: 20000 });

  await collapseSelection(page);
  await chooseEditorMenu(page, 'Templates', 'Closing slide');
  await expect(input).toHaveValue(/# Thanks/);
  await waitForNextSave(page);
  const afterClosing = await input.inputValue();
  expect(afterClosing).toContain('See you next time.');
  expect(afterClosing).toContain('hello@example.com');
  expect(afterClosing).toContain('https://example.com/slides');
  expect(afterClosing.indexOf('# Thanks')).toBeGreaterThan(afterClosing.indexOf('# First'));
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 3$/, { timeout: 20000 });
});

test('legacy conversion shows diff and warnings, is opt-in and applies with recovery', async ({ page }) => {
  const sentinel = '# Current draft\n\nDo not change this until I confirm.';
  await fillMarkdown(page, sentinel);
  await waitForNextSave(page);
  const input = await editor(page);

  await openFileMenu(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Convert legacy deck…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(resolve('tests/fixtures/legacy-deck.md'));

  const dialog = page.getByRole('dialog', { name: 'Review legacy deck conversion' });
  await expect(dialog).toBeVisible({ timeout: 10000 });
  await expect(dialog.locator('.migration-summary')).toContainText('legacy-deck.md');
  await expect(dialog.locator('.migration-warnings')).toContainText('Flattened legacy ::media-left');
  await expect(dialog.locator('.migration-warnings')).toContainText('Unknown legacy directive ::unknown-widget');
  await expect(dialog.locator('.migration-warnings')).toContainText('Not carried over');
  await expect(dialog.locator('.migration-diff')).toContainText('- titleSlide: true');
  await expect(dialog.locator('.migration-diff')).toContainText('+ <!-- _class: lead -->');
  expect(await dialog.locator('.migration-diff-line--added').count()).toBeGreaterThan(0);
  await expect(input).toHaveValue(sentinel);

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export converted Markdown' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('legacy-deck-marp.md');
  const exported = await readFile(await download.path(), 'utf8');
  expect(exported).toContain('# Legacy migration fixture');
  expect(exported).not.toContain('::quote');
  expect(exported).toContain('unknownField: keep-me');

  await dialog.getByRole('button', { name: 'Apply converted deck' }).click();
  await expect(dialog).toBeHidden();
  await waitForNextSave(page);
  await expect(page.locator('.deck-title')).toHaveText('Legacy migration fixture');
  const converted = await input.inputValue();
  expect(converted).not.toMatch(/^::[a-z]/im);
  expect(converted).toContain('<!-- notes:');
  expect(converted).toContain('<!-- resources:');
  expect(converted).toContain('<!-- script:');
  await expect(page.locator('.draft-banner--recovery')).toContainText('before the legacy deck was converted');

  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(converted);
  await expect(page.locator('.deck-title')).toHaveText('Legacy migration fixture');
});

test('legacy preview reports native Marp input as unchanged and offers no apply', async ({ page }) => {
  const before = await (await editor(page)).inputValue();
  await openFileMenu(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Convert legacy deck…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(resolve('tests/fixtures/native-marp.md'));

  const dialog = page.getByRole('dialog', { name: 'Review legacy deck conversion' });
  await expect(dialog).toBeVisible({ timeout: 10000 });
  await expect(dialog).toContainText('No legacy syntax was detected. This is already a Marp-native deck, so the source is unchanged.');
  await expect(dialog.getByRole('button', { name: 'Apply converted deck' })).toHaveCount(0);
  await expect(await editor(page)).toHaveValue(before);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(before);
});

test('new Phase 2C dialogs and toolbar menus have no detected axe violations', async ({ page }) => {
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  const scan = async (): Promise<void> => {
    expect((await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze()).violations).toEqual([]);
  };

  const formatSummary = page.locator('details.editor-menu > summary').filter({ hasText: 'Format' });
  await formatSummary.click();
  await expect(page.locator('details.editor-menu[open]')).toHaveCount(1);
  await scan();
  await page.keyboard.press('Escape');
  await expect(page.locator('details.editor-menu[open]')).toHaveCount(0);

  const settings = await openSettings(page);
  await scan();
  await settings.getByRole('button', { name: 'Cancel' }).first().click();
  await expect(settings).toBeHidden();

  await chooseEditorMenu(page, 'Templates', 'Two-column layout');
  await expect(await editor(page)).toHaveValue(/\| Left column \| Right column \|/);
  await scan();

  await openFileMenu(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Convert legacy deck…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(resolve('tests/fixtures/legacy-deck.md'));
  const dialog = page.getByRole('dialog', { name: 'Review legacy deck conversion' });
  await expect(dialog).toBeVisible({ timeout: 10000 });
  await scan();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});
