import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  // Avoid depending on the starter deck's remote image servers.
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
});

test('loads application assets from the configured deployment path', async ({ page, baseURL }) => {
  const expectedPath = new URL('./assets/', baseURL).pathname;
  const scripts = await page.locator('script[type="module"][src]').evaluateAll(elements =>
    elements.map(element => new URL((element as HTMLScriptElement).src).pathname),
  );
  expect(scripts.length).toBeGreaterThan(0);
  for (const script of scripts) {
    expect(script.startsWith(expectedPath)).toBe(true);
  }
  await expect(page.getByRole('textbox', { name: 'Markdown' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
});

test('editor has names, keyboard focus and no detected axe violations', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown' });
  await expect(editor).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Editor theme' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export HTML' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();

  // Authored slide content is tested separately; this audit covers the authoring interface.
  const results = await new AxeBuilder({ page })
    .exclude('iframe')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);

  await editor.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(editor).toBeFocused();
});

test('system theme, forced colors and narrow reflow', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce', forcedColors: 'active' });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator('.container')).toHaveAttribute('data-theme', 'dark');
  const editor = page.getByRole('textbox', { name: 'Markdown' });
  await editor.focus();
  await expect(editor).toBeFocused();
  expect(await editor.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel('Editor theme').selectOption('light');
  await expect(page.locator('.container')).toHaveAttribute('data-theme', 'light');
});

test('renders Marp and Mermaid without author scripts; exports HTML', async ({ page }) => {
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const input = page.getByRole('textbox', { name: 'Markdown' });
  await input.fill('---\nmarp: true\nstyle: |\n  section { color: red; }\n---\n# First\n\n```mermaid\ngraph LR\nA-->B\n```\n\n---\n\n# Second\n\n<script>window.top.__unexpected = true</script>');
  await expect(frame.locator('section h1').first()).toHaveText('First', { timeout: 30000 });
  const diagram = frame.locator('img.mermaid-diagram');
  await expect(diagram).toHaveAttribute('alt', /\S/);
  await diagram.evaluate((image: HTMLImageElement) => image.decode());
  await expect(frame.locator('script')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');

  const section = frame.locator('section').first();
  const slideColor = await section.evaluate(el => getComputedStyle(el).color);
  await page.getByLabel('Editor theme').selectOption('dark');
  await expect(page.locator('.container')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
  expect(await section.evaluate(el => getComputedStyle(el).color)).toBe(slideColor);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export HTML' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('slides.html');
  const html = await readFile(await file.path(), 'utf8');
  expect(html).toContain('Content-Security-Policy');
  expect(html).toContain('data:image/svg+xml');
});

test('presentation responds to parent messages and maintains keyboard navigation', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Markdown' }).fill('# First\n\n---\n\n# Second');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').last()).toHaveText('Second');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
  await page.getByRole('button', { name: 'Present fullscreen' }).click();
  await expect(frame.locator('body')).toHaveClass('presentation-mode');
  await page.keyboard.press('End');
  await expect(frame.locator('.marpit > svg.active h1')).toHaveText('Second');
  await page.keyboard.press('Home');
  await expect(frame.locator('.marpit > svg.active h1')).toHaveText('First');
  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass('presentation-mode');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeFocused();
});
