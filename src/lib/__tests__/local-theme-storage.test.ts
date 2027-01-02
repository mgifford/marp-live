import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLocalThemes, listLocalThemes, registerLocalTheme } from '../marp';
import {
  LOCAL_THEME_STORAGE_KEY,
  MAX_PERSISTED_LOCAL_THEME_BYTES,
  loadPersistedLocalThemes,
  savePersistedLocalThemes,
} from '../local-theme-storage';

const THEME = `/* @theme persisted-local
 * @author Test Author
 * @license MIT
 */
@import 'default';
section { color: #13579b; }
`;

describe('persisted local themes', () => {
  beforeEach(() => {
    clearLocalThemes();
    localStorage.clear();
  });
  afterEach(() => {
    clearLocalThemes();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('saves and re-registers validated themes with their source names', async () => {
    await registerLocalTheme(THEME, { sourceName: 'theme.css', sourcePath: 'themes/theme.css' });
    expect(savePersistedLocalThemes()).toMatchObject({ saved: true, code: 'saved' });
    expect(JSON.parse(localStorage.getItem(LOCAL_THEME_STORAGE_KEY) ?? '{}')).toMatchObject({
      version: 1,
      themes: [expect.objectContaining({ sourceName: 'theme.css', sourcePath: 'themes/theme.css' })],
    });

    clearLocalThemes();
    await expect(loadPersistedLocalThemes()).resolves.toEqual({
      loaded: 1,
      skipped: 0,
      storageUnavailable: false,
    });
    expect(listLocalThemes()).toEqual([
      expect.objectContaining({
        name: 'persisted-local',
        sourceName: 'theme.css',
        sourcePath: 'themes/theme.css',
        author: 'Test Author',
        license: 'MIT',
        imports: ['default'],
      }),
    ]);
  });

  it('skips corrupt/unsafe entries and rewrites the stored envelope to valid themes only', async () => {
    localStorage.setItem(LOCAL_THEME_STORAGE_KEY, JSON.stringify({
      version: 1,
      themes: [
        { css: THEME, sourceName: 'theme.css' },
        {
          css: "/* @theme remote-theme */\nsection { background: url('https://example.com/bg.png'); }",
          sourceName: 'remote.css',
        },
        { css: 42, sourceName: 'shape-error.css' },
      ],
    }));
    await expect(loadPersistedLocalThemes()).resolves.toEqual({
      loaded: 1,
      skipped: 2,
      storageUnavailable: false,
    });
    expect(listLocalThemes().map(theme => theme.name)).toEqual(['persisted-local']);
    expect(JSON.parse(localStorage.getItem(LOCAL_THEME_STORAGE_KEY) ?? '{}')).toMatchObject({
      version: 1,
      themes: [{ sourceName: 'theme.css' }],
    });

    localStorage.setItem(LOCAL_THEME_STORAGE_KEY, 'not json');
    await expect(loadPersistedLocalThemes()).resolves.toEqual({
      loaded: 0,
      skipped: 1,
      storageUnavailable: false,
    });
    expect(localStorage.getItem(LOCAL_THEME_STORAGE_KEY)).toBeNull();
  });

  it('reports unavailable storage, quota errors and the total-size limit without dropping session themes', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await expect(loadPersistedLocalThemes()).resolves.toEqual({
      loaded: 0,
      skipped: 0,
      storageUnavailable: true,
    });
    getItem.mockRestore();

    await registerLocalTheme(THEME);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(savePersistedLocalThemes()).toMatchObject({ saved: false, code: 'quota' });
    expect(listLocalThemes()).toHaveLength(1);
    setItem.mockRestore();

    clearLocalThemes();
    localStorage.clear();
    for (let index = 0; index < 5; index += 1) {
      const css = `/* @theme large-theme-${index} */\n/* ${'a'.repeat(110 * 1024)} */\nsection { color: #13579b; }\n`;
      await registerLocalTheme(css);
    }
    const tooLarge = savePersistedLocalThemes();
    expect(tooLarge).toMatchObject({ saved: false, code: 'too-large' });
    expect(tooLarge.message).toContain(`${MAX_PERSISTED_LOCAL_THEME_BYTES / 1024} KiB`);
    expect(listLocalThemes()).toHaveLength(5);
    expect(localStorage.getItem(LOCAL_THEME_STORAGE_KEY)).toBeNull();
  });
});
