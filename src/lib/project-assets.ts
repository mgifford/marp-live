export const PROJECT_ASSET_DB_NAME = 'marp-live-project-assets';
export const PROJECT_ASSET_STORE_NAME = 'asset-sets';
export const CURRENT_PROJECT_ASSETS_KEY = 'marp-live:current-project-assets:v1';
export const PROJECT_ASSET_SET_VERSION = 1;
const MAX_PROJECT_ASSET_TOTAL_BYTES = 20 * 1024 * 1024;
const AUDIENCE_SESSIONS_KEY = 'marp-live:audience-sessions:v1';

export interface ProjectAssetInput {
  path: string;
  mimeType: string;
  bytes: Uint8Array;
}

interface StoredProjectAsset {
  path: string;
  mimeType: string;
  bytes: ArrayBuffer;
}

interface StoredProjectAssetSet {
  version: typeof PROJECT_ASSET_SET_VERSION;
  id: string;
  createdAt: number;
  totalBytes: number;
  assets: StoredProjectAsset[];
}

export interface LoadedProjectAssetSet {
  id: string | null;
  assets: ProjectAssetInput[];
  dataUrls: ReadonlyMap<string, string>;
  totalBytes: number;
  warning: string | null;
}

export interface SaveProjectAssetSetResult {
  id: string | null;
  persisted: boolean;
  dataUrls: ReadonlyMap<string, string>;
  warning: string | null;
}

export interface ProjectAssetSetSummary {
  id: string;
  createdAt: number;
  totalBytes: number;
  assetCount: number;
  assetPaths: string[];
  isCurrent: boolean;
  sessionReferences: number;
}

export interface DeleteProjectAssetSetResult {
  deleted: boolean;
  clearedCurrent: boolean;
  removedSessionReferences: number;
  sessionsUpdated: boolean;
  warning: string | null;
}

function assetSetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function isSafeAssetSetId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{8,80}$/i.test(value);
}

function readPointer(): string | null {
  try {
    const value = globalThis.localStorage?.getItem(CURRENT_PROJECT_ASSETS_KEY) ?? null;
    return isSafeAssetSetId(value) ? value : null;
  } catch {
    return null;
  }
}

function writePointer(id: string): boolean {
  try {
    globalThis.localStorage?.setItem(CURRENT_PROJECT_ASSETS_KEY, id);
    return true;
  } catch {
    return false;
  }
}

function clearPointer(): void {
  try {
    globalThis.localStorage?.removeItem(CURRENT_PROJECT_ASSETS_KEY);
  } catch {
    // Storage may be unavailable; the session-only asset map still works.
  }
}

/** Normalize a Markdown/CSS-relative asset reference to a stable map key. */
export function normalizeProjectAssetPath(url: string): string | null {
  let value = url.trim();
  if (!value || value.startsWith('#') || value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  value = value.split(/[?#]/, 1)[0];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the literal path for a malformed percent escape.
  }
  value = value.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '').replace(/\/+/g, '/');
  return value ? value.toLowerCase() : null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

/** Build data-URL render maps for explicitly imported project assets. */
export function buildProjectAssetDataUrls(assets: readonly ProjectAssetInput[]): { dataUrls: Map<string, string>; totalBytes: number } {
  const dataUrls = new Map<string, string>();
  let totalBytes = 0;
  for (const asset of assets) {
    totalBytes += asset.bytes.length;
    if (totalBytes > MAX_PROJECT_ASSET_TOTAL_BYTES) {
      throw new Error(`Project assets exceed the ${MAX_PROJECT_ASSET_TOTAL_BYTES}-byte total limit.`);
    }
    const key = normalizeProjectAssetPath(asset.path);
    if (!key) continue;
    dataUrls.set(key, `data:${asset.mimeType};base64,${toBase64(asset.bytes)}`);
  }
  return { dataUrls, totalBytes };
}

function openAssetDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable.'));
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(PROJECT_ASSET_DB_NAME, 1);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_ASSET_STORE_NAME)) {
        database.createObjectStore(PROJECT_ASSET_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Project asset storage could not be opened.'));
    request.onblocked = () => reject(new Error('Project asset storage is blocked by another tab.'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Project asset storage request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Project asset storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Project asset storage transaction was aborted.'));
  });
}

function sessionAssetSetReferenceCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  try {
    const raw = globalThis.localStorage?.getItem(AUDIENCE_SESSIONS_KEY);
    if (!raw) return counts;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return counts;
    for (const session of parsed) {
      if (!session || typeof session !== 'object') continue;
      const id = (session as { assetSetId?: unknown }).assetSetId;
      if (isSafeAssetSetId(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  } catch {
    // Invalid session storage is ignored; it cannot safely identify retained sets.
  }
  return counts;
}

function sessionAssetSetIds(): Set<string> {
  return new Set(sessionAssetSetReferenceCounts().keys());
}

function removeSessionAssetSetReferences(id: string): { removed: number; persisted: boolean } {
  try {
    const raw = globalThis.localStorage?.getItem(AUDIENCE_SESSIONS_KEY);
    if (!raw) return { removed: 0, persisted: true };
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return { removed: 0, persisted: false };
    let removed = 0;
    for (const session of parsed) {
      if (!session || typeof session !== 'object') continue;
      if ((session as { assetSetId?: unknown }).assetSetId !== id) continue;
      delete (session as { assetSetId?: unknown }).assetSetId;
      removed += 1;
    }
    if (removed === 0) return { removed: 0, persisted: true };
    globalThis.localStorage?.setItem(AUDIENCE_SESSIONS_KEY, JSON.stringify(parsed));
    return { removed, persisted: true };
  } catch {
    return { removed: 0, persisted: false };
  }
}

function removeUnreferenced(transaction: IDBTransaction, keepIds: ReadonlySet<string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = transaction.objectStore(PROJECT_ASSET_STORE_NAME).openCursor();
    let removed = 0;
    request.onerror = () => reject(request.error ?? new Error('Project asset cleanup failed.'));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(removed);
        return;
      }
      if (typeof cursor.key === 'string' && !keepIds.has(cursor.key)) {
        cursor.delete();
        removed += 1;
      }
      cursor.continue();
    };
  });
}

/**
 * Delete stored asset sets that are neither current nor referenced by a saved
 * audience/presenter snapshot. The operation is best-effort and never deletes
 * the current project's assets or the sets needed by session links.
 */
export async function pruneUnreferencedProjectAssetSets(extraKeepIds: readonly string[] = []): Promise<number> {
  const keepIds = new Set<string>(extraKeepIds.filter(isSafeAssetSetId));
  const current = readPointer();
  if (current) keepIds.add(current);
  for (const id of sessionAssetSetIds()) keepIds.add(id);
  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readwrite');
    const removal = removeUnreferenced(transaction, keepIds);
    const done = transactionDone(transaction);
    const [removed] = await Promise.all([removal, done]);
    return removed;
  } catch (error) {
    console.warn('Could not prune unreferenced project assets:', error);
    return 0;
  } finally {
    database?.close();
  }
}

function asStoredAsset(asset: unknown): ProjectAssetInput | null {
  if (!asset || typeof asset !== 'object') return null;
  const candidate = asset as { path?: unknown; mimeType?: unknown; bytes?: unknown };
  if (typeof candidate.path !== 'string' || typeof candidate.mimeType !== 'string' || !candidate.bytes) return null;
  if (!/^(?:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)|font\/(?:woff2?|ttf|otf)|video\/(?:mp4|webm)|audio\/(?:mpeg|wav|ogg))$/.test(candidate.mimeType)) return null;
  let bytes: Uint8Array;
  if (candidate.bytes instanceof ArrayBuffer) bytes = new Uint8Array(candidate.bytes);
  else if (ArrayBuffer.isView(candidate.bytes)) {
    const view = candidate.bytes as ArrayBufferView;
    bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  } else return null;
  return { path: candidate.path, mimeType: candidate.mimeType, bytes };
}

/** Persist one project asset set and make it current for reload/editor preview. */
export async function saveProjectAssetSet(assets: readonly ProjectAssetInput[]): Promise<SaveProjectAssetSetResult> {
  const { dataUrls, totalBytes } = buildProjectAssetDataUrls(assets);
  if (totalBytes > MAX_PROJECT_ASSET_TOTAL_BYTES) {
    clearPointer();
    return {
      id: null,
      persisted: false,
      dataUrls,
      warning: `Project assets exceed the ${MAX_PROJECT_ASSET_TOTAL_BYTES}-byte storage limit and are not persisted.`,
    };
  }
  const id = assetSetId();
  const stored: StoredProjectAsset[] = [];
  for (const asset of assets) {
    const copy = asset.bytes.slice();
    stored.push({
      path: asset.path,
      mimeType: asset.mimeType,
      bytes: copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer,
    });
  }
  const record: StoredProjectAssetSet = {
    version: PROJECT_ASSET_SET_VERSION,
    id,
    createdAt: Date.now(),
    totalBytes,
    assets: stored,
  };

  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readwrite');
    transaction.objectStore(PROJECT_ASSET_STORE_NAME).put(record);
    await transactionDone(transaction);
    const pointerSaved = writePointer(id);
    if (!pointerSaved) clearPointer();
    await pruneUnreferencedProjectAssetSets([id]);
    return {
      id,
      persisted: pointerSaved,
      dataUrls,
      warning: pointerSaved
        ? null
        : 'The project assets were saved for this session and session links, but reload will not restore them because the current-project pointer could not be stored.',
    };
  } catch (error) {
    console.warn('Could not persist project assets:', error);
    clearPointer();
    return {
      id: null,
      persisted: false,
      dataUrls,
      warning: 'Project assets are available for this session only because browser storage is unavailable. Relative images will be missing after reload or in another window.',
    };
  } finally {
    database?.close();
  }
}

/** Load a specific asset set by session/current-project id. */
export async function loadProjectAssetSet(id: string): Promise<LoadedProjectAssetSet | null> {
  if (!isSafeAssetSetId(id)) return null;
  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readonly');
    const record = await requestResult(transaction.objectStore(PROJECT_ASSET_STORE_NAME).get(id)) as StoredProjectAssetSet | undefined;
    if (!record || record.version !== PROJECT_ASSET_SET_VERSION || record.id !== id || !Array.isArray(record.assets)) return null;
    const assets: ProjectAssetInput[] = [];
    for (const stored of record.assets) {
      const asset = asStoredAsset(stored);
      if (!asset) return null;
      assets.push(asset);
    }
    const { dataUrls, totalBytes } = buildProjectAssetDataUrls(assets);
    return { id, assets, dataUrls, totalBytes, warning: null };
  } catch (error) {
    console.warn('Could not load project assets:', error);
    return null;
  } finally {
    database?.close();
  }
}

/** Load the asset set associated with the current editor draft. */
export async function loadCurrentProjectAssets(): Promise<LoadedProjectAssetSet> {
  const id = readPointer();
  if (!id) return { id: null, assets: [], dataUrls: new Map(), totalBytes: 0, warning: null };
  const loaded = await loadProjectAssetSet(id);
  if (!loaded) {
    return {
      id: null,
      assets: [],
      dataUrls: new Map(),
      totalBytes: 0,
      warning: 'The saved project assets could not be loaded. Relative images may not display until the project is imported again.',
    };
  }
  return loaded;
}

/** List stored project asset sets with retention metadata for explicit management. */
export async function listProjectAssetSets(): Promise<ProjectAssetSetSummary[]> {
  const current = readPointer();
  const sessionReferences = sessionAssetSetReferenceCounts();
  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readonly');
    const records = await requestResult(transaction.objectStore(PROJECT_ASSET_STORE_NAME).getAll()) as unknown[];
    const sets: ProjectAssetSetSummary[] = [];
    for (const value of records) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Partial<StoredProjectAssetSet>;
      if (record.version !== PROJECT_ASSET_SET_VERSION || !isSafeAssetSetId(record.id) || !Array.isArray(record.assets)) continue;
      const assets: ProjectAssetInput[] = [];
      for (const stored of record.assets) {
        const asset = asStoredAsset(stored);
        if (!asset) break;
        assets.push(asset);
      }
      if (assets.length !== record.assets.length) continue;
      sets.push({
        id: record.id,
        createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : 0,
        totalBytes: assets.reduce((total, asset) => total + asset.bytes.length, 0),
        assetCount: assets.length,
        assetPaths: assets.map(asset => asset.path).sort(),
        isCurrent: record.id === current,
        sessionReferences: sessionReferences.get(record.id) ?? 0,
      });
    }
    return sets.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      return b.createdAt - a.createdAt || a.id.localeCompare(b.id);
    });
  } catch (error) {
    console.warn('Could not list stored project assets:', error);
    throw new Error('Stored project assets could not be read from this browser.', { cause: error });
  } finally {
    database?.close();
  }
}

/**
 * Delete one stored project asset set on explicit request. If it is current or
 * referenced by saved presentation sessions, those references are cleared so a
 * future session does not silently point at a missing record.
 */
export async function deleteProjectAssetSet(id: string): Promise<DeleteProjectAssetSetResult> {
  if (!isSafeAssetSetId(id)) throw new Error('The project asset set id is not valid.');
  const wasCurrent = readPointer() === id;
  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readwrite');
    const done = transactionDone(transaction);
    transaction.objectStore(PROJECT_ASSET_STORE_NAME).delete(id);
    await done;
  } catch (error) {
    console.warn('Could not delete the project asset set:', error);
    throw new Error('The project asset set could not be deleted from this browser.', { cause: error });
  } finally {
    database?.close();
  }

  const warnings: string[] = [];
  let clearedCurrent = false;
  if (wasCurrent) {
    clearPointer();
    clearedCurrent = readPointer() === null;
    if (!clearedCurrent) warnings.push('The current-project pointer could not be cleared.');
  }
  const sessionUpdate = removeSessionAssetSetReferences(id);
  if (!sessionUpdate.persisted) {
    warnings.push('Saved presentation session references could not be updated.');
  }
  return {
    deleted: true,
    clearedCurrent,
    removedSessionReferences: sessionUpdate.removed,
    sessionsUpdated: sessionUpdate.persisted,
    warning: warnings.length > 0 ? warnings.join(' ') : null,
  };
}

/** Clear the current project association without deleting retained session asset sets. */
export function clearCurrentProjectAssets(): void {
  clearPointer();
}

/** Remove all project asset sets and the current pointer. */
export async function clearAllProjectAssets(): Promise<void> {
  clearPointer();
  let database: IDBDatabase | null = null;
  try {
    database = await openAssetDatabase();
    const transaction = database.transaction(PROJECT_ASSET_STORE_NAME, 'readwrite');
    transaction.objectStore(PROJECT_ASSET_STORE_NAME).clear();
    await transactionDone(transaction);
  } catch (error) {
    console.warn('Could not clear project assets:', error);
  } finally {
    database?.close();
  }
}
