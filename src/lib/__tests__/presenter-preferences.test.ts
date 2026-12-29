import { describe, expect, it } from 'vitest';
import { movePresenterPanel, normalizePresenterPreferences, PRESENTER_PANEL_IDS } from '../presenter-preferences';

describe('presenter layout preferences', () => {
  it('normalizes missing, malformed and duplicate panel data', () => {
    expect(normalizePresenterPreferences({ order: ['timer', 'bogus', 'timer'], minimized: ['timer', 'x'], wide: ['notes'], locked: true, autoStart: true, durationMinutes: 0 })).toMatchObject({
      order: ['timer', ...PRESENTER_PANEL_IDS.filter(id => id !== 'timer')],
      minimized: ['timer'], wide: ['notes'], locked: true, autoStart: true, durationMinutes: 1,
    });
    expect(normalizePresenterPreferences(null).order).toEqual([...PRESENTER_PANEL_IDS]);
  });

  it('moves panels within bounds and leaves no-op moves unchanged', () => {
    const initial = [...PRESENTER_PANEL_IDS];
    expect(movePresenterPanel(initial, 'timer', -2)).toEqual(['current', 'next', 'timer', 'notes', 'outline']);
    expect(movePresenterPanel(initial, 'current', -1)).toBe(initial);
    expect(movePresenterPanel(initial, 'outline', 3)).toEqual(['current', 'next', 'notes', 'timer', 'outline']);
    expect(movePresenterPanel(initial, 'next', 1)).toEqual(['current', 'notes', 'next', 'outline', 'timer']);
  });
});
