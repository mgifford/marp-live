import { MAX_DECK_BYTES } from './draft';
import { normalizeProjectArchivePath, PROJECT_LIMITS, projectAssetMimeType } from './project-archive';
import { MAX_LOCAL_THEME_BYTES, collectThemeAssetReferences, scanThemeCss } from './theme-css';
import { crc32, createStoredZip } from './zip';

export const PROJECT_IMPORT_LIMITS = {
  maxArchiveBytes: 26 * 1024 * 1024,
  maxEntries: 200,
  maxExtractedBytes: 26 * 1024 * 1024,
} as const;

export type ProjectImportErrorCode =
  | 'too-large'
  | 'invalid-zip'
  | 'zip64'
  | 'encrypted'
  | 'unsupported-compression'
  | 'invalid-path'
  | 'duplicate-path'
  | 'symlink'
  | 'invalid-entry'
  | 'crc-mismatch'
  | 'missing-deck'
  | 'invalid-utf8'
  | 'deck-too-large'
  | 'theme-too-large'
  | 'theme-invalid'
  | 'asset-too-large';

export class ProjectImportError extends Error {
  readonly code: ProjectImportErrorCode;
  constructor(code: ProjectImportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ProjectImportError';
    this.code = code;
  }
}

export interface ImportedTheme {
  path: string;
  name: string;
  css: string;
  bytes: number;
}

export interface ImportedAsset {
  path: string;
  bytes: Uint8Array;
  mimeType: string;
}

export interface PreparedProjectImport {
  fileName: string;
  deckPath: string;
  markdown: string;
  bytes: number;
  themes: ImportedTheme[];
  assets: ImportedAsset[];
  ignoredFiles: string[];
  warnings: string[];
}

export interface ProjectFolderFile {
  name: string;
  webkitRelativePath?: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface CentralEntry {
  path: string;
  method: number;
  flags: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function concat(parts: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  const minimum = Math.max(0, bytes.length - 22 - 0xffff);
  for (let position = bytes.length - 22; position >= minimum; position -= 1) {
    if (view.getUint32(position, true) !== 0x06054b50) continue;
    const commentLength = view.getUint16(position + 20, true);
    if (position + 22 + commentLength <= bytes.length) return position;
  }
  throw new ProjectImportError('invalid-zip', 'The file is not a readable ZIP archive.');
}

function readCentralEntries(bytes: Uint8Array): CentralEntry[] {
  if (bytes.length < 22) throw new ProjectImportError('invalid-zip', 'The file is too short to be a ZIP archive.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes, view);
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) {
    throw new ProjectImportError('invalid-zip', 'Multi-volume ZIP archives are not supported.');
  }
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new ProjectImportError('zip64', 'ZIP64 archives are not supported.');
  }
  if (totalEntries > PROJECT_IMPORT_LIMITS.maxEntries) {
    throw new ProjectImportError('too-large', `The archive contains ${totalEntries} entries; the limit is ${PROJECT_IMPORT_LIMITS.maxEntries}.`);
  }
  if (centralOffset + centralSize > bytes.length) throw new ProjectImportError('invalid-zip', 'The ZIP central directory is outside the file.');
  if (totalEntries === 0) throw new ProjectImportError('missing-deck', 'The archive is empty and does not contain a Markdown deck.');

  const entries: CentralEntry[] = [];
  const seen = new Set<string>();
  let position = centralOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (position + 46 > centralOffset + centralSize) throw new ProjectImportError('invalid-zip', 'The ZIP central directory is truncated.');
    if (view.getUint32(position, true) !== 0x02014b50) throw new ProjectImportError('invalid-zip', 'The ZIP central directory contains an invalid record.');
    const flags = view.getUint16(position + 8, true);
    const method = view.getUint16(position + 10, true);
    const crc = view.getUint32(position + 16, true);
    const compressedSize = view.getUint32(position + 20, true);
    const uncompressedSize = view.getUint32(position + 24, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const externalAttributes = view.getUint32(position + 38, true);
    const localOffset = view.getUint32(position + 42, true);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > centralOffset + centralSize) throw new ProjectImportError('invalid-zip', 'The ZIP central directory record has invalid lengths.');
    if (flags & 0x0001) throw new ProjectImportError('encrypted', 'Encrypted ZIP entries are not supported.');
    if (method !== 0 && method !== 8) {
      throw new ProjectImportError('unsupported-compression', `ZIP compression method ${method} is not supported; use stored or standard deflate entries.`);
    }
    const mode = (externalAttributes >>> 16) & 0xffff;
    if ((mode & 0o170000) === 0o120000) {
      throw new ProjectImportError('symlink', 'Symbolic links inside ZIP archives are not allowed.');
    }
    let rawPath: string;
    try {
      rawPath = utf8.decode(bytes.slice(position + 46, position + 46 + nameLength));
    } catch {
      throw new ProjectImportError('invalid-utf8', 'The archive contains a non-UTF-8 entry name.');
    }
    if (rawPath.endsWith('/')) {
      position = next;
      continue;
    }
    let safePath: string;
    try {
      safePath = normalizeProjectArchivePath(rawPath);
    } catch (error) {
      throw new ProjectImportError('invalid-path', error instanceof Error ? error.message : 'The archive contains an unsafe path.');
    }
    const lower = safePath.toLowerCase();
    if (seen.has(lower)) throw new ProjectImportError('duplicate-path', `The archive contains duplicate paths that conflict on case-insensitive filesystems: “${safePath}”.`);
    seen.add(lower);

    if (localOffset + 30 > bytes.length) throw new ProjectImportError('invalid-zip', `The local header for “${safePath}” is outside the archive.`);
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new ProjectImportError('invalid-zip', `The local header for “${safePath}” is invalid.`);
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    if (localFlags & 0x0001) throw new ProjectImportError('encrypted', 'Encrypted ZIP entries are not supported.');
    if (localMethod !== method) throw new ProjectImportError('invalid-zip', `The local and central compression settings differ for “${safePath}”.`);
    if (localOffset + 30 + localNameLength + localExtraLength + compressedSize > bytes.length) {
      throw new ProjectImportError('invalid-zip', `The data for “${safePath}” is outside the archive.`);
    }
    let localPath: string;
    try {
      localPath = utf8.decode(bytes.slice(localOffset + 30, localOffset + 30 + localNameLength));
    } catch {
      throw new ProjectImportError('invalid-utf8', 'The archive contains a non-UTF-8 local entry name.');
    }
    if (localPath !== rawPath) throw new ProjectImportError('invalid-zip', `The local and central names differ for “${safePath}”.`);
    if (method === 0 && compressedSize !== uncompressedSize) {
      throw new ProjectImportError('invalid-entry', `The stored size for “${safePath}” is inconsistent.`);
    }

    entries.push({ path: safePath, method, flags, crc, compressedSize, uncompressedSize, localOffset });
    position = next;
  }
  const totalExtracted = entries.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
  if (totalExtracted > PROJECT_IMPORT_LIMITS.maxExtractedBytes) {
    throw new ProjectImportError('too-large', `The archive expands to ${totalExtracted} bytes; the limit is ${PROJECT_IMPORT_LIMITS.maxExtractedBytes}.`);
  }
  return entries;
}

async function inflateRaw(compressed: Uint8Array, expectedBytes: number, path: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new ProjectImportError('unsupported-compression', 'This browser cannot decompress deflate ZIP entries. Use a stored project archive.');
  }
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch (error) {
    throw new ProjectImportError('invalid-entry', `The compressed entry “${path}” could not be read.`, { cause: error });
  }
  const reader = stream.readable.getReader();
  const writer = stream.writable.getWriter();
  const writing = (async () => {
    try {
      await writer.write(compressed as Uint8Array<ArrayBuffer>);
      await writer.close();
    } catch {
      // The reader reports decompression errors with the path and code below.
    }
  })();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > expectedBytes) {
        await reader.cancel();
        throw new ProjectImportError('invalid-entry', `The compressed entry “${path}” expands beyond its declared size.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    await writer.abort().catch(() => {});
    if (error instanceof ProjectImportError) throw error;
    throw new ProjectImportError('invalid-entry', `The compressed entry “${path}” is corrupt.`, { cause: error });
  }
  await writing;
  if (total !== expectedBytes) {
    throw new ProjectImportError('invalid-entry', `The compressed entry “${path}” does not match its declared size.`);
  }
  return concat(chunks, total);
}

async function readEntry(bytes: Uint8Array, entry: CentralEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLength = view.getUint16(entry.localOffset + 26, true);
  const extraLength = view.getUint16(entry.localOffset + 28, true);
  const dataStart = entry.localOffset + 30 + nameLength + extraLength;
  const compressed = bytes.slice(dataStart, dataStart + entry.compressedSize);
  const content = entry.method === 0
    ? compressed
    : await inflateRaw(compressed, entry.uncompressedSize, entry.path);
  if (content.length !== entry.uncompressedSize) {
    throw new ProjectImportError('invalid-entry', `The extracted size for “${entry.path}” is inconsistent.`);
  }
  if (crc32(content) !== entry.crc) {
    throw new ProjectImportError('crc-mismatch', `The checksum for “${entry.path}” does not match the archive.`);
  }
  return content;
}

function decodeText(bytes: Uint8Array, path: string): string {
  try {
    return utf8.decode(bytes);
  } catch (error) {
    throw new ProjectImportError('invalid-utf8', `“${path}” is not valid UTF-8 text.`, { cause: error });
  }
}

function extractThemeName(css: string): string {
  const match = /@theme\s+([^\s*;/]+)/.exec(css);
  return match?.[1]?.trim() ?? '';
}

function collectRelativeImageReferences(markdown: string): string[] {
  const found = new Set<string>();
  const pattern = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
  for (const match of markdown.matchAll(pattern)) {
    let value = (match[1] ?? match[2] ?? '').trim();
    if (!value || value.startsWith('#') || value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) continue;
    value = value.split(/[?#]/, 1)[0];
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep the literal path for a malformed percent escape.
    }
    value = value.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '').replace(/\/+/g, '/');
    if (value) found.add(value);
  }
  return [...found].sort();
}

function folderRelativePath(file: ProjectFolderFile): string {
  const root = file.webkitRelativePath
    ? file.webkitRelativePath.replace(/\\/g, '/')
    : file.name;
  const parts = root.split('/').filter(Boolean);
  if (file.webkitRelativePath && parts.length > 1) parts.shift();
  return parts.join('/');
}

function isProjectFolderCandidate(path: string): boolean {
  const lower = path.toLowerCase();
  if (projectAssetMimeType(path)) return true;
  if (!path.includes('/')) return lower.endsWith('.md') || lower.endsWith('.css') || lower === 'manifest.json';
  if (/^themes?\/[^/]+\.css$/i.test(path)) return true;
  return lower === '.vscode/settings.json' || lower === 'manifest.json';
}

/**
 * Read a browser-selected project folder into a stored ZIP and reuse the same
 * preview, bounds and safety checks as an imported project archive. Only
 * project-relevant paths are read; unrelated files (for example node_modules
 * or .git) are never loaded into memory.
 */
export async function inspectAuthoringProjectFolder(files: readonly ProjectFolderFile[]): Promise<PreparedProjectImport> {
  const firstPath = files[0]?.webkitRelativePath?.replace(/\\/g, '/').split('/').filter(Boolean)[0];
  const fileName = firstPath ? `${firstPath} (folder)` : 'Selected project folder';
  const selected: { path: string; file: ProjectFolderFile }[] = [];
  let totalBytes = 0;
  for (const file of files) {
    const path = folderRelativePath(file);
    if (!path || !isProjectFolderCandidate(path)) continue;
    try {
      normalizeProjectArchivePath(path);
    } catch (error) {
      throw new ProjectImportError('invalid-path', error instanceof Error ? error.message : 'The selected folder contains an unsafe path.');
    }
    if (selected.length >= PROJECT_IMPORT_LIMITS.maxEntries) {
      throw new ProjectImportError('too-large', `The folder contains more than ${PROJECT_IMPORT_LIMITS.maxEntries} project files.`);
    }
    totalBytes += file.size;
    if (totalBytes > PROJECT_IMPORT_LIMITS.maxArchiveBytes) {
      throw new ProjectImportError('too-large', `The selected project files exceed the ${PROJECT_IMPORT_LIMITS.maxArchiveBytes}-byte archive limit.`);
    }
    selected.push({ path, file });
  }
  if (selected.length === 0) {
    throw new ProjectImportError('missing-deck', 'The selected folder does not contain a project Markdown, theme or asset file.');
  }
  const entries = await Promise.all(selected.map(async entry => ({
    path: entry.path,
    bytes: new Uint8Array(await entry.file.arrayBuffer()),
  })));
  const archive = createStoredZip(entries);
  if (archive.length > PROJECT_IMPORT_LIMITS.maxArchiveBytes) {
    throw new ProjectImportError('too-large', `The selected project folder exceeds the ${PROJECT_IMPORT_LIMITS.maxArchiveBytes}-byte archive limit.`);
  }
  return inspectAuthoringProject(archive, fileName);
}

/**
 * Read and validate an editable project ZIP without mutating the app, theme
 * registry or source. Returns exact Markdown, validated local theme CSS and
 * assets. Theme CSS may reference relative project assets; every such
 * reference must resolve to an asset included in the archive.
 */
export async function inspectAuthoringProject(bytes: Uint8Array, fileName: string): Promise<PreparedProjectImport> {
  if (bytes.length > PROJECT_IMPORT_LIMITS.maxArchiveBytes) {
    throw new ProjectImportError('too-large', `The ZIP is larger than the ${PROJECT_IMPORT_LIMITS.maxArchiveBytes}-byte archive limit.`);
  }
  const entries = readCentralEntries(bytes);
  const mdEntries = entries.filter(entry => !entry.path.includes('/') && /\.md$/i.test(entry.path) && entry.path.toLowerCase() !== 'readme.md');
  const deckEntry = entries.find(entry => entry.path === 'deck.md') ?? (mdEntries.length === 1 ? mdEntries[0] : null);
  if (!deckEntry) {
    throw new ProjectImportError('missing-deck', 'The archive must contain deck.md or one other root Markdown deck file.');
  }
  const ignoredFiles = entries
    .filter(entry => entry !== deckEntry
      && !entry.path.toLowerCase().endsWith('.md')
      && !entry.path.toLowerCase().endsWith('.css')
      && !projectAssetMimeType(entry.path))
    .map(entry => entry.path)
    .sort();
  const rootMarkdown = entries.filter(entry => entry !== deckEntry
    && !entry.path.includes('/')
    && /\.md$/i.test(entry.path)
    && entry.path.toLowerCase() !== 'readme.md');
  const extraMarkdown = rootMarkdown.map(entry => entry.path).sort();

  const deckBytes = await readEntry(bytes, deckEntry);
  if (deckBytes.length > MAX_DECK_BYTES) {
    throw new ProjectImportError('deck-too-large', `“${deckEntry.path}” is ${deckBytes.length} bytes; the deck import limit is ${MAX_DECK_BYTES} bytes.`);
  }
  const markdown = decodeText(deckBytes, deckEntry.path);

  const assetEntries = entries.filter(entry => projectAssetMimeType(entry.path));
  const assetPaths = new Set(assetEntries.map(entry => entry.path.toLowerCase()));
  const assetBases = new Set(assetEntries.map(entry => (entry.path.split('/').pop() ?? entry.path).toLowerCase()));

  const themeEntries = entries.filter(entry => /(?:^|\/)themes?\/[^/]+\.css$/i.test(entry.path) || (!entry.path.includes('/') && /\.css$/i.test(entry.path)));
  const themes: ImportedTheme[] = [];
  for (const entry of themeEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const themeBytes = await readEntry(bytes, entry);
    if (themeBytes.length > MAX_LOCAL_THEME_BYTES) {
      throw new ProjectImportError('theme-too-large', `“${entry.path}” is ${themeBytes.length} bytes; the local theme limit is ${MAX_LOCAL_THEME_BYTES} bytes.`);
    }
    const css = decodeText(themeBytes, entry.path);
    const scan = scanThemeCss(css);
    const assetReferences = scan.localAssetReferences.length
      ? collectThemeAssetReferences(css, entry.path)
      : { paths: [], invalid: [] };
    const missingAssets = assetReferences.paths.filter(reference => !assetPaths.has(reference.toLowerCase()));
    const problems = [
      ...scan.forbiddenConstructs,
      ...scan.remoteReferences.map(reference => `remote reference ${reference}`),
      ...assetReferences.invalid.map(reference => `invalid local asset reference ${reference}`),
      ...missingAssets.map(reference => `missing local asset ${reference}`),
    ];
    if (problems.length > 0) {
      throw new ProjectImportError('theme-invalid', `“${entry.path}” cannot be registered: ${problems.join('; ')}.`);
    }
    themes.push({ path: entry.path, name: extractThemeName(css), css, bytes: themeBytes.length });
  }

  const assets: ImportedAsset[] = [];
  let totalAssetBytes = 0;
  for (const entry of assetEntries) {
    const mimeType = projectAssetMimeType(entry.path);
    if (!mimeType) continue;
    if (entry.uncompressedSize > PROJECT_LIMITS.maxFileBytes) {
      throw new ProjectImportError('asset-too-large', `“${entry.path}” is larger than the ${PROJECT_LIMITS.maxFileBytes}-byte project asset limit.`);
    }
    totalAssetBytes += entry.uncompressedSize;
    if (totalAssetBytes > PROJECT_LIMITS.maxTotalBytes) {
      throw new ProjectImportError('asset-too-large', `The project assets exceed the ${PROJECT_LIMITS.maxTotalBytes}-byte total asset limit.`);
    }
    const content = await readEntry(bytes, entry);
    assets.push({ path: entry.path, bytes: content, mimeType });
  }
  assets.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const warnings: string[] = [];
  const references = collectRelativeImageReferences(markdown);
  const unresolved = references.filter(reference => {
    const normalized = reference.toLowerCase();
    return !assetPaths.has(normalized) && !assetBases.has((normalized.split('/').pop() ?? normalized));
  });
  if (unresolved.length > 0) {
    warnings.push(`Relative image references without a matching archive asset were left as written: ${unresolved.join(', ')}.`);
  }
  if (extraMarkdown.length > 0) {
    warnings.push(`Other root Markdown files were not imported: ${extraMarkdown.join(', ')}.`);
  }
  if (ignoredFiles.length > 0) {
    warnings.push(`Files outside the project import set were ignored: ${ignoredFiles.join(', ')}.`);
  }

  return {
    fileName,
    deckPath: deckEntry.path,
    markdown,
    bytes: deckBytes.length,
    themes,
    assets,
    ignoredFiles,
    warnings,
  };
}
