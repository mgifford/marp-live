import { describe, expect, it, vi } from 'vitest';

vi.mock('../review', () => ({
  reviewDeck: () => {
    throw new Error('simulated review failure');
  },
}));

import { renderDeck } from '../marp';
import { reviewRenderedDeck } from '../review-service';

describe('review failure isolation', () => {
  it('keeps rendering the deck and exposes a review error instead of failing the preview', async () => {
    const markdown = '---\nlang: en\n---\n# Still renders';
    const result = await renderDeck(markdown);
    const outcome = reviewRenderedDeck({ markdown, deck: result.deck, slideTokens: result.slideTokens });
    expect(result.html).toContain('<!DOCTYPE html>');
    expect(result.deck.slides).toHaveLength(1);
    expect('review' in result).toBe(false);
    expect(outcome.review).toBeNull();
    expect(outcome.reviewError).toContain('could not analyse this render');
  });
});
