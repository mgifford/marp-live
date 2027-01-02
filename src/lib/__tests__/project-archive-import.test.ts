import { describe, expect, it } from 'vitest';
import { inspectAuthoringProject, inspectAuthoringProjectFolder, ProjectImportError, type ProjectFolderFile } from '../project-archive-import';
import { buildAuthoringProject } from '../project-archive';
import { crc32 } from '../zip';

interface ZipInput {
  path: string;
  bytes: Uint8Array;
  method?: number;
  flags?: number;
  uncompressedSize?: number;
  crc?: number;
  externalAttributes?: number;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw');
  const reader = stream.readable.getReader();
  const writer = stream.writable.getWriter();
  const writing = (async () => {
    await writer.write(bytes as Uint8Array<ArrayBuffer>);
    await writer.close();
  })();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await writing;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

async function makeZip(entries: ZipInput[]): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const method = entry.method ?? 0;
    const compressed = method === 8 ? await deflateRaw(entry.bytes) : entry.bytes;
    const uncompressedSize = entry.uncompressedSize ?? entry.bytes.length;
    const checksum = entry.crc ?? crc32(entry.bytes);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, entry.flags ?? 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, uncompressedSize, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, entry.flags ?? 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, uncompressedSize, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(38, entry.externalAttributes ?? 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    localParts.push(local, compressed);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...localParts, ...centralParts, end];
  const total = all.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of all) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const THEME = '/* @theme import-theme */\n@import "default";\nsection { background: #fff; }\n';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

describe('authoring project import inspection', () => {
  it('reads a browser-selected project folder through the same safe pipeline and ignores unrelated files', async () => {
    const readPaths: string[] = [];
    const folderFile = (relativePath: string, bytes: Uint8Array): ProjectFolderFile => ({
      name: relativePath.split('/').pop() ?? relativePath,
      webkitRelativePath: `Fixture Project/${relativePath}`,
      size: bytes.length,
      arrayBuffer: async () => {
        readPaths.push(relativePath);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      },
    });
    const markdown = '# Folder project\n\n![Mark](assets/mark.png)\n';
    const preview = await inspectAuthoringProjectFolder([
      folderFile('deck.md', text(markdown)),
      folderFile('themes/folder.css', text(THEME.replace('import-theme', 'folder-theme'))),
      folderFile('assets/mark.png', PNG),
      folderFile('LICENSE', text('MIT')),
      folderFile('node_modules/huge.js', text('throw new Error("must not read")')),
      folderFile('.git/config', text('[core]')),
    ]);
    expect(preview.fileName).toBe('Fixture Project (folder)');
    expect(preview.deckPath).toBe('deck.md');
    expect(preview.markdown).toBe(markdown);
    expect(preview.themes.map(theme => theme.path)).toEqual(['themes/folder.css']);
    expect(preview.assets).toHaveLength(1);
    expect(preview.assets[0]).toMatchObject({ path: 'assets/mark.png', mimeType: 'image/png' });
    expect(Array.from(preview.assets[0].bytes)).toEqual(Array.from(PNG));
    expect(readPaths).toEqual(['deck.md', 'themes/folder.css', 'assets/mark.png']);
  });

  it('reads a round-tripped authoring project with exact source, theme CSS and binary assets', async () => {
    const source = '---\r\nmarp: true\r\ntheme: import-theme\r\n---\r\n\r\n# Import\r\n\r\n![Mark](../assets/mark.png)\r\n\r\n<!-- notes: IMPORT_PRIVATE -->\r\n';
    const built = await buildAuthoringProject({
      markdown: source.replace('../assets/mark.png', 'assets/mark.png'),
      title: 'Import test',
      date: '2026-05-01',
      themeName: 'import-theme',
      themes: [{ name: 'import-theme', css: THEME, imports: ['default'] }],
      assets: [{ name: 'mark.png', bytes: PNG }],
    });
    const preview = await inspectAuthoringProject(built.bytes, built.filename);
    expect(preview.deckPath).toBe('deck.md');
    expect(preview.markdown).toBe(source.replace('../assets/mark.png', 'assets/mark.png'));
    expect(preview.markdown).toContain('(assets/mark.png)');
    expect(preview.markdown).not.toContain('data:image/png');
    expect(preview.bytes).toBe(text(preview.markdown).length);
    expect(preview.markdown).toContain('IMPORT_PRIVATE');
    expect(preview.themes).toEqual([{ path: 'themes/import-theme.css', name: 'import-theme', css: THEME, bytes: text(THEME).length }]);
    expect(preview.assets).toHaveLength(1);
    expect(preview.assets[0]).toMatchObject({ path: 'assets/mark.png', mimeType: 'image/png' });
    expect(Array.from(preview.assets[0].bytes)).toEqual(Array.from(PNG));
    expect(preview.ignoredFiles).toEqual(['.marprc.yml', '.vscode/settings.json', 'manifest.json']);
  });

  it('keeps an asset-free project source byte-exact and supports stored and deflate entries', async () => {
    const source = '\uFEFF---\r\nmarp: true\r\ntheme: default\r\n---\r\n\r\n# Exact\r\n\r\nNo images.\r\n';
    for (const method of [0, 8]) {
      const archive = await makeZip([
        { path: 'deck.md', bytes: text(source), method },
        { path: 'README.md', bytes: text('readme') },
      ]);
      const preview = await inspectAuthoringProject(archive, 'exact.zip');
      expect(preview.markdown).toBe(source);
      expect(preview.themes).toEqual([]);
      expect(preview.assets).toEqual([]);
      expect(preview.warnings).toEqual([]);
    }
  });

  it('allows one root Markdown file when deck.md is absent and warns about unreferenced or unresolved assets', async () => {
    const archive = await makeZip([
      { path: 'slides.md', bytes: text('# Slides\n\n![Missing](images/missing.png)\n') },
      { path: 'images/orphan.png', bytes: PNG },
      { path: 'README.md', bytes: text('readme') },
    ]);
    const preview = await inspectAuthoringProject(archive, 'slides.zip');
    expect(preview.deckPath).toBe('slides.md');
    expect(preview.markdown).toContain('images/missing.png');
    expect(preview.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('images/missing.png'),
    ]));
  });

  it('rejects missing or ambiguous decks, unsafe paths, symlinks and encrypted entries', async () => {
    const base = { path: 'deck.md', bytes: text('# Deck') };
    await expect(inspectAuthoringProject(await makeZip([{ path: 'README.md', bytes: text('no deck') }]), 'missing.zip'))
      .rejects.toMatchObject({ code: 'missing-deck' });
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'one.md', bytes: text('# One') },
      { path: 'other.md', bytes: text('# Other') },
    ]), 'ambiguous.zip'))
      .rejects.toMatchObject({ code: 'missing-deck' });
    await expect(inspectAuthoringProject(await makeZip([{ ...base, path: '../evil.md' }]), 'traversal.zip'))
      .rejects.toMatchObject({ code: 'invalid-path' });
    await expect(inspectAuthoringProject(await makeZip([{ ...base, path: '/absolute.md' }]), 'absolute.zip'))
      .rejects.toMatchObject({ code: 'invalid-path' });
    await expect(inspectAuthoringProject(await makeZip([base, { ...base, path: 'DECK.md' }]), 'duplicate.zip'))
      .rejects.toMatchObject({ code: 'duplicate-path' });
    await expect(inspectAuthoringProject(await makeZip([{ ...base, externalAttributes: 0o120777 << 16 }]), 'symlink.zip'))
      .rejects.toMatchObject({ code: 'symlink' });
    await expect(inspectAuthoringProject(await makeZip([{ ...base, flags: 0x0801 }]), 'encrypted.zip'))
      .rejects.toMatchObject({ code: 'encrypted' });
  });

  it('rejects compressed-expansion declarations, corrupt data and unsupported compression', async () => {
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck'), method: 8, uncompressedSize: 27 * 1024 * 1024 },
    ]), 'bomb.zip')).rejects.toMatchObject({ code: 'too-large' });
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck'), method: 8, crc: 0x12345678 },
    ]), 'corrupt.zip')).rejects.toMatchObject({ code: 'crc-mismatch' });
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck'), method: 12 },
    ]), 'method.zip')).rejects.toMatchObject({ code: 'unsupported-compression' });
    await expect(inspectAuthoringProject(new Uint8Array([1, 2, 3]), 'not-zip.zip'))
      .rejects.toMatchObject({ code: 'invalid-zip' });
  });

  it('rejects unsafe themes and oversized assets', async () => {
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck') },
      { path: 'themes/remote.css', bytes: text('/* @theme remote */ section { background: url("https://example.com/a.png"); }') },
    ]), 'remote-theme.zip')).rejects.toMatchObject({ code: 'theme-invalid' });
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck') },
      { path: 'themes/huge.css', bytes: new Uint8Array(128 * 1024 + 1) },
    ]), 'huge-theme.zip')).rejects.toMatchObject({ code: 'theme-too-large' });
    await expect(inspectAuthoringProject(await makeZip([
      { path: 'deck.md', bytes: text('# Deck') },
      { path: 'assets/big.png', bytes: new Uint8Array(5 * 1024 * 1024 + 1) },
    ]), 'big-asset.zip')).rejects.toMatchObject({ code: 'asset-too-large' });
  });

  it('accepts a local theme asset when the referenced archive asset is present', async () => {
    const css = '/* @theme asset-theme */\n@import "default";\nsection { background-image: url("../assets/mark.png"); }\n';
    const built = await buildAuthoringProject({
      markdown: '---\nmarp: true\ntheme: asset-theme\n---\n\n# Theme asset import\n',
      themeName: 'asset-theme',
      themes: [{ name: 'asset-theme', css, sourcePath: 'themes/asset-theme.css' }],
      assets: [{ name: 'mark.png', path: 'assets/mark.png', bytes: PNG }],
    });
    const preview = await inspectAuthoringProject(built.bytes, built.filename);
    expect(preview.themes).toEqual([
      expect.objectContaining({ path: 'themes/asset-theme.css', name: 'asset-theme', css }),
    ]);
    expect(preview.assets).toEqual([
      expect.objectContaining({ path: 'assets/mark.png', mimeType: 'image/png' }),
    ]);
  });

  it('rejects a theme asset reference when the archive does not include that asset', async () => {
    const css = '/* @theme missing-asset */\n@import "default";\nsection { background-image: url("../assets/missing.png"); }\n';
    const archive = await makeZip([
      { path: 'deck.md', bytes: text('---\nmarp: true\ntheme: missing-asset\n---\n\n# Missing theme asset\n') },
      { path: 'themes/missing-asset.css', bytes: text(css) },
    ]);
    await expect(inspectAuthoringProject(archive, 'missing-theme-asset.zip'))
      .rejects.toMatchObject({ code: 'theme-invalid' });
    try {
      await inspectAuthoringProject(archive, 'missing-theme-asset.zip');
      throw new Error('Expected a missing theme asset to be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectImportError);
      expect((error as Error).message).toContain('missing local asset assets/missing.png');
    }
  });

  it('rejects an archive larger than the import bound and reports errors as ProjectImportError', async () => {
    const archive = await makeZip([{ path: 'deck.md', bytes: text('# Deck') }]);
    await expect(inspectAuthoringProject(new Uint8Array(26 * 1024 * 1024 + 1), 'huge.zip'))
      .rejects.toMatchObject({ name: 'ProjectImportError', code: 'too-large' });
    try {
      await inspectAuthoringProject(archive.slice(0, archive.length - 5), 'cut.zip');
      throw new Error('Expected invalid archive');
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectImportError);
      expect((error as ProjectImportError).code).toBe('invalid-zip');
    }
  });
});
