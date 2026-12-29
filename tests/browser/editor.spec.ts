import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

async function exportFromFileMenu(page: Page, label: string): Promise<void> {
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: label, exact: true }).click();
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(markdown);
  // Simulate moving the caret to the start: preview follows the caret.
  await editor.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
}

test.beforeEach(async ({ page }) => {
  // Avoid depending on the starter deck's remote image servers.
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
});

test('default deck makes no third-party network requests', async ({ page, baseURL }) => {
  const externalRequests: string[] = [];
  const expectedOrigin = new URL(baseURL).origin;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== expectedOrigin) {
      externalRequests.push(request.url());
    }
  });

  await page.reload();
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').first()).toBeVisible({ timeout: 30000 });
  await page.waitForLoadState('networkidle');
  expect(externalRequests).toEqual([]);
});


test('presentation actions are a visible header group, not hidden in File', async ({ page }) => {
  const group = page.getByRole('group', { name: 'Presentation actions' });
  await expect(group).toBeVisible();
  await expect(group.getByRole('button', { name: 'Present fullscreen', exact: true })).toBeEnabled();
  await expect(group.getByRole('button', { name: 'Open presenter view', exact: true })).toBeEnabled();
  await expect(group.getByRole('button', { name: 'Open audience view', exact: true })).toBeEnabled();
  await page.locator('details.file-menu > summary').click();
  await expect(page.locator('.file-panel').getByRole('button', { name: 'Open presenter view', exact: true })).toHaveCount(0);
  await expect(page.locator('.file-panel').getByRole('button', { name: 'Open audience view', exact: true })).toHaveCount(0);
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
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
});

test('editor has names, keyboard focus and no detected axe violations', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await expect(editor).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Editor theme' })).toBeVisible();
  await expect(page.locator('details.file-menu summary')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();

  // Authored slide content is tested separately; this audit covers the authoring interface.
  const results = await new AxeBuilder({ page })
    .exclude('iframe')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);

  await editor.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('separator', { name: 'Resize editor and preview' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(editor).toBeFocused();
});

test('system theme, forced colors and narrow reflow', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce', forcedColors: 'active' });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'dark');
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.focus();
  await expect(editor).toBeFocused();
  expect(await editor.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel('Editor theme').selectOption('light');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'light');
});

test('renders Marp and Mermaid without author scripts; exports HTML', async ({ page }) => {
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await fillMarkdown(page, '---\nmarp: true\nstyle: |\n  section { color: red; }\n---\n# First\n\n```mermaid\ngraph LR\nA-->B\n```\n\n---\n\n# Second\n\n<script>window.top.__unexpected = true</script>');
  await expect(frame.locator('section h1').first()).toHaveText('First', { timeout: 30000 });
  const diagram = frame.locator('img.mermaid-diagram');
  await expect(diagram).toHaveAttribute('alt', /\S/);
  await diagram.evaluate((image: HTMLImageElement) => image.decode());
  await expect(frame.locator('script')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  expect(await page.evaluate(() => (window as unknown as { __unexpected?: boolean }).__unexpected)).toBeUndefined();

  const section = frame.locator('section').first();
  const slideColor = await section.evaluate(el => getComputedStyle(el).color);
  await page.getByLabel('Editor theme').selectOption('dark');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
  expect(await section.evaluate(el => getComputedStyle(el).color)).toBe(slideColor);

  const download = page.waitForEvent('download');
  await exportFromFileMenu(page, 'Export audience HTML (.html)');
  const file = await download;
  expect(file.suggestedFilename()).toBe('first.html');
  const html = await readFile(await file.path(), 'utf8');
  expect(html).toContain('Content-Security-Policy');
  expect(html).toContain('data:image/svg+xml');
});

test('renders inline math with the upgraded Marp renderer', async ({ page }) => {
  await fillMarkdown(page, '# Math\n\nEuler: $e^{i\\pi}+1=0$');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section .MathJax').first()).toBeVisible({ timeout: 30000 });
  await expect(frame.locator('section')).toContainText('Euler');
});

test('renders KaTeX inside Mermaid labels after the security override', async ({ page }) => {
  await fillMarkdown(page, '# Math diagram\n\n```mermaid\ngraph LR\n  A["$$x^2$$"] --> B\n```');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const diagram = frame.locator('img.mermaid-diagram').first();
  await expect(diagram).toBeVisible({ timeout: 30000 });
  expect(decodeURIComponent((await diagram.getAttribute('src')) ?? '')).toContain('katex');
});

test('presentation responds to parent messages and maintains keyboard navigation', async ({ page }) => {
  await fillMarkdown(page, '# First\n\n---\n\n# Second');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').last()).toHaveText('Second');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
  await page.getByRole('button', { name: 'Present fullscreen' }).click();
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  await page.keyboard.press('End');
  await expect(frame.locator('.marpit > svg.active h1')).toHaveText('Second');
  await page.keyboard.press('Home');
  await expect(frame.locator('.marpit > svg.active h1')).toHaveText('First');
  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeFocused();
});

test('fullscreen provides named controls, slide status and explicit exit', async ({ page }) => {
  await fillMarkdown(page, '# First\n\n---\n\n# Second\n\n---\n\n# Third');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').last()).toHaveText('Third');
  const present = page.getByRole('button', { name: 'Present fullscreen' });
  await expect(present).toBeEnabled();
  await present.click();
  const previous = frame.getByRole('button', { name: 'Previous slide' });
  const next = frame.getByRole('button', { name: 'Next slide' });
  const position = frame.getByRole('status');
  await expect(position).toHaveText('Slide 1 of 3');
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
  await previous.click({ force: true });
  await expect(position).toHaveText('Slide 1 of 3');
  await next.focus();
  await page.keyboard.press('Space');
  await expect(position).toHaveText('Slide 2 of 3');
  await expect(next).toBeFocused();
  // Focused native buttons retain their keyboard behavior.
  await page.keyboard.press('Space');
  await expect(position).toHaveText('Slide 3 of 3');
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toBeFocused();
  await previous.click();
  await expect(position).toHaveText('Slide 2 of 3');
  await frame.getByRole('button', { name: 'Exit presentation' }).click();
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
  await expect(present).toBeFocused();
});

test('theme changes do not replace the rendered slide document', async ({ page }) => {
  await fillMarkdown(page, '# First\n\n---\n\n# Second');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const section = frame.locator('section').first();
  await expect(section.locator('h1')).toHaveText('First');
  await expect(page.getByRole('button', { name: 'Present fullscreen' })).toBeEnabled();
  await section.evaluate(el => el.setAttribute('data-test-retained', 'yes'));
  await page.getByLabel('Editor theme').selectOption('dark');
  await expect(frame.locator('body')).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await expect(section).toHaveAttribute('data-test-retained', 'yes');
  await page.getByLabel('Editor theme').selectOption('light');
  await expect(frame.locator('body')).toHaveCSS('background-color', 'rgb(224, 224, 224)');
  await expect(section).toHaveAttribute('data-test-retained', 'yes');
});

test('standalone HTML can present and exit without the editor', async ({ page }) => {
  await fillMarkdown(page, '# First\n\n---\n\n# Second');
  const download = page.waitForEvent('download');
  await exportFromFileMenu(page, 'Export audience HTML (.html)');
  const exported = await download;
  const html = await readFile(await exported.path(), 'utf8');
  // Load the exported file as a top-level document without a service or editor.
  await page.goto('about:blank');
  await page.setContent(html);
  const start = page.getByRole('button', { name: 'Present slides' });
  await expect(start).toBeVisible();
  await start.click();
  await expect(page.getByRole('status')).toHaveText('Slide 1 of 2');
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(page.getByRole('status')).toHaveText('Slide 2 of 2');
  await expect(page.locator('.marpit > svg.active h1')).toHaveText('Second');
  await page.getByRole('button', { name: 'Exit presentation' }).click();
  await expect(start).toBeFocused();
  await expect(page.locator('section h1')).toHaveCount(2);
  await expect(page.getByRole('navigation', { name: 'Presentation controls' })).toBeHidden();
});

test('presentation controls fit a narrow viewport and forced-colors mode', async ({ page }) => {
  await fillMarkdown(page, '# First\n\n---\n\n# Second');
  const download = page.waitForEvent('download');
  await exportFromFileMenu(page, 'Export audience HTML (.html)');
  const html = await readFile(await (await download).path(), 'utf8');
  await page.goto('about:blank');
  await page.setContent(html);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Present slides' }).click();
  const previous = page.getByRole('button', { name: 'Previous slide' });
  const next = page.getByRole('button', { name: 'Next slide' });
  // :focus-visible follows keyboard modality, not programmatic focus after a click.
  await page.keyboard.press('Tab');
  await expect(previous).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  expect(await next.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(next).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Exit presentation' })).toBeInViewport();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Exit presentation' })).toBeHidden();
  await expect(page.locator('#deck-controls')).toBeHidden();
});
