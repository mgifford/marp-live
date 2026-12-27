<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { tick } from 'svelte';

  let { markdown }: { markdown: Writable<string> } = $props();

  let editorElement: HTMLTextAreaElement | undefined = $state();

  const content = $derived($markdown);

  function handleInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement;
    markdown.set(target.value);
  }

  async function insertSlideBreak(): Promise<void> {
    const textarea = editorElement;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newContent =
      $markdown.substring(0, start) + '\n---\n' + $markdown.substring(end);
    markdown.set(newContent);
    // Restore cursor position
    await tick();
    textarea.selectionStart = textarea.selectionEnd = start + 5;
    textarea.focus();
  }
</script>

<section class="editor-panel" aria-labelledby="markdown-label">
  <div class="editor-toolbar">
    <label id="markdown-label" for="markdown-editor">Markdown</label>
    <button class="btn-small" onclick={insertSlideBreak}>
      Insert slide break
    </button>
  </div>
  <textarea
    id="markdown-editor"
    bind:this={editorElement}
    value={content}
    oninput={handleInput}
    class="editor"
    placeholder="Enter Markdown here..."
    spellcheck="false"
  ></textarea>
</section>

<style lang="css">
  .editor-panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    background-color: #fff;
    border-right: 1px solid #ddd;
    min-width: 0;
    min-height: 0;
  }

  :global([data-theme='dark']) .editor-panel {
    background-color: #1e1e1e;
    border-right-color: #444;
  }

  .editor-toolbar {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
    padding: 0.75rem;
    background-color: #f9f9f9;
    border-bottom: 1px solid #eee;
    flex-shrink: 0;
  }

  :global([data-theme='dark']) .editor-toolbar {
    background-color: #252525;
    border-bottom-color: #333;
  }

  .btn-small {
    padding: 0.4rem 0.8rem;
    font-size: 0.85rem;
    border: 1px solid var(--control-border);
    border-radius: 3px;
    cursor: pointer;
    background-color: #fff;
    color: #333;
    transition: all 0.2s;
  }

  .btn-small:hover {
    background-color: #f0f0f0;
  }

  :global([data-theme='dark']) .btn-small {
    background-color: #333;
    color: #e0e0e0;
    border-color: var(--control-border);
  }

  :global([data-theme='dark']) .btn-small:hover {
    background-color: #444;
  }

  .editor {
    flex: 1;
    font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
    font-size: 1rem;
    line-height: 1.6;
    padding: 1rem;
    border: none;
    resize: none;
    background-color: #fff;
    color: #333;
    min-height: 16rem;
  }

  :global([data-theme='dark']) .editor {
    background-color: #1e1e1e;
    color: #e0e0e0;
    caret-color: #0ea5e9;
  }

  .editor::placeholder {
    color: #666;
  }

  :global([data-theme='dark']) .editor::placeholder {
    color: #aaa;
  }

  @media (max-width: 48rem) {
    .editor { min-height: 22rem; }
  }

  @media (forced-colors: active) {
    .editor-panel, .editor-toolbar { border-color: CanvasText; }
  }
</style>
