import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRESENTATION_CHANNEL_PREFIX,
  PRESENTATION_STATE_STORAGE_PREFIX,
  createPresentationSync,
  isNewerPresentationState,
  isPresentationState,
  isPresentationSyncMessage,
  presentationChannelName,
  presentationStateKey,
  readPresentationState,
  writePresentationState,
} from '../presentation-sync';
import type { PresentationState } from '../presentation-sync';

function state(overrides: Partial<PresentationState> = {}): PresentationState {
  return {
    version: 1, sessionId: 's1', revision: 0, slideIndex: 0, appearance: 'original',
    updatedBy: 'a', updatedAt: 1, ...overrides,
  };
}

describe('presentation session synchronization', () => {
  beforeEach(() => localStorage.clear());

  it('scopes every channel/storage key by session and validates message shape', () => {
    expect(presentationStateKey('deck-one')).toBe(`${PRESENTATION_STATE_STORAGE_PREFIX}deck-one`);
    expect(presentationChannelName('deck-one')).toBe(`${PRESENTATION_CHANNEL_PREFIX}deck-one`);
    expect(isPresentationState(state())).toBe(true);
    expect(isPresentationState({ ...state(), appearance: 'neon' })).toBe(false);
    expect(isPresentationState({ ...state(), version: 2 })).toBe(false);
    expect(isPresentationSyncMessage({ type: 'presentation-state', state: state() })).toBe(true);
    expect(isPresentationSyncMessage({ type: 'presentation-state', state: { ...state(), revision: -1 } })).toBe(false);
  });

  it('orders revisions deterministically and rejects stale candidates', () => {
    const a = state({ revision: 2, updatedAt: 10, updatedBy: 'a' });
    const b = state({ revision: 2, updatedAt: 10, updatedBy: 'b' });
    expect(isNewerPresentationState(a, null)).toBe(true);
    expect(isNewerPresentationState(a, state({ revision: 1 }))).toBe(true);
    expect(isNewerPresentationState(a, state({ revision: 3 }))).toBe(false);
    expect(isNewerPresentationState(b, a)).toBe(true);
    expect(isNewerPresentationState(a, b)).toBe(false);
    expect(isNewerPresentationState(a, a)).toBe(false);
  });

  it('normalizes legacy enhanced state read from storage', () => {
    localStorage.setItem(presentationStateKey('s1'), JSON.stringify({ ...state(), appearance: 'enhanced' }));
    expect(isPresentationState({ ...state(), appearance: 'enhanced' })).toBe(true);
    expect(readPresentationState('s1')?.appearance).toBe('dark-enhanced');
  });

  it('round-trips a validated state through localStorage and ignores foreign sessions', () => {
    const valid = state({ slideIndex: 4, appearance: 'dark' });
    expect(writePresentationState(valid)).toBe(true);
    expect(readPresentationState('s1')).toEqual(valid);
    expect(readPresentationState('other')).toBeNull();
  });

  it('falls back to a validated storage event when BroadcastChannel is unavailable', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    try {
      const received: number[] = [];
      const sender = createPresentationSync('s1', () => {});
      const receiver = createPresentationSync('s1', state => received.push(state.slideIndex));
      const published = sender.publish(2, 'dark');
      window.dispatchEvent(new StorageEvent('storage', {
        key: presentationStateKey('s1'), newValue: JSON.stringify(published), oldValue: null,
      }));
      expect(received).toEqual([2]);
      sender.close();
      receiver.close();
      const afterClose = state({ revision: published.revision + 1, slideIndex: 1, appearance: 'light' });
      window.dispatchEvent(new StorageEvent('storage', { key: presentationStateKey('s1'), newValue: JSON.stringify(afterClose), oldValue: null }));
      expect(received).toEqual([2]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('publishes monotonically, ignores stale/foreign messages, and lets refresh reconnect', () => {
    const updates: number[] = [];
    const sync = createPresentationSync('s1', next => updates.push(next.slideIndex));
    const first = sync.publish(1, 'dark');
    const second = sync.publish(2, 'light');
    expect(second.revision).toBe(first.revision + 1);
    expect(readPresentationState('s1')?.slideIndex).toBe(2);
    expect(updates).toEqual([]);

    writePresentationState(state({ revision: 999, slideIndex: 7, sessionId: 'foreign' }));
    expect(sync.refresh()?.slideIndex).toBe(2);

    writePresentationState({ ...second, revision: second.revision + 5, slideIndex: 6, updatedBy: 'other' });
    expect(sync.refresh()?.slideIndex).toBe(6);
    expect(updates).toEqual([6]);
    sync.close();
  });
});
