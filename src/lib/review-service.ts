import type { DeckOutline, DeckToken } from './deck';
import { reviewDeck } from './review';
import type { ReviewReport } from './review';

export interface ReviewInput {
  markdown: string;
  deck: DeckOutline;
  slideTokens: DeckToken[][];
}

export interface ReviewOutcome {
  review: ReviewReport | null;
  reviewError: string;
}

export const REVIEW_FAILURE_MESSAGE = 'The review could not analyse this render. Preview and editing still work.';

/**
 * Explicit editorial review boundary: consumes an already-rendered deck's
 * typed token/deck data. Rendering, audience and export paths never call it.
 */
export function reviewRenderedDeck({ markdown, deck, slideTokens }: ReviewInput): ReviewOutcome {
  try {
    return { review: reviewDeck(markdown, slideTokens, deck), reviewError: '' };
  } catch (error) {
    console.warn('Review analysis failed for this render:', error);
    return { review: null, reviewError: REVIEW_FAILURE_MESSAGE };
  }
}
