import { expect, test, type Page } from '@playwright/test';

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill(markdown);
  await editor.evaluate(element => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
  });
}

function shikiRequests(urls: readonly string[]): string[] {
  return urls.filter(url => /\/assets\/shiki-[^/]+\.js$/.test(url));
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
});

test('v5 renders labelled MathJax and loads Shiki only when highlighted code appears', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('./');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').first()).toBeVisible({ timeout: 30000 });
  await page.waitForLoadState('networkidle');
  expect(shikiRequests(requested)).toEqual([]);

  await fillMarkdown(page, [
    '# Marp Core v5',
    '',
    'Inline math: $e^{i\\pi}+1=0$',
    '',
    '```js',
    'const answer = 42;',
    '```',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
  ].join('\n'));

  const code = frame.locator('pre.shiki.marp-shiki > code.language-js').first();
  await expect(code).toBeVisible({ timeout: 30000 });
  await expect(code).toContainText('const answer = 42;');
  const codeHtml = await code.evaluate(element => element.parentElement?.outerHTML ?? '');
  expect(codeHtml).toContain('--marp-shiki-');
  expect(codeHtml).not.toContain('hljs-');

  const math = frame.locator('section .MathJax').first();
  await expect(math).toBeVisible({ timeout: 30000 });
  await expect(math).toHaveAttribute('role', 'img');
  await expect(math).toHaveAttribute('aria-label', 'Math: e^{i\\pi}+1=0');
  expect(await math.locator('svg[role="img"]').evaluateAll(elements =>
    elements.length > 0 && elements.every(element => element.getAttribute('aria-hidden') === 'true'),
  )).toBe(true);

  await expect(frame.locator('img.mermaid-diagram').first()).toBeVisible({ timeout: 30000 });
  expect(shikiRequests(requested).length).toBeGreaterThanOrEqual(1);
});

test('v5 keeps Shiki lazy for Mermaid-only, math and unlabelled code', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('./');
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await expect(frame.locator('section h1').first()).toBeVisible({ timeout: 30000 });

  await fillMarkdown(page, [
    '# No highlighted code',
    '',
    'Math without code: $a^2+b^2=c^2$',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '```',
    'const unlabelled = true;',
    '```',
    '',
    '    const indented = true;',
  ].join('\n'));

  await expect(frame.locator('section .MathJax').first()).toBeVisible({ timeout: 30000 });
  await expect(frame.locator('img.mermaid-diagram').first()).toBeVisible({ timeout: 30000 });
  await expect(frame.locator('section')).toContainText('unlabelled');
  await page.waitForTimeout(300);
  expect(shikiRequests(requested)).toEqual([]);
});
