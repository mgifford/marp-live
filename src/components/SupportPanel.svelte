<script lang="ts">
  import type { DeckOutline } from '$lib/deck';
  import type { ReviewFinding, ReviewReport } from '$lib/review';
  import ReviewPanel from './ReviewPanel.svelte';

  let {
    deck,
    activeSlideIndex,
    onSelectSlide,
    onSelectHeading,
    reviewReport,
    reviewError,
    ignoredReviewIds,
    onSelectReviewFinding,
    onIgnoreReviewFinding,
    onRestoreReviewFinding,
    onPreviewReviewFix,
  }: {
    deck: DeckOutline | null;
    activeSlideIndex: number;
    onSelectSlide: (slideIndex: number) => void;
    onSelectHeading: (slideIndex: number, line: number) => void;
    reviewReport: ReviewReport | null;
    reviewError: string;
    ignoredReviewIds: string[];
    onSelectReviewFinding: (finding: ReviewFinding) => void;
    onIgnoreReviewFinding: (id: string) => void;
    onRestoreReviewFinding: (id: string) => void;
    onPreviewReviewFix: (finding: ReviewFinding) => void;
  } = $props();

  const slides = $derived(deck?.slides ?? []);
  const safeIndex = $derived(Math.max(0, Math.min(activeSlideIndex, slides.length - 1)));
  const current = $derived(slides[safeIndex] ?? null);
  const next = $derived(slides[safeIndex + 1] ?? null);

  function slideLabel(title: string): string {
    return title || 'Untitled slide';
  }
</script>

<div class="support-panel">
  <header class="support-header">
    <h2 id="support-heading">Outline, review and presenter support</h2>
    <p>Generated from the slide structure Marp renders.</p>
  </header>

  <ReviewPanel
    {deck}
    report={reviewReport}
    error={reviewError}
    ignoredIds={ignoredReviewIds}
    onSelect={onSelectReviewFinding}
    onIgnore={onIgnoreReviewFinding}
    onRestore={onRestoreReviewFinding}
    onPreviewFix={onPreviewReviewFix}
  />

  <section class="support-section" aria-labelledby="outline-heading">
    <div class="section-heading">
      <h3 id="outline-heading">Slide outline</h3>
      <span class="section-count">{slides.length} {slides.length === 1 ? 'slide' : 'slides'}</span>
    </div>

    {#if slides.length === 0}
      <p class="support-empty">The slide outline will appear when the preview is ready.</p>
    {:else}
      <ol class="outline-list">
        {#each slides as slide, index (slide.index)}
          <li class="outline-slide">
            <button
              type="button"
              class="outline-slide-button"
              aria-current={index === safeIndex ? 'true' : undefined}
              onclick={() => onSelectSlide(index)}
            >
              <span class="outline-number">{index + 1}</span>
              <span class="outline-title">{slideLabel(slide.title)}</span>
            </button>
            {#if slide.headings.length > 1}
              <ol class="outline-subheadings">
                {#each slide.headings.slice(1) as heading (heading.line)}
                  <li>
                    <button
                      type="button"
                      class="outline-subheading"
                      style={`--heading-level: ${heading.level}`}
                      onclick={() => onSelectHeading(index, heading.line)}
                    >
                      {heading.text}
                    </button>
                  </li>
                {/each}
              </ol>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <section class="support-section presenter-support" aria-labelledby="presenter-heading">
    <h3 id="presenter-heading">Presenter support</h3>
    {#if current}
      <p class="support-label">Current slide</p>
      <p class="current-slide-title">{slideLabel(current.title)}</p>
      {#if next}
        <p class="up-next"><span class="support-label">Up next:</span> {slideLabel(next.title)}</p>
      {/if}

      <h4>Speaker notes</h4>
      {#if current.notes.length > 0}
        {#each current.notes as note, noteIndex (noteIndex)}
          <p class="speaker-note">{note}</p>
        {/each}
      {:else}
        <p class="support-empty">No speaker notes for this slide. Add a labelled HTML comment in Markdown to write one.</p>
      {/if}

      {#if current.resources.length > 0}
        <h4>Resources</h4>
        {#each current.resources as resource, resourceIndex (resourceIndex)}
          <p class="speaker-note">{resource}</p>
        {/each}
      {/if}

      {#if current.script.length > 0}
        <h4>Script</h4>
        {#each current.script as scriptBlock, scriptIndex (scriptIndex)}
          <p class="speaker-note">{scriptBlock}</p>
        {/each}
      {/if}
    {:else}
      <p class="support-empty">Presenter support will appear when the preview is ready.</p>
    {/if}
  </section>
</div>

<style lang="css">
  .support-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    overflow-y: auto;
    background-color: var(--surface-subtle);
    color: var(--text);
  }

  .support-header {
    padding: 0.9rem 1rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .support-header h2 {
    margin: 0;
    font-size: 1.05rem;
    line-height: 1.3;
  }

  .support-header p {
    margin: 0.35rem 0 0;
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .support-section {
    padding: 0.85rem 1rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  .support-section:last-child {
    border-bottom: 0;
  }

  .section-heading {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 0.5rem;
  }

  h3 {
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.3;
  }

  .section-count {
    color: var(--text-muted);
    font-size: 0.8rem;
    white-space: nowrap;
  }

  .outline-list,
  .outline-subheadings {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .outline-list {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .outline-subheadings {
    margin-block: 0.1rem 0.45rem;
  }

  .outline-slide-button,
  .outline-subheading {
    width: 100%;
    min-height: 2.75rem;
    border: 1px solid transparent;
    border-radius: 0.35rem;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .outline-slide-button {
    display: flex;
    gap: 0.55rem;
    align-items: baseline;
    padding: 0.4rem 0.55rem;
  }

  .outline-slide-button:hover,
  .outline-subheading:hover {
    background-color: var(--surface-hover);
  }

  .outline-slide-button[aria-current='true'] {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .outline-number {
    min-width: 1.25rem;
    color: var(--text-muted);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }

  .outline-title {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .outline-subheading {
    padding-block: 0.35rem;
    padding-inline-start: calc(0.75rem + (var(--heading-level, 2) - 1) * 0.7rem);
    padding-inline-end: 0.55rem;
    color: var(--text-muted);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .support-label {
    margin: 0.35rem 0 0.1rem;
    color: var(--text-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .current-slide-title {
    margin: 0 0 0.65rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .up-next {
    margin: 0 0 0.85rem;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .up-next .support-label {
    margin: 0;
    display: inline;
  }

  h4 {
    margin: 0 0 0.35rem;
    font-size: 0.9rem;
    line-height: 1.3;
  }

  .speaker-note {
    margin: 0 0 0.5rem;
    padding: 0.5rem 0.65rem;
    border-inline-start: 3px solid var(--border-strong);
    background-color: var(--surface);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.9rem;
  }

  .support-empty {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.85rem;
    line-height: 1.5;
  }
</style>
