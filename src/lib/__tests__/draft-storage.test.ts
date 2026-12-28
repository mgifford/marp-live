import { beforeEach, describe, expect, it } from 'vitest';
import {
  DRAFT_BACKUP_KEY,
  DRAFT_STORAGE_KEY,
  DraftStorageError,
  clearAllAppLocalData,
  clearDraft,
  clearDraftBackup,
  clearDraftJournal,
  clearLocalDraftCandidate,
  listDraftJournals,
  loadLocalDraftCandidate,
  saveDraftJournal,
  getStorageBackend,
  loadDraft,
  loadDraftBackup,
  overwriteDraft,
  saveDraftBackup,
  saveDraftIfRevision,
} from '../draft-storage';

beforeEach(() => {
  localStorage.clear();
});

describe('local draft storage', () => {
  it('uses the namespaced, versioned key and reports the available backend', async () => {
    expect(DRAFT_STORAGE_KEY).toMatch(/^marp-live:[a-z0-9._-]+:v1:draft$/);
    expect(DRAFT_BACKUP_KEY).toBe(DRAFT_STORAGE_KEY.replace(':draft', ':backup'));
    const backend = await getStorageBackend();
    expect(['indexeddb', 'localstorage']).toContain(backend);
    expect(await loadDraft()).toBeNull();
  });

  it('saves revisions only when the expected revision still matches', async () => {
    const first = await saveDraftIfRevision('# First', null, 'tab-a');
    expect(first.status).toBe('saved');
    if (first.status !== 'saved') throw new Error('expected a saved draft');
    expect(first.draft).toMatchObject({ markdown: '# First', revision: 1, clientId: 'tab-a' });
    const createdAt = first.draft.createdAt;

    const second = await saveDraftIfRevision('# Second', 1, 'tab-a');
    expect(second.status).toBe('saved');
    if (second.status !== 'saved') throw new Error('expected a saved draft');
    expect(second.draft.revision).toBe(2);
    expect(second.draft.createdAt).toBe(createdAt);

    const conflict = await saveDraftIfRevision('# Stale', 1, 'tab-b');
    expect(conflict.status).toBe('conflict');
    if (conflict.status === 'conflict') {
      expect(conflict.remote?.markdown).toBe('# Second');
      expect(conflict.remote?.revision).toBe(2);
    }
    expect((await loadDraft())?.markdown).toBe('# Second');
  });

  it('overwrites only through the explicit conflict-resolution path', async () => {
    await saveDraftIfRevision('# A', null, 'tab-a');
    await saveDraftIfRevision('# B', 1, 'tab-a');
    const saved = await overwriteDraft('# B kept', 'tab-b');
    expect(saved.revision).toBe(3);
    expect(saved.clientId).toBe('tab-b');
    expect((await loadDraft())?.markdown).toBe('# B kept');
  });

  it('rejects corrupt stored data without overwriting it', async () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, '{not json');
    await expect(loadDraft()).rejects.toBeInstanceOf(DraftStorageError);
    await expect(saveDraftIfRevision('# New', null, 'tab-a')).rejects.toMatchObject({ code: 'corrupt' });
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).toBe('{not json');

    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, markdown: 42 }));
    await expect(loadDraft()).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('enforces the deck size limit before changing stored content', async () => {
    await saveDraftIfRevision('# Small', null, 'tab-a');
    const oversized = 'a'.repeat(1_000_001);
    await expect(saveDraftIfRevision(oversized, 1, 'tab-a')).rejects.toMatchObject({ code: 'too-large' });
    expect((await loadDraft())?.markdown).toBe('# Small');
  });

  it('round-trips a recovery backup and clears only app-namespaced data', async () => {
    const backup = {
      schemaVersion: 1 as const,
      markdown: '# Previous',
      savedAt: '2026-12-27T00:00:00.000Z',
      reason: 'new-deck',
    };
    await saveDraftBackup(backup);
    expect(await loadDraftBackup()).toEqual(backup);

    await saveDraftIfRevision('# Current', null, 'tab-a');
    localStorage.setItem('marp-live:layout:v1', '{"editorPercent":50}');
    localStorage.setItem('unrelated-origin-key', 'keep me');
    await clearAllAppLocalData();

    expect(await loadDraft()).toBeNull();
    expect(await loadDraftBackup()).toBeNull();
    expect(localStorage.getItem('marp-live:layout:v1')).toBeNull();
    expect(localStorage.getItem('unrelated-origin-key')).toBe('keep me');
  });

  it('clears just the draft or backup when asked', async () => {
    await saveDraftIfRevision('# Current', null, 'tab-a');
    await saveDraftBackup({ schemaVersion: 1, markdown: '# Old', savedAt: 'now', reason: 'import' });
    await clearDraftBackup();
    expect(await loadDraftBackup()).toBeNull();
    expect((await loadDraft())?.markdown).toBe('# Current');
    await clearDraft();
    expect(await loadDraft()).toBeNull();
  });
});

describe('unload journal and fallback candidates', () => {
  it('keeps independent per-tab unload journals and clears only the requested one', () => {
    expect(saveDraftJournal('# Tab A unsaved', 'tab-a')).toBe(true);
    expect(saveDraftJournal('# Tab B unsaved', 'tab-b')).toBe(true);
    expect(listDraftJournals().map(journal => [journal.clientId, journal.markdown]).sort()).toEqual([
      ['tab-a', '# Tab A unsaved'],
      ['tab-b', '# Tab B unsaved'],
    ]);
    clearDraftJournal('tab-a');
    expect(listDraftJournals().map(journal => journal.clientId)).toEqual(['tab-b']);
    clearDraftJournal('tab-b');
    expect(listDraftJournals()).toEqual([]);
    expect(saveDraftJournal('x'.repeat(1_000_001), 'tab-c')).toBe(false);
    expect(listDraftJournals()).toEqual([]);
  });

  it('reads and clears a local fallback draft candidate when IndexedDB is active', async () => {
    await saveDraftIfRevision('# Fallback candidate', null, 'tab-a');
    expect(loadLocalDraftCandidate()).toMatchObject({ markdown: '# Fallback candidate', revision: 1 });
    clearLocalDraftCandidate();
    expect(loadLocalDraftCandidate()).toBeNull();

    localStorage.setItem(DRAFT_STORAGE_KEY, '{not json');
    expect(() => loadLocalDraftCandidate()).toThrowError(DraftStorageError);
  });
});
