<script lang="ts">
  import { tick } from 'svelte';
  import type { DeckOutline } from '$lib/deck';
  import { countReviewFindings } from '$lib/review';
  import type { ReviewFinding, ReviewReport } from '$lib/review';

  let {
    deck,
    report,
    error,
    ignoredIds,
    onSelect,
    onIgnore,
    onRestore,
    onPreviewFix,
  }: {
    deck: DeckOutline | null;
    report: ReviewReport | null;
    error: string;
    ignoredIds: string[];
    onSelect: (finding: ReviewFinding) => void;
    onIgnore: (id: string) => void;
    onRestore: (id: string) => void;
    onPreviewFix: (finding: ReviewFinding) => void;
  } = $props();

  let sectionElement: HTMLElement | undefined = $state();
  const findings = $derived(report?.findings ?? []);
  const ignored = $derived(findings.filter(finding => ignoredIds.includes(finding.id)));
  const active = $derived(findings.filter(finding => !ignoredIds.includes(finding.id)));
  const counts = $derived(countReviewFindings(active));
  const ignoredCounts = $derived(countReviewFindings(ignored));

  interface ReviewGroup {
    key: string;
    label: string;
    slideIndex: number | null;
    findings: ReviewFinding[];
  }

  const groups = $derived.by((): ReviewGroup[] => {
    const buckets: { slideIndex: number | null; findings: ReviewFinding[] }[] = [];
    for (const finding of active) {
      const bucket = buckets.find(item => item.slideIndex === finding.slideIndex);
      if (bucket) bucket.findings.push(finding);
      else buckets.push({ slideIndex: finding.slideIndex, findings: [finding] });
    }
    return buckets
      .map(({ slideIndex, findings: groupFindings }) => {
        const slide = slideIndex === null ? null : deck?.slides[slideIndex];
        return {
          key: slideIndex === null ? 'deck' : String(slideIndex),
          slideIndex,
          label: slideIndex === null
            ? 'Deck-wide'
            : `Slide ${slideIndex + 1}: ${slide?.title || 'Untitled slide'}`,
          findings: groupFindings,
        };
      })
      .sort((a, b) => (a.slideIndex ?? -1) - (b.slideIndex ?? -1));
  });

  const summary = $derived.by(() => {
    if (active.length === 0) {
      return ignored.length > 0
        ? `No active findings; ${ignored.length} ignored on this device.`
        : 'No active review findings for this render.';
    }
    const slideCount = counts.bySlide.filter(entry => entry.slideIndex !== null).length;
    const pieces = [
      `${counts.total} active finding${counts.total === 1 ? '' : 's'}`,
      slideCount > 0 ? `across ${slideCount} slide${slideCount === 1 ? '' : 's'}` : '',
      `${counts.errors} error${counts.errors === 1 ? '' : 's'}`,
      `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`,
      `${counts.heuristics} heuristic${counts.heuristics === 1 ? '' : 's'}`,
      ignored.length > 0 ? `${ignored.length} ignored` : '',
    ].filter(Boolean);
    return `${pieces.join(' · ')}.`;
  });

  function scopeLabel(finding: ReviewFinding): string {
    return finding.slideIndex === null ? 'deck-wide' : `slide ${finding.slideIndex + 1}`;
  }

  function severityLabel(finding: ReviewFinding): string {
    return finding.severity === 'error' ? 'Error' : 'Warning';
  }

  function basisLabel(finding: ReviewFinding): string {
    return finding.basis === 'heuristic' ? 'Heuristic — needs review' : 'Detected pattern';
  }

  async function ignoreFinding(finding: ReviewFinding): Promise<void> {
    onIgnore(finding.id);
    await tick();
    sectionElement?.querySelector<HTMLButtonElement>(`#review-restore-${finding.id}`)?.focus();
  }

  async function restoreFinding(finding: ReviewFinding): Promise<void> {
    onRestore(finding.id);
    await tick();
    sectionElement?.querySelector<HTMLButtonElement>(`#review-ignore-${finding.id}`)?.focus();
  }
</script>

<section
  class="review-section"
  aria-labelledby="review-heading"
  aria-busy={report === null && !error ? 'true' : undefined}
  bind:this={sectionElement}
>
  <div class="section-heading review-heading-row">
    <h3 id="review-heading" tabindex="-1">Review findings</h3>
    {#if report && active.length > 0}
      <span class="section-count">{counts.total} active</span>
    {/if}
  </div>
  <p class="review-intro">
    Patterns from Marp tokens/source maps plus sampled rendered text contrast. Heuristics need human
    judgment; this is not a conformance result. Source changes only happen through an accepted Preview fix.
  </p>

  {#if error}
    <div class="review-error" role="alert"><p>{error}</p></div>
  {:else if report === null}
    <p class="review-empty" role="status">Preparing review findings…</p>
  {:else}
    <p class="review-summary">{summary}</p>
    {#if active.length === 0}
      <p class="review-empty">
        This does not mean the deck is accessible. Check content meaning, contrast, reading
        order and presentation in the preview; use <strong>Advanced → Check slide layout…</strong>
        for rendered geometry.
      </p>
    {:else}
      <ol class="review-groups">
        {#each groups as group (group.key)}
          <li class="review-group">
            <div class="review-group-heading">
              <h4>{group.label}</h4>
              <span class="review-group-count">{group.findings.length} finding{group.findings.length === 1 ? '' : 's'}</span>
            </div>
            <ul class="review-list">
              {#each group.findings as finding (finding.id)}
                <li class="review-finding" data-severity={finding.severity} data-basis={finding.basis}>
                  <p class="review-labels">
                    <span class="review-badge review-badge--severity">{severityLabel(finding)}</span>
                    <span class="review-badge review-badge--basis">{basisLabel(finding)}</span>
                  </p>
                  <h5>{finding.title}</h5>
                  <p class="review-why"><span class="visually-hidden">Why: </span>{finding.why}</p>
                  <p class="review-suggestion"><strong>Suggestion:</strong> {finding.suggestion}</p>
                  <div class="review-actions">
                    <button
                      type="button"
                      class="button review-action"
                      aria-label={`Go to source for “${finding.title}” (${scopeLabel(finding)})`}
                      onclick={() => onSelect(finding)}
                    >Go to source</button>
                    {#if finding.repair}
                      <button
                        type="button"
                        class="button review-action"
                        aria-label={`Preview fix for “${finding.title}” (${scopeLabel(finding)})`}
                        onclick={() => onPreviewFix(finding)}
                      >Preview fix</button>
                    {/if}
                    <button
                      type="button"
                      class="button review-action"
                      id={`review-ignore-${finding.id}`}
                      aria-label={`Ignore finding “${finding.title}” (${scopeLabel(finding)})`}
                      onclick={() => void ignoreFinding(finding)}
                    >Ignore</button>
                  </div>
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ol>
    {/if}

    {#if ignored.length > 0}
      <div class="review-ignored">
        <h4>Ignored on this device <span class="review-group-count">{ignoredCounts.total} ignored</span></h4>
        <p class="review-ignored-hint">Ignored findings stay in this browser only. Restore one to bring it back.</p>
        <ul class="review-list review-ignored-list">
          {#each ignored as finding (finding.id)}
            <li class="review-ignored-item">
              <span><strong>{finding.title}</strong> · {scopeLabel(finding)}</span>
              <button
                type="button"
                class="button review-action"
                id={`review-restore-${finding.id}`}
                aria-label={`Restore finding “${finding.title}” (${scopeLabel(finding)})`}
                onclick={() => void restoreFinding(finding)}
              >Restore</button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
</section>

<style lang="css">
  .review-section {
    padding: 0.85rem 1rem 1rem;
    border-bottom: 1px solid var(--border);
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

  .review-intro,
  .review-summary,
  .review-empty,
  .review-ignored-hint {
    margin: 0.35rem 0 0;
    color: var(--text-muted);
    font-size: 0.85rem;
    line-height: 1.45;
  }

  .review-summary {
    color: var(--text);
    font-weight: 600;
  }

  .review-empty {
    margin-bottom: 0.4rem;
  }

  .review-groups,
  .review-list {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin: 0.55rem 0 0;
    padding: 0;
    list-style: none;
  }

  .review-group {
    padding: 0.55rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 0.35rem;
    background-color: var(--surface);
  }

  .review-group-heading {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: baseline;
    justify-content: space-between;
  }

  .review-group-heading h4,
  .review-ignored h4 {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.35;
  }

  .review-group-count {
    color: var(--text-muted);
    font-size: 0.78rem;
    white-space: nowrap;
  }

  .review-finding {
    padding: 0.55rem 0.6rem;
    border: 1px solid var(--border);
    border-inline-start: 4px solid var(--border-strong);
    border-radius: 0.3rem;
    background-color: var(--surface-subtle);
  }

  .review-finding[data-severity='error'] {
    border-inline-start-color: var(--danger-text);
  }

  .review-finding[data-severity='warning'] {
    border-inline-start-color: var(--accent);
  }

  .review-labels {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin: 0;
  }

  .review-badge {
    padding: 0.1rem 0.35rem;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    color: var(--text);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .review-badge--basis {
    border-style: dashed;
  }

  .review-finding h5 {
    margin: 0.35rem 0 0.2rem;
    font-size: 0.86rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .review-why,
  .review-suggestion {
    margin: 0.25rem 0 0;
    font-size: 0.8rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .review-suggestion {
    color: var(--text-muted);
  }

  .review-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-top: 0.45rem;
  }

  .review-action {
    min-height: 2.25rem;
    padding: 0.25rem 0.5rem;
    font-size: 0.8rem;
  }

  .review-ignored {
    margin-top: 0.85rem;
    padding-top: 0.65rem;
    border-top: 1px dashed var(--border-strong);
  }

  .review-ignored-list {
    margin-top: 0.35rem;
  }

  .review-ignored-item {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.5rem;
    align-items: center;
    justify-content: space-between;
    font-size: 0.8rem;
    overflow-wrap: anywhere;
  }

  .review-error {
    margin-top: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--danger-text);
    border-radius: 0.35rem;
    background-color: var(--danger-soft);
    color: var(--danger-text);
    font-size: 0.85rem;
  }

  .review-error p {
    margin: 0;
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
</style>
