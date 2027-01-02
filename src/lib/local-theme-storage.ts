import { listLocalThemes, registerLocalTheme } from './marp-native';

export const LOCAL_THEME_STORAGE_KEY = 'marp-live:local-themes:v1';
export const LOCAL_THEME_STORAGE_VERSION = 1;
export const MAX_PERSISTED_LOCAL_THEME_BYTES = 512 * 1024;

interface StoredLocalTheme {
  css: string;
  sourceName: string | null;
  sourcePath?: string | null;
}

export interface LocalThemeLoadResult {
  loaded: number;
  skipped: number;
  storageUnavailable: boolean;
}

export type LocalThemeSaveCode = 'saved' | 'unavailable' | 'quota' | 'too-large' | 'unknown';

export interface LocalThemeSaveResult {
  saved: boolean;
  code: LocalThemeSaveCode;
  message: string;
}

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function isStoredLocalTheme(value: unknown): value is StoredLocalTheme {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StoredLocalTheme>;
  return typeof candidate.css === 'string'
    && (candidate.sourceName === undefined || candidate.sourceName === null || typeof candidate.sourceName === 'string')
    && (candidate.sourcePath === undefined || candidate.sourcePath === null || typeof candidate.sourcePath === 'string');
}

function tryRemove(storage: Storage): void {
  try {
    storage.removeItem(LOCAL_THEME_STORAGE_KEY);
  } catch {
    // Storage access itself is unavailable; there is nothing else to clean up.
  }
}

/**
 * Load and revalidate saved local themes. Invalid or unsafe entries are skipped
 * and removed from the stored envelope; not every caller has UI to report it,
 * so the caller receives counts and decides how to surface the warning.
 */
export async function loadPersistedLocalThemes(): Promise<LocalThemeLoadResult> {
  const storage = storageOrNull();
  if (!storage) return { loaded: 0, skipped: 0, storageUnavailable: true };

  let raw: string | null;
  try {
    raw = storage.getItem(LOCAL_THEME_STORAGE_KEY);
  } catch {
    return { loaded: 0, skipped: 0, storageUnavailable: true };
  }
  if (!raw) return { loaded: 0, skipped: 0, storageUnavailable: false };
  if (byteLength(raw) > MAX_PERSISTED_LOCAL_THEME_BYTES) {
    tryRemove(storage);
    return { loaded: 0, skipped: 1, storageUnavailable: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    tryRemove(storage);
    return { loaded: 0, skipped: 1, storageUnavailable: false };
  }
  const envelope = parsed as { version?: unknown; themes?: unknown };
  if (envelope?.version !== LOCAL_THEME_STORAGE_VERSION || !Array.isArray(envelope.themes)) {
    tryRemove(storage);
    return { loaded: 0, skipped: 1, storageUnavailable: false };
  }

  let loaded = 0;
  let skipped = 0;
  const validStored: StoredLocalTheme[] = [];
  for (const entry of envelope.themes) {
    if (!isStoredLocalTheme(entry)) {
      skipped += 1;
      continue;
    }
    try {
      const record = await registerLocalTheme(entry.css, {
        sourceName: entry.sourceName ?? undefined,
        sourcePath: entry.sourcePath ?? undefined,
      });
      loaded += 1;
      validStored.push({ css: record.css, sourceName: record.sourceName, sourcePath: record.sourcePath });
    } catch (error) {
      skipped += 1;
      console.warn('Skipped an invalid saved local theme:', error);
    }
  }

  if (skipped > 0) {
    try {
      if (validStored.length > 0) {
        storage.setItem(LOCAL_THEME_STORAGE_KEY, JSON.stringify({
          version: LOCAL_THEME_STORAGE_VERSION,
          themes: validStored,
        }));
      } else {
        storage.removeItem(LOCAL_THEME_STORAGE_KEY);
      }
    } catch {
      // The next load will revalidate the raw envelope if cleanup cannot be written.
    }
  }

  return { loaded, skipped, storageUnavailable: false };
}

/** Persist the current session registry atomically as one bounded envelope. */
export function savePersistedLocalThemes(): LocalThemeSaveResult {
  const themes: StoredLocalTheme[] = listLocalThemes().map(theme => ({
    css: theme.css,
    sourceName: theme.sourceName,
    sourcePath: theme.sourcePath,
  }));
  const raw = JSON.stringify({ version: LOCAL_THEME_STORAGE_VERSION, themes });
  if (byteLength(raw) > MAX_PERSISTED_LOCAL_THEME_BYTES) {
    return {
      saved: false,
      code: 'too-large',
      message: `The saved theme list would exceed the ${MAX_PERSISTED_LOCAL_THEME_BYTES / 1024} KiB local-theme storage limit.`,
    };
  }

  const storage = storageOrNull();
  if (!storage) {
    return { saved: false, code: 'unavailable', message: 'Browser storage is unavailable.' };
  }
  try {
    storage.setItem(LOCAL_THEME_STORAGE_KEY, raw);
    return { saved: true, code: 'saved', message: 'Saved in this browser.' };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    const quota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
    return {
      saved: false,
      code: quota ? 'quota' : 'unknown',
      message: quota ? 'The browser storage quota was exceeded.' : 'The browser storage could not be written.',
    };
  }
}
