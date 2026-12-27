<script lang="ts">
  import Editor from '$components/Editor.svelte';
  import { get, writable } from 'svelte/store';
  import type { Writable } from 'svelte/store';
  import type { ComponentType } from 'svelte';
  import './styles.css';

  // Lazy-load Preview component
  import { onMount } from 'svelte';
  let PreviewComponent: ComponentType | null = null;

  onMount(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = (): void => {
      systemTheme = media.matches ? 'dark' : 'light';
    };
    updateSystemTheme();
    media.addEventListener('change', updateSystemTheme);
    void import('$components/Preview.svelte').then(module => {
      PreviewComponent = module.default;
    }).catch(error => {
      console.error('Preview failed to load:', error);
      previewLoadFailed = true;
    });
    return () => media.removeEventListener('change', updateSystemTheme);
  });

  const defaultMarkdown = `---
marp: true
theme: default
class: lead
paginate: true
backgroundColor: #f0f4f8
backgroundImage: url('https://marp.app/assets/hero-background.svg')
style: |
  section {
    --h1-color: #0284c7;
    --h2-color: #0369a1;
    --h3-color: #0c4a6e;
    --color-foreground: #1e293b;
    font-family: 'Inter', -apple-system, sans-serif;
  }
  h1 {
    text-shadow: 2px 2px 4px rgba(0,0,0,0.1);
  }
  .highlight {
    color: #e11d48;
    font-weight: bold;
  }
---

# 🚀 **Marp Live Experience**

Create *mind-blowing* presentations directly in your browser.

![bg right:40% 80%](https://marp.app/assets/marp.svg)

---

## 🎨 **Unleash Your Creativity**

- **Real-time Preview:** See your slides instantly as you type.
- **Markdown Power:** Focus on content, not formatting.
- **Beautiful Themes:** Use built-in themes or create your own with CSS.

---

## 📊 **Mermaid Diagrams Built-in**

Visualize your architecture, workflows, and logic with ${'`'}mermaid${'`'}.

${'```'}mermaid
graph TD
    A[Markdown] -->|Marp Core| B(HTML slides)
    B --> C{Preview}
    C -->|Happy| D[Export & Present]
    C -->|Need tweaks| A
${'```'}

---

<!-- _class: invert -->

# 🌙 **Dark Mode Support**

Switch the editor theme without changing the slide design.

> "A well-designed presentation is the best way to share your vision."

---

## 💻 **Code Blocks that Pop**

${'```'}js
// Render slides seamlessly
async function renderMarp(markdown) {
  const marp = new Marp({ html: false });
  const { html, css } = marp.render(markdown);
  return { html, css };
}
${'```'}

*Syntax highlighting included!*

---

# 🎯 **Ready to present?**

Start writing your markdown on the left.
Your audience is waiting!
`;

  // Store for reactive markdown content
  let markdown: Writable<string> = writable(defaultMarkdown);

  let themePreference: 'system' | 'light' | 'dark' = 'system';
  let systemTheme: 'light' | 'dark' = 'light';
  let theme: 'light' | 'dark';
  let previewLoadFailed = false;
  let exportError = '';
  let isExporting = false;
  $: theme = themePreference === 'system' ? systemTheme : themePreference;

  async function downloadHTML(): Promise<void> {
    const markdownContent = get(markdown);
    isExporting = true;
    exportError = '';
    try {
      const { renderMarp } = await import('$lib/marp');
      const html = await renderMarp(markdownContent, theme);
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'slides.html';
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Export failed:', error);
      exportError = 'Unable to export slides.';
    } finally {
      isExporting = false;
    }
  }
</script>

<div class="container" data-theme={theme}>
  <header class="header">
    <h1>Marp Live</h1>
    <div class="controls">
      <label for="theme">Editor theme</label>
      <select id="theme" bind:value={themePreference}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <button on:click={downloadHTML} class="btn-download" disabled={isExporting}>
        {isExporting ? 'Exporting HTML…' : 'Export HTML'}
      </button>
    </div>
  </header>

  {#if exportError}<p role="alert">{exportError}</p>{/if}
  <main class="main">
    <Editor {markdown} />
    {#if PreviewComponent}
      <svelte:component this={PreviewComponent} {markdown} {theme} />
    {:else}
      <div class="preview-loading" role="status">{previewLoadFailed ? 'Unable to load preview.' : 'Loading preview…'}</div>
    {/if}
  </main>
</div>

<style lang="css">
  :global(body) {
    margin: 0;
    padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
      Ubuntu, Cantarell, sans-serif;
  }

  .container {
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    min-height: 100dvh;
    background-color: #fff;
    color: #333;
  }

  .container[data-theme='dark'] {
    background-color: #1e1e1e;
    color: #e0e0e0;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1rem 1.5rem;
    background-color: #f5f5f5;
    border-bottom: 1px solid #ddd;
    flex-shrink: 0;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  .container[data-theme='dark'] .header {
    background-color: #2a2a2a;
    border-bottom-color: #444;
  }

  .header h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  .controls {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    flex-wrap: wrap;
  }

  button, select {
    padding: 0.5rem 1rem;
    font-size: 0.95rem;
    border: 1px solid var(--control-border);
    border-radius: 4px;
    cursor: pointer;
    background-color: var(--control-background);
    color: var(--control-text);
    transition: background-color 0.2s;
  }

  button:hover {
    background-color: #f0f0f0;
    border-color: #999;
  }

  .container[data-theme='dark'] button:hover {
    background-color: #444;
    border-color: #777;
  }

  .main {
    display: flex;
    flex: 1;
    gap: 1px;
    min-height: 0;
  }

  .preview-loading {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #666;
  }

  :global([data-theme='dark']) .preview-loading {
    color: #aaa;
  }

  @media (min-width: 48.01rem) {
    .container { height: 100vh; height: 100dvh; }
  }

  @media (max-width: 48rem) {
    .main { flex-direction: column; }
    .header { padding: 0.75rem; }
  }

  @media (forced-colors: active) {
    .header { border-bottom-color: CanvasText; }
  }
</style>
