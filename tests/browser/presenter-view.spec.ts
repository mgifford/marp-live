import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PRESENTER_DECK = [
  '---', 'marp: true', 'lang: en', 'title: Presenter test', 'durationMinutes: 1', '---',
  '# Opening slide', '', 'Opening body.', '',
  '<!-- notes: PRIVATE PRESENTER NOTE -->', '', '<!-- resources: https://example.test/reference -->', '', '<!-- script: Say the opening line. -->',
  '', '---', '', '# Second slide', '', 'Second body.', '', '<!-- notes: Second slide notes. -->',
  '', '---', '', '# Third slide', '', 'Third body.', '', '<!-- notes: Final slide notes. -->',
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

async function openPresenterFromEditor(page: Page): Promise<Page> {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open presenter view', exact: true }).click(),
  ]);
  await expect(popup.locator('.presenter-status')).toHaveText(/^Slide \d+ of 3/, { timeout: 30000 });
  return popup;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Header Open presenter view exposes native previews, speaker support, outline, progress and timer', async ({ page }) => {
  await fillSource(page, PRESENTER_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const popup = await openPresenterFromEditor(page);
  const sessionId = new URL(popup.url()).searchParams.get('session');
  expect(new URL(popup.url()).pathname).toMatch(/\/presenter\/$/);
  await expect(popup).toHaveTitle('Presenter — Presenter test — Opening slide');
  expect(sessionId).toBeTruthy();
  expect(new URL(popup.url()).hash).toBe('#slide=1');
  await expect(popup.getByRole('heading', { level: 1, name: 'Presenter test' })).toBeVisible();
  await expect(popup.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide');
  await expect(popup.locator('.presenter-fallback')).toHaveCount(0);

  const current = popup.frameLocator('iframe[title^="Current slide:"]');
  const next = popup.frameLocator('iframe[title^="Next slide:"]');
  await expect(current.locator('body')).toHaveClass(/presentation-mode/);
  await expect(current.locator('body')).toHaveClass(/audience-mode/);
  await expect(current.locator('svg.active')).toContainText('Opening slide');
  await expect(next.locator('svg.active')).toContainText('Second slide');
  await expect(popup.locator('.presenter-end')).toHaveCount(0);

  const presenterBody = await popup.locator('body').innerText();
  expect(presenterBody).toContain('PRIVATE PRESENTER NOTE');
  expect(presenterBody).toContain('https://example.test/reference');
  expect(presenterBody).toContain('Say the opening line.');
  expect(await current.locator('body').innerText()).not.toContain('PRIVATE PRESENTER NOTE');
  expect(await next.locator('body').innerText()).not.toContain('PRIVATE PRESENTER NOTE');

  const outline = popup.getByRole('navigation', { name: 'Presenter deck outline' });
  await expect(outline.getByRole('button', { name: /Opening slide/ })).toHaveAttribute('aria-current', 'true');
  await expect(outline.getByRole('button', { name: /Second slide/ })).toBeVisible();
  await expect(outline.getByRole('button', { name: /Third slide/ })).toBeVisible();
  await expect(popup.getByRole('timer')).toHaveText('1:00 remaining');
  await expect(popup.getByRole('progressbar', { name: 'Time used' })).toHaveAttribute('value', '0');
  await expect(popup.getByRole('progressbar', { name: 'Slide progress' })).toHaveAttribute('value', '1');
  await expect(popup.locator('.presenter-progress', { hasText: 'Slide progress' })).toContainText('Slide 1 of 3 (33% through)');
  await expect(popup.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
  await expect(popup.getByLabel('Auto-start after moving from slide 1 to slide 2')).not.toBeChecked();

  const axe = await new AxeBuilder({ page: popup }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);
  await popup.close();
});

test('Presenter and audience sync slide/appearance both ways, reconnect, protect notes and isolate sessions', async ({ page }) => {
  await fillSource(page, PRESENTER_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const presenter = await openPresenterFromEditor(page);
  const current = presenter.frameLocator('iframe[title^="Current slide:"]');
  const next = presenter.frameLocator('iframe[title^="Next slide:"]');
  const presenterSession = new URL(presenter.url()).searchParams.get('session');
  await expect(current.locator('svg.active')).toContainText('Opening slide');
  await expect(next.locator('svg.active')).toContainText('Second slide');

  const [audience] = await Promise.all([
    presenter.waitForEvent('popup'),
    presenter.getByRole('button', { name: 'Open audience window', exact: true }).click(),
  ]);
  await expect(audience.locator('.audience-status')).toHaveText('Slide 1 of 3 — Opening slide', { timeout: 30000 });
  expect(new URL(audience.url()).searchParams.get('session')).toBe(presenterSession);
  expect(new URL(audience.url()).pathname).toMatch(/\/audience\/$/);
  const audienceFrame = audience.frameLocator('iframe.audience-frame');
  await expect(audienceFrame.locator('body')).toHaveClass(/presentation-mode/);
  expect(await audience.locator('body').innerText()).not.toContain('PRIVATE PRESENTER NOTE');
  expect(await audienceFrame.locator('body').innerText()).not.toContain('PRIVATE PRESENTER NOTE');

  await presenter.getByRole('button', { name: 'Next slide', exact: true }).click();
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 2 of 3 — Second slide');
  await expect(audience.locator('.audience-status')).toHaveText('Slide 2 of 3 — Second slide');
  await expect(current.locator('svg.active')).toContainText('Second slide');
  await expect(next.locator('svg.active')).toContainText('Third slide');

  await audience.getByRole('button', { name: 'Show controls', exact: true }).click();
  await audience.getByLabel('Presentation appearance').selectOption('dark');
  await expect(audienceFrame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(presenter.locator('.presenter-toolbar select')).toHaveValue('dark');
  await expect(current.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(next.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(current.locator('.marpit > svg.active')).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  await expect(next.locator('.marpit > svg.active')).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  await expect(presenter).toHaveTitle('Presenter — Presenter test — Second slide');
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(PRESENTER_DECK);

  await audience.locator('main.audience-stage').focus();
  await audience.keyboard.press('ArrowRight');
  await expect(audience.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide');
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 3 of 3 — Third slide');
  await expect(current.locator('svg.active')).toContainText('Third slide');
  await expect(presenter.locator('.presenter-end')).toHaveText('End of deck. This is the last slide.');

  await presenter.getByRole('button', { name: 'Previous slide', exact: true }).click();
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 2 of 3 — Second slide');
  await expect(audience.locator('.audience-status')).toHaveText('Slide 2 of 3 — Second slide');

  await audience.close();
  const [reopened] = await Promise.all([
    presenter.waitForEvent('popup'),
    presenter.getByRole('button', { name: 'Open audience window', exact: true }).click(),
  ]);
  await expect(reopened.locator('.audience-status')).toHaveText('Slide 2 of 3 — Second slide', { timeout: 30000 });
  await expect(reopened.frameLocator('iframe.audience-frame').locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await presenter.getByRole('button', { name: 'Next slide', exact: true }).click();
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 3 of 3 — Third slide');
  await expect(reopened.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide');

  // A second snapshot/session must stay isolated from the first window pair.
  const [otherPresenter] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open presenter view', exact: true }).click(),
  ]);
  await expect(otherPresenter.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide', { timeout: 30000 });
  expect(new URL(otherPresenter.url()).searchParams.get('session')).not.toBe(presenterSession);
  await otherPresenter.getByRole('button', { name: 'Next slide', exact: true }).click();
  await expect(otherPresenter.locator('.presenter-status')).toHaveText('Slide 2 of 3 — Second slide');
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 3 of 3 — Third slide');
  await expect(reopened.locator('.audience-status')).toHaveText('Slide 3 of 3 — Third slide');
  await otherPresenter.close();
  await reopened.close();
  await presenter.close();
});

test('Presenter timer auto-starts, pauses, resets and adjusts minutes without reloading the previews', async ({ page }) => {
  await fillSource(page, PRESENTER_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const popup = await openPresenterFromEditor(page);
  const timer = popup.getByRole('timer');
  await expect(timer).toHaveAttribute('aria-live', 'off');
  await expect(timer).toHaveText('1:00 remaining');
  await popup.getByLabel('Auto-start after moving from slide 1 to slide 2').check();
  await popup.getByRole('button', { name: 'Next slide', exact: true }).click();
  await expect(popup.locator('.presenter-status')).toHaveText('Slide 2 of 3 — Second slide');
  await expect(popup.getByRole('button', { name: 'Pause timer', exact: true })).toBeVisible();

  await popup.locator('iframe[title^="Current slide:"]').evaluate(element => element.setAttribute('data-tick-sentinel', 'keep'));
  await expect(timer).not.toHaveText('1:00 remaining', { timeout: 5000 });
  await expect(popup.locator('iframe[title^="Current slide:"]')).toHaveAttribute('data-tick-sentinel', 'keep');
  await expect(popup.locator('iframe[title^="Current slide:"]')).toHaveCount(1);
  await expect(popup.getByRole('progressbar', { name: 'Time used' })).not.toHaveAttribute('value', '0');

  await popup.getByRole('button', { name: 'Pause timer', exact: true }).click();
  const paused = await timer.textContent();
  await popup.waitForTimeout(1200);
  await expect(timer).toHaveText(paused ?? '');
  await popup.getByRole('button', { name: 'Reset timer', exact: true }).click();
  await expect(timer).toHaveText('1:00 remaining');
  await expect(popup.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
  await popup.getByRole('button', { name: '+1 minute', exact: true }).click();
  await expect(timer).toHaveText('2:00 remaining');
  await popup.getByRole('button', { name: '−1 minute', exact: true }).click();
  await expect(timer).toHaveText('1:00 remaining');
  await popup.close();
});

test('Presenter panel order, minimize, width, lock and reset are keyboard-operable, persisted and reflow', async ({ page }) => {
  await fillSource(page, PRESENTER_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const popup = await openPresenterFromEditor(page);
  await expect(popup.locator('#presenter-main h2')).toHaveText(['Current slide', 'Next slide', 'Speaker notes and support', 'Deck outline', 'Timer and progress']);

  const moveTimer = popup.getByRole('button', { name: 'Move Timer and progress panel earlier', exact: true });
  await moveTimer.click();
  await expect(popup.locator('#presenter-main h2')).toHaveText(['Current slide', 'Next slide', 'Speaker notes and support', 'Timer and progress', 'Deck outline']);
  await expect(moveTimer).toBeFocused();

  const minimizeNotes = popup.getByRole('button', { name: 'Minimize Speaker notes and support panel', exact: true });
  await minimizeNotes.click();
  await expect(popup.locator('#presenter-notes-body')).toHaveCount(0);
  const restoreNotes = popup.getByRole('button', { name: 'Restore Speaker notes and support panel', exact: true });
  await expect(restoreNotes).toHaveAttribute('aria-expanded', 'false');
  await expect(restoreNotes).toBeFocused();

  const wider = popup.getByRole('button', { name: 'Make wider Current slide panel', exact: true });
  await wider.click();
  const currentPanel = popup.locator('section[aria-labelledby="presenter-current-heading"]');
  await expect(currentPanel).toHaveClass(/\bwide\b/);
  await expect(popup.getByRole('button', { name: 'Make narrower Current slide panel', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await popup.getByLabel('Lock slide controls').check();
  await expect(popup.getByRole('button', { name: 'Next slide', exact: true })).toBeDisabled();
  await popup.locator('.presenter-grid').focus();
  await popup.keyboard.press('ArrowRight');
  await expect(popup.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide');

  await popup.reload();
  await expect(popup.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide', { timeout: 30000 });
  await expect(popup.locator('#presenter-main h2')).toHaveText(['Current slide', 'Next slide', 'Speaker notes and support', 'Timer and progress', 'Deck outline']);
  await expect(popup.locator('#presenter-notes-body')).toHaveCount(0);
  await expect(popup.locator('section[aria-labelledby="presenter-current-heading"]')).toHaveClass(/\bwide\b/);
  await expect(popup.getByLabel('Lock slide controls')).toBeChecked();
  await expect(popup.getByRole('button', { name: 'Next slide', exact: true })).toBeDisabled();

  await popup.getByRole('button', { name: 'Reset layout', exact: true }).click();
  await expect(popup.locator('#presenter-main h2')).toHaveText(['Current slide', 'Next slide', 'Speaker notes and support', 'Deck outline', 'Timer and progress']);
  await expect(popup.locator('#presenter-notes-body')).toHaveCount(1);
  await expect(popup.locator('section[aria-labelledby="presenter-current-heading"]')).not.toHaveClass(/\bwide\b/);
  await expect(popup.getByLabel('Lock slide controls')).not.toBeChecked();
  await expect(popup.getByRole('button', { name: 'Next slide', exact: true })).toBeEnabled();

  await popup.setViewportSize({ width: 390, height: 844 });
  expect(await popup.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await popup.close();
});

test('Presenter view explains missing sessions and recovers from invalid links and shared state', async ({ page }) => {
  await page.goto('./presenter/');
  await expect(page.getByRole('heading', { level: 1, name: 'Presenter view unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('does not identify a session');
  await expect(page.getByRole('link', { name: 'Return to the editor' })).toHaveAttribute('href', '../');
  await page.goto('./presenter/?session=not-in-this-browser');
  await expect(page.getByRole('alert')).toContainText('was not found in this browser');

  await page.goto('./');
  await waitForDeck(page);
  await fillSource(page, PRESENTER_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
  const presenter = await openPresenterFromEditor(page);
  const sessionId = new URL(presenter.url()).searchParams.get('session');
  const badUrl = presenter.url().replace(/#.*$/, '#slide=99');
  await presenter.goto(badUrl);
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide', { timeout: 30000 });
  await expect(presenter.locator('.presenter-message-line')).toContainText('outside this 3-slide deck');
  expect(new URL(presenter.url()).hash).toBe('#slide=1');

  const stateKey = `marp-live:presentation-state:v1:${sessionId}`;
  const before = await presenter.evaluate(key => localStorage.getItem(key), stateKey);
  expect(before).toBeTruthy();
  await presenter.evaluate(key => {
    const raw = localStorage.getItem(key);
    if (!raw) throw new Error('no state');
    const current = JSON.parse(raw) as { revision: number };
    const bad = JSON.stringify({ ...current, revision: current.revision + 1, slideIndex: 99, updatedBy: 'invalid-writer', updatedAt: Date.now() + 1000 });
    localStorage.setItem(key, bad);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: bad, oldValue: raw, storageArea: localStorage }));
  }, stateKey);
  await expect(presenter.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide');
  await expect.poll(async () => presenter.evaluate(key => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { slideIndex: number }).slideIndex : -1;
  }, stateKey)).toBe(0);
  await presenter.evaluate(() => { window.open = () => null; });
  await presenter.getByRole('button', { name: 'Open audience window', exact: true }).click();
  await expect(presenter.getByRole('alert')).toContainText('audience window was blocked');
  await presenter.close();
});

test.describe('Presenter view forced-colors preference', () => {
  test.use({ forcedColors: 'active', reducedMotion: 'reduce' });
  test('keeps the controls, notes, timer and status usable with reduced motion', async ({ page }) => {
    await fillSource(page, PRESENTER_DECK);
    await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 3', { timeout: 20000 });
    const popup = await openPresenterFromEditor(page);
    expect(await popup.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
    await expect(popup.locator('.presenter-status')).toHaveText('Slide 1 of 3 — Opening slide');
    await expect(popup.getByRole('button', { name: 'Next slide', exact: true })).toBeVisible();
    await expect(popup.getByRole('timer')).toHaveText('1:00 remaining');
    await expect(popup.locator('#presenter-notes-body')).toContainText('PRIVATE PRESENTER NOTE');
    const next = popup.getByRole('button', { name: 'Next slide', exact: true });
    await next.focus();
    expect(await next.evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe('none');
    await next.press('Enter');
    await expect(popup.locator('.presenter-status')).toHaveText('Slide 2 of 3 — Second slide');
    await expect(popup.getByRole('timer')).toHaveText('1:00 remaining');
  });
});
