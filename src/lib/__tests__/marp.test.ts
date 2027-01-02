import { describe, it, expect } from 'vitest';
import { getMarpThemeCatalog, renderDeck, renderMarp } from '../marp';

describe('renderMarp', () => {
  it('should render basic markdown to HTML', async () => {
    const markdown = '# Hello World';
    const html = await renderMarp(markdown);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Hello World');
  });

  it('should render slide breaks', async () => {
    const markdown = '# Slide 1\n\n---\n\n# Slide 2';
    const html = await renderMarp(markdown);
    expect(html).toContain('Slide 1');
    expect(html).toContain('Slide 2');
  });

  it('should handle code blocks', async () => {
    const markdown = '```typescript\nconst x = 42;\n```';
    const html = await renderMarp(markdown);
    expect(html).toContain('const');
    expect(html).toContain('42');
  });

  it('should support dark theme', async () => {
    const markdown = '# Test';
    const html = await renderMarp(markdown, 'dark');
    expect(html).toContain('#1e1e1e');
  });

  it('should support light theme', async () => {
    const markdown = '# Test';
    const html = await renderMarp(markdown, 'light');
    expect(html).toContain('#fff');
  });

  it('should handle empty markdown', async () => {
    const html = await renderMarp('');
    expect(html).toBeTruthy();
    expect(html).toContain('<!DOCTYPE html>');
  });
});

describe('rendering safety and portability', () => {
  function parse(html: string): Document {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  it('does not execute or preserve raw author-provided HTML', async () => {
    const doc = parse(await renderMarp('# Slide\n\n<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">'));
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(doc.querySelector('[onerror]')).toBeNull();
    expect(doc.querySelector('section')?.textContent).toContain('<script>');
  });

  it('keeps CSS within a style element and uses a nonce for the presentation script', async () => {
    const doc = parse(await renderMarp('---\nmarp: true\nstyle: |\n  section { color: red; }\n  h1::after { content: "</style><script>alert(1)</script>"; }\n---\n# Title'));
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    const nonce = doc.querySelector('script')?.getAttribute('nonce');
    expect(nonce).toMatch(/^[a-f0-9]{32}$/);
    const policy = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("'nonce-" + nonce + "'");
    expect(doc.querySelector('style')?.textContent).toContain('color: red');
  });

  it('keeps authored slide markup and colors independent of the editor theme', async () => {
    const markdown = '---\nmarp: true\ntheme: gaia\nbackgroundColor: "#234567"\n---\n# Title';
    const light = parse(await renderMarp(markdown, 'light'));
    const dark = parse(await renderMarp(markdown, 'dark'));
    expect(light.querySelector('.marpit')?.outerHTML).toEqual(dark.querySelector('.marpit')?.outerHTML);
    expect(dark.querySelector('style')?.textContent).not.toContain('filter: invert(1)');
  });

  it('preserves Marp directives, pagination, links, and image alternatives', async () => {
    const doc = parse(await renderMarp('---\nmarp: true\npaginate: true\n---\n# First\n\n![A diagram](https://example.com/image.png)\n\n---\n\n<!-- _class: invert -->\n\n# Second\n\n[Marp](https://marp.app/)'));
    const sections = doc.querySelectorAll('.marpit section');
    expect(sections).toHaveLength(2);
    expect(sections[0].querySelector('img')?.getAttribute('alt')).toBe('A diagram');
    expect(sections[1].classList.contains('invert')).toBe(true);
    expect(sections[1].querySelector('a')?.getAttribute('href')).toBe('https://marp.app/');
  });
});

it('renders inline math with the upgraded Marp renderer', async () => {
  const html = await renderMarp('# Math\n\nEuler: $e^{i\\pi}+1=0$');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelector('section')?.textContent).toContain('Euler');
  expect(doc.querySelector('section')?.innerHTML).toContain('class="MathJax"');
});

it('labels each MathJax container with one source expression and hides its SVG fragments', async () => {
  const html = await renderMarp('# Math\n\nEuler: $e^{i\\pi}+1=0$\n\n$$a^2+b^2=c^2$$');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const containers = Array.from(doc.querySelectorAll('.MathJax'));
  expect(containers).toHaveLength(2);
  expect(containers.map(container => container.getAttribute('role'))).toEqual(['img', 'img']);
  expect(containers.map(container => container.getAttribute('aria-label'))).toEqual([
    'Math: e^{i\\pi}+1=0',
    'Math: a^2+b^2=c^2',
  ]);
  const fragments = Array.from(doc.querySelectorAll('.MathJax svg[role="img"]'));
  expect(fragments.length).toBeGreaterThanOrEqual(2);
  expect(fragments.every(fragment => fragment.getAttribute('aria-hidden') === 'true')).toBe(true);
});

it('highlights language-labeled code with Shiki CSS variables while keeping Mermaid fences extractable', async () => {
  const html = await renderMarp([
    '# Code and diagram',
    '',
    '```typescript',
    'const answer = 42;',
    '```',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
  ].join('\n'));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const code = doc.querySelector('pre.shiki.marp-shiki > code.language-typescript');
  expect(code).not.toBeNull();
  expect(code?.querySelectorAll('.line').length).toBeGreaterThanOrEqual(1);
  expect(code?.textContent).toContain('const answer = 42;');
  const shikiSource = Array.from(doc.querySelectorAll('pre.shiki')).map(pre => pre.outerHTML).join('\n');
  expect(shikiSource).toContain('--marp-shiki-');
  expect(shikiSource).not.toContain('hljs-');

  const mermaid = doc.querySelector('pre > code.language-mermaid');
  expect(mermaid).not.toBeNull();
  expect(mermaid?.textContent).toContain('flowchart LR');
  expect(mermaid?.textContent).toContain('A --> B');
});

it('does not load Shiki cost for Mermaid-only, unlabeled or indented code', async () => {
  const cases = [
    '```mermaid\nflowchart LR\n  A --> B\n```',
    '```\nconst plainFence = 1;\n```',
    '    const indented = 1;\n    const secondLine = 2;',
  ];
  for (const markdown of cases) {
    const doc = new DOMParser().parseFromString(await renderMarp(`# Plain code\n\n${markdown}`), 'text/html');
    expect(doc.querySelector('pre.shiki')).toBeNull();
    expect(doc.querySelector('section')?.innerHTML).not.toContain('--marp-shiki-');
    expect(doc.querySelector('section pre code')?.textContent).toMatch(/flowchart LR|plainFence|indented/);
  }
});

it('highlights a language-labeled fence nested in a list', async () => {
  const doc = new DOMParser().parseFromString(
    await renderMarp('# Nested\n\n- Example:\n\n  ```js\n  const nested = true;\n  ```'),
    'text/html',
  );
  const code = doc.querySelector('pre.shiki.marp-shiki > code.language-js');
  expect(code).not.toBeNull();
  expect(code?.textContent).toContain('const nested = true;');
});

it('keeps emoji as text instead of requesting Twemoji from a CDN', async () => {
  const html = await renderMarp('# 🚀 Ready :tada:');
  expect(html).toContain('🚀');
  expect(html).not.toContain('cdn.jsdelivr.net');
  expect(html).not.toContain('class="emoji"');
});

it('includes presentation controls outside Marp slide markup', async () => {
  const html = await renderMarp('# One\n\n---\n\n# Two');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelectorAll('#deck-content .marpit > svg')).toHaveLength(2);
  const controls = doc.querySelector('#deck-controls');
  expect(controls?.getAttribute('aria-label')).toBe('Presentation controls');
  expect(controls?.hasAttribute('hidden')).toBe(true);
  expect(controls?.querySelectorAll('button')).toHaveLength(3);
  const appearance = controls?.querySelector<HTMLSelectElement>('#deck-appearance');
  expect(appearance?.labels?.[0]?.textContent).toContain('Presentation appearance');
  expect(Array.from(appearance?.options ?? []).map(option => option.text)).toEqual([
    'Original', 'Light', 'Light — enhanced contrast (AAA target)', 'Dark', 'Dark — enhanced contrast (AAA target)',
  ]);
  expect(doc.body.getAttribute('data-presentation-appearance')).toBe('original');
  expect(controls?.querySelector('[role="status"]')).not.toBeNull();
  expect(doc.querySelector('#deck-start')?.hasAttribute('hidden')).toBe(true);
  expect(doc.querySelector('.marpit #deck-controls')).toBeNull();
});

describe('Marp theme catalog', () => {
  it('discovers built-in theme names and size presets from the renderer', async () => {
    const catalog = await getMarpThemeCatalog();
    expect(catalog.map(theme => theme.name)).toEqual(expect.arrayContaining(['default', 'gaia', 'uncover']));
    for (const theme of catalog) {
      expect(theme.width).toBeGreaterThan(0);
      expect(theme.height).toBeGreaterThan(0);
      expect(theme.sizes.length).toBeGreaterThan(0);
      const sixteenNine = theme.sizes.find(size => size.name === '16:9');
      expect(sixteenNine).toMatchObject({ width: 1280, height: 720 });
    }
  });
});

describe('audience mode runtime', () => {
  it('adds audience-mode chrome and parent slide messages without exposing internal controls', async () => {
    const { html } = await renderDeck('# Audience slide', 'light', 'original', true);
    expect(html).toContain('class="audience-mode"');
    expect(html).toContain('body.audience-mode #deck-controls { display: none !important; }');
    expect(html).toContain("type: 'audience-slide'");
    const normal = await renderDeck('# Normal slide');
    expect(normal.html).not.toContain('class="audience-mode"');
  });
});

describe('project asset resolution', () => {
  it('resolves only supplied relative image references for that render and leaves the Markdown untouched', async () => {
    const markdown = '# Assets\n\n![Mark](assets/mark.svg?v=1)\n\n![Missing](assets/missing.svg)\n\n![Remote](https://example.com/mark.png)';
    const dataUrl = 'data:image/svg+xml;base64,PHN2Zy8+';
    const { html } = await renderDeck(markdown, 'light', 'original', false, {
      projectAssets: new Map([['assets/mark.svg', dataUrl]]),
    });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const images = Array.from(doc.querySelectorAll('section img'));
    expect(images[0].getAttribute('src')).toBe(dataUrl);
    expect(images[0].getAttribute('alt')).toBe('Mark');
    expect(images[1].getAttribute('src')).toBe('assets/missing.svg');
    expect(images[2].getAttribute('src')).toBe('https://example.com/mark.png');
    expect(markdown).toContain('](assets/mark.svg?v=1)');
  });

  it('does not resolve project assets unless the caller supplies them', async () => {
    const html = await renderMarp('# Assets\n\n![Mark](assets/mark.svg)');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('section img')?.getAttribute('src')).toBe('assets/mark.svg');
  });
});
