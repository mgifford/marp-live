import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESENTATION_APPEARANCE, isPresentationAppearance } from '../presentation-appearance';

describe('presentation appearance values', () => {
  it('accepts only the four runtime modes and defaults to the authored appearance', () => {
    expect(DEFAULT_PRESENTATION_APPEARANCE).toBe('original');
    for (const value of ['original', 'light', 'dark', 'enhanced']) expect(isPresentationAppearance(value)).toBe(true);
    for (const value of ['', 'system', 'DARK', null, undefined, 1]) expect(isPresentationAppearance(value)).toBe(false);
  });
});
