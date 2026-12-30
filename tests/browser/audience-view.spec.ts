import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const DECK = [
  '---', 'marp: true', 'lang: en', 'title: Audience test', '---',
  '# Opening slide', '', 'Opening body.', '', '<!-- notes: PRIVATE NOTE for presenter -->',
  '', '---', '', '# Second slide', '', 'Second body.', '', '---', '', '# Third slide', '', 'Third body.',
].join('\n');

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function fillSource(page: Page, source: string): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Markdown source' });
  await input.fill(source);
  await input.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
}

async function openAudienceFromEditor(page: Page): Promise<Page> {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open audience view', exact: true }).click(),
  ]);
  await expect(popup.locator('.audience-status')).toHaveText(/^Slide \d+ of 3/, { timeout: 30000 });
  return popup;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Header Open audience view opens a clean snapshot at the base path with no editor or private notes', async ({ page }) => {
  await fillSource(page, DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const popup = await openAudienceFromEditor(page);
  expect(new URL(popup.url()).pathname).toMatch(/\/audience\/$/);
  expect(new URL(popup.url()).searchParams.get('session')).toBeTruthy();
  expect(new URL(popup.url()).hash).toBe('#slide=1');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');
  await expect(popup.locator('.audience-status')).toHaveClass(/visually-hidden/);
  await expect(popup.locator('.audience-fallback')).toHaveCount(0);
  const progress = popup.getByRole('progressbar', { name: 'Presentation progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '1');
  await expect(progress).toHaveAttribute('aria-valuemax', '3');
  await expect(progress).toHaveAttribute('aria-valuetext', 'Slide 1 of 3');
  await expect(popup.locator('.audience-progress-label')).toHaveText('1 / 3');
  expect(await popup.locator('.audience-progress').evaluate(element => getComputedStyle(element).height)).toBe('4px');
  const controlToggle = popup.getByRole('button', { name: 'Show controls', exact: true });
  await expect(controlToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(popup.locator('#audience-controls')).toBeHidden();
  await expect(popup.locator('.audience-hint')).toBeHidden();
  const barHeight = await popup.locator('.audience-bar').boundingBox().then(box => box?.height ?? 0);
  expect(barHeight).toBeLessThan(64);
  await expect(popup.getByRole('textbox', { name: 'Markdown source' })).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Open audience view', exact: true })).toHaveCount(0);

  const frame = popup.frameLocator('iframe.audience-frame');
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  await expect(frame.locator('body')).toHaveClass(/audience-mode/);
  await expect(frame.locator('h1').first()).toContainText('Opening slide');
  await expect(frame.locator('#deck-controls')).toBeHidden();
  expect(await popup.locator('body').innerText()).not.toContain('PRIVATE NOTE');
  expect(await frame.locator('body').innerText()).not.toContain('PRIVATE NOTE');

  await fillSource(page, '---\nmarp: true\nlang: en\n---\n# Edited in editor');
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');
  await expect(frame.locator('h1').first()).toContainText('Opening slide');
  await popup.close();
});

test('Audience keyboard, deep links, TOC and appearance stay synchronized and restore valid state', async ({ page }) => {
  await fillSource(page, DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const popup = await openAudienceFromEditor(page);
  const frame = popup.frameLocator('iframe.audience-frame');
  const stage = popup.locator('main.audience-stage');
  await stage.focus();
  await popup.keyboard.press('ArrowRight');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 2 of 3 — Second slide');
  const progress = popup.getByRole('progressbar', { name: 'Presentation progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '2');
  await expect(progress).toHaveAttribute('aria-valuetext', 'Slide 2 of 3');
  await expect(popup.locator('.audience-progress-label')).toHaveText('2 / 3');
  expect(new URL(popup.url()).hash).toBe('#slide=2');
  await popup.keyboard.press('End');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide');
  await expect(new URL(popup.url()).hash).toBe('#slide=3');
  await popup.keyboard.press('Home');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');

  const deepLink = popup.url().replace(/#.*$/, '#slide=3');
  await popup.goto(deepLink);
  await expect(popup.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide', { timeout: 30000 });
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  await popup.reload();
  await expect(popup.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide', { timeout: 30000 });
  await popup.waitForTimeout(300);
  await expect(popup.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide');
  await popup.locator('.audience-button', { hasText: 'Show controls' }).click();
  await expect(popup.locator('#audience-controls')).toBeVisible();
  await expect(popup.locator('.audience-hint')).toBeVisible();
  await popup.getByRole('button', { name: 'Slide contents', exact: true }).click();
  const toc = popup.getByRole('dialog', { name: 'Slides' });
  await expect(toc).toBeVisible();
  await expect(toc.getByRole('button', { name: /Third slide/ })).toHaveAttribute('aria-current', 'true');
  await toc.getByRole('button', { name: /Opening slide/ }).click();
  await expect(toc).toBeHidden();
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');
  await expect.poll(() => popup.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
  await popup.keyboard.press('ArrowRight');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 2 of 3 — Second slide');
  expect(new URL(popup.url()).hash).toBe('#slide=2');
  await popup.keyboard.press('ArrowLeft');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');

  await popup.getByLabel('Presentation appearance').selectOption('dark');
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(frame.locator('.marpit > svg.active')).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  await expect(popup).toHaveTitle('Audience — Audience test — Opening slide');
  expect(new URL(popup.url()).searchParams.get('appearance')).toBe('dark');
  await popup.reload();
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide', { timeout: 30000 });
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await popup.getByRole('button', { name: 'Show controls', exact: true }).click();
  await expect(popup.getByRole('button', { name: 'Previous slide', exact: true })).toBeDisabled();
  await expect(popup.getByRole('button', { name: 'Next slide', exact: true })).toBeEnabled();
  const tocTrigger = popup.getByRole('button', { name: 'Slide contents', exact: true });
  await tocTrigger.click();
  await expect(toc).toBeVisible();
  await popup.keyboard.press('Escape');
  await expect(toc).toBeHidden();
  await expect(tocTrigger).toBeFocused();

  await popup.evaluate(() => { window.location.hash = 'slide=99'; });
  await expect(popup.locator('.audience-notice')).toContainText('outside this 3-slide deck');
  await expect(popup.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide');
  expect(new URL(popup.url()).hash).toBe('#slide=1');

  await popup.setViewportSize({ width: 390, height: 844 });
  expect(await popup.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page: popup }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);
  await popup.close();
});

test('Audience route explains missing sessions without crashing and returns to the editor', async ({ page }) => {
  await page.goto('./audience/');
  await expect(page.getByRole('heading', { name: 'Audience view unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('does not identify a session');
  await expect(page.getByRole('link', { name: 'Return to the editor' })).toHaveAttribute('href', '../');
});

test('A blocked audience pop-up shows an actionable local message', async ({ page }) => {
  await page.evaluate(() => { window.open = () => null; });
  await fillSource(page, DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  await page.getByRole('button', { name: 'Open audience view', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('audience window was blocked');
});

test('The audience HTML has an accessible pre-JavaScript fallback that is replaced on mount', async ({ page }) => {
  const response = await page.request.get(new URL('audience/', page.url()).href);
  await expect(response).toBeOK();
  const html = await response.text();
  expect(html).toContain('<main class="audience-fallback">');
  expect(html).toContain('<h1>Audience view</h1>');
  expect(html).toContain('needs JavaScript');
});
