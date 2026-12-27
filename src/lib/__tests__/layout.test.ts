import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  loadLayoutPreferences,
  normalizeLayoutPreferences,
  saveLayoutPreferences,
} from '../layout';

beforeEach(() => {
  localStorage.clear();
});

describe('layout preferences', () => {
  it('returns defaults for missing or malformed values', () => {
    expect(normalizeLayoutPreferences(null)).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayoutPreferences('nonsense')).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayoutPreferences({
      editorPercent: 'wide',
      outlineOpen: 'yes',
      mobilePane: 'elsewhere',
      themePreference: 'sepia',
    })).toEqual(DEFAULT_LAYOUT);
  });

  it('clamps widths and accepts only known panes and themes', () => {
    expect(normalizeLayoutPreferences({ editorPercent: 5 })).toEqual({ ...DEFAULT_LAYOUT, editorPercent: 30 });
    expect(normalizeLayoutPreferences({ editorPercent: 120 })).toEqual({ ...DEFAULT_LAYOUT, editorPercent: 70 });
    expect(normalizeLayoutPreferences({
      editorPercent: 42.6,
      outlineOpen: true,
      mobilePane: 'support',
      themePreference: 'dark',
      spellcheck: false,
    })).toEqual({
      editorPercent: 43,
      outlineOpen: true,
      mobilePane: 'support',
      themePreference: 'dark',
      spellcheck: false,
    });
  });

  it('recovers from unreadable storage', () => {
    localStorage.setItem(LAYOUT_STORAGE_KEY, '{bad json');
    expect(loadLayoutPreferences()).toEqual(DEFAULT_LAYOUT);
    localStorage.removeItem(LAYOUT_STORAGE_KEY);
    expect(loadLayoutPreferences()).toEqual(DEFAULT_LAYOUT);
  });

  it('round-trips layout separately from deck Markdown', () => {
    const preferences = {
      editorPercent: 37,
      outlineOpen: true,
      mobilePane: 'preview' as const,
      themePreference: 'light' as const,
      spellcheck: false,
    };
    expect(saveLayoutPreferences(preferences)).toBe(true);
    expect(loadLayoutPreferences()).toEqual(preferences);
    const stored = localStorage.getItem(LAYOUT_STORAGE_KEY);
    expect(stored).toContain('editorPercent');
    expect(stored).not.toContain('# deck content');
  });

  it('returns false for failed writes and falls back when reads throw', () => {
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    expect(saveLayoutPreferences(DEFAULT_LAYOUT)).toBe(false);
    setSpy.mockRestore();

    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage blocked');
    });
    expect(loadLayoutPreferences()).toEqual(DEFAULT_LAYOUT);
    getSpy.mockRestore();
  });
});
