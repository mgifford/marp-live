import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESENTATION_APPEARANCE, PRESENTATION_APPEARANCE_OPTIONS, isPresentationAppearance, normalizePresentationAppearance, parsePresentationAppearance } from '../presentation-appearance';

describe('presentation appearance values', () => {
  it('accepts light/dark and their independent enhanced levels, and defaults to the authored appearance', () => {
    expect(DEFAULT_PRESENTATION_APPEARANCE).toBe('original');
    for (const value of ['original', 'light', 'light-enhanced', 'dark', 'dark-enhanced']) expect(isPresentationAppearance(value)).toBe(true);
    for (const value of ['enhanced', '', 'system', 'DARK', null, undefined, 1]) expect(isPresentationAppearance(value)).toBe(false);
    expect(PRESENTATION_APPEARANCE_OPTIONS.map(option => option.value)).toEqual(['original', 'light', 'light-enhanced', 'dark', 'dark-enhanced']);
    expect(PRESENTATION_APPEARANCE_OPTIONS[2]?.label).toContain('Light');
    expect(PRESENTATION_APPEARANCE_OPTIONS[4]?.label).toContain('Dark');
  });

  it('maps the legacy enhanced alias to dark-enhanced without accepting arbitrary values', () => {
    expect(parsePresentationAppearance('enhanced')).toBe('dark-enhanced');
    expect(parsePresentationAppearance('neon')).toBeNull();
    expect(normalizePresentationAppearance('enhanced')).toBe('dark-enhanced');
    expect(normalizePresentationAppearance('neon', 'light')).toBe('light');
  });
});
