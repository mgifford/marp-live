import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
}

async function editor(page: Page): Promise<Locator> {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  await (await editor(page)).fill(markdown);
}

async function caretLine(page: Page): Promise<number> {
  return (await editor(page)).evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;
  });
}

async function collapseSelection(page: Page): Promise<void> {
  await (await editor(page)).evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
}

async function chooseEditorMenu(page: Page, menuLabel: string, actionLabel: string): Promise<void> {
  const summary = page.locator('details.editor-menu > summary').filter({ hasText: menuLabel });
  await summary.click();
  await page.getByRole('button', { name: actionLabel, exact: true }).click();
}

function violationSummary(results: Awaited<ReturnType<AxeBuilder['analyze']>>): string {
  return results.violations.map(result => `${result.id} (${result.nodes.length})`).join(', ');
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('skip link is visible on focus and moves keyboard focus to the source editor', async ({ page }) => {
  const skip = page.getByRole('link', { name: 'Skip to Markdown source' });
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(await editor(page)).toBeFocused();
});

test('keyboard tab order is logical through the header, editor, splitter and preview controls', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to Markdown source' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('details.file-menu > summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Editor theme' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Present fullscreen', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open presenter view', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open audience view', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /^Review / })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('details.advanced:not(.file-menu) > summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Insert slide break', exact: true })).toBeFocused();
  for (const menuName of ['Format', 'Insert', 'Templates']) {
    await page.keyboard.press('Tab');
    await expect(page.locator('details.editor-menu > summary').filter({ hasText: menuName })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(await editor(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('separator', { name: 'Resize editor and preview' })).toBeFocused();
  await page.keyboard.press('Tab');
  const focusedName = await page.evaluate(() => (document.activeElement?.textContent ?? '').trim());
  expect(['Previous', 'Next']).toContain(focusedName);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Show outline', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('iframe[title="Slide preview"]')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Show outline', exact: true })).toBeFocused();
});

test('outline labels untitled slides and moves the caret to their first content line', async ({ page }) => {
  const markdown = [
    '---',
    'marp: true',
    'title: Untitled outline test',
    '---',
    '# First',
    '',
    '---',
    '',
    'Just content without a heading',
    '',
    '---',
    '',
    '# Last',
  ].join('\n');
  const lines = markdown.split('\n');
  await fillMarkdown(page, markdown);
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 3$/, { timeout: 20000 });
  await page.getByRole('button', { name: 'Show outline', exact: true }).click();
  const slideButtons = page.locator('.outline-slide-button');
  await expect(slideButtons).toHaveCount(3);
  await expect(slideButtons.nth(1)).toContainText('Untitled slide');
  await slideButtons.nth(1).click();
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 3');
  await expect(await editor(page)).toBeFocused();
  expect(await caretLine(page)).toBe(lines.indexOf('Just content without a heading'));
});

test('a rejected fullscreen request is announced and the presenter can retry successfully', async ({ page }) => {
  const present = page.getByRole('button', { name: 'Present fullscreen', exact: true });
  await expect(present).toBeEnabled();
  await page.evaluate(() => {
    const original = HTMLIFrameElement.prototype.requestFullscreen;
    (window as unknown as { __originalRequestFullscreen?: typeof original }).__originalRequestFullscreen = original;
    HTMLIFrameElement.prototype.requestFullscreen = function () {
      return Promise.reject(new DOMException('Denied for test', 'NotAllowedError'));
    };
  });
  await present.click();
  const error = page.locator('.preview-error');
  await expect(error).toHaveText('Fullscreen is unavailable in this browser.');
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(present).toBeFocused();

  await page.evaluate(() => {
    const original = (window as unknown as { __originalRequestFullscreen?: HTMLIFrameElement['requestFullscreen'] }).__originalRequestFullscreen;
    if (original) HTMLIFrameElement.prototype.requestFullscreen = original;
  });
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await present.click();
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
  await expect(present).toBeFocused();
});

test('a preview render error is announced, retains the last slide and recovers on the next edit', async ({ page }) => {
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').first()).toContainText('Marp Live', { timeout: 30000 });
  await page.evaluate(() => {
    const original = document.createElement.bind(document);
    (window as unknown as { __originalCreateElement?: typeof document.createElement }).__originalCreateElement = original;
    let failNextTemplate = true;
    document.createElement = function (tagName: string, options?: ElementCreationOptions) {
      if (failNextTemplate && tagName.toLowerCase() === 'template') {
        failNextTemplate = false;
        throw new Error('Simulated render failure');
      }
      return original(tagName, options);
    } as typeof document.createElement;
  });
  await fillMarkdown(page, '# Replacement\n\nThis first render is made to fail.');
  const error = page.locator('.preview-error');
  await expect(error).toHaveText('Unable to render slides. The last successful preview is retained.');
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(frame.locator('.marpit > svg.active h1')).toContainText('Marp Live');

  await page.evaluate(() => {
    const original = (window as unknown as { __originalCreateElement?: typeof document.createElement }).__originalCreateElement;
    if (original) document.createElement = original;
  });
  await fillMarkdown(page, '# Recovered\n\nA second edit renders again.');
  await expect(error).toHaveCount(0);
  await expect(frame.locator('.marpit > svg h1').first()).toHaveText('Recovered', { timeout: 30000 });
});

test('prefers-contrast tokens and reduced-motion handling are applied to authoring chrome', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more', reducedMotion: 'reduce' });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'dark');
  const dark = await page.evaluate(() => {
    const shell = getComputedStyle(document.querySelector('.app-shell')!);
    const button = getComputedStyle(document.querySelector('.button')!);
    return {
      muted: shell.getPropertyValue('--text-muted').trim(),
      border: shell.getPropertyValue('--border').trim(),
      transition: button.transitionDuration,
      animation: button.animationName,
      scroll: getComputedStyle(document.body).scrollBehavior,
    };
  });
  expect(dark).toMatchObject({ muted: '#d7e1ea', border: '#9db0c2', transition: '0s', animation: 'none', scroll: 'auto' });

  await page.emulateMedia({ colorScheme: 'light', contrast: 'more', reducedMotion: 'reduce' });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'light');
  expect(await page.locator('.app-shell').evaluate(element => getComputedStyle(element).getPropertyValue('--text-muted').trim())).toBe('#394653');
});

test('exported title/closing template output keeps language and alt text and has no detected axe violations', async ({ page }) => {
  const imageAlt = 'Un ordinateur affichant un graphique accessible';
  const source = [
    '---',
    'marp: true',
    'lang: fr-CA',
    'title: Démonstration accessible',
    'subtitle: Sources sûres et lisibles',
    'date: 2026-12-28',
    'location: Montréal',
    'speakers: Ada Lovelace; Grace Hopper',
    'closingTitle: Merci',
    'closingPrompt: Posez vos questions.',
    'contactEmail: hello@example.com',
    '---',
    '# Contenu principal',
    '',
    'Un paragraphe lisible avec un [lien utile](https://example.com/guide).',
    '',
    `![${imageAlt}](https://example.com/accessible-image.png)`,
    '',
    '| Étape | Résultat |',
    '| --- | --- |',
    '| Lire | Comprendre |',
    '',
    '```mermaid',
    'flowchart LR',
    '  accTitle: Du début à la fin',
    '  accDescr: Le début mène à la fin.',
    '  A[Début] --> B[Fin]',
    '```',
    '',
    '$x^2$',
  ].join('\n');
  await fillMarkdown(page, source);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  const preview = page.frameLocator('iframe[title="Slide preview"]');
  await expect(preview.locator('html')).toHaveAttribute('lang', 'fr-CA');
  const previewAlts = await preview.locator('img').evaluateAll(images => images.map(image => image.getAttribute('alt')?.trim() ?? ''));
  expect(previewAlts.length).toBeGreaterThanOrEqual(2);
  expect(previewAlts.every(Boolean)).toBe(true);
  await expect(preview.getByRole('img', { name: imageAlt })).toBeVisible();

  await collapseSelection(page);
  await chooseEditorMenu(page, 'Templates', 'Title slide');
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 2$/, { timeout: 20000 });
  await collapseSelection(page);
  await chooseEditorMenu(page, 'Templates', 'Closing slide');
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of 3$/, { timeout: 20000 });

  const download = page.waitForEvent('download');
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Export audience HTML (.html)', exact: true }).click();
  const html = await readFile(await (await download).path(), 'utf8');
  expect(html).toContain('<html lang="fr-CA">');
  expect(html).toContain(`alt="${imageAlt}"`);
  expect(html).toContain('Démonstration accessible');
  expect(html).toContain('Merci');

  await page.goto('about:blank');
  await page.setContent(html);
  await expect(page.getByRole('button', { name: 'Present slides' })).toBeVisible();
  const initial = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(initial.violations, violationSummary(initial)).toEqual([]);
  await page.getByRole('button', { name: 'Present slides' }).click();
  await expect(page.getByRole('status')).toHaveText('Slide 1 of 3');
  const presenting = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(presenting.violations, violationSummary(presenting)).toEqual([]);
});

test('dark authoring theme has no detected axe violations', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Editor theme' }).selectOption('dark');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', 'dark');
  const results = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(results.violations, violationSummary(results)).toEqual([]);
});
