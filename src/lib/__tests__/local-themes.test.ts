import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LocalThemeError,
  clearLocalThemes,
  getMarpThemeCatalog,
  listLocalThemes,
  registerLocalTheme,
  removeLocalTheme,
  renderMarp,
} from '../marp';
import { MAX_LOCAL_THEME_BYTES } from '../theme-css';

const INHERITED_THEME = `/* @theme inherited-local */
@import 'default';

section {
  color: #13579b;
}
`;
const INHERITED_DECK = `---
marp: true
theme: inherited-local
lang: en
---

# Inherited local theme

<!-- notes: THEME_LOCAL_PRIVATE_NOTE -->
`;
const SELF_CONTAINED_THEME = `/* @theme authored-local
 * @author Test Author
 * @license MIT
 * @size 16:9 1280px 720px
 */
section {
  background: #123456;
  color: #ffffff;
}
`;

describe('local Marp theme registration', () => {
  beforeEach(() => clearLocalThemes());
  afterEach(() => clearLocalThemes());

  it('registers an inherited local theme, inherits default sizes, and renders its CSS', async () => {
    const before = await getMarpThemeCatalog();
    expect(before.some(theme => theme.name === 'inherited-local')).toBe(false);

    const record = await registerLocalTheme(INHERITED_THEME, { sourceName: 'theme.css' });
    expect(record).toMatchObject({
      name: 'inherited-local',
      sourceName: 'theme.css',
      author: null,
      license: null,
      imports: ['default'],
    });
    expect(record.sizes.map(size => size.name)).toEqual(expect.arrayContaining(['16:9', '4:3']));
    expect(record.width).toBe(1280);
    expect(record.height).toBe(720);
    expect(record.warnings).toEqual([
      expect.stringContaining('@author'),
      expect.stringContaining('@license'),
    ]);
    expect(listLocalThemes().map(theme => theme.name)).toEqual(['inherited-local']);

    const catalog = await getMarpThemeCatalog();
    const local = catalog.find(theme => theme.name === 'inherited-local');
    expect(local).toMatchObject({ origin: 'local', width: 1280, height: 720 });
    expect(local?.sizes.map(size => size.name)).toEqual(expect.arrayContaining(['16:9', '4:3']));

    const html = await renderMarp(INHERITED_DECK);
    expect(html).toContain('#13579b');
    expect(html).toContain('Inherited local theme');
    expect(html).not.toContain('THEME_LOCAL_PRIVATE_NOTE');
  });

  it('preserves declared author, license, size and custom rendering metadata', async () => {
    const record = await registerLocalTheme(SELF_CONTAINED_THEME);
    expect(record).toMatchObject({
      name: 'authored-local',
      author: 'Test Author',
      license: 'MIT',
      width: 1280,
      height: 720,
      warnings: [],
    });
    expect(record.sizes).toEqual([{ name: '16:9', width: 1280, height: 720 }]);
    expect(await renderMarp('---\ntheme: authored-local\n---\n# Local theme')).toContain('#123456');
  });

  it('removes a local theme reversibly and falls back for an unknown theme', async () => {
    await registerLocalTheme(INHERITED_THEME);
    expect(removeLocalTheme('inherited-local')).toBe(true);
    expect(removeLocalTheme('inherited-local')).toBe(false);
    expect(listLocalThemes()).toEqual([]);
    expect((await getMarpThemeCatalog()).some(theme => theme.name === 'inherited-local')).toBe(false);
    const fallback = await renderMarp(INHERITED_DECK);
    expect(fallback).toContain('<!DOCTYPE html>');
    expect(fallback).toContain('Inherited local theme');
    expect(fallback).not.toContain('#13579b');
  });

  it('rejects duplicate built-in/local names and unresolved or self theme imports', async () => {
    await registerLocalTheme(INHERITED_THEME);
    await expect(registerLocalTheme(INHERITED_THEME)).rejects.toMatchObject({ code: 'duplicate-name' });
    await expect(registerLocalTheme('/* @theme default */\nsection { color: red; }')).rejects.toMatchObject({
      code: 'duplicate-name',
    });
    await expect(registerLocalTheme(
      '/* @theme unknown-import */\n@import "missing";\nsection { color: red; }',
    )).rejects.toMatchObject({ code: 'unknown-import' });
    await expect(registerLocalTheme(
      '/* @theme self-import */\n@import "self-import";\nsection { color: red; }',
    )).rejects.toMatchObject({ code: 'unknown-import' });
  });

  it('refuses to remove a theme while another local theme imports it', async () => {
    await registerLocalTheme(INHERITED_THEME);
    await registerLocalTheme(
      '/* @theme dependent-local */\n@import "inherited-local";\nsection { color: #2468ac; }',
    );
    expect(() => removeLocalTheme('inherited-local')).toThrowError(
      expect.objectContaining({ code: 'theme-in-use', details: ['dependent-local'] }),
    );
    expect(removeLocalTheme('dependent-local')).toBe(true);
    expect(removeLocalTheme('inherited-local')).toBe(true);
  });

  it('blocks remote and local resource references, unsafe CSS, empty input and oversize CSS', async () => {
    const expectCode = async (css: string, code: string) => {
      const failure = await registerLocalTheme(css).catch(error => error);
      expect(failure).toBeInstanceOf(LocalThemeError);
      expect(failure).toMatchObject({ code });
      return failure as LocalThemeError;
    };

    await expectCode('   ', 'empty');
    await expectCode('a'.repeat(MAX_LOCAL_THEME_BYTES + 1), 'oversize');
    await expectCode(
      '/* @theme remote-font */\n@font-face { font-family: x; src: url("https://example.com/font.woff2"); }\nsection { color: red; }',
      'remote-reference',
    );
    const remoteImport = await expectCode(
      '/* @theme remote-import */\n@import "https://example.com/theme.css";\nsection { color: red; }',
      'remote-reference',
    );
    expect(remoteImport.details).toEqual(['https://example.com/theme.css']);
    await expectCode(
      '/* @theme relative-asset */\nsection { background: url("./background.png"); }',
      'local-asset-reference',
    );
    await expectCode(
      '/* @theme local-import */\n@import "./theme.css";\nsection { color: red; }',
      'local-asset-reference',
    );
    await expectCode(
      '/* @theme unsafe */\nsection::after { content: "</style><script>alert(1)</script>"; }',
      'forbidden-css',
    );
    await expectCode('section { color: red; }', 'invalid-theme');
  });
});
