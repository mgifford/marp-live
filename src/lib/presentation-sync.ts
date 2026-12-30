import { isPresentationAppearance, normalizePresentationAppearance, parsePresentationAppearance } from './presentation-appearance';
import type { PresentationAppearance } from './presentation-appearance';

export const PRESENTATION_STATE_VERSION = 1;
export const PRESENTATION_STATE_STORAGE_PREFIX = 'marp-live:presentation-state:v1:';
export const PRESENTATION_CHANNEL_PREFIX = 'marp-live:presentation-sync:v1:';

/** Shared presentation position. Timer state is presenter-local and is never stored here. */
export interface PresentationState {
  version: typeof PRESENTATION_STATE_VERSION;
  sessionId: string;
  revision: number;
  slideIndex: number;
  appearance: PresentationAppearance;
  updatedBy: string;
  updatedAt: number;
}

export interface PresentationSyncMessage {
  type: 'presentation-state';
  state: PresentationState;
}

export interface PresentationSync {
  readonly senderId: string;
  readonly state: PresentationState | null;
  publish(slideIndex: number, appearance: PresentationAppearance): PresentationState;
  refresh(): PresentationState | null;
  close(): void;
}

export function presentationStateKey(sessionId: string): string {
  return `${PRESENTATION_STATE_STORAGE_PREFIX}${sessionId}`;
}

export function presentationChannelName(sessionId: string): string {
  return `${PRESENTATION_CHANNEL_PREFIX}${sessionId}`;
}

export function isPresentationState(value: unknown): value is PresentationState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<PresentationState>;
  return state.version === PRESENTATION_STATE_VERSION
    && typeof state.sessionId === 'string' && state.sessionId.length > 0
    && typeof state.revision === 'number' && Number.isInteger(state.revision) && state.revision >= 0
    && typeof state.slideIndex === 'number' && Number.isInteger(state.slideIndex) && state.slideIndex >= 0
    && parsePresentationAppearance(state.appearance) !== null
    && typeof state.updatedBy === 'string' && state.updatedBy.length > 0
    && typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt);
}

export function isPresentationSyncMessage(value: unknown): value is PresentationSyncMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<PresentationSyncMessage>;
  return message.type === 'presentation-state' && isPresentationState(message.state);
}

/** Higher revision wins; ties have a deterministic total order and never echo forever. */
export function isNewerPresentationState(candidate: PresentationState, current: PresentationState | null): boolean {
  if (!current) return true;
  if (candidate.revision !== current.revision) return candidate.revision > current.revision;
  if (candidate.updatedAt !== current.updatedAt) return candidate.updatedAt > current.updatedAt;
  return candidate.updatedBy > current.updatedBy;
}

export function readPresentationState(sessionId: string): PresentationState | null {
  try {
    const raw = globalThis.localStorage?.getItem(presentationStateKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isPresentationState(parsed) && parsed.sessionId === sessionId
      ? { ...parsed, appearance: normalizePresentationAppearance(parsed.appearance) }
      : null;
  } catch {
    return null;
  }
}

export function writePresentationState(state: PresentationState): boolean {
  try {
    globalThis.localStorage?.setItem(presentationStateKey(state.sessionId), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function freshSenderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Remove the shared record after its bounded session snapshot is evicted. */
export function removePresentationState(sessionId: string): void {
  try { globalThis.localStorage?.removeItem(presentationStateKey(sessionId)); } catch { /* Storage unavailable. */ }
}

/**
 * Same-origin, session-scoped sync. BroadcastChannel gives immediate delivery;
 * storage events and focus/visibility refresh are the no-BroadcastChannel and
 * reconnect fallback. Both audience and presenter may propose changes; the
 * monotonic shared revision determines the winner. Timer ticks never use this.
 */
export function createPresentationSync(
  sessionId: string,
  onState: (state: PresentationState) => void,
): PresentationSync {
  const senderId = freshSenderId();
  let state = readPresentationState(sessionId);
  let channel: BroadcastChannel | null = null;
  const apply = (candidate: unknown): boolean => {
    if (!isPresentationState(candidate) || candidate.sessionId !== sessionId) return false;
    const normalized = { ...candidate, appearance: normalizePresentationAppearance(candidate.appearance) };
    if (!isNewerPresentationState(normalized, state)) return false;
    state = normalized;
    onState(normalized);
    return true;
  };
  const refresh = (): PresentationState | null => {
    const stored = readPresentationState(sessionId);
    if (stored) apply(stored);
    return state;
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(presentationChannelName(sessionId));
      channel.onmessage = (event: MessageEvent): void => {
        if (isPresentationSyncMessage(event.data)) apply(event.data.state);
      };
    }
  } catch {
    channel = null;
  }
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== presentationStateKey(sessionId) || !event.newValue) return;
    try { apply(JSON.parse(event.newValue) as unknown); } catch { /* Ignore malformed storage. */ }
  };
  const onFocus = (): void => { refresh(); };
  const onVisibility = (): void => { if (document.visibilityState === 'visible') refresh(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);

  function publish(slideIndex: number, appearance: PresentationAppearance): PresentationState {
    const stored = readPresentationState(sessionId);
    const latest = stored && (!state || isNewerPresentationState(stored, state)) ? stored : state;
    const next: PresentationState = {
      version: PRESENTATION_STATE_VERSION,
      sessionId,
      revision: (latest?.revision ?? -1) + 1,
      slideIndex: Math.max(0, Math.trunc(slideIndex)),
      appearance: isPresentationAppearance(appearance)
        ? appearance
        : (latest?.appearance ?? 'original'),
      updatedBy: senderId,
      updatedAt: Date.now(),
    };
    state = next;
    writePresentationState(next);
    channel?.postMessage({ type: 'presentation-state', state: next });
    return next;
  }

  return {
    senderId,
    get state() { return state; },
    publish,
    refresh,
    close(): void {
      channel?.close();
      channel = null;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
