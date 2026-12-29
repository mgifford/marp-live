<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { renderDeck } from '$lib/marp';
  import type { DeckOutline } from '$lib/deck';
  import { isPresentationAppearance, PRESENTATION_APPEARANCE_VALUES } from '$lib/presentation-appearance';
  import type { PresentationAppearance } from '$lib/presentation-appearance';
  import { loadAudienceSession, parseAudienceLocation, updateAudienceUrl } from '$lib/audience';
  import { createPresentationSync, readPresentationState } from '$lib/presentation-sync';
  import type { PresentationState, PresentationSync } from '$lib/presentation-sync';
  import { presentationDocumentTitle } from '$lib/presentation-title';
  import type { AudienceSession } from '$lib/audience';
  import './styles.css';

  type Phase = 'loading' | 'ready' | 'error';

  const appearanceLabels: Record<PresentationAppearance, string> = {
    original: 'Original',
    light: 'Light',
    dark: 'Dark',
    enhanced: 'Enhanced contrast',
  };

  let phase = $state<Phase>('loading');
  let errorMessage = $state('');
  let notice = $state('');
  let session = $state<AudienceSession | null>(null);
  let deck = $state<DeckOutline | null>(null);
  let html = $state('');
  let iframeElement: HTMLIFrameElement | undefined = $state();
  let mainElement: HTMLElement | undefined = $state();
  let controlsButton: HTMLButtonElement | undefined = $state();
  let tocDialog: HTMLDialogElement | undefined = $state();
  let frameReady = $state(false);
  let currentSlide = $state(0);
  let slideCount = $state(0);
  let appearance = $state<PresentationAppearance>('original');
  let controlsOpen = $state(false);
  let tocLauncher: HTMLElement | null = null;
  let tocFocusFrame = false;
  let isFullscreen = $state(false);
  let fullscreenError = $state('');
  let fullscreenAvailable = $state(true);
  let presentationSync: PresentationSync | null = null;

  const slides = $derived(deck?.slides ?? []);
  const slideTitle = $derived(
    slides[currentSlide]?.title
    || (currentSlide === 0 ? session?.title ?? '' : '')
    || 'Untitled slide',
  );
  const statusText = $derived(slideCount > 0 ? `Slide ${currentSlide + 1} of ${slideCount} — ${slideTitle}` : 'Preparing audience view…');

  $effect(() => {
    if (phase === 'ready' && session) document.title = presentationDocumentTitle('Audience', session.title, slideTitle);
  });

  function postSlide(): void {
    if (!frameReady) return;
    iframeElement?.contentWindow?.postMessage({ type: 'preview-select-slide', index: currentSlide }, '*');
  }

  function rewriteUrl(): void {
    if (!session) return;
    updateAudienceUrl(window.location.href, session.id, currentSlide, appearance, url => {
      window.history.replaceState(window.history.state, '', url);
    });
  }

  async function initialise(): Promise<void> {
    const target = parseAudienceLocation(window.location);
    if (!target.sessionId) {
      phase = 'error';
      errorMessage = 'This audience link does not identify a session. Return to the editor and use File → Open audience view.';
      return;
    }
    const stored = loadAudienceSession(target.sessionId);
    if (!stored) {
      phase = 'error';
      errorMessage = 'This audience session was not found in this browser. Audience snapshots stay in the browser that created them; ask the author to open the audience view again.';
      return;
    }
    session = stored;
    const shared = readPresentationState(stored.id);
    appearance = target.appearance ?? shared?.appearance ?? stored.appearance;
    try {
      const rendered = await renderDeck(stored.markdown, 'light', appearance, true);
      deck = rendered.deck;
      slideCount = rendered.deck.slides.length;
      if (slideCount === 0) throw new Error('No slides were produced.');
      html = rendered.html;
      let problem = target.problem;
      let requested = target.slideIndex ?? (shared && shared.slideIndex < slideCount ? shared.slideIndex : 0);
      if (requested < 0 || requested >= slideCount) {
        problem = `${problem ? `${problem} ` : ''}This deck has ${slideCount} slides; showing slide 1.`.trim();
        requested = 0;
      }
      currentSlide = requested;
      notice = problem;
      phase = 'ready';
      await tick();
      presentationSync = createPresentationSync(stored.id, applyRemoteState);
      const existing = presentationSync.state;
      if (!existing || existing.slideIndex !== currentSlide || existing.appearance !== appearance) {
        presentationSync.publish(currentSlide, appearance);
      }
      mainElement?.focus({ preventScroll: true });
      rewriteUrl();
    } catch (error) {
      console.warn('Could not prepare the audience view:', error);
      phase = 'error';
      errorMessage = 'The audience slides could not be rendered. Return to the editor, check the deck preview, and open the audience view again.';
    }
  }

  function handleFrameLoad(): void {
    if (phase !== 'ready') return;
    frameReady = true;
    iframeElement?.contentWindow?.postMessage({ type: 'preview-presentation-appearance', appearance }, '*');
    postSlide();
  }

  function handleFrameMessage(event: MessageEvent): void {
    if (!frameReady || event.source !== iframeElement?.contentWindow || event.origin !== 'null') return;
    if (event.data?.type === 'audience-slide' && Number.isInteger(event.data.index)) {
      const next = Number(event.data.index);
      if (next >= 0 && next < slideCount && next !== currentSlide) {
        currentSlide = next;
        rewriteUrl();
      }
    } else if (event.data?.type === 'presentation-appearance' && isPresentationAppearance(event.data.appearance)) {
      appearance = event.data.appearance;
      rewriteUrl();
      presentationSync?.publish(currentSlide, appearance);
    } else if (event.data?.type === 'exit-fullscreen-request') {
      if (document.fullscreenElement) void document.exitFullscreen();
      else if (controlsOpen) {
        controlsOpen = false;
        controlsButton?.focus();
      }
    }
  }

  function applyRemoteState(next: PresentationState): void {
    if (!session || next.sessionId !== session.id || phase !== 'ready') return;
    if (next.slideIndex < 0 || next.slideIndex >= slideCount) {
      // Correct an invalid writer with a newer valid revision.
      presentationSync?.publish(currentSlide, appearance);
      return;
    }
    if (next.appearance !== appearance) {
      appearance = next.appearance;
      iframeElement?.contentWindow?.postMessage({ type: 'preview-presentation-appearance', appearance }, '*');
    }
    if (next.slideIndex !== currentSlide) {
      currentSlide = next.slideIndex;
      postSlide();
    }
    rewriteUrl();
  }

  function handleLocationChange(): void {
    if (phase !== 'ready' || !session) return;
    const target = parseAudienceLocation(window.location);
    if (target.sessionId && target.sessionId !== session.id) return;
    let problem = target.problem;
    if (target.appearance && target.appearance !== appearance) {
      appearance = target.appearance;
      iframeElement?.contentWindow?.postMessage({ type: 'preview-presentation-appearance', appearance }, '*');
    }
    if (target.slideIndex !== null) {
      if (target.slideIndex >= 0 && target.slideIndex < slideCount) {
        if (target.slideIndex !== currentSlide) {
          currentSlide = target.slideIndex;
          postSlide();
        }
      } else {
        problem = `${problem ? `${problem} ` : ''}Slide ${target.slideIndex + 1} is outside this ${slideCount}-slide deck; staying on slide ${currentSlide + 1}.`.trim();
      }
    }
    notice = problem;
    if (target.slideIndex === null || target.slideIndex >= slideCount || target.appearance) rewriteUrl();
    if (problem === '') presentationSync?.publish(currentSlide, appearance);
  }

  function goToSlide(index: number): void {
    if (slideCount === 0) return;
    const next = Math.max(0, Math.min(index, slideCount - 1));
    if (next === currentSlide) return;
    currentSlide = next;
    postSlide();
    rewriteUrl();
    presentationSync?.publish(currentSlide, appearance);
  }

  function changeAppearance(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value;
    if (!isPresentationAppearance(value)) return;
    appearance = value;
    iframeElement?.contentWindow?.postMessage({ type: 'preview-presentation-appearance', appearance }, '*');
    rewriteUrl();
    presentationSync?.publish(currentSlide, appearance);
  }

  function toggleControls(): void {
    controlsOpen = !controlsOpen;
  }

  function openToc(): void {
    tocLauncher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    tocFocusFrame = false;
    tocDialog?.showModal();
    const current = tocDialog?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    queueMicrotask(() => (current ?? tocDialog?.querySelector<HTMLButtonElement>('button'))?.focus());
  }

  function handleTocClosed(): void {
    if (tocFocusFrame) {
      tocFocusFrame = false;
      iframeElement?.focus();
    } else {
      tocLauncher?.focus();
    }
    tocLauncher = null;
  }

  function handleTocBackdrop(event: MouseEvent): void {
    if (event.target === tocDialog) tocDialog?.close();
  }

  function selectTocSlide(index: number): void {
    tocFocusFrame = true;
    goToSlide(index);
    tocDialog?.close();
  }

  async function toggleFullscreen(): Promise<void> {
    fullscreenError = '';
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { fullscreenError = 'The browser could not exit fullscreen. Continue with the in-page slide controls.'; }
    } else if (!fullscreenAvailable) {
      fullscreenError = 'Fullscreen is not available in this browser. Continue with the in-page slide controls.';
    } else {
      try { await document.documentElement.requestFullscreen(); } catch {
        fullscreenError = 'The browser did not allow fullscreen. Continue with the in-page slide controls.';
      }
    }
  }

  function handleFullscreenChange(): void {
    isFullscreen = document.fullscreenElement !== null;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (phase !== 'ready' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (tocDialog?.open) return;
    if (event.key === 'Escape') {
      if (controlsOpen) {
        event.preventDefault();
        controlsOpen = false;
        controlsButton?.focus();
      }
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('button, select, input, textarea, a, summary, [contenteditable="true"]')) return;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      goToSlide(currentSlide + 1);
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      goToSlide(currentSlide - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      goToSlide(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      goToSlide(slideCount - 1);
    }
  }

  onMount(() => {
    fullscreenAvailable = typeof document.documentElement.requestFullscreen === 'function';
    const onFullscreen = (): void => handleFullscreenChange();
    const onMessage = (event: MessageEvent): void => handleFrameMessage(event);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('message', onMessage);
    window.addEventListener('hashchange', handleLocationChange);
    document.addEventListener('keydown', handleKeydown);
    void initialise();
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('hashchange', handleLocationChange);
      document.removeEventListener('keydown', handleKeydown);
      presentationSync?.close();
      presentationSync = null;
    };
  });
</script>

<div class="audience-root">
  {#if phase === 'loading'}
    <main class="audience-message" tabindex="-1">
      <h1>Audience view</h1>
      <p role="status">Loading the audience slides…</p>
    </main>
  {:else if phase === 'error'}
    <main class="audience-message" tabindex="-1">
      <h1>Audience view unavailable</h1>
      <p role="alert">{errorMessage}</p>
      <a class="audience-link" href="../">Return to the editor</a>
    </main>
  {:else}
    <h1 class="visually-hidden" id="audience-title">Audience view: {session?.title}</h1>
    <main
      class="audience-stage"
      aria-labelledby="audience-title"
      tabindex="-1"
      bind:this={mainElement}
    >
      <iframe
        bind:this={iframeElement}
        srcdoc={html}
        onload={handleFrameLoad}
        title={`Audience slide: ${slideTitle}`}
        class="audience-frame"
        sandbox="allow-scripts"
      ></iframe>
    </main>

    <footer class="audience-bar">
      <p class="audience-status" role="status" aria-live="polite" aria-atomic="true">{statusText}</p>
      <button
        bind:this={controlsButton}
        type="button"
        class="audience-button"
        aria-expanded={controlsOpen}
        aria-controls="audience-controls"
        onclick={toggleControls}
      >{controlsOpen ? 'Hide controls' : 'Show controls'}</button>
      <p class="audience-hint">Use arrow keys, Page Up/Down, Home or End. The slide area also responds to tapping.</p>

      <section id="audience-controls" class="audience-controls" aria-label="Audience controls" hidden={!controlsOpen}>
        <nav class="audience-nav" aria-label="Slide navigation">
          <button type="button" class="audience-button" onclick={() => goToSlide(currentSlide - 1)} disabled={currentSlide === 0}>Previous slide</button>
          <button type="button" class="audience-button" onclick={() => goToSlide(currentSlide + 1)} disabled={currentSlide === slideCount - 1}>Next slide</button>
        </nav>
        <button type="button" class="audience-button" aria-haspopup="dialog" onclick={openToc}>Slide contents</button>
        <label class="audience-field">
          Presentation appearance
          <select value={appearance} onchange={changeAppearance}>
            {#each PRESENTATION_APPEARANCE_VALUES as option (option)}
              <option value={option}>{appearanceLabels[option]}</option>
            {/each}
          </select>
        </label>
        <button type="button" class="audience-button" onclick={() => void toggleFullscreen()}>
          {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        </button>
        <a class="audience-link" href="../">Editor</a>
      </section>
      {#if notice}
        <p class="audience-notice" role="status">{notice}</p>
      {/if}
      {#if fullscreenError}
        <p class="audience-notice" role="alert">{fullscreenError}</p>
      {/if}
    </footer>

    <dialog
      bind:this={tocDialog}
      class="audience-toc"
      aria-labelledby="audience-toc-heading"
      onclose={handleTocClosed}
      onclick={handleTocBackdrop}
    >
      <div class="audience-toc-header">
        <h2 id="audience-toc-heading">Slides</h2>
        <button type="button" class="audience-button" onclick={() => tocDialog?.close()}>Close</button>
      </div>
      <ol class="audience-toc-list">
        {#each slides as slide, index (slide.index)}
          <li>
            <button
              type="button"
              class="audience-toc-item"
              aria-current={index === currentSlide ? 'true' : undefined}
              onclick={() => selectTocSlide(index)}
            >
              <span class="audience-toc-number">{index + 1}</span>
              <span>{slide.title || 'Untitled slide'}</span>
            </button>
          </li>
        {/each}
      </ol>
    </dialog>
  {/if}
</div>

<style lang="css">
  .audience-root {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    background-color: #0b1220;
    color: #f8fafc;
    color-scheme: dark;
  }

  .audience-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    background-color: #000000;
  }

  .audience-stage:focus-visible {
    outline: 3px solid #fde047;
    outline-offset: -3px;
  }

  .audience-frame {
    flex: 1;
    width: 100%;
    min-height: 60vh;
    border: 0;
    background-color: #000000;
  }

  .audience-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: center;
    justify-content: center;
    padding: 0.55rem 0.75rem;
    border-top: 2px solid #94a3b8;
    background-color: #111827;
  }

  .audience-status {
    margin: 0;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .audience-hint {
    flex-basis: 100%;
    margin: 0;
    text-align: center;
    font-size: 0.8rem;
    color: #cbd5e1;
  }

  .audience-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: center;
    justify-content: center;
    width: 100%;
  }

  .audience-nav,
  .audience-field {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .audience-field {
    font-size: 0.9rem;
    font-weight: 600;
  }

  .audience-button,
  .audience-field select,
  .audience-toc-item,
  .audience-link {
    min-height: 2.75rem;
    padding: 0.35rem 0.65rem;
    border: 1px solid #cbd5e1;
    border-radius: 0.35rem;
    background-color: #f8fafc;
    color: #0f172a;
    font: inherit;
    cursor: pointer;
  }

  .audience-button:disabled {
    border-color: #64748b;
    background-color: #334155;
    color: #f8fafc;
    cursor: not-allowed;
  }

  .audience-button:hover:not(:disabled),
  .audience-toc-item:hover,
  .audience-link:hover {
    background-color: #e2e8f0;
  }

  .audience-link {
    display: inline-flex;
    align-items: center;
    text-decoration: underline;
  }

  .audience-button:focus-visible,
  .audience-field select:focus-visible,
  .audience-toc-item:focus-visible,
  .audience-link:focus-visible {
    outline: 3px solid #fde047;
    outline-offset: 2px;
  }

  .audience-message {
    max-width: 42rem;
    margin: 12vh auto;
    padding: 1rem;
  }

  .audience-message h1 {
    font-size: 1.5rem;
  }

  .audience-notice {
    flex-basis: 100%;
    margin: 0;
    padding: 0.4rem 0.6rem;
    border: 1px solid #fde047;
    border-radius: 0.25rem;
    background-color: #1e293b;
    color: #f8fafc;
    text-align: center;
  }

  .audience-toc {
    width: min(42rem, calc(100vw - 2rem));
    max-height: 80vh;
    padding: 1rem;
    border: 2px solid var(--border-strong);
    border-radius: 0.5rem;
    background-color: var(--surface);
    color: var(--text);
  }

  .audience-toc::backdrop {
    background-color: rgba(0, 0, 0, 0.65);
  }

  .audience-toc-header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }

  .audience-toc-header h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .audience-toc-list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin: 0.85rem 0 0;
    padding: 0;
    list-style: none;
  }

  .audience-toc-item {
    display: flex;
    gap: 0.6rem;
    align-items: baseline;
    width: 100%;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .audience-toc-item[aria-current='true'] {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    font-weight: 700;
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .audience-toc-number {
    min-width: 1.25rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }

  @media (max-width: 36rem) {
    .audience-bar {
      justify-content: flex-start;
    }

    .audience-hint {
      text-align: left;
    }
  }
</style>
