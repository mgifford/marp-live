import { MAX_DECK_BYTES, utf8ByteLength } from './draft';

/**
 * Storage scope includes the deployment base path and a schema version so a
 * preview path, a project-pages path and future schema revisions cannot
 * overwrite each other's drafts.
 */
function deploymentSegment(): string {
  const path = typeof document === 'undefined' ? '/' : new URL(document.baseURI).pathname;
  const cleaned = path.replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
  return cleaned || 'root';
}

export const APP_STORAGE_PREFIX = 'marp-live:';
export const DRAFT_NAMESPACE = `marp-live:${deploymentSegment()}:v1`;
export const DRAFT_STORAGE_KEY = `${DRAFT_NAMESPACE}:draft`;
export const DRAFT_BACKUP_KEY = `${DRAFT_NAMESPACE}:backup`;
export const DRAFT_CHANNEL_NAME = `${DRAFT_NAMESPACE}:changes`;
export const DRAFT_JOURNAL_PREFIX = `${DRAFT_NAMESPACE}:journal:`;

const DATABASE_NAME = `${DRAFT_NAMESPACE}:database`;
const STORE_NAME = 'records';
const DRAFT_RECORD_KEY = 'draft';
const BACKUP_RECORD_KEY = 'backup';

export type StorageBackend = 'indexeddb' | 'localstorage' | 'unavailable';
export type DraftStorageErrorCode =
  | 'unavailable'
  | 'quota'
  | 'blocked'
  | 'corrupt'
  | 'too-large'
  | 'unknown';

export class DraftStorageError extends Error {
  readonly code: DraftStorageErrorCode;

  constructor(code: DraftStorageErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DraftStorageError';
    this.code = code;
  }
}

export interface StoredDraft {
  schemaVersion: 1;
  markdown: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  clientId: string;
}

export interface StoredBackup {
  schemaVersion: 1;
  markdown: string;
  savedAt: string;
  reason: string;
}

export interface StoredDraftJournal {
  schemaVersion: 1;
  markdown: string;
  savedAt: string;
  clientId: string;
}

export type DraftSaveResult =
  | { status: 'saved'; draft: StoredDraft }
  | { status: 'conflict'; remote: StoredDraft | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseStoredDraft(value: unknown): StoredDraft | null {
  if (!isRecord(value)) return null;
  if (value.schemaVersion !== 1) return null;
  if (typeof value.markdown !== 'string') return null;
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return null;
  if (typeof value.revision !== 'number' || !Number.isInteger(value.revision) || value.revision < 1) return null;
  if (typeof value.clientId !== 'string') return null;
  return value as unknown as StoredDraft;
}

function parseStoredBackup(value: unknown): StoredBackup | null {
  if (!isRecord(value)) return null;
  if (value.schemaVersion !== 1) return null;
  if (typeof value.markdown !== 'string') return null;
  if (typeof value.savedAt !== 'string' || typeof value.reason !== 'string') return null;
  return value as unknown as StoredBackup;
}

function parseStoredJournal(value: unknown): StoredDraftJournal | null {
  if (!isRecord(value)) return null;
  if (value.schemaVersion !== 1) return null;
  if (typeof value.markdown !== 'string') return null;
  if (typeof value.savedAt !== 'string' || typeof value.clientId !== 'string') return null;
  return value as unknown as StoredDraftJournal;
}

function asStorageError(error: unknown, fallbackMessage: string): DraftStorageError {
  if (error instanceof DraftStorageError) return error;
  const name = isRecord(error) && typeof error.name === 'string'
    ? error.name
    : error instanceof DOMException ? error.name : '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || name === 'QUOTA_EXCEEDED_ERR') {
    return new DraftStorageError(
      'quota',
      'Browser storage is full. Export your Markdown before leaving this page.',
      { cause: error },
    );
  }
  if (name === 'SecurityError' || name === 'InvalidStateError') {
    return new DraftStorageError(
      'unavailable',
      'Local-saving is unavailable in this browser context. Export your Markdown to keep a copy.',
      { cause: error },
    );
  }
  return new DraftStorageError('unknown', fallbackMessage, { cause: error });
}

export function describeStorageError(error: unknown): string {
  if (error instanceof DraftStorageError) return error.message;
  return 'The saved draft could not be accessed on this device. Export your Markdown to keep a copy.';
}

let databasePromise: Promise<IDBDatabase> | null = null;
let backendPromise: Promise<StorageBackend> | null = null;
let activeBackend: StorageBackend | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new DraftStorageError('blocked', 'The draft database did not open in time. Close other tabs and reload.'));
    }, 3000);
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(asStorageError(error, 'The draft database could not be opened. Export your Markdown to keep a copy.'));
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DATABASE_NAME, 1);
    } catch (error) {
      fail(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve(request.result);
    };
    request.onerror = () => fail(request.error);
    request.onblocked = () => fail(new DraftStorageError('blocked', 'Another tab is blocking the draft database. Close it and reload.'));
  });
  databasePromise.catch(() => {
    databasePromise = null;
  });
  return databasePromise;
}

function localStorageAvailable(): boolean {
  try {
    const storage = globalThis.localStorage;
    const probeKey = `${DRAFT_NAMESPACE}:probe`;
    storage.setItem(probeKey, '1');
    const readable = storage.getItem(probeKey) === '1';
    storage.removeItem(probeKey);
    return readable;
  } catch {
    return false;
  }
}

export async function getStorageBackend(): Promise<StorageBackend> {
  if (activeBackend) return activeBackend;
  if (!backendPromise) {
    backendPromise = (async (): Promise<StorageBackend> => {
      if (typeof indexedDB !== 'undefined') {
        try {
          await openDatabase();
          activeBackend = 'indexeddb';
          return activeBackend;
        } catch {
          // Private modes and blocked contexts fall through to localStorage.
        }
      }
      activeBackend = localStorageAvailable() ? 'localstorage' : 'unavailable';
      return activeBackend;
    })();
  }
  return backendPromise;
}

async function readIndexedRecord(key: string): Promise<unknown> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let result: unknown = null;
    let failure: DraftStorageError | null = null;
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => {
        result = request.result ?? null;
      };
      request.onerror = () => {
        failure = asStorageError(request.error, 'The saved draft could not be read.');
      };
      tx.oncomplete = () => {
        if (failure) reject(failure);
        else resolve(result);
      };
      tx.onerror = () => reject(failure ?? asStorageError(tx.error, 'The saved draft could not be read.'));
      tx.onabort = () => reject(failure ?? asStorageError(tx.error, 'The saved draft could not be read.'));
    } catch (error) {
      reject(asStorageError(error, 'The saved draft could not be read.'));
    }
  });
}

async function writeIndexedRecord(key: string, value: unknown): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    let failure: DraftStorageError | null = null;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => {
        if (failure) reject(failure);
        else resolve();
      };
      tx.onerror = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
      tx.onabort = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
    } catch (error) {
      failure = asStorageError(error, 'The draft could not be saved on this device.');
      reject(failure);
    }
  });
}

async function deleteIndexedRecord(key: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(asStorageError(tx.error, 'The saved draft could not be removed.'));
      tx.onabort = () => reject(asStorageError(tx.error, 'The saved draft could not be removed.'));
    } catch (error) {
      reject(asStorageError(error, 'The saved draft could not be removed.'));
    }
  });
}

function readLocalRecord(key: string): unknown {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new DraftStorageError('corrupt', 'The saved draft could not be read. Export your current Markdown before clearing site data.', { cause: error });
  }
}

function writeLocalRecord(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    throw asStorageError(error, 'The draft could not be saved on this device.');
  }
}

function removeLocalRecord(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    throw asStorageError(error, 'The saved draft could not be removed.');
  }
}

export async function loadDraft(): Promise<StoredDraft | null> {
  const backend = await getStorageBackend();
  if (backend === 'unavailable') throw new DraftStorageError('unavailable', 'Local-saving is unavailable in this browser context. Export your Markdown to keep a copy.');
  const raw = backend === 'indexeddb' ? await readIndexedRecord(DRAFT_RECORD_KEY) : readLocalRecord(DRAFT_STORAGE_KEY);
  if (raw === null) return null;
  const parsed = parseStoredDraft(raw);
  if (!parsed) throw new DraftStorageError('corrupt', 'The saved draft could not be read. Export your current Markdown before clearing site data.');
  return parsed;
}

/** Read a localStorage draft while an IndexedDB backend is active, for fallback reconciliation. */
export function loadLocalDraftCandidate(): StoredDraft | null {
  const raw = readLocalRecord(DRAFT_STORAGE_KEY);
  if (raw === null) return null;
  const parsed = parseStoredDraft(raw);
  if (!parsed) {
    throw new DraftStorageError('corrupt', 'A fallback draft could not be read. Export your current Markdown before clearing site data.');
  }
  return parsed;
}

export function clearLocalDraftCandidate(): void {
  removeLocalRecord(DRAFT_STORAGE_KEY);
}

/** Journal records are per-tab so a later save in another tab cannot erase them. */
export function listDraftJournals(): StoredDraftJournal[] {
  const journals: StoredDraftJournal[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(DRAFT_JOURNAL_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      try {
        const journal = parseStoredJournal(JSON.parse(raw) as unknown);
        if (journal) journals.push(journal);
      } catch {
        // A malformed journal must not block opening the actual saved draft.
      }
    }
  } catch {
    // localStorage may be blocked. Journals are a best-effort synchronous
    // last-resort copy, never the primary draft store.
  }
  return journals;
}

/** Synchronous last-resort copy used for an immediate reload or page close. */
export function saveDraftJournal(markdown: string, clientId: string): boolean {
  if (utf8ByteLength(markdown) > MAX_DECK_BYTES) return false;
  try {
    const journal: StoredDraftJournal = {
      schemaVersion: 1,
      markdown,
      savedAt: new Date().toISOString(),
      clientId,
    };
    localStorage.setItem(`${DRAFT_JOURNAL_PREFIX}${clientId}`, JSON.stringify(journal));
    return true;
  } catch {
    return false;
  }
}

export function clearDraftJournal(clientId: string): void {
  try {
    localStorage.removeItem(`${DRAFT_JOURNAL_PREFIX}${clientId}`);
  } catch {
    // A cleanup failure must not turn a successful draft save into an error.
  }
}

function validateWriteSize(markdown: string): void {
  if (utf8ByteLength(markdown) > MAX_DECK_BYTES) {
    throw new DraftStorageError(
      'too-large',
      'This deck is larger than the 1 MB local draft limit. Export your Markdown to keep a copy.',
    );
  }
}

export async function saveDraftIfRevision(
  markdown: string,
  expectedRevision: number | null,
  clientId: string,
): Promise<DraftSaveResult> {
  validateWriteSize(markdown);
  const backend = await getStorageBackend();
  if (backend === 'unavailable') throw new DraftStorageError('unavailable', 'Local-saving is unavailable in this browser context. Export your Markdown to keep a copy.');

  if (backend === 'localstorage') {
    const raw = readLocalRecord(DRAFT_STORAGE_KEY);
    const stored = raw === null ? null : parseStoredDraft(raw);
    if (raw !== null && !stored) {
      throw new DraftStorageError('corrupt', 'The saved draft could not be read. Export your current Markdown before clearing site data.');
    }
    if ((stored?.revision ?? null) !== expectedRevision) return { status: 'conflict', remote: stored };
    const now = new Date().toISOString();
    const next: StoredDraft = {
      schemaVersion: 1,
      markdown,
      createdAt: stored?.createdAt ?? now,
      updatedAt: now,
      revision: (stored?.revision ?? 0) + 1,
      clientId,
    };
    writeLocalRecord(DRAFT_STORAGE_KEY, next);
    return { status: 'saved', draft: next };
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let result: DraftSaveResult | null = null;
    let failure: DraftStorageError | null = null;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(DRAFT_RECORD_KEY);
      request.onsuccess = () => {
        const raw = request.result as unknown;
        const stored = raw === undefined ? null : parseStoredDraft(raw);
        if (raw !== undefined && !stored) {
          failure = new DraftStorageError('corrupt', 'The saved draft could not be read. Export your current Markdown before clearing site data.');
          tx.abort();
          return;
        }
        if ((stored?.revision ?? null) !== expectedRevision) {
          result = { status: 'conflict', remote: stored };
          return;
        }
        const now = new Date().toISOString();
        const next: StoredDraft = {
          schemaVersion: 1,
          markdown,
          createdAt: stored?.createdAt ?? now,
          updatedAt: now,
          revision: (stored?.revision ?? 0) + 1,
          clientId,
        };
        try {
          store.put(next, DRAFT_RECORD_KEY);
          result = { status: 'saved', draft: next };
        } catch (error) {
          failure = asStorageError(error, 'The draft could not be saved on this device.');
          tx.abort();
        }
      };
      request.onerror = () => {
        failure ??= asStorageError(request.error, 'The saved draft could not be read.');
      };
      tx.oncomplete = () => {
        if (failure) reject(failure);
        else if (result) resolve(result);
        else reject(new DraftStorageError('unknown', 'The draft could not be saved on this device.'));
      };
      tx.onerror = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
      tx.onabort = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
    } catch (error) {
      reject(asStorageError(error, 'The draft could not be saved on this device.'));
    }
  });
}

/** Explicit conflict resolution: keep this tab's copy, based on whatever is stored now. */
export async function overwriteDraft(markdown: string, clientId: string): Promise<StoredDraft> {
  validateWriteSize(markdown);
  const backend = await getStorageBackend();
  if (backend === 'unavailable') throw new DraftStorageError('unavailable', 'Local-saving is unavailable in this browser context. Export your Markdown to keep a copy.');

  if (backend === 'localstorage') {
    const raw = readLocalRecord(DRAFT_STORAGE_KEY);
    const stored = raw === null ? null : parseStoredDraft(raw);
    const now = new Date().toISOString();
    const next: StoredDraft = {
      schemaVersion: 1,
      markdown,
      createdAt: stored?.createdAt ?? now,
      updatedAt: now,
      revision: (stored?.revision ?? 0) + 1,
      clientId,
    };
    writeLocalRecord(DRAFT_STORAGE_KEY, next);
    return next;
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let saved: StoredDraft | null = null;
    let failure: DraftStorageError | null = null;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(DRAFT_RECORD_KEY);
      request.onsuccess = () => {
        const raw = request.result as unknown;
        const stored = raw === undefined ? null : parseStoredDraft(raw);
        const now = new Date().toISOString();
        saved = {
          schemaVersion: 1,
          markdown,
          createdAt: stored?.createdAt ?? now,
          updatedAt: now,
          revision: (stored?.revision ?? 0) + 1,
          clientId,
        };
        try {
          store.put(saved, DRAFT_RECORD_KEY);
        } catch (error) {
          failure = asStorageError(error, 'The draft could not be saved on this device.');
          tx.abort();
        }
      };
      request.onerror = () => {
        failure ??= asStorageError(request.error, 'The saved draft could not be read.');
      };
      tx.oncomplete = () => {
        if (failure) reject(failure);
        else if (saved) resolve(saved);
        else reject(new DraftStorageError('unknown', 'The draft could not be saved on this device.'));
      };
      tx.onerror = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
      tx.onabort = () => reject(failure ?? asStorageError(tx.error, 'The draft could not be saved on this device.'));
    } catch (error) {
      reject(asStorageError(error, 'The draft could not be saved on this device.'));
    }
  });
}

export async function loadDraftBackup(): Promise<StoredBackup | null> {
  const backend = await getStorageBackend();
  if (backend === 'unavailable') return null;
  const raw = backend === 'indexeddb' ? await readIndexedRecord(BACKUP_RECORD_KEY) : readLocalRecord(DRAFT_BACKUP_KEY);
  if (raw === null) return null;
  const parsed = parseStoredBackup(raw);
  if (!parsed) throw new DraftStorageError('corrupt', 'The previous draft copy could not be read.');
  return parsed;
}

export async function saveDraftBackup(backup: StoredBackup): Promise<void> {
  const backend = await getStorageBackend();
  if (backend === 'unavailable') throw new DraftStorageError('unavailable', 'A recovery copy could not be saved because local storage is unavailable.');
  if (backend === 'indexeddb') await writeIndexedRecord(BACKUP_RECORD_KEY, backup);
  else writeLocalRecord(DRAFT_BACKUP_KEY, backup);
}

export async function clearDraftBackup(): Promise<void> {
  const backend = await getStorageBackend();
  if (backend === 'indexeddb') await deleteIndexedRecord(BACKUP_RECORD_KEY);
  else if (backend === 'localstorage') removeLocalRecord(DRAFT_BACKUP_KEY);
}

export async function clearDraft(): Promise<void> {
  const backend = await getStorageBackend();
  if (backend === 'indexeddb') await deleteIndexedRecord(DRAFT_RECORD_KEY);
  else if (backend === 'localstorage') removeLocalRecord(DRAFT_STORAGE_KEY);
}

/**
 * Clear only this app's namespaced storage. Other origin data is left alone.
 */
export async function clearAllAppLocalData(): Promise<void> {
  const backend = await getStorageBackend();
  if (backend === 'indexeddb') {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(asStorageError(tx.error, 'Local app data could not be cleared.'));
        tx.onabort = () => reject(asStorageError(tx.error, 'Local app data could not be cleared.'));
      } catch (error) {
        reject(asStorageError(error, 'Local app data could not be cleared.'));
      }
    });
  }

  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(APP_STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch (error) {
    throw asStorageError(error, 'Local app data could not be cleared.');
  }
}
