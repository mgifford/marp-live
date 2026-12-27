<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { tick } from 'svelte';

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
  } = $props();

  let editorElement: HTMLTextAreaElement | undefined = $state();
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

  async function insertSlideBreak(): Promise<void> {
    const textarea = editorElement;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newContent =
      $markdown.substring(0, start) + '\n---\n' + $markdown.substring(end);
    onBeforeEdit('structural');
    markdown.set(newContent);
    await tick();
    textarea.selectionStart = textarea.selectionEnd = start + 5;
    textarea.focus();
    reportCaret();
  }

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

<div class="editor-panel">
  <header class="editor-header">
    <h2 id="source-heading"><label for="markdown-editor">Markdown source</label></h2>
    <p id="source-hint" class="editor-hint">Marp Markdown with optional Mermaid fences and math.</p>
  </header>
  <div class="editor-toolbar" role="toolbar" aria-label="Markdown editing tools">
    <button
      class="tool-button"
      type="button"
      onclick={onUndo}
      disabled={!canUndo}
      aria-keyshortcuts="Control+Z Meta+Z"
    >Undo</button>
    <button
      class="tool-button"
      type="button"
      onclick={onRedo}
      disabled={!canRedo}
      aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
    >Redo</button>
    <button class="tool-button" type="button" onclick={insertSlideBreak}>
      Insert slide break
    </button>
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
    placeholder="Write your slides in Markdown…"
    spellcheck="false"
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
  }
</style>
