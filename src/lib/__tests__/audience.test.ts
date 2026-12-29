import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUDIENCE_SESSIONS_STORAGE_KEY,
  buildAudienceUrl,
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

  it('preserves the deployment base path and encodes session, appearance and hash position', () => {
    expect(buildAudienceUrl('https://example.test/marp-live/', 'a b', 2, 'enhanced'))
      .toBe('https://example.test/marp-live/audience/?session=a+b&appearance=enhanced#slide=3');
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
  });

  it('updates the URL in place while dropping default appearance and preserving the path', () => {
    let state = '';
    updateAudienceUrl('https://example.test/marp-live/audience/?session=s1&appearance=dark#slide=2', 's1', 4, 'original', url => { state = url; });
    expect(state).toBe('/marp-live/audience/?session=s1#slide=5');
    updateAudienceUrl('https://example.test/marp-live/audience/?session=s1#slide=2', 's1', 0, 'enhanced', url => { state = url; });
    expect(state).toBe('/marp-live/audience/?session=s1&appearance=enhanced#slide=1');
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
