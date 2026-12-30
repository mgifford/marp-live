import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const DECK = [
  '---', 'marp: true', 'lang: en', 'title: Handout test', 'date: 2026-03-22', '---',
  '# Opening slide', '', 'Visible opening content with [a useful reference](https://example.com/print-guide).', '',
  '<!-- notes: PRIVATE_NOTES_SENTINEL -->',
  '<!-- resources: - [PRIVATE_RESOURCES_SENTINEL](https://example.com/reference) -->',
  '<!-- script: PRIVATE_SCRIPT_SENTINEL -->',
  '', '---', '', '## Second slide', '', 'Visible second content.', '', '<!-- notes: PRIVATE_SECOND_SENTINEL -->',
].join('\n');

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function fillDeck(page: Page, source = DECK, position = 'Slide 2 of 2'): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Markdown source' });
  await input.fill(source);
  await expect(page.locator('#slide-position')).toHaveText(position, { timeout: 20000 });
}

function pdfPageCount(pdf: Buffer): number {
  return (pdf.subarray(0, 1024 * 1024).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
}

function pdfMediaBox(pdf: Buffer): number[] {
  const match = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf.subarray(0, 1024 * 1024).toString('latin1'));
  return match ? match.slice(1).map(Number) : [];
}

async function openHandoutDialog(page: Page): Promise<void> {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Handout and notes…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Handout and speaker notes' })).toBeFocused();
  return;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Handout and notes dialog previews semantic slide text by default, prints, and restores focus', async ({ page }) => {
  await fillDeck(page);
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await openHandoutDialog(page);
  await expect(dialog.getByLabel('Include speaker notes')).not.toBeChecked();
  await expect(dialog.getByLabel('Include references and resources')).not.toBeChecked();
  await expect(dialog.getByLabel('Include presentation script')).not.toBeChecked();
  await expect(dialog).toContainText('Nothing from the speaker material is included unless you select it below.');

  const popupPromise = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Open handout preview', exact: true }).click();
  const preview = await popupPromise;
  await expect(preview).toHaveTitle('Handout — Handout test');
  await expect(preview.getByRole('heading', { level: 1, name: 'Handout test' })).toBeVisible();
  await expect(preview.locator('main .handout-slide')).toHaveCount(2);
  await expect(preview.getByRole('heading', { name: 'Opening slide' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Second slide' })).toBeVisible();
  await expect(preview.getByRole('navigation', { name: 'Handout contents' })).toBeVisible();
  await expect(preview.locator('body')).not.toContainText('PRIVATE_NOTES_SENTINEL');
  await expect(preview.locator('body')).not.toContainText('PRIVATE_RESOURCES_SENTINEL');
  await expect(preview.locator('body')).not.toContainText('PRIVATE_SCRIPT_SENTINEL');
  const print = preview.getByRole('button', { name: 'Print or save as PDF', exact: true });
  await expect(print).toBeVisible();
  await preview.evaluate(() => { (window as unknown as { __printed?: boolean }).__printed = false; window.print = () => { (window as unknown as { __printed?: boolean }).__printed = true; }; });
  await print.click();
  expect(await preview.evaluate(() => (window as unknown as { __printed?: boolean }).__printed)).toBe(true);
  await preview.close();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('details.file-menu > summary')).toBeFocused();
});

test('opting into speaker material includes it in handout and notes downloads and only then', async ({ page }) => {
  await fillDeck(page);
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await openHandoutDialog(page);
  await dialog.getByLabel('Include speaker notes').check();
  const notePreviewPromise = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Open handout preview', exact: true }).click();
  const notePreview = await notePreviewPromise;
  await expect(notePreview.locator('body')).toContainText('PRIVATE_NOTES_SENTINEL');
  await expect(notePreview.locator('body')).not.toContainText('PRIVATE_RESOURCES_SENTINEL');
  await expect(notePreview.locator('body')).not.toContainText('PRIVATE_SCRIPT_SENTINEL');
  await notePreview.close();

  await dialog.getByLabel('Include references and resources').check();
  await dialog.getByLabel('Include presentation script').check();
  await expect(dialog).toContainText('Handout and speaker notes');
  await Promise.all([
    page.waitForEvent('download').then(async download => {
      expect(download.suggestedFilename()).toBe('handout-test-2026-03-22-handout.html');
      const html = await readFile(await download.path(), 'utf8');
      expect(html).toContain('PRIVATE_NOTES_SENTINEL');
      expect(html).toContain('PRIVATE_RESOURCES_SENTINEL');
      expect(html).toContain('PRIVATE_SCRIPT_SENTINEL');
      expect(html).toContain('Print or save as PDF');
    }),
    dialog.getByRole('button', { name: 'Save handout HTML', exact: true }).click(),
  ]);
  await Promise.all([
    page.waitForEvent('download').then(async download => {
      expect(download.suggestedFilename()).toBe('handout-test-2026-03-22-speaker-notes.md');
      const notes = await readFile(await download.path(), 'utf8');
      expect(notes).toContain('# Speaker notes — Handout test');
      expect(notes).toContain('## Slide 1 — Opening slide');
      expect(notes).toContain('PRIVATE_NOTES_SENTINEL');
      expect(notes).toContain('PRIVATE_RESOURCES_SENTINEL');
      expect(notes).toContain('PRIVATE_SCRIPT_SENTINEL');
    }),
    dialog.getByRole('button', { name: 'Export speaker notes (.md)', exact: true }).click(),
  ]);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('a blocked handout preview window reports an actionable alert', async ({ page }) => {
  await fillDeck(page);
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await openHandoutDialog(page);
  await page.evaluate(() => { window.open = () => null; });
  await dialog.getByRole('button', { name: 'Open handout preview', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('handout preview window was blocked');
});

test('one-up and four-up print layouts paginate as five portrait pages and two landscape sheets', async ({ page }) => {
  const five = ['---', 'marp: true', 'lang: en', 'title: Print layouts', '---',
    '# One', '', 'With [a useful reference](https://example.com/print-guide).', '', '---', '# Two', '---', '# Three', '---', '# Four', '---', '# Five'].join('\n');
  await fillDeck(page, five, 'Slide 5 of 5');
  const dialog = page.getByRole('dialog', { name: 'Handout and speaker notes' });
  await openHandoutDialog(page);
  await expect(dialog.getByLabel('One slide per page')).toBeChecked();

  const onePromise = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Open handout preview', exact: true }).click();
  const one = await onePromise;
  await expect(one.locator('body')).toHaveClass(/handout-layout-one-up/);
  await expect(one.locator('main .handout-sheet')).toHaveCount(5);
  await expect(one.locator('a[href="https://example.com/print-guide"]')).toHaveCount(1);
  await one.emulateMedia({ media: 'print' });
  const printedUrl = await one.locator('a[href="https://example.com/print-guide"]').evaluate(element => getComputedStyle(element, '::after').content);
  expect(printedUrl).toContain('https://example.com/print-guide');
  const onePdf = await one.pdf({ printBackground: true, preferCSSPageSize: true });
  expect(pdfPageCount(onePdf)).toBe(5);
  const oneBox = pdfMediaBox(onePdf);
  expect(oneBox[2]).toBeLessThan(oneBox[3]);
  await one.close();

  await dialog.getByLabel('Four slides per page (2 × 2)').check();
  const fourPromise = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Open handout preview', exact: true }).click();
  const four = await fourPromise;
  await expect(four.locator('body')).toHaveClass(/handout-layout-four-up/);
  await expect(four.locator('main .handout-sheet')).toHaveCount(2);
  expect(await four.locator('main .handout-sheet').first().locator('.handout-slide').count()).toBe(4);
  const fourPdf = await four.pdf({ printBackground: true, preferCSSPageSize: true });
  expect(pdfPageCount(fourPdf)).toBe(2);
  const fourBox = pdfMediaBox(fourPdf);
  expect(fourBox[2]).toBeGreaterThan(fourBox[3]);
  await four.close();
});
