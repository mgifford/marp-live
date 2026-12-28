<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { onMount, tick } from 'svelte';
  import type { DeckMetadata } from '$lib/metadata';
  import type { InsertionResult } from '$lib/insertions';
  import {
    applyBulletList,
    applyHeading,
    insertClosingSlide,
    insertCodeBlock,
    insertImage,
    insertInlineMath,
    insertLink,
    insertMermaidDiagram,
    insertResources,
    insertScript,
    insertSlideBreak as insertSlideBreakText,
    insertSpeakerNotes,
    insertTitleSlide,
    MARKDOWN_TEMPLATES,
    wrapBold,
    wrapItalic,
  } from '$lib/insertions';

  interface CaretRequest {
    line: number;
    nonce: number;
    focus: boolean;
    selectionStart?: number;
    selectionEnd?: number;
  }

  let {
    markdown,
    onCaretLine,
    onSelectionChange,
    onBeforeEdit,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    caretRequest,
    metadata,
    deckTitle,
    spellcheck,
    lang,
    disabled,
  }: {
    markdown: Writable<string>;
    onCaretLine: (line: number) => void;
    onSelectionChange: (start: number, end: number) => void;
    onBeforeEdit: (kind: 'typing' | 'structural') => void;
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
    caretRequest: CaretRequest;
    metadata: DeckMetadata;
    deckTitle: string;
    spellcheck: boolean;
    lang: string;
    disabled: boolean;
  } = $props();

  let editorElement: HTMLTextAreaElement | undefined = $state();
  let editorPanelElement: HTMLDivElement | undefined = $state();
  let lastCaretNonce = 0;
  const content = $derived($markdown);

  function lineAtCaret(textarea: HTMLTextAreaElement): number {
    const beforeCaret = textarea.value.slice(0, textarea.selectionStart);
    return beforeCaret.split('\n').length - 1;
  }

  function reportCaret(): void {
    if (!editorElement) return;
    onCaretLine(lineAtCaret(editorElement));
    onSelectionChange(editorElement.selectionStart, editorElement.selectionEnd);
  }

  function handleInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement;
    onBeforeEdit('typing');
    markdown.set(target.value);
    reportCaret();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey) return;
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      onUndo();
    } else if ((key === 'z' && event.shiftKey) || (key === 'y' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      onRedo();
    }
  }

  function handleBeforeInput(event: Event): void {
    const inputType = (event as InputEvent).inputType;
    if (inputType === 'historyUndo' || inputType === 'historyRedo') {
      event.preventDefault();
      if (inputType === 'historyUndo') onUndo();
      else onRedo();
    }
  }

  type InsertionTransform = (markdown: string, start: number, end: number) => InsertionResult;

  function closeInsertMenus(): void {
    editorPanelElement?.querySelectorAll<HTMLDetailsElement>('details.editor-menu').forEach(menu => {
      menu.open = false;
    });
  }

  async function applyInsertion(result: InsertionResult): Promise<void> {
    const textarea = editorElement;
    if (!textarea || disabled) return;
    onBeforeEdit('structural');
    markdown.set(result.markdown);
    await tick();
    textarea.focus();
    textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
    const line = result.markdown.slice(0, result.selectionStart).split('\n').length - 1;
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 24;
    textarea.scrollTop = Math.max(0, line * lineHeight - textarea.clientHeight * 0.3);
    reportCaret();
    closeInsertMenus();
  }

  function runInsertion(transform: InsertionTransform): void {
    const textarea = editorElement;
    if (!textarea || disabled) return;
    void applyInsertion(transform(textarea.value, textarea.selectionStart, textarea.selectionEnd));
  }

  function handleToolbarKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const controls = Array.from(
      editorPanelElement?.querySelectorAll<HTMLElement>(
        '.editor-toolbar > .tool-button, .editor-toolbar > .editor-menu > summary',
      ) ?? [],
    ).filter(control => !(control instanceof HTMLButtonElement && control.disabled));
    const current = controls.indexOf(event.target as HTMLElement);
    if (current === -1) return;
    event.preventDefault();
    let next = current;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % controls.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + controls.length) % controls.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = controls.length - 1;
    controls[next]?.focus();
  }

  function applyTitleSlide(): void {
    const textarea = editorElement;
    if (!textarea || disabled) return;
    void applyInsertion(insertTitleSlide(textarea.value, metadata, deckTitle));
  }

  function applyClosingSlide(): void {
    const textarea = editorElement;
    if (!textarea || disabled) return;
    void applyInsertion(insertClosingSlide(textarea.value, metadata));
  }

  onMount(() => {
    const closeOutside = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      editorPanelElement?.querySelectorAll<HTMLDetailsElement>('details.editor-menu').forEach(menu => {
        if (menu.open && target && !menu.contains(target)) menu.open = false;
      });
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      editorPanelElement?.querySelectorAll<HTMLDetailsElement>('details.editor-menu').forEach(menu => {
        if (!menu.open) return;
        menu.open = false;
        menu.querySelector('summary')?.focus();
      });
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  });

  $effect(() => {
    const request = caretRequest;
    if (request.nonce === lastCaretNonce) return;
    lastCaretNonce = request.nonce;

    const textarea = editorElement;
    if (!textarea) return;
    const lines = textarea.value.split('\n');
    const targetLine = Math.max(0, Math.min(request.line, lines.length - 1));
    let offset = 0;
    for (let line = 0; line < targetLine; line++) offset += lines[line].length + 1;
    const selectionStart = Math.max(0, Math.min(request.selectionStart ?? offset, textarea.value.length));
    const selectionEnd = Math.max(selectionStart, Math.min(request.selectionEnd ?? selectionStart, textarea.value.length));

    textarea.setSelectionRange(selectionStart, selectionEnd);
    if (request.focus) textarea.focus({ preventScroll: true });
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 24;
    textarea.scrollTop = Math.max(0, targetLine * lineHeight - textarea.clientHeight * 0.3);
    onCaretLine(targetLine);
    onSelectionChange(selectionStart, selectionEnd);
  });
</script>

<div class="editor-panel" bind:this={editorPanelElement} aria-busy={disabled ? 'true' : undefined}>
  <header class="editor-header">
    <h2 id="source-heading"><label for="markdown-editor">Markdown source</label></h2>
    <p id="source-hint" class="editor-hint">Marp Markdown with optional Mermaid fences and math.</p>
  </header>
  <div class="editor-toolbar" role="toolbar" aria-label="Markdown editing tools" tabindex="-1" onkeydown={handleToolbarKeydown} inert={disabled ? true : undefined}>
    <button
      class="tool-button"
      type="button"
      onclick={onUndo}
      disabled={disabled || !canUndo}
      aria-keyshortcuts="Control+Z Meta+Z"
    >Undo</button>
    <button
      class="tool-button"
      type="button"
      onclick={onRedo}
      disabled={disabled || !canRedo}
      aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
    >Redo</button>
    <span class="toolbar-divider" aria-hidden="true"></span>
    <button class="tool-button" type="button" onclick={() => runInsertion(insertSlideBreakText)} disabled={disabled}>
      Insert slide break
    </button>

    <details class="editor-menu">
      <summary class="tool-button" aria-disabled={disabled ? 'true' : undefined} onclick={(event) => { if (disabled) event.preventDefault(); }}>Format</summary>
      <div class="editor-menu-panel">
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(applyHeading)}>Heading 2</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(wrapBold)}>Bold</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(wrapItalic)}>Italic</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(applyBulletList)}>Bullet list</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertLink)}>Link</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertImage)}>Image with alt text</button>
      </div>
    </details>

    <details class="editor-menu">
      <summary class="tool-button" aria-disabled={disabled ? 'true' : undefined} onclick={(event) => { if (disabled) event.preventDefault(); }}>Insert</summary>
      <div class="editor-menu-panel">
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertCodeBlock)}>Code block</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertInlineMath)}>Inline math</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertMermaidDiagram)}>Mermaid diagram</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertSpeakerNotes)}>Speaker notes</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertResources)}>Resources</button>
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={() => runInsertion(insertScript)}>Script</button>
      </div>
    </details>

    <details class="editor-menu">
      <summary class="tool-button" aria-disabled={disabled ? 'true' : undefined} onclick={(event) => { if (disabled) event.preventDefault(); }}>Templates</summary>
      <div class="editor-menu-panel">
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={applyTitleSlide}>Title slide</button>
        {#each MARKDOWN_TEMPLATES as template (template.id)}
          <button
            type="button"
            class="editor-menu-item"
            disabled={disabled}
            title={template.hint}
            onclick={() => runInsertion(template.insertion)}
          >{template.label}</button>
        {/each}
        <button type="button" class="editor-menu-item" disabled={disabled} onclick={applyClosingSlide}>Closing slide</button>
      </div>
    </details>
  </div>
  <textarea
    id="markdown-editor"
    bind:this={editorElement}
    value={content}
    oninput={handleInput}
    onkeydown={handleKeydown}
    onbeforeinput={handleBeforeInput}
    onkeyup={reportCaret}
    onclick={reportCaret}
    onfocus={reportCaret}
    aria-describedby="source-hint"
    class="editor"
    disabled={disabled}
    placeholder="Write your slides in Markdown…"
    spellcheck={spellcheck ? 'true' : 'false'}
    lang={lang || undefined}
  ></textarea>
</div>

<style lang="css">
  .editor-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    background-color: var(--surface);
    color: var(--text);
  }

  .editor-header {
    padding: 0.8rem 1rem 0.25rem;
  }

  .editor-header h2 {
    margin: 0;
    font-size: 1.05rem;
    line-height: 1.3;
  }

  .editor-header h2 label {
    cursor: default;
  }

  .editor-hint {
    margin: 0.3rem 0 0;
    color: var(--text-muted);
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .editor-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.5rem 1rem 0.75rem;
  }

  .tool-button {
    min-height: 2.75rem;
    padding: 0.45rem 0.8rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }

  .tool-button:hover:not(:disabled) {
    background-color: var(--surface-hover);
  }

  .tool-button:disabled {
    border-color: var(--border);
    background-color: var(--surface-subtle);
    color: var(--text-muted);
    cursor: not-allowed;
  }

  .toolbar-divider {
    width: 1px;
    align-self: stretch;
    margin: 0.25rem 0.15rem;
    background-color: var(--border);
  }

  .editor-menu {
    position: relative;
  }

  .editor-menu > summary {
    list-style: none;
  }

  .editor-menu > summary::-webkit-details-marker {
    display: none;
  }

  .editor-menu > summary::after {
    content: '▾';
    margin-inline-start: 0.25rem;
    font-size: 0.7rem;
  }

  .editor-menu[open] > summary::after {
    content: '▴';
  }

  .editor-menu-panel {
    position: absolute;
    inset-inline-start: 0;
    top: calc(100% + 0.3rem);
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    width: min(18rem, calc(100vw - 2rem));
    max-height: min(30rem, 70vh);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0.35rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.4rem;
    background-color: var(--surface);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  }

  .editor-menu-item {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.35rem 0.55rem;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background-color: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    text-align: start;
    cursor: pointer;
  }

  .editor-menu-item:hover {
    background-color: var(--surface-hover);
  }

  .editor:disabled {
    background-color: var(--surface-subtle);
    color: var(--text-muted);
    cursor: wait;
  }

  .editor {
    flex: 1;
    width: calc(100% - 2rem);
    min-height: 14rem;
    margin: 0 1rem 1rem;
    padding: 0.9rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.4rem;
    resize: none;
    background-color: var(--editor-background);
    color: var(--text);
    caret-color: var(--accent);
    font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace;
    font-size: 1rem;
    line-height: 1.6;
    tab-size: 2;
  }

  .editor::placeholder {
    color: var(--text-muted);
    opacity: 1;
  }

  @media (max-width: 48rem) {
    .editor-menu-panel {
      position: static;
      width: 100%;
      margin-top: 0.3rem;
      box-shadow: none;
    }

    .editor {
      width: calc(100% - 1.5rem);
      margin: 0 0.75rem 0.75rem;
      flex: 1;
      min-height: 0;
    }

    .editor-header {
      padding: 0.7rem 0.75rem 0.2rem;
    }

    .editor-toolbar {
      padding: 0.5rem 0.75rem 0.6rem;
    }
  }

  @media (forced-colors: active) {
    .editor,
    .tool-button {
      border-color: CanvasText;
    }

    .editor {
      background-color: Canvas;
      color: CanvasText;
    }

    .tool-button:disabled {
      border-color: GrayText;
      color: GrayText;
    }
  }
</style>
