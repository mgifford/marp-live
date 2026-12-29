import { describe, expect, it, vi } from 'vitest';

vi.mock('../review', () => ({
  reviewDeck: () => {
    throw new Error('simulated review failure');
  },
}));

import { renderDeck } from '../marp';

describe('review failure isolation', () => {
  it('keeps rendering the deck and exposes a review error instead of failing the preview', async () => {
    const result = await renderDeck('---\nlang: en\n---\n# Still renders');
    expect(result.html).toContain('<!DOCTYPE html>');
    expect(result.deck.slides).toHaveLength(1);
    expect(result.review).toBeNull();
    expect(result.reviewError).toContain('could not analyse this render');
  });
});
