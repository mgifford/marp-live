export const PRESENTER_DEFAULT_DURATION_MINUTES = 20;
export const PRESENTER_MIN_DURATION_MINUTES = 1;
export const PRESENTER_PACE_TOLERANCE_MS = 60_000;

export type PresenterPace = 'not-started' | 'ahead' | 'on-track' | 'behind' | 'time-up';

export interface PresenterTimerState {
  durationMs: number;
  /** Elapsed time already banked before the current running segment. */
  elapsedMs: number;
  running: boolean;
  startedAt: number | null;
  autoStart: boolean;
  autoStartPending: boolean;
}

export interface PresenterTimerSnapshot {
  elapsedMs: number;
  remainingMs: number;
  progress: number;
  timeUp: boolean;
  remainingLabel: string;
  elapsedLabel: string;
}

export interface PresenterPacingStatus {
  band: PresenterPace;
  label: string;
  detail: string;
  differenceMs: number;
}

export function createPresenterTimer(durationMinutes: number, autoStart = false): PresenterTimerState {
  const minutes = Number.isFinite(durationMinutes) && durationMinutes > 0
    ? Math.max(PRESENTER_MIN_DURATION_MINUTES, durationMinutes)
    : PRESENTER_DEFAULT_DURATION_MINUTES;
  return {
    durationMs: Math.round(minutes * 60_000),
    elapsedMs: 0,
    running: false,
    startedAt: null,
    autoStart,
    autoStartPending: autoStart,
  };
}

export function timerElapsed(state: PresenterTimerState, now: number): number {
  if (!state.running || state.startedAt === null) return state.elapsedMs;
  return state.elapsedMs + Math.max(0, now - state.startedAt);
}

export function startPresenterTimer(state: PresenterTimerState, now: number): PresenterTimerState {
  if (state.running) return state;
  return { ...state, running: true, startedAt: now, autoStartPending: false };
}

export function pausePresenterTimer(state: PresenterTimerState, now: number): PresenterTimerState {
  if (!state.running) return state;
  return { ...state, elapsedMs: timerElapsed(state, now), running: false, startedAt: null };
}

export function togglePresenterTimer(state: PresenterTimerState, now: number): PresenterTimerState {
  return state.running ? pausePresenterTimer(state, now) : startPresenterTimer(state, now);
}

export function resetPresenterTimer(state: PresenterTimerState): PresenterTimerState {
  return { ...state, elapsedMs: 0, running: false, startedAt: null, autoStartPending: state.autoStart };
}

export function adjustPresenterTimer(
  state: PresenterTimerState,
  deltaMinutes: number,
): PresenterTimerState {
  const durationMs = Math.max(
    PRESENTER_MIN_DURATION_MINUTES * 60_000,
    state.durationMs + Math.round(deltaMinutes * 60_000),
  );
  return { ...state, durationMs };
}

export function setPresenterAutoStart(state: PresenterTimerState, enabled: boolean): PresenterTimerState {
  const hasStarted = state.running || state.elapsedMs > 0 || state.startedAt !== null;
  return { ...state, autoStart: enabled, autoStartPending: enabled && !hasStarted };
}

export function autoStartAfterSlideChange(
  state: PresenterTimerState,
  previousSlide: number,
  nextSlide: number,
  now: number,
): PresenterTimerState {
  if (state.autoStart && state.autoStartPending && previousSlide === 0 && nextSlide === 1) {
    return startPresenterTimer(state, now);
  }
  return state;
}

export function formatPresenterDuration(milliseconds: number): string {
  const abs = Math.ceil(Math.abs(milliseconds) / 1000);
  const sign = milliseconds < 0 ? '-' : '';
  const hours = Math.floor(abs / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  if (hours > 0) return `${sign}${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${sign}${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function presenterTimerSnapshot(state: PresenterTimerState, now: number): PresenterTimerSnapshot {
  const elapsedMs = timerElapsed(state, now);
  const remainingMs = state.durationMs - elapsedMs;
  return {
    elapsedMs,
    remainingMs,
    progress: state.durationMs > 0 ? Math.max(0, Math.min(1, elapsedMs / state.durationMs)) : 1,
    timeUp: remainingMs <= 0,
    remainingLabel: formatPresenterDuration(remainingMs),
    elapsedLabel: formatPresenterDuration(elapsedMs),
  };
}

export function presenterPacingStatus(
  state: PresenterTimerState,
  now: number,
  slideIndex: number,
  slideCount: number,
): PresenterPacingStatus {
  const elapsed = timerElapsed(state, now);
  const remaining = state.durationMs - elapsed;
  if (remaining <= 0) {
    return { band: 'time-up', label: 'Time is up', detail: `Notice: ${formatPresenterDuration(-remaining)} over the time budget.`, differenceMs: remaining };
  }
  if (elapsed <= 0) {
    return { band: 'not-started', label: 'Timer not started', detail: 'Start the timer, or advance from slide 1 with auto-start enabled.', differenceMs: 0 };
  }
  if (slideCount <= 1) {
    return { band: 'on-track', label: 'On track', detail: 'No remaining-slide pacing comparison for a one-slide deck.', differenceMs: 0 };
  }
  const slideProgress = Math.max(0, Math.min(1, slideIndex / (slideCount - 1)));
  const expectedElapsed = state.durationMs * slideProgress;
  const differenceMs = elapsed - expectedElapsed;
  if (differenceMs > PRESENTER_PACE_TOLERANCE_MS) {
    return { band: 'behind', label: 'Behind pace', detail: `${formatPresenterDuration(differenceMs)} more elapsed than the slide position suggests.`, differenceMs };
  }
  if (differenceMs < -PRESENTER_PACE_TOLERANCE_MS) {
    return { band: 'ahead', label: 'Ahead of pace', detail: `${formatPresenterDuration(-differenceMs)} less elapsed than the slide position suggests.`, differenceMs };
  }
  return { band: 'on-track', label: 'On track', detail: 'Elapsed time is within one minute of the slide-position pace.', differenceMs };
}
