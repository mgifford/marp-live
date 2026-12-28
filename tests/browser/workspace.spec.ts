import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(markdown);
  await editor.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
}

async function getCaretLine(page: Page): Promise<number> {
  return page.getByRole('textbox', { name: 'Markdown source' }).evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;
  });
}

async function putCaretAtLine(page: Page, line: number): Promise<void> {
  await page.getByRole('textbox', { name: 'Markdown source' }).evaluate((element, targetLine) => {
    const textarea = element as HTMLTextAreaElement;
    const lines = textarea.value.split('\n');
    let offset = 0;
    for (let index = 0; index < targetLine; index++) offset += lines[index].length + 1;
    textarea.setSelectionRange(offset, offset);
    textarea.focus();
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', bubbles: true }));
  }, line);
}

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
}

const THREE_SLIDES = '# One\n\n---\n\n## Two\n\nBody text\n\n---\n\n### Three\n\nClosing text';

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
});

test('caret location and Previous/Next keep the editor and active slide in sync', async ({ page }) => {
  await waitForDeck(page);
  await fillMarkdown(page, THREE_SLIDES);

  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  const previous = page.getByRole('button', { name: 'Previous', exact: true });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const position = page.locator('#slide-position');

  await expect(position).toHaveText('Slide 1 of 3');
  await expect(previous).toBeDisabled();
  await expect(frame.locator('.marpit > svg').nth(0)).toBeVisible();
  await expect(frame.locator('.marpit > svg').nth(1)).toBeHidden();

  await putCaretAtLine(page, THREE_SLIDES.split('\n').indexOf('## Two'));
  await expect(position).toHaveText('Slide 2 of 3');
  await expect(frame.locator('.marpit > svg').nth(1)).toBeVisible();
  await expect(frame.locator('.marpit > svg').nth(0)).toBeHidden();

  await next.focus();
  await next.click();
  await expect(position).toHaveText('Slide 3 of 3');
  await expect(next).toBeDisabled();
  await expect(frame.locator('.marpit > svg').nth(2)).toBeVisible();
  expect(await getCaretLine(page)).toBe(THREE_SLIDES.split('\n').indexOf('### Three'));

  await previous.click();
  await expect(position).toHaveText('Slide 2 of 3');
  expect(await getCaretLine(page)).toBe(THREE_SLIDES.split('\n').indexOf('## Two'));
  await expect(editor).toBeInViewport();

  await putCaretAtLine(page, 0);
  await expect(position).toHaveText('Slide 1 of 3');
  await expect(previous).toBeDisabled();
});

test('the Marp-derived outline ignores fences and jumps to slide and heading source lines', async ({ page }) => {
  await waitForDeck(page);
  const markdown = [
    '---',
    'marp: true',
    '---',
    '# Opening',
    '',
    '```yaml',
    '---',
    '# Not a heading',
    '---',
    '```',
    '',
    '---',
    '',
    '## Second slide',
    '',
    '### Detail heading',
    '',
    '---',
    '',
    '# Closing',
  ].join('\n');
  const lines = markdown.split('\n');
  await fillMarkdown(page, markdown);

  const toggle = page.getByRole('button', { name: 'Show outline', exact: true });
  await toggle.focus();
  await toggle.click();
  const hideToggle = page.getByRole('button', { name: 'Hide outline', exact: true });
  await expect(hideToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#support-pane')).toBeVisible();
  await expect(hideToggle).toBeFocused();

  const slideButtons = page.locator('.outline-slide-button');
  await expect(slideButtons).toHaveCount(3);
  await expect(slideButtons.nth(0)).toContainText('Opening');
  await expect(slideButtons.nth(1)).toContainText('Second slide');
  await expect(slideButtons.nth(2)).toContainText('Closing');

  await slideButtons.nth(1).click();
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 3');
  await expect(slideButtons.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toBeFocused();
  expect(await getCaretLine(page)).toBe(lines.indexOf('## Second slide'));

  await page.locator('.outline-subheading').click();
  expect(await getCaretLine(page)).toBe(lines.indexOf('### Detail heading'));
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 3');

  await page.getByRole('button', { name: 'Hide outline', exact: true }).click();
  await expect(page.locator('#support-pane')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Show outline', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

test('keyboard resizing persists layout preferences separately from Markdown', async ({ page }) => {
  await waitForDeck(page);
  const sentinel = '# Layout-only sentinel\n\nDeck text must not enter localStorage.';
  await fillMarkdown(page, sentinel);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });

  const separator = page.getByRole('separator', { name: 'Resize editor and preview' });
  await expect(separator).toHaveAttribute('aria-valuenow', '50');
  await separator.focus();
  await page.keyboard.press('ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '52');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '57');
  await page.keyboard.press('End');
  await expect(separator).toHaveAttribute('aria-valuenow', '70');
  await page.keyboard.press('Home');
  await expect(separator).toHaveAttribute('aria-valuenow', '30');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '34');

  await page.getByText('Advanced', { exact: true }).click();
  const widthSlider = page.getByLabel('Editor width', { exact: true });
  await expect(widthSlider).toBeVisible();
  await expect(widthSlider).toHaveAttribute('aria-valuetext', '34% editor width');
  await widthSlider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '35');

  await page.getByText('Advanced', { exact: true }).click();
  await expect(widthSlider).toBeHidden();
  await page.getByRole('button', { name: 'Show outline', exact: true }).click();
  await expect(page.locator('#support-pane')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('marp-live:layout:v1'))).toContain('"editorPercent":35');
  const storedLayout = await page.evaluate(() => localStorage.getItem('marp-live:layout:v1'));
  expect(storedLayout).toContain('"outlineOpen":true');
  expect(storedLayout).not.toContain('Layout-only sentinel');
  expect(storedLayout).not.toContain('Deck text must not enter localStorage');

  await page.reload();
  await expect(page.getByRole('separator', { name: 'Resize editor and preview' })).toHaveAttribute('aria-valuenow', '35');
  await expect(page.locator('#support-pane')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide outline', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(sentinel);
});

test('the splitter also resizes by pointer drag and resets on double-click', async ({ page }) => {
  await waitForDeck(page);
  const separator = page.getByRole('separator', { name: 'Resize editor and preview' });
  const box = await separator.boundingBox();
  expect(box).not.toBeNull();
  const before = Number(await separator.getAttribute('aria-valuenow'));
  const { x, y, width, height } = box!;

  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 100, y + height / 2, { steps: 5 });
  await page.mouse.up();
  const after = Number(await separator.getAttribute('aria-valuenow'));
  expect(after).toBeGreaterThan(before);

  await separator.dblclick();
  await expect(separator).toHaveAttribute('aria-valuenow', '50');
});

test('narrow pane tabs switch without losing source and move focus predictably', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tablist = page.getByRole('tablist', { name: 'Workspace panes' });
  await expect(tablist).toBeVisible();

  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  const sentinel = '# Narrow deck\n\nKeep this text through pane switches.';
  await fillMarkdown(page, sentinel);
  await expect(page.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#preview-pane')).toBeHidden();

  await page.getByRole('tab', { name: 'Edit' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Preview' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#preview-pane')).toBeVisible();
  await expect(page.locator('#editor-pane')).toBeHidden();
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1');

  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Support' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Support' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#support-pane')).toBeVisible();
  await expect(page.locator('.outline-slide-button')).toHaveCount(1);

  // Activating an outline slide moves focus back to the editor pane.
  await page.locator('.outline-slide-button').click();
  await expect(page.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(sentinel);

  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('#preview-pane')).toBeVisible();
  await expect(page.locator('#editor-pane')).toBeHidden();
  await page.setViewportSize({ width: 320, height: 720 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('forced-colors treats the primary action like other native buttons', async ({ page }) => {
  await waitForDeck(page);
  await page.emulateMedia({ forcedColors: 'active' });
  const present = page.getByRole('button', { name: 'Present fullscreen', exact: true });
  const help = page.getByRole('button', { name: 'Help', exact: true });
  const readColors = (locator: Locator) => locator.evaluate(element => {
    const style = getComputedStyle(element);
    return { backgroundColor: style.backgroundColor, color: style.color };
  });

  const presentColors = await readColors(present);
  const helpColors = await readColors(help);
  expect(presentColors).toEqual(helpColors);
  expect(presentColors.backgroundColor).not.toBe(presentColors.color);
});

test('help dialog traps its content and restores focus on Escape and Close', async ({ page }) => {
  await waitForDeck(page);
  const help = page.getByRole('button', { name: 'Help', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Using this workspace' });

  await help.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Using this workspace' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();

  await help.click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
});

test('axe finds no violations with the outline, help dialog or narrow pane tabs open', async ({ page }) => {
  await waitForDeck(page);
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

  await page.getByRole('button', { name: 'Show outline', exact: true }).click();
  const outlineResults = await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze();
  expect(outlineResults.violations).toEqual([]);

  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const dialogResults = await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze();
  expect(dialogResults.violations).toEqual([]);
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.getByRole('tablist', { name: 'Workspace panes' })).toBeVisible();
  const narrowResults = await new AxeBuilder({ page }).exclude('iframe').withTags(tags).analyze();
  expect(narrowResults.violations).toEqual([]);
});
