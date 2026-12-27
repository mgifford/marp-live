<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { onMount } from 'svelte';

  let { markdown, theme }: { markdown: Writable<string>; theme: 'light' | 'dark' } = $props();

  let iframeContent = $state('');
  let iframeElement: HTMLIFrameElement | undefined = $state();
  let presentButton: HTMLButtonElement | undefined = $state();
  let updateTimeout: ReturnType<typeof setTimeout> | undefined;
  let renderVersion = 0;
  let isLoading = $state(true);
  let isFrameReady = $state(false);
  let wasFullscreen = false;
  let errorMessage = $state('');

  async function updatePreview(content: string, renderTheme: 'light' | 'dark', version: number): Promise<void> {
    try {
      const { renderMarp } = await import('$lib/marp');
      const html = await renderMarp(content, renderTheme);
      if (version !== renderVersion) return;
      isFrameReady = false;
      iframeContent = html;
    } catch (error) {
      if (version !== renderVersion) return;
      console.error('Error rendering slides:', error);
      errorMessage = 'Unable to render slides. The last successful preview is retained.';
    } finally {
      if (version === renderVersion) isLoading = false;
    }
  }

  function scheduleUpdate(content: string): void {
    clearTimeout(updateTimeout);
    const version = ++renderVersion;
    isLoading = true;
    errorMessage = '';
    updateTimeout = setTimeout(() => {
      void updatePreview(content, theme, version);
    }, 300);
  }

  async function enterFullscreen(): Promise<void> {
    if (!iframeElement) return;
    try {
      errorMessage = '';
      await iframeElement.requestFullscreen();
    } catch (error) {
      console.warn('Fullscreen unavailable:', error);
      errorMessage = 'Fullscreen is unavailable in this browser.';
    }
  }

  function synchronizeFullscreen(): void {
    const isFullscreen = document.fullscreenElement === iframeElement;
    if (isFullscreen && !wasFullscreen) iframeElement?.focus();
    // The sandboxed srcdoc frame has an opaque origin, so '*' is required here.
    iframeElement?.contentWindow?.postMessage({ type: isFullscreen ? 'enter-fullscreen' : 'exit-fullscreen' }, '*');
    if (wasFullscreen && !isFullscreen) presentButton?.focus();
    wasFullscreen = isFullscreen;
  }

  function synchronizeTheme(currentTheme: 'light' | 'dark'): void {
    iframeElement?.contentWindow?.postMessage({ type: 'preview-theme', theme: currentTheme }, '*');
  }

  function handleFrameLoad(): void {
    if (!iframeContent) return;
    isFrameReady = true;
    synchronizeTheme(theme);
    synchronizeFullscreen();
  }

  function handleMessage(event: MessageEvent): void {
    if (event.source !== iframeElement?.contentWindow || event.origin !== 'null') return;
    if (event.data?.type === 'exit-fullscreen-request' && document.fullscreenElement === iframeElement) {
      void document.exitFullscreen().catch(error => console.warn('Fullscreen exit failed:', error));
    }
  }

  onMount(() => {
    document.addEventListener('fullscreenchange', synchronizeFullscreen);
    window.addEventListener('message', handleMessage);
    return () => {
      document.removeEventListener('fullscreenchange', synchronizeFullscreen);
      window.removeEventListener('message', handleMessage);
      if (updateTimeout) clearTimeout(updateTimeout);
      renderVersion++;
    };
  });

  $effect(() => {
    scheduleUpdate($markdown);
  });

  $effect(() => {
    synchronizeTheme(theme);
  });
</script>

<section class="preview-panel" aria-labelledby="preview-title">
  <div class="preview-header">
    <h2 id="preview-title" class="label">Preview <span aria-hidden="true">{isLoading ? '(updating...)' : ''}</span></h2>
    <button class="btn-present" bind:this={presentButton} onclick={enterFullscreen} disabled={!isFrameReady || isLoading}>
      Present fullscreen
    </button>
  </div>
  {#if errorMessage}
    <p class="error" role="alert">{errorMessage}</p>
  {/if}
  <iframe
    bind:this={iframeElement}
    srcdoc={iframeContent}
    onload={handleFrameLoad}
    title="Slide preview"
    class="preview-iframe"
    sandbox="allow-scripts"
    allowfullscreen
  ></iframe>
</section>

<style lang="css">
  .preview-panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    background-color: #fff;
    min-width: 0;
    min-height: 0;
  }

  :global([data-theme='dark']) .preview-panel {
    background-color: #1e1e1e;
  }

  .preview-header {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.5rem 0.75rem;
    background-color: #f9f9f9;
    border-bottom: 1px solid #eee;
    flex-shrink: 0;
    font-size: 0.9rem;
    font-weight: 500;
    color: #666;
  }

  :global([data-theme='dark']) .preview-header {
    background-color: #252525;
    border-bottom-color: #333;
    color: #aaa;
  }

  .label {
    margin: 0;
    font-size: 1rem;
  }

  .btn-present {
    padding: 0.5rem 0.75rem;
    min-height: 2.75rem;
    font: inherit;
    background-color: var(--control-background);
    color: var(--control-text);
    border: 1px solid var(--control-border);
    border-radius: 4px;
    cursor: pointer;
  }

  .btn-present:disabled {
    cursor: default;
    opacity: 0.65;
  }

  .error {
    padding: 0.5rem 0.75rem;
    margin: 0;
    border-bottom: 1px solid currentColor;
    color: inherit;
  }

  .preview-iframe {
    flex: 1;
    width: 100%;
    min-height: 16rem;
    border: none;
    background-color: transparent;
  }

  @media (max-width: 48rem) {
    .preview-iframe { min-height: 26rem; }
  }

  @media (forced-colors: active) {
    .preview-header { border-bottom-color: CanvasText; }
    .btn-present:disabled { color: GrayText; opacity: 1; }
  }
</style>
