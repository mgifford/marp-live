<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { onMount } from 'svelte';
  import type { DeckOutline } from '$lib/deck';
  import { renderDeck } from '$lib/marp';
  import { isPresentationAppearance } from '$lib/presentation-appearance';
  import type { PresentationAppearance } from '$lib/presentation-appearance';
  import { isSlideLayoutMeasurement } from '$lib/layout-check';
  import type { SlideLayoutMeasurement } from '$lib/layout-check';
  import type { ReviewReport } from '$lib/review';
  import { reviewRenderedDeck } from '$lib/review-service';
  import { isContrastReport } from '$lib/contrast';
  import type { ContrastReport } from '$lib/contrast';
  import { PRESENTATION_DIAGNOSTICS_SCRIPT } from '$lib/presentation-diagnostics';

  let {
    markdown,
    theme,
    activeSlideIndex,
    presentRequest,
    supportOpen,
    onSlideChange,
    onDeckChange,
    onToggleSupport,
    canPresent = $bindable(false),
    presentationAppearance = $bindable<PresentationAppearance>('original'),
    layoutRequest,
    themeRevision,
    projectAssets = new Map(),
    projectAssetsRevision = 0,
    onLayoutReport,
    onContrastReport,
  }: {
    markdown: Writable<string>;
    theme: 'light' | 'dark';
    activeSlideIndex: number;
    presentRequest: number;
    supportOpen: boolean;
    onSlideChange: (index: number) => void;
    onDeckChange: (deck: DeckOutline, review: ReviewReport | null, reviewError: string) => void;
    onToggleSupport: () => void;
    canPresent?: boolean;
    presentationAppearance?: PresentationAppearance;
    layoutRequest: number;
    themeRevision: number;
    projectAssets?: ReadonlyMap<string, string>;
    projectAssetsRevision?: number;
    onLayoutReport: (requestId: number, measurements: SlideLayoutMeasurement[]) => void;
    onContrastReport: (report: ContrastReport) => void;
  } = $props();

  let iframeContent = $state('');
  let iframeElement: HTMLIFrameElement | undefined = $state();
  let updateTimeout: ReturnType<typeof setTimeout> | undefined;
  let renderVersion = 0;
  let isLoading = $state(true);
  let isFrameReady = $state(false);
  let wasFullscreen = false;
  let errorMessage = $state('');
  let slideCount = $state(0);
  let fullscreenLauncher: HTMLElement | null = null;
  let lastPresentRequest = 0;
  let lastLayoutRequest = 0;
  let lastContrastRequest = 0;
  let lastThemeRevision = -1;
  let lastAssetsRevision = -1;
  let lastScheduledMarkdown: string | undefined;

  const safeActiveSlide = $derived(
    slideCount > 0 ? Math.min(Math.max(activeSlideIndex, 0), slideCount - 1) : 0,
  );

  async function updatePreview(
    content: string,
    renderTheme: 'light' | 'dark',
    version: number,
    assets: ReadonlyMap<string, string>,
  ): Promise<void> {
    try {
      const rendered = await renderDeck(content, renderTheme, presentationAppearance, false, {
        diagnosticsScript: PRESENTATION_DIAGNOSTICS_SCRIPT,
        projectAssets: assets,
      });
      if (version !== renderVersion) return;
      const { review, reviewError } = reviewRenderedDeck({
        markdown: content,
        deck: rendered.deck,
        slideTokens: rendered.slideTokens,
      });
      const { html, deck } = rendered;
      isFrameReady = false;
      slideCount = deck.slides.length;
      iframeContent = html;
      onDeckChange(deck, review, reviewError);
    } catch (error) {
      if (version !== renderVersion) return;
      console.error('Error rendering slides:', error);
      errorMessage = 'Unable to render slides. The last successful preview is retained.';
    } finally {
      if (version === renderVersion) isLoading = false;
    }
  }

  function scheduleUpdate(content: string, assets: ReadonlyMap<string, string>): void {
    clearTimeout(updateTimeout);
    const version = ++renderVersion;
    isLoading = true;
    errorMessage = '';
    updateTimeout = setTimeout(() => {
      void updatePreview(content, theme, version, assets);
    }, 300);
  }

  async function enterFullscreen(): Promise<void> {
    if (!iframeElement) return;
    try {
      errorMessage = '';
      fullscreenLauncher = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      await iframeElement.requestFullscreen();
    } catch (error) {
      console.warn('Fullscreen unavailable:', error);
      errorMessage = 'Fullscreen is unavailable in this browser.';
    }
  }

  function postSlideSelection(index: number): void {
    // The sandboxed srcdoc frame has an opaque origin, so '*' is required here.
    iframeElement?.contentWindow?.postMessage({ type: 'preview-select-slide', index }, '*');
  }

  function synchronizeFullscreen(): void {
    const isFullscreen = document.fullscreenElement === iframeElement;
    if (isFullscreen && !wasFullscreen) iframeElement?.focus();
    iframeElement?.contentWindow?.postMessage(
      { type: isFullscreen ? 'enter-fullscreen' : 'exit-fullscreen' },
      '*',
    );
    if (wasFullscreen && !isFullscreen) {
      fullscreenLauncher?.focus();
      fullscreenLauncher = null;
    }
    wasFullscreen = isFullscreen;
  }

  function synchronizeTheme(currentTheme: 'light' | 'dark'): void {
    iframeElement?.contentWindow?.postMessage({ type: 'preview-theme', theme: currentTheme }, '*');
  }

  function synchronizePresentationAppearance(appearance: PresentationAppearance): void {
    iframeElement?.contentWindow?.postMessage(
      { type: 'preview-presentation-appearance', appearance },
      '*',
    );
  }

  function handleFrameLoad(): void {
    if (!iframeContent) return;
    isFrameReady = true;
    synchronizeTheme(theme);
    synchronizePresentationAppearance(presentationAppearance);
    synchronizeFullscreen();
    postSlideSelection(safeActiveSlide);
  }

  function handleMessage(event: MessageEvent): void {
    if (event.source !== iframeElement?.contentWindow || event.origin !== 'null') return;
    if (event.data?.type === 'exit-fullscreen-request' && document.fullscreenElement === iframeElement) {
      void document.exitFullscreen().catch(error => console.warn('Fullscreen exit failed:', error));
    } else if (event.data?.type === 'presentation-appearance' && isPresentationAppearance(event.data.appearance)) {
      presentationAppearance = event.data.appearance;
    } else if (event.data?.type === 'layout-report'
      && Number.isFinite(event.data.requestId)
      && Array.isArray(event.data.measurements)
      && event.data.measurements.every(isSlideLayoutMeasurement)) {
      onLayoutReport(Number(event.data.requestId), event.data.measurements);
    } else if (event.data?.type === 'contrast-report'
      && event.data.requestId === lastContrastRequest
      && isContrastReport(event.data)) {
      onContrastReport(event.data);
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
    const content = $markdown;
    const revision = themeRevision;
    const assets = projectAssets;
    const assetsRevision = projectAssetsRevision;
    if (content === lastScheduledMarkdown && revision === lastThemeRevision && assetsRevision === lastAssetsRevision) return;
    lastScheduledMarkdown = content;
    lastThemeRevision = revision;
    lastAssetsRevision = assetsRevision;
    scheduleUpdate(content, assets);
  });

  $effect(() => {
    synchronizeTheme(theme);
  });

  $effect(() => {
    synchronizePresentationAppearance(presentationAppearance);
  });

  $effect(() => {
    const request = layoutRequest;
    if (request === lastLayoutRequest || !isFrameReady) return;
    lastLayoutRequest = request;
    iframeElement?.contentWindow?.postMessage({ type: 'request-layout-report', requestId: request }, '*');
  });

  $effect(() => {
    if (!isFrameReady) return;
    lastContrastRequest += 1;
    iframeElement?.contentWindow?.postMessage({ type: 'request-contrast-report', requestId: lastContrastRequest }, '*');
  });

  $effect(() => {
    if (isFrameReady) postSlideSelection(safeActiveSlide);
  });

  $effect(() => {
    canPresent = isFrameReady && !isLoading;
  });

  $effect(() => {
    const request = presentRequest;
    if (request === lastPresentRequest || !iframeElement) return;
    lastPresentRequest = request;
    void enterFullscreen();
  });
</script>

<div class="preview-panel" aria-busy={isLoading}>
  <header class="preview-header">
    <div class="preview-heading-group">
      <h2 id="preview-heading">Preview</h2>
      <p id="slide-position" class="slide-position" aria-live="polite" aria-atomic="true">
        {#if slideCount > 0}Slide {safeActiveSlide + 1} of {slideCount}{:else}Preparing slides…{/if}
      </p>
      {#if isLoading}
        <span class="preview-updating" aria-hidden="true">Updating…</span>
      {/if}
    </div>

    <div class="preview-actions">
      <nav class="slide-navigation" aria-label="Slide navigation">
        <button
          type="button"
          class="button button--small"
          onclick={() => onSlideChange(safeActiveSlide - 1)}
          disabled={slideCount === 0 || safeActiveSlide === 0}
        >
          Previous
        </button>
        <button
          type="button"
          class="button button--small"
          onclick={() => onSlideChange(safeActiveSlide + 1)}
          disabled={slideCount === 0 || safeActiveSlide >= slideCount - 1}
        >
          Next
        </button>
      </nav>
      <button
        type="button"
        class="button button--small"
        onclick={onToggleSupport}
        aria-expanded={supportOpen}
        aria-controls="support-pane"
      >
        {supportOpen ? 'Hide outline' : 'Show outline'}
      </button>
    </div>
  </header>

  {#if errorMessage}
    <p class="preview-error" role="alert">{errorMessage}</p>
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
</div>

<style lang="css">
  .preview-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    background-color: var(--surface);
    color: var(--text);
  }

  .preview-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem 0.75rem;
    padding: 0.65rem 1rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--surface-subtle);
    flex-shrink: 0;
  }

  .preview-heading-group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.65rem;
    min-width: 0;
  }

  .preview-header h2 {
    margin: 0;
    font-size: 1.05rem;
    line-height: 1.3;
  }

  .slide-position {
    margin: 0;
    color: var(--text);
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }

  .preview-updating {
    color: var(--text-muted);
    font-size: 0.82rem;
    white-space: nowrap;
  }

  .preview-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .slide-navigation {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .preview-error {
    margin: 0;
    padding: 0.65rem 1rem;
    border-bottom: 1px solid currentColor;
    color: var(--danger-text);
    background-color: var(--danger-soft);
  }

  .preview-iframe {
    flex: 1;
    width: 100%;
    min-height: 16rem;
    border: 0;
    background-color: transparent;
  }

  @media (max-width: 48rem) {
    .preview-header {
      padding: 0.6rem 0.75rem;
    }

    .preview-iframe {
      min-height: 20rem;
    }
  }
</style>
