import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUDIENCE_SESSIONS_STORAGE_KEY,
  buildAudienceUrl,
  buildPresenterUrl,
  createAudienceSession,
  isAudienceSession,
  loadAudienceSession,
  parseAudienceLocation,
  saveAudienceSession,
  updateAudienceUrl,
} from '../audience';

describe('audience sessions and deep links', () => {
  beforeEach(() => localStorage.clear());

  it('creates and validates an immutable versioned session snapshot', () => {
    const session = createAudienceSession('# Hi', ' Talk ', 'dark', { id: 's1', now: 10 });
    expect(session).toMatchObject({ version: 1, id: 's1', title: 'Talk', markdown: '# Hi', appearance: 'dark', createdAt: 10 });
    expect(isAudienceSession(session)).toBe(true);
    expect(isAudienceSession({ ...session, appearance: 'neon' })).toBe(false);
    expect(isAudienceSession({ ...session, version: 2 })).toBe(false);
    expect(isAudienceSession(null)).toBe(false);
  });

  it('keeps an optional project asset-set id with the session snapshot', () => {
    const session = createAudienceSession('# Hi', 'Talk', 'original', { id: 'with-assets', assetSetId: 'asset-set-123456' });
    expect(session.assetSetId).toBe('asset-set-123456');
    expect(isAudienceSession(session)).toBe(true);
    expect(isAudienceSession({ ...session, assetSetId: 12 })).toBe(false);
    const withoutAssets = createAudienceSession('# Hi', 'Talk', 'original', { id: 'without-assets', assetSetId: '  ' });
    expect('assetSetId' in withoutAssets).toBe(false);
  });

  it('preserves the deployment base path and encodes session, appearance and hash position', () => {
    expect(buildAudienceUrl('https://example.test/marp-live/', 'a b', 2, 'light-enhanced'))
      .toBe('https://example.test/marp-live/audience/?session=a+b&appearance=light-enhanced#slide=3');
    expect(buildAudienceUrl('https://example.test/marp-live/index.html', 's1'))
      .toBe('https://example.test/marp-live/audience/?session=s1#slide=1');
  });

  it('parses canonical hash tracks, query/index fallbacks and rejects invalid values', () => {
    expect(parseAudienceLocation({ search: '?session=s1&appearance=dark', hash: '#slide=3' }))
      .toEqual({ sessionId: 's1', slideIndex: 2, appearance: 'dark', problem: '' });
    expect(parseAudienceLocation({ search: '?session=s1&slide=1', hash: '#4' }))
      .toMatchObject({ slideIndex: 3 });
    expect(parseAudienceLocation({ search: '?session=s1&appearance=neon', hash: '#slide=0' }))
      .toMatchObject({ slideIndex: null, appearance: null, problem: expect.stringContaining('not valid') });
    expect(parseAudienceLocation({ search: '?session=s1&appearance=enhanced', hash: '#slide=2' }))
      .toMatchObject({ slideIndex: 1, appearance: 'dark-enhanced', problem: '' });
  });

  it('updates the URL in place while dropping default appearance and preserving the path', () => {
    let state = '';
    updateAudienceUrl('https://example.test/marp-live/audience/?session=s1&appearance=dark#slide=2', 's1', 4, 'original', url => { state = url; });
    expect(state).toBe('/marp-live/audience/?session=s1#slide=5');
    updateAudienceUrl('https://example.test/marp-live/audience/?session=s1#slide=2', 's1', 0, 'dark-enhanced', url => { state = url; });
    expect(state).toBe('/marp-live/audience/?session=s1&appearance=dark-enhanced#slide=1');
  });

  it('normalizes legacy enhanced appearance in stored sessions and deep links', () => {
    const legacy = { ...createAudienceSession('# Hi', 'Talk', 'dark', { id: 'old', now: 5 }), appearance: 'enhanced' };
    localStorage.setItem(AUDIENCE_SESSIONS_STORAGE_KEY, JSON.stringify([legacy]));
    expect(loadAudienceSession('old')?.appearance).toBe('dark-enhanced');
    expect(parseAudienceLocation({ search: '?session=old&appearance=enhanced', hash: '#slide=1' })).toMatchObject({ appearance: 'dark-enhanced', problem: '' });
  });

  it('stores a bounded lookup of audience snapshots in localStorage', () => {
    for (let i = 0; i < 10; i++) {
      expect(saveAudienceSession(createAudienceSession('# Here', 'Deck', 'original', { id: `s${i}`, now: i }))).toBe(true);
    }
    expect(loadAudienceSession('s9')?.markdown).toBe('# Here');
    expect(loadAudienceSession('s0')).toBeNull();
    expect(JSON.parse(localStorage.getItem(AUDIENCE_SESSIONS_STORAGE_KEY)!)).toHaveLength(8);
  });
});

it('builds a presenter window under the same base path', () => {
  expect(buildPresenterUrl('https://example.test/marp-live/', 'a b', 2, 'dark-enhanced')).toBe('https://example.test/marp-live/presenter/?session=a+b&appearance=dark-enhanced#slide=3');
  expect(buildPresenterUrl('https://example.test/marp-live/', 's1')).toBe('https://example.test/marp-live/presenter/?session=s1#slide=1');
});

it('removes the shared presentation state when the oldest snapshot is evicted', () => {
  localStorage.clear();
  for (let index = 0; index < 8; index++) {
    const item = createAudienceSession(`# Slide ${index}`, `Deck ${index}`, 'original', { id: `s${index}`, now: index + 1 });
    expect(saveAudienceSession(item)).toBe(true);
    localStorage.setItem(`marp-live:presentation-state:v1:s${index}`, JSON.stringify({ version: 1, sessionId: `s${index}`, revision: 0, slideIndex: 0, appearance: 'original', updatedBy: 'test', updatedAt: 1 }));
  }
  expect(saveAudienceSession(createAudienceSession('# Nine', 'Deck 9', 'original', { id: 's9', now: 99 }))).toBe(true);
  expect(JSON.parse(localStorage.getItem(AUDIENCE_SESSIONS_STORAGE_KEY) || '[]')).toHaveLength(8);
  expect(localStorage.getItem('marp-live:presentation-state:v1:s0')).toBeNull();
  expect(localStorage.getItem('marp-live:presentation-state:v1:s7')).toBeTruthy();
});
