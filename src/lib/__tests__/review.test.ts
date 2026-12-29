import { describe, expect, it } from 'vitest';
import { countReviewFindings, isExplicitlyDecorativeAlt } from '../review';
import { normalizeIgnoredReviewIds, REVIEW_IGNORED_LIMIT } from '../review-preferences';

describe('review helpers', () => {
  it('recognises explicit decorative alt text without treating arbitrary alt as decorative', () => {
    expect(isExplicitlyDecorativeAlt('decorative')).toBe(true);
    expect(isExplicitlyDecorativeAlt('Decorative: separator rule')).toBe(true);
    expect(isExplicitlyDecorativeAlt('decorative border of flowers')).toBe(false);
    expect(isExplicitlyDecorativeAlt('')).toBe(false);
  });

  it('counts severity, heuristic and per-slide totals', () => {
    const counts = countReviewFindings([
      { id: 'a', rule: 'document-language', severity: 'warning', basis: 'detected', slideIndex: null, line: 0, title: 'A', why: '', suggestion: '' },
      { id: 'b', rule: 'heading-level', severity: 'warning', basis: 'heuristic', slideIndex: 1, line: 4, title: 'B', why: '', suggestion: '' },
      { id: 'c', rule: 'link-text', severity: 'error', basis: 'detected', slideIndex: 1, line: 5, title: 'C', why: '', suggestion: '' },
    ]);
    expect(counts).toMatchObject({ total: 3, errors: 1, warnings: 2, heuristics: 1 });
    expect(counts.bySlide).toEqual([{ slideIndex: null, count: 1 }, { slideIndex: 1, count: 2 }]);
  });
});

describe('review ignore preferences', () => {
  it('normalizes local ignored ids and ignores malformed values', () => {
    expect(normalizeIgnoredReviewIds(['a', ' a ', '', 3, null, 'b'])).toEqual(['a', 'b']);
    expect(normalizeIgnoredReviewIds('not an array')).toEqual([]);
    expect(normalizeIgnoredReviewIds(Array.from({ length: 700 }, (_, i) => `id-${i}`))).toHaveLength(REVIEW_IGNORED_LIMIT);
  });
});
