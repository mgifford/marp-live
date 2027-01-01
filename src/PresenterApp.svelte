<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { renderDeck } from '$lib/marp';
  import { loadPersistedLocalThemes } from '$lib/local-theme-storage';
  import type { DeckOutline } from '$lib/deck';
  import { isPresentationAppearance, PRESENTATION_APPEARANCE_OPTIONS } from '$lib/presentation-appearance';
  import type { PresentationAppearance } from '$lib/presentation-appearance';
  import { buildAudienceUrl, loadAudienceSession, parseAudienceLocation, updateAudienceUrl } from '$lib/audience';
  import type { AudienceSession } from '$lib/audience';
  import { createPresentationSync, readPresentationState } from '$lib/presentation-sync';
  import type { PresentationState, PresentationSync } from '$lib/presentation-sync';
  import { presentationDocumentTitle } from '$lib/presentation-title';
  import {
    adjustPresenterTimer,
    autoStartAfterSlideChange,
    createPresenterTimer,
    formatPresenterDuration,
    pausePresenterTimer,
    presenterPacingStatus,
    presenterTimerSnapshot,
    resetPresenterTimer,
    setPresenterAutoStart,
    startPresenterTimer,
  } from '$lib/presenter-timer';
  import type { PresenterTimerState } from '$lib/presenter-timer';
  import {
    loadPresenterPreferences,
    movePresenterPanel,
    normalizePresenterPreferences,
    savePresenterPreferences,
  } from '$lib/presenter-preferences';
  import type { PresenterPanelId, PresenterPreferences } from '$lib/presenter-preferences';
  import './styles.css';

  type Phase = 'loading' | 'ready' | 'error';

  const panelNames: Record<PresenterPanelId, string> = {
    current: 'Current slide',
    next: 'Next slide',
    notes: 'Speaker notes and support',
    outline: 'Deck outline',
    timer: 'Timer and progress',
  };
  let phase = $state<Phase>('loading');
  let errorMessage = $state('');
  let notice = $state('');
  let layoutMessage = $state('');
  let audienceError = $state('');
  let session = $state<AudienceSession | null>(null);
  let deck = $state<DeckOutline | null>(null);
  let html = $state('');
  let mainElement: HTMLElement | undefined = $state();
  let iframeCurrent: HTMLIFrameElement | undefined = $state();
  let iframeNext: HTMLIFrameElement | undefined = $state();
  let currentReady = $state(false);
  let nextReady = $state(false);
  let currentSlide = $state(0);
  let slideCount = $state(0);
  let appearance = $state<PresentationAppearance>('original');
  let preferences = $state<PresenterPreferences>(loadPresenterPreferences());
  let timer = $state<PresenterTimerState | null>(null);
  let now = $state(Date.now());
  let presentationSync: PresentationSync | null = null;

  const slides = $derived(deck?.slides ?? []);
  const currentSlideData = $derived(slides[currentSlide] ?? null);
  const currentTitle = $derived(currentSlideData?.title || (currentSlide === 0 ? session?.title ?? '' : '') || 'Untitled slide');
  const nextSlideIndex = $derived(slides.length ? Math.min(currentSlide + 1, slides.length - 1) : 0);
  const nextTitle = $derived(slides[nextSlideIndex]?.title || 'Untitled slide');
  const hasNext = $derived(currentSlide < slideCount - 1);
  const timerSnapshot = $derived(timer ? presenterTimerSnapshot(timer, now) : null);
  const pacing = $derived(timer ? presenterPacingStatus(timer, now, currentSlide, slideCount) : null);
  const statusText = $derived(slideCount > 0 ? `Slide ${currentSlide + 1} of ${slideCount} — ${currentTitle}` : 'Preparing presenter view…');
  const remainingText = $derived.by(() => {
    if (!timerSnapshot) return '';
    return timerSnapshot.remainingMs >= 0
      ? `${timerSnapshot.remainingLabel} remaining`
      : `${formatPresenterDuration(-timerSnapshot.remainingMs)} over`;
  });

  $effect(() => {
    if (phase === 'ready' && session) document.title = presentationDocumentTitle('Presenter', session.title, currentTitle);
  });

  $effect(() => {
    savePresenterPreferences(preferences);
  });

  function rewriteUrl(): void {
    if (!session) return;
    updateAudienceUrl(window.location.href, session.id, currentSlide, appearance, url => {
      window.history.replaceState(window.history.state, '', url);
    });
  }

  function postAppearance(): void {
    for (const frame of [iframeCurrent, iframeNext]) {
      frame?.contentWindow?.postMessage({ type: 'preview-presentation-appearance', appearance }, '*');
    }
  }

  function postCurrent(): void {
    if (currentReady) iframeCurrent?.contentWindow?.postMessage({ type: 'preview-select-slide', index: currentSlide }, '*');
  }

  function postNext(): void {
    if (nextReady) iframeNext?.contentWindow?.postMessage({ type: 'preview-select-slide', index: nextSlideIndex }, '*');
  }

  function postSlides(): void {
    postCurrent();
    postNext();
  }

  async function initialise(): Promise<void> {
    const target = parseAudienceLocation(window.location);
    if (!target.sessionId) {
      phase = 'error';
      errorMessage = 'This presenter link does not identify a session. Return to the editor and use File → Open presenter view.';
      return;
    }
    const stored = loadAudienceSession(target.sessionId);
    if (!stored) {
      phase = 'error';
      errorMessage = 'This presentation session was not found in this browser. Snapshots stay in the browser that created them; ask the author to open the presenter view again.';
      return;
    }
    session = stored;
    const shared = readPresentationState(stored.id);
    appearance = target.appearance ?? shared?.appearance ?? stored.appearance;
    try {
      await loadPersistedLocalThemes();
      let projectAssets: ReadonlyMap<string, string> | undefined;
      let assetWarning = '';
      if (stored.assetSetId) {
        const { loadProjectAssetSet } = await import('$lib/project-assets');
        const assetSet = await loadProjectAssetSet(stored.assetSetId);
        if (assetSet) projectAssets = assetSet.dataUrls;
        else assetWarning = 'Some project assets could not be loaded from this browser.';
      }
      const rendered = await renderDeck(stored.markdown, 'light', appearance, true, projectAssets
        ? { projectAssets }
        : {});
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
      notice = [problem, assetWarning].filter(Boolean).join(' ');
      const duration = rendered.deck.metadata.durationMinutes ?? preferences.durationMinutes;
      timer = createPresenterTimer(duration, preferences.autoStart);
      now = Date.now();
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
      console.warn('Could not prepare the presenter view:', error);
      phase = 'error';
      errorMessage = 'The presenter slides could not be rendered. Return to the editor, check the deck preview, and open the presenter view again.';
    }
  }

  function applyRemoteState(next: PresentationState): void {
    if (!session || next.sessionId !== session.id || phase !== 'ready') return;
    if (next.slideIndex < 0 || next.slideIndex >= slideCount) {
      presentationSync?.publish(currentSlide, appearance);
      return;
    }
    const previous = currentSlide;
    if (next.appearance !== appearance) {
      appearance = next.appearance;
      postAppearance();
    }
    if (next.slideIndex !== currentSlide) {
      currentSlide = next.slideIndex;
      postSlides();
      if (timer) timer = autoStartAfterSlideChange(timer, previous, next.slideIndex, Date.now());
    }
    rewriteUrl();
  }

  function goToSlide(index: number): void {
    if (phase !== 'ready' || preferences.locked) return;
    const next = Math.max(0, Math.min(index, slideCount - 1));
    if (next === currentSlide) return;
    const previous = currentSlide;
    currentSlide = next;
    postSlides();
    rewriteUrl();
    if (timer) timer = autoStartAfterSlideChange(timer, previous, next, Date.now());
    presentationSync?.publish(currentSlide, appearance);
  }

  function changeAppearance(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value;
    if (!isPresentationAppearance(value)) return;
    appearance = value;
    postAppearance();
    rewriteUrl();
    presentationSync?.publish(currentSlide, appearance);
  }

  function setLocked(event: Event): void {
    const locked = (event.currentTarget as HTMLInputElement).checked;
    preferences = { ...preferences, locked };
    layoutMessage = locked ? 'Slide controls locked. Unlock in the header to navigate.' : 'Slide controls unlocked.';
  }

  function setAutoStart(event: Event): void {
    const autoStart = (event.currentTarget as HTMLInputElement).checked;
    preferences = { ...preferences, autoStart };
    if (timer) timer = setPresenterAutoStart(timer, autoStart);
  }

  function changeDuration(delta: number): void {
    if (!timer) return;
    timer = adjustPresenterTimer(timer, delta);
    if (!deck?.metadata.durationMinutes) {
      preferences = { ...preferences, durationMinutes: Math.round(timer.durationMs / 60_000) };
    }
    now = Date.now();
  }

  function startOrPauseTimer(): void {
    if (!timer) return;
    const at = Date.now();
    now = at;
    timer = timer.running ? pausePresenterTimer(timer, at) : startPresenterTimer(timer, at);
  }

  function resetTimer(): void {
    if (!timer) return;
    timer = resetPresenterTimer(timer);
    now = Date.now();
  }

  function movePanel(id: PresenterPanelId, delta: number): void {
    const order = movePresenterPanel(preferences.order, id, delta);
    if (order === preferences.order) return;
    preferences = { ...preferences, order };
    const position = order.indexOf(id) + 1;
    layoutMessage = `${panelNames[id]} panel is now at position ${position} of ${order.length}.`;
  }

  function togglePanelMinimized(id: PresenterPanelId): void {
    const minimized = preferences.minimized.includes(id)
      ? preferences.minimized.filter(item => item !== id)
      : [...preferences.minimized, id];
    preferences = { ...preferences, minimized };
    layoutMessage = `${panelNames[id]} panel ${minimized.includes(id) ? 'minimized' : 'restored'}.`;
  }

  function togglePanelWide(id: PresenterPanelId): void {
    const wide = preferences.wide.includes(id)
      ? preferences.wide.filter(item => item !== id)
      : [...preferences.wide, id];
    preferences = { ...preferences, wide };
    layoutMessage = `${panelNames[id]} panel ${wide.includes(id) ? 'made wider' : 'made narrower'}.`;
  }

  function resetLayout(): void {
    const defaults = normalizePresenterPreferences({});
    preferences = {
      ...preferences,
      order: defaults.order,
      minimized: [],
      wide: [],
      locked: false,
    };
    layoutMessage = 'Presenter layout reset.';
  }

  function openAudienceWindow(): void {
    if (!session) return;
    audienceError = '';
    const appBase = new URL('../', window.location.href).href;
    const url = buildAudienceUrl(appBase, session.id, currentSlide, appearance);
    const opened = window.open(url, '_blank');
    if (!opened) {
      audienceError = 'The audience window was blocked. Allow pop-ups for this page and choose Open audience window again.';
      return;
    }
    try { opened.opener = null; } catch { /* The new window has its own browsing context. */ }
  }

  function handleCurrentLoad(): void {
    if (phase !== 'ready') return;
    currentReady = true;
    postAppearance();
    postCurrent();
  }

  function handleNextLoad(): void {
    if (phase !== 'ready') return;
    nextReady = true;
    postAppearance();
    postNext();
  }

  function handleFrameMessage(event: MessageEvent): void {
    if (event.origin !== 'null' || event.source !== iframeCurrent?.contentWindow) return;
    if (event.data?.type === 'audience-slide' && Number.isInteger(event.data.index)) {
      goToSlide(Number(event.data.index));
    } else if (event.data?.type === 'presentation-appearance' && isPresentationAppearance(event.data.appearance)) {
      appearance = event.data.appearance;
      postAppearance();
      rewriteUrl();
      presentationSync?.publish(currentSlide, appearance);
    }
  }

  function handleLocationChange(): void {
    if (phase !== 'ready' || !session) return;
    const target = parseAudienceLocation(window.location);
    if (target.sessionId && target.sessionId !== session.id) return;
    let problem = target.problem;
    if (target.appearance && target.appearance !== appearance) {
      appearance = target.appearance;
      postAppearance();
      rewriteUrl();
      presentationSync?.publish(currentSlide, appearance);
    }
    if (target.slideIndex !== null) {
      if (target.slideIndex < slideCount) goToSlide(target.slideIndex);
      else problem = `${problem ? `${problem} ` : ''}Slide ${target.slideIndex + 1} is outside this ${slideCount}-slide deck; staying on slide ${currentSlide + 1}.`.trim();
    }
    notice = problem;
    if (target.slideIndex === null || target.slideIndex >= slideCount || target.appearance) rewriteUrl();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (phase !== 'ready' || preferences.locked || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof Element && target.closest('button, select, input, textarea, a, summary, details, iframe, [contenteditable="true"]')) return;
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
    const interval = window.setInterval(() => { now = Date.now(); }, 1000);
    const onMessage = (event: MessageEvent): void => handleFrameMessage(event);
    const onLocation = (): void => handleLocationChange();
    window.addEventListener('message', onMessage);
    window.addEventListener('hashchange', onLocation);
    document.addEventListener('keydown', handleKeydown);
    void initialise();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('hashchange', onLocation);
      document.removeEventListener('keydown', handleKeydown);
      presentationSync?.close();
      presentationSync = null;
    };
  });
</script>

{#snippet panelHeader(id: PresenterPanelId, label: string, position: number)}
  <header class="presenter-panel-header">
    <h2 id={`presenter-${id}-heading`}>{label}</h2>
    <div class="presenter-panel-controls">
      <button type="button" class="presenter-panel-button" disabled={position === 0} aria-label={`Move up ${label} panel`} onclick={() => movePanel(id, -1)}>Move up</button>
      <button type="button" class="presenter-panel-button" disabled={position === preferences.order.length - 1} aria-label={`Move down ${label} panel`} onclick={() => movePanel(id, 1)}>Move down</button>
      <button type="button" class="presenter-panel-button" aria-expanded={!preferences.minimized.includes(id)} aria-controls={`presenter-${id}-body`} aria-label={`${preferences.minimized.includes(id) ? 'Restore' : 'Minimize'} ${label} panel`} onclick={() => togglePanelMinimized(id)}>{preferences.minimized.includes(id) ? 'Restore' : 'Minimize'}</button>
      <button type="button" class="presenter-panel-button" aria-pressed={preferences.wide.includes(id)} aria-label={`${preferences.wide.includes(id) ? 'Make narrower' : 'Make wider'} ${label} panel`} onclick={() => togglePanelWide(id)}>{preferences.wide.includes(id) ? 'Narrower' : 'Wider'}</button>
    </div>
  </header>
{/snippet}

<div class="presenter-root">
  {#if phase === 'loading'}
    <main class="presenter-message" tabindex="-1">
      <h1>Presenter view</h1>
      <p role="status">Loading the presenter workspace…</p>
    </main>
  {:else if phase === 'error'}
    <main class="presenter-message" tabindex="-1">
      <h1>Presenter view unavailable</h1>
      <p role="alert">{errorMessage}</p>
      <a class="button" href="../">Return to the editor</a>
    </main>
  {:else}
    <header class="presenter-header">
      <div class="presenter-heading-group">
        <p class="presenter-eyebrow">Presenter view · same-browser session</p>
        <h1 id="presenter-title">{session?.title || 'Untitled deck'}</h1>
        <p class="presenter-status" role="status" aria-live="polite" aria-atomic="true">{statusText}</p>
      </div>
      <div class="presenter-toolbar">
        <button type="button" class="button" onclick={() => goToSlide(currentSlide - 1)} disabled={preferences.locked || currentSlide === 0}>Previous slide</button>
        <button type="button" class="button" onclick={() => goToSlide(currentSlide + 1)} disabled={preferences.locked || currentSlide === slideCount - 1}>Next slide</button>
        <button type="button" class="button button--primary" onclick={openAudienceWindow}>Open audience window</button>
        <label class="presenter-inline-field">
          Presentation appearance
          <select value={appearance} onchange={changeAppearance}>
            {#each PRESENTATION_APPEARANCE_OPTIONS as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
        </label>
        <label class="presenter-checkbox">
          <input type="checkbox" checked={preferences.locked} onchange={setLocked} />
          Lock slide controls
        </label>
        <button type="button" class="button" onclick={resetLayout}>Reset layout</button>
      </div>
    </header>
    {#if notice }
      <p class="presenter-message-line" role="status">{notice}</p>
    {/if}
    {#if layoutMessage}
      <p class="presenter-message-line" role="status">{layoutMessage}</p>
    {/if}
    {#if audienceError}
      <p class="presenter-error" role="alert">{audienceError}</p>
    {/if}

    <main class="presenter-grid" id="presenter-main" bind:this={mainElement} tabindex="-1">
      {#each preferences.order as panel, position (panel)}
        {#if panel === 'current'}
          <section class={`presenter-panel${preferences.wide.includes('current') ? ' wide' : ''}`} aria-labelledby="presenter-current-heading">
            {@render panelHeader('current', panelNames.current, position)}
            {#if !preferences.minimized.includes('current')}
              <div class="presenter-panel-body" id="presenter-current-body">
                <div class="presenter-stage">
                  <iframe
                    bind:this={iframeCurrent}
                    title={`Current slide: ${currentTitle}`}
                    class="presenter-slide-frame"
                    srcdoc={html}
                    onload={handleCurrentLoad}
                    sandbox="allow-scripts"
                    inert={preferences.locked || undefined}
                  ></iframe>
                </div>
                <p class="presenter-note">Native Marp rendering of slide {currentSlide + 1}. Tapping or using the arrow keys while this frame is focused also moves the session.</p>
              </div>
            {/if}
          </section>
        {:else if panel === 'next'}
          <section class={`presenter-panel${preferences.wide.includes('next') ? ' wide' : ''}`} aria-labelledby="presenter-next-heading">
            {@render panelHeader('next', panelNames.next, position)}
            {#if !preferences.minimized.includes('next')}
              <div class="presenter-panel-body" id="presenter-next-body">
                {#if hasNext}
                  <p class="presenter-panel-note">Up next: {nextTitle}</p>
                {:else}
                  <p class="presenter-end">End of deck. This is the last slide.</p>
                {/if}
                <div class="presenter-next-stage">
                  <iframe
                    bind:this={iframeNext}
                    title={hasNext ? `Next slide: ${nextTitle}` : 'Next slide preview — end of deck'}
                    class={`presenter-slide-frame presenter-next-frame${!hasNext ? ' presenter-next-hidden' : ''}`}
                    srcdoc={html}
                    onload={handleNextLoad}
                    sandbox="allow-scripts"
                    tabindex="-1"
                  ></iframe>
                </div>
              </div>
            {/if}
          </section>
        {:else if panel === 'notes'}
          <section class={`presenter-panel${preferences.wide.includes('notes') ? ' wide' : ''}`} aria-labelledby="presenter-notes-heading">
            {@render panelHeader('notes', panelNames.notes, position)}
            {#if !preferences.minimized.includes('notes')}
              <div class="presenter-panel-body" id="presenter-notes-body">
                <p class="presenter-panel-note">Presenter-only support for slide {currentSlide + 1}. These notes are not included in the audience window.</p>
                {#if currentSlideData}
                  <h3>Speaker notes</h3>
                  {#if currentSlideData.notes.length > 0}
                    {#each currentSlideData.notes as note, noteIndex (noteIndex)}
                      <p class="presenter-note-block">{note}</p>
                    {/each}
                  {:else}
                    <p class="presenter-empty">No speaker notes for this slide.</p>
                  {/if}
                  {#if currentSlideData.resources.length > 0}
                    <h3>Resources</h3>
                    {#each currentSlideData.resources as resource, resourceIndex (resourceIndex)}
                      <p class="presenter-note-block">{resource}</p>
                    {/each}
                  {/if}
                  {#if currentSlideData.script.length > 0}
                    <h3>Script</h3>
                    {#each currentSlideData.script as scriptBlock, scriptIndex (scriptIndex)}
                      <p class="presenter-note-block">{scriptBlock}</p>
                    {/each}
                  {/if}
                {/if}
              </div>
            {/if}
          </section>
        {:else if panel === 'outline'}
          <section class={`presenter-panel${preferences.wide.includes('outline') ? ' wide' : ''}`} aria-labelledby="presenter-outline-heading">
            {@render panelHeader('outline', panelNames.outline, position)}
            {#if !preferences.minimized.includes('outline')}
              <div class="presenter-panel-body" id="presenter-outline-body">
                <nav aria-label="Presenter deck outline">
                  <ol class="presenter-outline-list">
                    {#each slides as slide, index (slide.index)}
                      <li>
                        <button type="button" class="presenter-outline-item" aria-current={index === currentSlide ? 'true' : undefined} disabled={preferences.locked} onclick={() => goToSlide(index)}>
                          <span class="presenter-outline-number">{index + 1}</span>
                          <span>{slide.title || 'Untitled slide'}</span>
                        </button>
                      </li>
                    {/each}
                  </ol>
                </nav>
              </div>
            {/if}
          </section>
        {:else if panel === 'timer'}
          <section class={`presenter-panel${preferences.wide.includes('timer') ? ' wide' : ''}`} aria-labelledby="presenter-timer-heading">
            {@render panelHeader('timer', panelNames.timer, position)}
            {#if !preferences.minimized.includes('timer') && timer && timerSnapshot && pacing}
              <div class="presenter-panel-body" id="presenter-timer-body">
                <p class="presenter-timer-time" role="timer" aria-live="off" aria-label="Presentation timer">{remainingText}</p>
                <p class="presenter-timer-elapsed">Elapsed {timerSnapshot.elapsedLabel} of {formatPresenterDuration(timer.durationMs)}.</p>
                <p class="presenter-pacing" data-band={pacing.band}><strong aria-live="polite">{pacing.label}</strong> — {pacing.detail}</p>
                <div class="presenter-progress">
                  <label for="presenter-time-progress">Time used</label>
                  <progress id="presenter-time-progress" max={timer.durationMs} value={timerSnapshot.elapsedMs}></progress>
                </div>
                <div class="presenter-progress">
                  <label for="presenter-slide-progress">Slide progress</label>
                  <progress id="presenter-slide-progress" max={Math.max(1, slideCount)} value={currentSlide + 1}></progress>
                  <span>Slide {currentSlide + 1} of {slideCount} ({Math.round(((currentSlide + 1) / slideCount) * 100)}% through)</span>
                </div>
                <div class="presenter-timer-actions">
                  <button type="button" class="button" onclick={startOrPauseTimer}>{timer.running ? 'Pause timer' : 'Start timer'}</button>
                  <button type="button" class="button" onclick={resetTimer}>Reset timer</button>
                  <button type="button" class="button" onclick={() => changeDuration(-1)}>−1 minute</button>
                  <button type="button" class="button" onclick={() => changeDuration(1)}>+1 minute</button>
                </div>
                <label class="presenter-checkbox">
                  <input type="checkbox" checked={preferences.autoStart} onchange={setAutoStart} />
                  Auto-start after moving from slide 1 to slide 2
                </label>
                <p class="presenter-note">Timer updates here only and is not sent to the audience window. Progress has text labels; no timer tick is announced.</p>
              </div>
            {/if}
          </section>
        {/if}
      {/each}
    </main>
    <p class="presenter-footnote">Slide and appearance navigation is shared with same-browser audience windows through a session-scoped channel. Nothing is uploaded. The timer is presenter-local. Native Marp slide geometry is unchanged; use browser zoom to scale it.</p>
  {/if}
</div>

<style lang="css">
  .presenter-root {
    min-height: 100dvh;
    padding: 1rem;
    background-color: var(--app-background);
    color: var(--text);
  }

  .presenter-header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem 1.2rem;
    align-items: start;
    justify-content: space-between;
    max-width: 108rem;
    margin: 0 auto 0.8rem;
  }

  .presenter-eyebrow {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .presenter-heading-group h1 {
    margin: 0.2rem 0 0;
    font-size: clamp(1.3rem, 2.2vw, 2rem);
    line-height: 1.2;
  }

  .presenter-status {
    margin: 0.35rem 0 0;
    font-weight: 600;
  }

  .presenter-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: flex-end;
  }

  .presenter-inline-field {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .presenter-inline-field select {
    min-height: 2.75rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface);
    color: var(--text);
    font: inherit;
  }

  .presenter-checkbox {
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    min-height: 2.75rem;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .presenter-checkbox input {
    width: 1.15rem;
    height: 1.15rem;
    accent-color: var(--accent);
  }

  .presenter-message-line,
  .presenter-error {
    max-width: 108rem;
    margin: 0 auto 0.5rem;
    padding: 0.45rem 0.65rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.3rem;
    background-color: var(--surface);
  }

  .presenter-error {
    border-color: var(--danger-text);
    background-color: var(--danger-soft);
  }

  .presenter-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.9rem;
    max-width: 108rem;
    margin: 0 auto;
    align-items: start;
  }

  .presenter-grid:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: -3px;
  }

  .presenter-panel {
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    background-color: var(--surface);
  }

  .presenter-panel.wide {
    grid-column: 1 / -1;
  }

  .presenter-panel-header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.55rem 0.65rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--surface-subtle);
  }

  .presenter-panel-header h2 {
    margin: 0;
    font-size: 1rem;
  }

  .presenter-panel-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .presenter-panel-button {
    min-height: 2.25rem;
    padding: 0.2rem 0.4rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.25rem;
    background-color: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.78rem;
    cursor: pointer;
  }

  .presenter-panel-button:disabled {
    color: var(--text-muted);
    cursor: not-allowed;
  }

  .presenter-panel-body {
    padding: 0.65rem;
  }

  .presenter-stage,
  .presenter-next-stage {
    min-width: 0;
  }

  .presenter-slide-frame {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    border: 0;
    background-color: #000;
  }

  .presenter-next-stage {
    max-width: 34rem;
  }

  .presenter-next-frame {
    pointer-events: none;
  }

  .presenter-next-hidden {
    display: none;
  }

  .presenter-note,
  .presenter-panel-note,
  .presenter-empty,
  .presenter-end {
    margin: 0.45rem 0 0;
    color: var(--text-muted);
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .presenter-panel-body h3 {
    margin: 0.8rem 0 0.25rem;
    font-size: 0.9rem;
  }

  .presenter-note-block {
    margin: 0 0 0.45rem;
    padding: 0.45rem 0.6rem;
    border-inline-start: 3px solid var(--border-strong);
    background-color: var(--surface-subtle);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.9rem;
  }

  .presenter-outline-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: 22rem;
    overflow: auto;
  }

  .presenter-outline-item {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .presenter-outline-item:hover:not(:disabled),
  .presenter-outline-item[aria-current='true'] {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .presenter-outline-number {
    min-width: 1.25rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .presenter-timer-time {
    margin: 0 0 0.25rem;
    font-size: clamp(2rem, 4vw, 3.4rem);
    font-weight: 800;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }

  .presenter-timer-elapsed,
  .presenter-pacing {
    margin: 0 0 0.45rem;
  }

  .presenter-pacing[data-band='time-up'],
  .presenter-pacing[data-band='behind'] {
    color: var(--danger-text);
  }

  .presenter-progress {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.55rem;
    align-items: center;
    margin: 0.45rem 0;
    font-size: 0.85rem;
  }

  .presenter-progress progress {
    flex: 1 1 8rem;
    min-width: 8rem;
    height: 1rem;
  }

  .presenter-timer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin: 0.5rem 0;
  }

  .presenter-message {
    max-width: 44rem;
    margin: 10vh auto;
    padding: 1rem;
  }

  .presenter-footnote {
    max-width: 108rem;
    margin: 0.8rem auto 0;
    color: var(--text-muted);
    font-size: 0.8rem;
  }

  @media (max-width: 60rem) {
    .presenter-grid {
      grid-template-columns: 1fr;
    }

    .presenter-toolbar {
      justify-content: flex-start;
    }
  }

  @media (forced-colors: active) {
    .presenter-panel,
    .presenter-panel-header,
    .presenter-panel-button,
    .presenter-inline-field select {
      border-color: CanvasText;
    }

    .presenter-timer-time,
    .presenter-pacing {
      color: CanvasText;
    }
  }
</style>
