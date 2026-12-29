import { describe, expect, it } from 'vitest';
import {
  adjustPresenterTimer,
  autoStartAfterSlideChange,
  createPresenterTimer,
  formatPresenterDuration,
  pausePresenterTimer,
  presenterPacingStatus,
  presenterTimerSnapshot,
  resetPresenterTimer,
  setPresenterAutoStart,
  startPresenterTimer,
  timerElapsed,
  togglePresenterTimer,
} from '../presenter-timer';

describe('presenter timer and pacing', () => {
  it('starts, pauses, resumes and resets at supplied fake times', () => {
    expect(createPresenterTimer(Number.NaN).durationMs).toBe(20 * 60_000);
    let state = createPresenterTimer(10);
    expect(presenterTimerSnapshot(state, 0)).toMatchObject({ elapsedMs: 0, remainingMs: 600000, timeUp: false });
    state = startPresenterTimer(state, 1_000);
    expect(timerElapsed(state, 61_000)).toBe(60_000);
    const paused = pausePresenterTimer(state, 61_000);
    expect(timerElapsed(paused, 999_000)).toBe(60_000);
    expect(paused.running).toBe(false);
    const resumed = startPresenterTimer(paused, 999_000);
    expect(timerElapsed(resumed, 1_029_000)).toBe(90_000);
    const reset = resetPresenterTimer(resumed);
    expect(reset).toMatchObject({ elapsedMs: 0, running: false, startedAt: null });
    expect(togglePresenterTimer(reset, 5_000).running).toBe(true);
  });

  it('adds and subtracts minutes with a one-minute floor and handles overdue time', () => {
    let state = createPresenterTimer(2);
    expect(adjustPresenterTimer(state, 1).durationMs).toBe(180_000);
    expect(adjustPresenterTimer(state, -99).durationMs).toBe(60_000);
    state = startPresenterTimer(createPresenterTimer(1), 0);
    const snapshot = presenterTimerSnapshot(state, 61_000);
    expect(snapshot).toMatchObject({ elapsedMs: 61_000, remainingMs: -1_000, timeUp: true, progress: 1 });
    expect(snapshot.remainingLabel).toBe('-0:01');
    expect(formatPresenterDuration(3_661_000)).toBe('1:01:01');
  });

  it('auto-starts only on the first slide-1 → slide-2 transition and only when enabled', () => {
    let state = setPresenterAutoStart(createPresenterTimer(20), true);
    expect(state.autoStartPending).toBe(true);
    expect(autoStartAfterSlideChange(state, 1, 2, 50).running).toBe(false);
    state = autoStartAfterSlideChange(state, 0, 1, 50);
    expect(state.running).toBe(true);
    expect(state.autoStartPending).toBe(false);
    expect(autoStartAfterSlideChange(state, 0, 1, 80)).toBe(state);
    const disabled = createPresenterTimer(20, false);
    expect(autoStartAfterSlideChange(disabled, 0, 1, 50)).toBe(disabled);
  });

  it('reports progress, slide-position pacing bands and overdue warnings textually', () => {
    const state = startPresenterTimer(createPresenterTimer(10), 0);
    expect(presenterTimerSnapshot(state, 150_000).progress).toBe(0.25);
    expect(presenterPacingStatus(state, 150_000, 2, 5)).toMatchObject({ band: 'ahead', label: 'Ahead of pace' });
    expect(presenterPacingStatus(state, 300_000, 2, 5)).toMatchObject({ band: 'on-track', label: 'On track' });
    expect(presenterPacingStatus(state, 450_000, 0, 5)).toMatchObject({ band: 'behind', label: 'Behind pace' });
    expect(presenterPacingStatus(state, 1, 4, 5)).toMatchObject({ band: 'ahead', label: 'Ahead of pace' });
    expect(presenterPacingStatus(state, 600_000, 4, 5)).toMatchObject({ band: 'time-up', label: 'Time is up' });
    expect(presenterPacingStatus(createPresenterTimer(5), 0, 0, 5)).toMatchObject({ band: 'not-started' });
  });
});
