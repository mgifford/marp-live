import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function editor(page: Page): Promise<Locator> {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  await (await editor(page)).fill(markdown);
}

async function putCaretInText(page: Page, text: string): Promise<void> {
  await (await editor(page)).evaluate((element, target) => {
    const textarea = element as HTMLTextAreaElement;
    const offset = textarea.value.indexOf(target);
    if (offset === -1) throw new Error(`Could not find ${target}`);
    textarea.focus();
    textarea.setSelectionRange(offset, offset);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  }, text);
}

type ColorPair = { color: number[]; background: number[]; filter: string };

function luminance(rgb: number[]): number {
  return rgb.slice(0, 3)
    .map(value => value / 255)
    .map(value => value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}

function contrastRatio(foreground: number[], background: number[]): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

async function colorsOf(locator: Locator): Promise<ColorPair> {
  return locator.evaluate(element => {
    const style = getComputedStyle(element);
    const parse = (value: string): number[] => {
      const parts = value.match(/\d+(?:\.\d+)?/g);
      if (!parts || parts.length < 3) throw new Error(`Cannot parse colour ${value}`);
      return parts.slice(0, 3).map(Number);
    };
    let background = 'transparent';
    let parent: Element | null = element;
    while (parent) {
      const value = getComputedStyle(parent).backgroundColor;
      if (!value.includes('rgba(0, 0, 0, 0)') && value !== 'transparent') {
        background = value;
        break;
      }
      parent = parent.parentElement;
    }
    return { color: parse(style.color), background: parse(background), filter: style.filter };
  });
}

async function assertReadableText(frame: ReturnType<Page['frameLocator']>, minimum: number): Promise<number> {
  let minimumSeen = Infinity;
  for (const selector of ['section h1', 'section p', 'section p a', 'section blockquote', 'section th', 'section td', 'section pre']) {
    const element = frame.locator(selector).first();
    if (await element.count() === 0) continue;
    const pair = await colorsOf(element);
    const ratio = contrastRatio(pair.color, pair.background);
    minimumSeen = Math.min(minimumSeen, ratio);
    expect(ratio, `${selector} contrast`).toBeGreaterThanOrEqual(minimum);
    expect(pair.filter).not.toMatch(/invert|hue-rotate/i);
  }
  return minimumSeen;
}

function themeDeck(theme: string): string {
  return [
    '---',
    'marp: true',
    `theme: ${theme}`,
    '---',
    '# Contrast heading',
    '',
    'Plain paragraph with a [useful link](https://example.com/docs).',
    '',
    '> Quoted text for contrast.',
    '',
    '![A small descriptive photo](https://example.com/photo.png)',
    '',
    '| Header one | Header two |',
    '| --- | --- |',
    '| Cell one | Cell two |',
    '',
    '```js',
    'const answer = 42;',
    '```',
  ].join('\n');
}

const GRADIENT_DECK = [
  '---',
  'marp: true',
  'theme: default',
  'class: lead',
  'paginate: true',
  'backgroundColor: #f0f4f8',
  'style: |',
  '  section {',
  '    background: linear-gradient(135deg, #f0f4f8 0%, #dbeafe 100%);',
  '    --h1-color: #0284c7;',
  '    --color-foreground: #1e293b;',
  '    font-family: Inter, sans-serif;',
  '  }',
  '  h1 { text-shadow: 2px 2px 4px rgba(0,0,0,0.1); }',
  '---',
  '# Gradient example',
  '',
  'Text with a [useful link](https://example.com/docs).',
].join('\n');

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('presentation appearance is keyboard-operable, reversible and leaves source and export defaults untouched', async ({ page }) => {
  const source = '# One\n\n---\n\n## Two\n\nBody text\n\n---\n\n### Three\n\nClosing text';
  await fillMarkdown(page, source);
  await putCaretInText(page, '## Two');
  await expect(page.locator('#slide-position')).toHaveText('Slide 2 of 3');
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  const present = page.getByRole('button', { name: 'Present fullscreen', exact: true });
  await expect(present).toBeEnabled();
  await page.getByRole('combobox', { name: 'Editor theme' }).selectOption('dark');
  await present.click();

  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  const appearance = frame.getByLabel('Presentation appearance');
  await expect(appearance.locator('option')).toHaveText(['Original', 'Light', 'Light — enhanced contrast (AAA target)', 'Dark', 'Dark — enhanced contrast (AAA target)']);
  await expect(appearance).toHaveValue('original');
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'original');
  await expect(frame.getByRole('status')).toHaveText('Slide 2 of 3');

  await appearance.focus();
  await page.keyboard.press('l');
  await expect(appearance).toHaveValue('light');
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'light');
  await appearance.selectOption('dark');
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(frame.getByRole('status')).toHaveText('Slide 2 of 3');
  await expect(appearance).toBeFocused();
  await page.getByRole('combobox', { name: 'Editor theme' }).evaluate(element => {
    (element as HTMLSelectElement).value = 'light';
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await expect(frame.locator('section').first()).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  expect(await appearance.evaluate(element => getComputedStyle(element).minHeight)).toBe('44px');
  expect(await appearance.boundingBox().then(box => box?.height ?? 0)).toBeGreaterThanOrEqual(44);

  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
  await expect(await editor(page)).toHaveValue(source);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device');
  expect(await page.evaluate(() => localStorage.getItem('marp-live:layout:v1') ?? '')).not.toContain('presentationAppearance');

  const download = page.waitForEvent('download');
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Export audience HTML (.html)', exact: true }).click();
  const html = await readFile(await (await download).path(), 'utf8');
  expect(html.match(/<body[^>]*data-presentation-appearance="([^"]+)"/)?.[1]).toBe('original');
  expect(html).toContain('<option value="light-enhanced">Light — enhanced contrast (AAA target)</option>');
  expect(html).toContain('<option value="dark-enhanced">Dark — enhanced contrast (AAA target)</option>');

  await present.click();
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);

  await fillMarkdown(page, `${source}\n\nAn edit after selecting the appearance.`);
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
  await present.click();
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark');
  await page.keyboard.press('Escape');
  await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);

  await page.reload();
  await waitForDeck(page);
  await expect(present).toBeEnabled();
  await present.click();
  const reloadedFrame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(reloadedFrame.getByLabel('Presentation appearance')).toHaveValue('original');
  await expect(reloadedFrame.locator('body')).toHaveAttribute('data-presentation-appearance', 'original');
});

test('presentation appearance applies AA/AAA-readable palette to built-in themes and the gradient example', async ({ page }) => {
  const expectedBackgrounds: Record<string, string> = {
    light: 'rgb(255, 255, 255)',
    'light-enhanced': 'rgb(255, 255, 255)',
    dark: 'rgb(11, 18, 32)',
    'dark-enhanced': 'rgb(0, 0, 0)',
  };
  const enhancedModes = ['light-enhanced', 'dark-enhanced'];
  const modes = ['light', 'light-enhanced', 'dark', 'dark-enhanced'];

  for (const theme of ['default', 'gaia', 'uncover']) {
    await fillMarkdown(page, themeDeck(theme));
    await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
    await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
    const frame = page.frameLocator('iframe[title="Slide preview"]');
    await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
    const appearance = frame.getByLabel('Presentation appearance');
    for (const mode of modes) {
      await appearance.selectOption(mode);
      await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', mode);
      await expect(frame.locator('section').first()).toHaveCSS('background-color', expectedBackgrounds[mode]);
      await expect(frame.locator('section').first()).toHaveCSS('color-scheme', mode.startsWith('light') ? 'light' : 'dark');
      await assertReadableText(frame, enhancedModes.includes(mode) ? 7 : 4.5);
      await expect(frame.getByRole('img', { name: 'A small descriptive photo' })).toHaveCSS('filter', 'none');
    }
    await page.keyboard.press('Escape');
  }

  await fillMarkdown(page, GRADIENT_DECK);
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const appearance = frame.getByLabel('Presentation appearance');
  for (const mode of modes) {
    await appearance.selectOption(mode);
    const section = frame.locator('section').first();
    await expect(section).toHaveCSS('background-color', expectedBackgrounds[mode]);
    expect(await section.evaluate(element => getComputedStyle(element).backgroundImage)).toBe('none');
    await assertReadableText(frame, enhancedModes.includes(mode) ? 7 : 4.5);
  }
});

test('custom gradient is retained before presentation and replaced by a safe palette at runtime', async ({ page }) => {
  const gradientOnly = [
    '---',
    'marp: true',
    'style: |',
    '  section { background: linear-gradient(135deg, #f0f4f8 0%, #dbeafe 100%); }',
    '---',
    '# Gradient only',
    '',
    'Body text on a custom gradient.',
  ].join('\n');
  await fillMarkdown(page, gradientOnly);
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section').first()).toHaveText(/Gradient only/, { timeout: 20000 });
  expect(await frame.locator('section').first().evaluate(element => getComputedStyle(element).backgroundImage)).toContain('linear-gradient');
  await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
  const appearance = frame.getByLabel('Presentation appearance');
  await appearance.selectOption('dark');
  expect(await frame.locator('section').first().evaluate(element => getComputedStyle(element).backgroundImage)).toBe('none');
  await expect(frame.locator('section').first()).toHaveCSS('background-color', 'rgb(11, 18, 32)');
});

test('advanced background images are not recoloured or inverted by appearance overrides', async ({ page }) => {
  const source = [
    '# Media slide',
    '',
    '![bg](https://example.com/backdrop.png)',
    '',
    'Text over a meaningful background image.',
  ].join('\n');
  await fillMarkdown(page, source);
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  const figure = frame.locator('section[data-marpit-advanced-background="background"] figure').first();
  await expect(figure).toBeVisible({ timeout: 20000 });
  const before = await figure.evaluate(element => getComputedStyle(element).backgroundImage);
  const content = frame.locator('section[data-marpit-advanced-background="content"]').first();
  const beforeColor = await content.evaluate(element => getComputedStyle(element).color);
  await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
  await frame.getByLabel('Presentation appearance').selectOption('dark');
  expect(await figure.evaluate(element => getComputedStyle(element).backgroundImage)).toBe(before);
  expect(await figure.evaluate(element => getComputedStyle(element).filter)).toBe('none');
  expect(await content.evaluate(element => getComputedStyle(element).color)).toBe(beforeColor);
});

test('standalone exported HTML starts Original and offers the appearance control without the editor', async ({ page }) => {
  await fillMarkdown(page, '# Standalone\n\n---\n\n# Second');
  const download = page.waitForEvent('download');
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'Export audience HTML (.html)', exact: true }).click();
  const html = await readFile(await (await download).path(), 'utf8');
  await page.goto('about:blank');
  await page.setContent(html);
  await page.getByRole('button', { name: 'Present slides' }).click();
  const appearance = page.getByLabel('Presentation appearance');
  await expect(appearance).toHaveValue('original');
  await appearance.selectOption('dark-enhanced');
  await expect(page.locator('section').first()).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByRole('status')).toHaveText('Slide 1 of 2');
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(page.getByRole('status')).toHaveText('Slide 2 of 2');
  await expect(appearance).toHaveValue('dark-enhanced');
});

test('the slide letterbox follows Light, Dark and Enhanced without changing 16:9 or 4:3 content', async ({ page }) => {
  const expected: Record<string, string> = {
    light: 'rgb(255, 255, 255)', 'light-enhanced': 'rgb(255, 255, 255)',
    dark: 'rgb(11, 18, 32)', 'dark-enhanced': 'rgb(0, 0, 0)',
  };
  for (const [size, viewBox] of [['16:9', '0 0 1280 720'], ['4:3', '0 0 960 720']] as const) {
    const source = `---
marp: true
lang: en
size: ${size}
---
# Canvas ${size}

Body text for the ${size} canvas.`;
    await fillMarkdown(page, source);
    await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
    await expect(page.frameLocator('iframe[title="Slide preview"]').locator('.marpit > svg.active h1')).toHaveText(`Canvas ${size}`, { timeout: 20000 });
    await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
    const frame = page.frameLocator('iframe[title="Slide preview"]');
    await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
    const svg = frame.locator('.marpit > svg.active');
    await expect(svg).toHaveAttribute('viewBox', viewBox);
    const appearance = frame.getByLabel('Presentation appearance');
    for (const mode of ['light', 'light-enhanced', 'dark', 'dark-enhanced']) {
      await appearance.selectOption(mode);
      await expect(svg).toHaveCSS('background-color', expected[mode]);
      await expect(frame.locator('body')).toHaveCSS('background-color', expected[mode]);
      await expect(frame.locator('section').first()).toHaveCSS('background-color', expected[mode]);
    }
    await appearance.selectOption('original');
    await expect(svg).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(frame.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(await editor(page)).toHaveValue(source);
    await page.keyboard.press('Escape');
    await expect(frame.locator('body')).not.toHaveClass(/presentation-mode/);
  }
});

test('forced colors retains presentation controls and content while enhanced is selected', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await fillMarkdown(page, '# Forced colors\n\nBody text with a [link](https://example.com/guide).');
  await expect(page.locator('#slide-position')).toHaveText('Slide 1 of 1', { timeout: 20000 });
  await page.getByRole('button', { name: 'Present fullscreen', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('body')).toHaveClass(/presentation-mode/);
  expect(await frame.locator('body').evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  await frame.getByLabel('Presentation appearance').selectOption('dark-enhanced');
  await expect(frame.locator('body')).toHaveAttribute('data-presentation-appearance', 'dark-enhanced');
  await expect(frame.getByRole('button', { name: 'Exit presentation' })).toBeVisible();
  await expect(frame.locator('section').first()).toContainText('Forced colors');
  await expect(frame.locator('section').first()).toContainText('Body text');
  await page.keyboard.press('Escape');
});
