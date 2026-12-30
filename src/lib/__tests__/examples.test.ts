import editorialReview from '../../../docs/examples/editorial-review.md?raw';
import designShowcase from '../../../docs/examples/design-showcase.md?raw';
import accessibleWorkshop from '../../../docs/examples/accessible-workshop.md?raw';
import { describe, expect, it } from 'vitest';
import { renderDeck } from '../marp';
import { reviewRenderedDeck } from '../review-service';

describe('documented example decks', () => {
  it('keeps the editorial-review learning deck limited to its expected findings', async () => {
    const markdown = editorialReview;
    expect(markdown).toContain('learning example');
    expect(markdown).toContain('click here');
    const rendered = await renderDeck(markdown);
    const outcome = reviewRenderedDeck({ markdown, deck: rendered.deck, slideTokens: rendered.slideTokens });
    expect(outcome.review?.findings.map(finding => finding.rule).sort()).toEqual(['heading-level', 'image-alt', 'link-text']);
    expect(rendered.html).toContain('<img');
  });

  it('keeps the native design showcase free of review findings', async () => {
    const markdown = designShowcase;
    expect(markdown).toContain('theme: gaia');
    expect(markdown).toContain('style: |');
    const rendered = await renderDeck(markdown);
    const outcome = reviewRenderedDeck({ markdown, deck: rendered.deck, slideTokens: rendered.slideTokens });
    expect(outcome.review?.findings).toEqual([]);
    expect(rendered.deck.slides.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps the native accessible workshop clean and content-rich', async () => {
    const rendered = await renderDeck(accessibleWorkshop);
    const outcome = reviewRenderedDeck({ markdown: accessibleWorkshop, deck: rendered.deck, slideTokens: rendered.slideTokens });
    expect(outcome.review?.findings).toEqual([]);
    expect(rendered.deck.slides.some(slide => slide.notes.length > 0)).toBe(true);
  });
});
