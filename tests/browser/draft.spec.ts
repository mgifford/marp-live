import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';
const modKey = process.platform === 'darwin' ? 'Meta' : 'Control';

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading');
}

async function waitForSaved(page: Page): Promise<void> {
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  await (await editor(page)).fill(markdown);
}

async function openFileMenu(page: Page): Promise<void> {
  const menu = page.locator('details.file-menu');
  if (!(await menu.evaluate(element => (element as HTMLDetailsElement).open))) {
    await menu.locator('summary').click();
  }
}

async function chooseFileAction(page: Page, label: string): Promise<void> {
  await openFileMenu(page);
  await page.getByRole('button', { name: label, exact: true }).click();
}

async function chooseFile(page: Page, name: string, mimeType: string, content: Buffer): Promise<void> {
  await openFileMenu(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open Markdown or JSON…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name, mimeType, buffer: content });
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
});

test('autosaves edits as a local draft and restores them after reload', async ({ page }) => {
  await waitForDeck(page);
  await expect(page.locator('#save-status')).toHaveText('Starter deck — edits save on this device');
  const source = '---\nmarp: true\ntheme: gaia\n---\n\n# Café 日本語 🚀\n\nKeep *this* text exactly.\n\n```md\n---\nnot a slide\n```\n\n<!-- speaker note -->\n\n---\n\n## Second slide\n\nFinal line with trailing whitespace:  \n';
  await fillMarkdown(page, source);
  await waitForSaved(page);
  await expect(await editor(page)).toHaveValue(source);

  await page.reload();
  await waitForDeck(page);
  await expect(page.locator('#save-status')).toHaveText('Draft restored from this device');
  await expect(await editor(page)).toHaveValue(source);
});

test('imports Markdown byte-for-byte and round-trips Markdown and JSON exports', async ({ page }) => {
  await waitForDeck(page);
  const markdown = '\uFEFF---\nmarp: true\ntheme: gaia\npaginate: true\n---\n\n# Café 日本語 🚀\n\n- ✓ Unicode and élan\n\n```yaml\n---\nkey: "value"\n---\n```\n\n<!-- _class: invert -->\n\n<!-- real speaker note -->\n\n---\n\n## Second slide\n\nTrailing space:  \n';
  const markdownBuffer = Buffer.from(markdown, 'utf8');
  await chooseFile(page, 'deck.md', 'text/markdown', markdownBuffer);
  await expect(await editor(page)).toHaveValue(markdown);
  await waitForSaved(page);

  const markdownDownloadPromise = page.waitForEvent('download');
  await chooseFileAction(page, 'Export Markdown (.md)');
  const markdownDownload = await markdownDownloadPromise;
  expect(markdownDownload.suggestedFilename()).toBe('slides.md');
  expect(await readFile(await markdownDownload.path())).toEqual(markdownBuffer);

  const jsonDownloadPromise = page.waitForEvent('download');
  await chooseFileAction(page, 'Export JSON (.json)');
  const jsonDownload = await jsonDownloadPromise;
  expect(jsonDownload.suggestedFilename()).toBe('slides.json');
  const jsonText = await readFile(await jsonDownload.path(), 'utf8');
  const parsed = JSON.parse(jsonText);
  expect(parsed).toMatchObject({ format: 'marp-live-deck', version: 1, markdown });
  expect(typeof parsed.exportedAt).toBe('string');
  expect(parsed).toHaveProperty('title');

  await fillMarkdown(page, '# Temporary replacement');
  await waitForSaved(page);
  await chooseFile(page, 'slides.json', 'application/json', Buffer.from(jsonText, 'utf8'));
  await expect(await editor(page)).toHaveValue(markdown);
  await waitForSaved(page);
});

test('invalid, wrong-type and oversized imports leave the current deck untouched', async ({ page }) => {
  await waitForDeck(page);
  const original = '# Import sentinel\n\nDo not replace this text.';
  await fillMarkdown(page, original);
  await waitForSaved(page);

  const cases: { name: string; mimeType: string; content: Buffer; error: RegExp }[] = [
    {
      name: 'bad.json',
      mimeType: 'application/json',
      content: Buffer.from('{not valid json'),
      error: /not valid JSON/i,
    },
    {
      name: 'other.json',
      mimeType: 'application/json',
      content: Buffer.from(JSON.stringify({ format: 'other', version: 1, markdown: '# nope' })),
      error: /not a Marp Live deck export/i,
    },
    {
      name: 'wrong-type.json',
      mimeType: 'application/json',
      content: Buffer.from(JSON.stringify({ format: 'marp-live-deck', version: 1, markdown: 42 })),
      error: /missing its Markdown source/i,
    },
    {
      name: 'bad-utf8.md',
      mimeType: 'text/markdown',
      content: Buffer.from([0xff, 0xfe, 0x61]),
      error: /not valid UTF-8/i,
    },
    {
      name: 'huge.md',
      mimeType: 'text/markdown',
      content: Buffer.alloc(1_000_001, 0x61),
      error: /larger than/i,
    },
  ];

  for (const scenario of cases) {
    await chooseFile(page, scenario.name, scenario.mimeType, scenario.content);
    await expect(page.locator('.draft-banner--error')).toContainText(scenario.error);
    await expect(await editor(page)).toHaveValue(original);
  }

  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(original);
});

test('new deck confirmation offers an export and keeps a recovery copy across reload', async ({ page }) => {
  await waitForDeck(page);
  const original = '# Original deck\n\nThe previous draft should be recoverable.';
  await fillMarkdown(page, original);
  await waitForSaved(page);

  await chooseFileAction(page, 'New deck…');
  const dialog = page.getByRole('dialog', { name: 'Create a new deck?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(original);

  await chooseFileAction(page, 'New deck…');
  await expect(dialog).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export Markdown first' }).click();
  expect(await readFile(await (await downloadPromise).path(), 'utf8')).toBe(original);
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Create new deck' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(/# New deck/);
  await waitForSaved(page);
  await expect(page.locator('.draft-banner--recovery')).toContainText('previous draft is available');

  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(/# New deck/);
  await expect(page.locator('.draft-banner--recovery')).toBeVisible();
  await page.getByRole('button', { name: 'Restore previous deck' }).click();
  await expect(await editor(page)).toHaveValue(original);
  await waitForSaved(page);
  await expect(page.locator('.draft-banner--recovery')).toBeHidden();
});

test('undo and redo cover typing and the Insert slide break structure operation', async ({ page }) => {
  await waitForDeck(page);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await fillMarkdown(page, '# Draft one');
  await page.waitForTimeout(750);
  const input = await editor(page);
  await input.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
  await page.keyboard.type(' extra');
  await expect(input).toHaveValue('# Draft one extra');
  await expect(undo).toBeEnabled();

  await page.keyboard.press(undoKey);
  await expect(input).toHaveValue('# Draft one');
  await expect(redo).toBeEnabled();
  await page.keyboard.press(redoKey);
  await expect(input).toHaveValue('# Draft one extra');

  await fillMarkdown(page, '# One\n\nText');
  await page.getByRole('button', { name: 'Insert slide break' }).click();
  await expect(input).toHaveValue('# One\n\nText\n---\n');
  await undo.click();
  await expect(input).toHaveValue('# One\n\nText');
  await redo.click();
  await expect(input).toHaveValue('# One\n\nText\n---\n');
});

test('a full browser storage failure is visible, keeps the text and can be retried', async ({ page }) => {
  await waitForDeck(page);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'indexeddb');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    (window as unknown as { __marpOriginalPut?: typeof original }).__marpOriginalPut = original;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Quota exceeded for the test', 'QuotaExceededError');
    };
  });

  const text = '# Quota failure\n\nThis text must survive the failed save.';
  await fillMarkdown(page, text);
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'error');
  await expect(page.locator('.draft-banner--error')).toContainText(/Browser storage is full/i);
  await expect(await editor(page)).toHaveValue(text);

  await page.evaluate(() => {
    const original = (window as unknown as { __marpOriginalPut?: IDBObjectStore['put'] }).__marpOriginalPut;
    if (original) IDBObjectStore.prototype.put = original;
  });
  await page.getByRole('button', { name: 'Retry save' }).click();
  await waitForSaved(page);
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(text);
});

test('localStorage fallback saves and restores when IndexedDB is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  });
  await page.reload();
  await waitForDeck(page);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'localstorage');
  await fillMarkdown(page, '# Fallback\n\nSaved through the localStorage path.');
  await waitForSaved(page);
  const hasDraftKey = await page.evaluate(() => Object.keys(localStorage).some(key => key.endsWith(':draft')));
  expect(hasDraftKey).toBe(true);

  await page.reload();
  await waitForDeck(page);
  await expect(page.locator('#save-status')).toHaveText('Draft restored from this device');
  await expect(await editor(page)).toHaveValue('# Fallback\n\nSaved through the localStorage path.');
});

test('a second tab conflict pauses autosave until latest or this copy is chosen', async ({ page, context }) => {
  await waitForDeck(page);
  const page2 = await context.newPage();
  await page2.route('https://**/*', route => route.abort());
  await page2.goto('./');
  await waitForDeck(page2);

  const tabA = '# Tab A\n\nWritten in the first tab.';
  await fillMarkdown(page, tabA);
  await waitForSaved(page);
  await expect(page2.locator('.draft-banner--conflict')).toContainText('changed in another tab');
  await expect(page2.locator('#save-status')).toHaveAttribute('data-save-state', 'conflict');
  await expect(await editor(page2)).not.toHaveValue(tabA);

  await page2.getByRole('button', { name: 'Load latest draft' }).click();
  await expect(await editor(page2)).toHaveValue(tabA);
  await expect(page2.locator('.draft-banner--conflict')).toBeHidden();
  await expect(page2.locator('#save-status')).toHaveText('Saved on this device');

  const tabB = '# Tab B\n\nWritten in the second tab.';
  await fillMarkdown(page2, tabB);
  await waitForSaved(page2);
  await expect(page.locator('.draft-banner--conflict')).toBeVisible();
  await page.getByRole('button', { name: "Keep this tab's copy" }).click();
  await waitForSaved(page);
  await expect(page2.locator('.draft-banner--conflict')).toBeVisible();
  await page2.getByRole('button', { name: 'Load latest draft' }).click();
  await expect(await editor(page2)).toHaveValue(tabA);
  await expect(page2.locator('.draft-banner--conflict')).toBeHidden();
});

test('Clear all local data resets the draft and layout but keeps unrelated origin data', async ({ page }) => {
  await waitForDeck(page);
  await fillMarkdown(page, '# Clear-all sentinel\n\nThis draft should disappear.');
  await waitForSaved(page);
  const separator = page.getByRole('separator', { name: 'Resize editor and preview' });
  await separator.focus();
  await page.keyboard.press('End');
  await expect(separator).toHaveAttribute('aria-valuenow', '70');
  await page.evaluate(() => localStorage.setItem('unrelated-origin-key', 'keep me'));

  await page.locator('details.advanced:not(.file-menu) summary').click();
  await page.getByRole('button', { name: 'Clear all local data…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear all local data?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Clear all local data', exact: true }).click();

  await expect(await editor(page)).toHaveValue(/Marp Live Experience/, { timeout: 15000 });
  await waitForDeck(page);
  await expect(page.locator('#save-status')).toHaveText('Starter deck — edits save on this device');
  await expect(page.getByRole('separator', { name: 'Resize editor and preview' })).toHaveAttribute('aria-valuenow', '50');
  expect(await page.evaluate(() => localStorage.getItem('unrelated-origin-key'))).toBe('keep me');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('marp-live:') && key.includes('draft')))).toEqual([]);
});

test('Reset to starter deck uses confirmation and can be restored from recovery', async ({ page }) => {
  await waitForDeck(page);
  const custom = '# Custom deck\n\nThis should be replaced by the starter deck.';
  await fillMarkdown(page, custom);
  await waitForSaved(page);

  await page.locator('details.advanced:not(.file-menu) summary').click();
  await page.getByRole('button', { name: 'Reset to starter deck…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset to the starter deck?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Reset deck' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(/Marp Live Experience/);

  await page.getByRole('button', { name: 'Restore previous deck' }).click();
  await expect(await editor(page)).toHaveValue(custom);
});

test('File menu and confirmation dialog have no detected axe violations', async ({ page }) => {
  await waitForDeck(page);
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

  await openFileMenu(page);
  const menuResults = await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze();
  expect(menuResults.violations).toEqual([]);
  await page.keyboard.press('Escape');

  await chooseFileAction(page, 'New deck…');
  await expect(page.getByRole('dialog', { name: 'Create a new deck?' })).toBeVisible();
  const dialogResults = await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze();
  expect(dialogResults.violations).toEqual([]);
});
