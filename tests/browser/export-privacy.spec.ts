import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const PRIVATE_DECK = [
  '---', 'marp: true', 'lang: en', 'title: Private export test', 'date: 2026-03-22', '---',
  '# Private export boundary',
  '',
  'Visible content with an inline comment <!-- notes: PRIVATE_INLINE_SENTINEL --> around it.',
  '',
  '<!-- notes: PRIVATE_NOTES_SENTINEL -->',
  '<!-- resources: PRIVATE_RESOURCES_SENTINEL -->',
  '<!-- script: PRIVATE_SCRIPT_SENTINEL -->',
  '<!-- PRIVATE_UNLABELLED_SENTINEL -->',
  '',
  '---',
  '',
  '## Second visible slide',
  '',
  'Visible closing content.',
  '',
  '<!-- notes: PRIVATE_END_SENTINEL -->',
].join('\n');

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function exportFromFileMenu(page: Page, label: string): Promise<string> {
  await page.locator('details.file-menu summary').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  const path = await (await downloadPromise).path();
  expect(path).toBeTruthy();
  return path as string;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('audience HTML excludes speaker-only content while exact Markdown/JSON keep it and filenames use title/date', async ({ page }) => {
  const input = page.getByRole('textbox', { name: 'Markdown source' });
  await input.fill(PRIVATE_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 2', { timeout: 20000 });
  await expect(input).toHaveValue(PRIVATE_DECK);
  const common = 'private-export-test-2026-03-22';
  const secrets = ['PRIVATE_NOTES_SENTINEL', 'PRIVATE_INLINE_SENTINEL', 'PRIVATE_RESOURCES_SENTINEL', 'PRIVATE_SCRIPT_SENTINEL', 'PRIVATE_UNLABELLED_SENTINEL', 'PRIVATE_END_SENTINEL'];

  await page.locator('details.file-menu summary').click();
  const markdownDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown (.md)', exact: true }).click();
  const markdownDownload = await markdownDownloadPromise;
  expect(markdownDownload.suggestedFilename()).toBe(`${common}.md`);
  expect(await readFile(await markdownDownload.path(), 'utf8')).toBe(PRIVATE_DECK);

  const jsonPath = await exportFromFileMenu(page, 'Export JSON (.json)');
  const json = JSON.parse(await readFile(jsonPath, 'utf8')) as { format: string; markdown: string; title: string };
  expect(json).toMatchObject({ format: 'marp-live-deck', markdown: PRIVATE_DECK, title: 'Private export test' });

  const htmlPath = await exportFromFileMenu(page, 'Export audience HTML (.html)');
  const html = await readFile(htmlPath, 'utf8');
  for (const secret of secrets) expect(html).not.toContain(secret);
  expect(html).toContain('Visible content with an inline comment');
  expect(html).toContain('Visible closing content.');
  expect(html).toContain('Content-Security-Policy');
  await expect(input).toHaveValue(PRIVATE_DECK);
});
