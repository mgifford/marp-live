import { exportFileName, safeExportStem } from './export-names';
import { collectThemeAssetReferences, normalizeThemeSourcePath } from './theme-css';
import { createStoredZip } from './zip';

export const PROJECT_ARCHIVE_FORMAT = 'marp-live-project';
export const PROJECT_ARCHIVE_VERSION = 1;
export const PROJECT_LIMITS = {
  maxFiles: 100,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
} as const;

export const PROJECT_ASSET_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.avif,.svg,.woff,.woff2,.ttf,.otf,.mp4,.webm,.mp3,.wav,.ogg';

export type ProjectArchiveErrorCode =
  | 'unsupported-asset'
  | 'too-many-assets'
  | 'asset-too-large'
  | 'total-too-large'
  | 'invalid-path'
  | 'duplicate-path'
  | 'ambiguous-asset'
  | 'empty-theme'
  | 'invalid-theme-reference';

export class ProjectArchiveError extends Error {
  readonly code: ProjectArchiveErrorCode;
  constructor(code: ProjectArchiveErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ProjectArchiveError';
    this.code = code;
  }
}

export interface ProjectThemeInput {
  name: string;
  css: string;
  sourcePath?: string | null;
  author?: string | null;
  license?: string | null;
  imports?: readonly string[];
}

export interface ProjectAssetInput {
  /** A browser file name, or an explicit safe relative path. */
  name: string;
  bytes: Uint8Array;
  /** Optional explicit path for a folder import or caller that already knows the project layout. */
  path?: string;
}

export interface AuthoringProjectInput {
  markdown: string;
  title?: string;
  date?: string;
  themeName?: string;
  themes?: readonly ProjectThemeInput[];
  assets?: readonly ProjectAssetInput[];
}

export interface ProjectThemeArtifact {
  name: string;
  path: string;
  bytes: number;
  sha256: string;
  author: string | null;
  license: string | null;
}

export interface ProjectAssetArtifact {
  path: string;
  bytes: number;
  sha256: string;
  mimeType: string;
}

export interface ProjectManifest {
  format: typeof PROJECT_ARCHIVE_FORMAT;
  version: typeof PROJECT_ARCHIVE_VERSION;
  scope: 'authoring';
  sourcePath: 'deck.md';
  sourceBytes: number;
  sourceSha256: string;
  themeName: string;
  themePaths: ProjectThemeArtifact[];
  themeWarning: string | null;
  assets: ProjectAssetArtifact[];
  unbundledReferences: string[];
  generatedFiles: string[];
  privacy: string;
}

export interface AuthoringProjectResult {
  bytes: Uint8Array;
  manifest: ProjectManifest;
  filename: string;
  files: string[];
}

const encoder = new TextEncoder();

const ASSET_MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

const BUILTIN_THEMES = new Set(['default', 'gaia', 'uncover']);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(dot + 1).toLowerCase() : '';
}

/** Normalize and validate a portable relative path for a project archive. */
export function normalizeProjectArchivePath(raw: string): string {
  if (!raw || [...raw].some(character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  })) {
    throw new ProjectArchiveError('invalid-path', 'An asset path contains control characters or is empty.');
  }
  const value = raw.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+/g, '/');
  if (!value || value.startsWith('/') || /^[a-z]:/i.test(value) || value.endsWith('/')) {
    throw new ProjectArchiveError('invalid-path', `The asset path “${raw}” must be a relative file path.`);
  }
  const segments = value.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..'
    || /[<>:"|?*]/.test(segment) || /[. ]$/.test(segment)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(segment))) {
    throw new ProjectArchiveError('invalid-path', `The asset path “${raw}” is not a safe portable relative path.`);
  }
  if (value.length > 240) {
    throw new ProjectArchiveError('invalid-path', `The asset path “${raw}” is longer than 240 characters.`);
  }
  return value;
}

/** Return the allowlisted MIME type for a project asset path, or null. */
export function projectAssetMimeType(path: string): string | null {
  return ASSET_MIME_TYPES[extensionOf(path)] ?? null;
}

function normalizeReference(raw: string): string | null {
  let value = raw.trim();
  if (!value || value.startsWith('#') || value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  value = value.split(/[?#]/, 1)[0];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the literal path when a percent sequence is malformed.
  }
  value = value.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+/g, '/');
  return value || null;
}

function collectRelativeReferences(markdown: string): string[] {
  const found = new Set<string>();
  const add = (raw: string): void => {
    const normalized = normalizeReference(raw);
    if (normalized) found.add(normalized);
  };
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g)) {
    add(match[1] ?? match[2] ?? '');
  }
  for (const match of markdown.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    add(match[1]);
  }
  return [...found].sort();
}

function themeClosure(themeName: string, themes: readonly ProjectThemeInput[]): ProjectThemeInput[] {
  const byName = new Map(themes.map(theme => [theme.name, theme]));
  const root = byName.get(themeName);
  if (!root) return [];
  const ordered: ProjectThemeInput[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (theme: ProjectThemeInput): void => {
    if (visited.has(theme.name) || visiting.has(theme.name)) return;
    visiting.add(theme.name);
    for (const imported of theme.imports ?? []) {
      const dependency = byName.get(imported);
      if (dependency) visit(dependency);
    }
    visiting.delete(theme.name);
    visited.add(theme.name);
    ordered.push(theme);
  };
  visit(root);
  return ordered;
}

function themeFilePaths(themes: readonly ProjectThemeInput[]): Map<string, string> {
  const used = new Set<string>();
  const paths = new Map<string, string>();
  const unique = (preferred: string): string => {
    const directory = preferred.slice(0, preferred.lastIndexOf('/') + 1);
    const base = preferred.slice(directory.length).replace(/\.css$/i, '');
    let candidate = preferred;
    for (let suffix = 2; used.has(candidate.toLowerCase()); suffix += 1) {
      candidate = `${directory}${base}-${suffix}.css`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
  for (const theme of themes) {
    const preserved = theme.sourcePath ? normalizeThemeSourcePath(theme.sourcePath) : null;
    const preferred = preserved ?? `themes/${safeExportStem(theme.name, '')}.css`;
    paths.set(theme.name, unique(preferred));
  }
  return paths;
}

async function prepareAssets(
  markdown: string,
  assets: readonly ProjectAssetInput[],
  themeReferences: readonly string[] = [],
): Promise<{ prepared: ProjectAssetArtifact[]; contents: Map<string, Uint8Array>; references: string[] }> {
  if (assets.length > PROJECT_LIMITS.maxFiles) {
    throw new ProjectArchiveError('too-many-assets', `Select at most ${PROJECT_LIMITS.maxFiles} local assets for one project archive.`);
  }
  const references = [...new Set([...collectRelativeReferences(markdown), ...themeReferences])].sort();
  const referencesByBase = new Map<string, Set<string>>();
  for (const reference of references) {
    const base = reference.split('/').pop() ?? '';
    const paths = referencesByBase.get(base) ?? new Set<string>();
    paths.add(reference);
    referencesByBase.set(base, paths);
  }

  const used = new Map<string, string>();
  const contents = new Map<string, Uint8Array>();
  const prepared: ProjectAssetArtifact[] = [];
  let totalBytes = 0;

  for (const asset of assets) {
    if (asset.bytes.length > PROJECT_LIMITS.maxFileBytes) {
      throw new ProjectArchiveError(
        'asset-too-large',
        `“${asset.name}” is ${asset.bytes.length} bytes; each project asset is limited to ${PROJECT_LIMITS.maxFileBytes} bytes.`,
      );
    }
    totalBytes += asset.bytes.length;
    if (totalBytes > PROJECT_LIMITS.maxTotalBytes) {
      throw new ProjectArchiveError(
        'total-too-large',
        `The selected assets exceed the ${PROJECT_LIMITS.maxTotalBytes}-byte total project asset limit.`,
      );
    }

    const requested = asset.path ?? asset.name;
    const safeRequested = normalizeProjectArchivePath(requested);
    const mimeType = projectAssetMimeType(safeRequested);
    if (!mimeType) {
      throw new ProjectArchiveError(
        'unsupported-asset',
        `“${asset.name}” is not a supported image, font, audio or video asset. Themes, scripts, HTML and config are generated separately.`,
      );
    }

    let target: string;
    if (safeRequested.includes('/')) {
      target = safeRequested;
    } else {
      const matches = referencesByBase.get(safeRequested);
      if (matches && matches.size > 1) {
        throw new ProjectArchiveError(
          'ambiguous-asset',
          `“${asset.name}” matches more than one relative asset path (${[...matches].join(', ')}). The archive does not guess; use one referenced path for that basename or add the asset manually after export.`,
        );
      }
      target = matches ? [...matches][0] : `assets/${safeRequested}`;
    }

    const key = target.toLowerCase();
    const previous = used.get(key);
    if (previous) {
      throw new ProjectArchiveError(
        'duplicate-path',
        `“${asset.name}” would use the same project path as “${previous}” (${target}).`,
      );
    }
    used.set(key, asset.name);
    contents.set(target, asset.bytes);
    prepared.push({
      path: target,
      bytes: asset.bytes.length,
      sha256: await sha256Hex(asset.bytes),
      mimeType,
    });
  }

  prepared.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { prepared, contents, references };
}

function buildReadme(
  themePaths: ProjectThemeArtifact[],
  assetPaths: string[],
  themesUnderThemesDirectory = true,
): string {
  const html = 'npx @marp-team/marp-cli@4.5.1 -- deck.md';
  const pdf = 'npx @marp-team/marp-cli@4.5.1 --pdf --allow-local-files -- deck.md';
  const pptx = 'npx @marp-team/marp-cli@4.5.1 --pptx --allow-local-files -- deck.md';
  const themeListLabel = themesUnderThemesDirectory
    ? 'The active local theme and its local dependencies are in `themes/`:'
    : 'The active local theme and its local dependencies are included at these project-relative paths:';
  const themeSetDescription = themesUnderThemesDirectory
    ? '`themeSet: ./themes`'
    : '`themeSet` listing the included theme file paths';
  const themeSetFallback = themesUnderThemesDirectory
    ? 'add `--theme-set ./themes` explicitly'
    : 'pass the included theme file paths to `--theme-set` explicitly';
  const themeSection = themePaths.length > 0
    ? `\n## Local themes\n\n${themeListLabel}\n\n${themePaths.map(theme => `- \`${theme.path}\` (${theme.name})`).join('\n')}\n\nTheme CSS is copied byte-for-byte. Relative \`url()\` image and font references in theme CSS are resolved against the included project assets; missing theme assets are listed in \`manifest.json\` and are never fetched. The included \`.marprc.yml\` sets ${themeSetDescription} and \`html: false\` for Marp CLI, which loads it automatically from this folder. The included \`.vscode/settings.json\` registers these paths for Marp for VS Code. Built-in Marp themes are not copied. If you pass \`--no-config-file\`, ${themeSetFallback}.\n`
    : '\n## Themes\n\nThe active theme is a built-in Marp theme (or no local theme was registered), so no theme CSS was copied. The included `.marprc.yml` still sets `html: false` for Marp CLI.\n';
  const assetSection = assetPaths.length > 0
    ? `\n## Local assets\n\nThe following project assets are included at their project-relative paths:\n\n${assetPaths.map(path => `- \`${path}\``).join('\n')}\n`
    : '\n## Local assets\n\nNo local assets were included. Relative image or theme asset references remain unresolved until you add those files.\n';
  return `# Marp authoring project

This archive was generated by Marp Live as an **editable authoring project**. \`deck.md\` is the exact Markdown source; it was not projected or rewritten.

## Privacy

The exact source can contain speaker notes, resources, presentation scripts, private comments and unlabelled comments. Treat this archive as private authoring material. For public distribution, create the separate audience/public bundle in Marp Live and review its manifest before sharing.

## Standard tools

Open this folder in VS Code with Marp for VS Code, or use the official Marp CLI. The commands below pin Marp CLI 4.5.1 and rely on the included \`.marprc.yml\` being loaded automatically from this folder; use a reviewed version if you choose to update it.

Marp Live renders with **Marp Core 5.1.0**. Marp CLI 4.5.1 normally bundles a Marp Core 4.x engine, so the commands below use that v4 engine unless this project also has a local Core v5 install. Installing \`@marp-team/marp-core@5.1.0\` locally makes the CLI resolve Core's \`full\` entrypoint when available; that entrypoint has a different plugin set from Marp Live's curated MathJax + Shiki setup (for example, it can register a different Mermaid renderer) and needs its matching optional plugin peers. Check the banner from \`npx @marp-team/marp-cli@4.5.1 --version\` and verify output when parser or plugin parity matters. Marp Live's audience HTML and handout exports already use the v5 renderer. See the [Marp Live v5 migration guide](https://github.com/mgifford/marp-live/blob/main/docs/marp-v5-migration.md) for the exact CLI v5 setup and limits.

Convert to HTML (the CLI's default output, with no arbitrary HTML enabled):

\`\`\`sh
${html}
\`\`\`

Create a PDF or PPTX (browser-based conversion; only use \`--allow-local-files\` for a trusted project):

\`\`\`sh
${pdf}
${pptx}
\`\`\`

The CLI may need a supported browser for PDF/PPTX conversion. \`--pptx-editable\` is upstream experimental and is not enabled by this archive. See the official Marp CLI documentation for your installed version.

For VS Code, open the project folder as the workspace. Marp for VS Code reads the local theme paths from \`.vscode/settings.json\`. This project does not enable arbitrary HTML, local-file access or an untrusted runtime plugin.

## GitHub Pages

If you publish an HTML build, publish only the generated public output directory and copy the referenced local assets next to it. Do not publish \`deck.md\`, this README or other source files when they contain private notes. Remember that a public GitHub repository may still expose committed source, so separate public output from private authoring source.
${themeSection}${assetSection}
## Archive contents

- \`deck.md\` — exact Markdown source
- ${themePaths.length > 0 ? (themesUnderThemesDirectory ? '`themes/` — active local theme CSS closure' : 'Included theme CSS paths — active local theme CSS closure') : 'No external theme CSS'}
- \`.marprc.yml\` — safe Marp CLI config (${themePaths.length > 0 ? 'themeSet + ' : ''}html: false)
- \`README.md\` — this handoff note
- \`manifest.json\` — source, theme and asset checksums
${assetPaths.length > 0 ? '- \`assets/...\` (or other selected relative paths) — local media and fonts' : '- No selected local assets'}
${themePaths.length > 0 ? '- `.vscode/settings.json` — local theme registration for Marp for VS Code' : '- No `.vscode/settings.json` (no local themes to register)'}
`;
}

/**
 * Build an editable authoring project distinct from the public audience bundle.
 * The exact Markdown is preserved byte-for-byte, including speaker notes and
 * private comments. Only selected safe assets and the active local theme closure
 * are added; remote references are never fetched.
 */
export async function buildAuthoringProject(input: AuthoringProjectInput): Promise<AuthoringProjectResult> {
  const markdownBytes = encoder.encode(input.markdown);
  const themeName = input.themeName?.trim() || 'default';
  const requestedThemes = input.themes ?? [];
  const themes = themeClosure(themeName, requestedThemes);
  const pathsByTheme = themeFilePaths(themes);
  const themeArtifacts: ProjectThemeArtifact[] = [];
  const themeContents = new Map<string, Uint8Array>();

  for (const theme of themes) {
    if (!theme.css.trim()) {
      throw new ProjectArchiveError('empty-theme', `The local theme “${theme.name}” has no CSS to include.`);
    }
    const path = pathsByTheme.get(theme.name);
    if (!path) continue;
    const bytes = encoder.encode(theme.css);
    themeContents.set(path, bytes);
    themeArtifacts.push({
      name: theme.name,
      path,
      bytes: bytes.length,
      sha256: await sha256Hex(bytes),
      author: theme.author ?? null,
      license: theme.license ?? null,
    });
  }

  const themeReferences = new Set<string>();
  for (const theme of themes) {
    const path = pathsByTheme.get(theme.name);
    if (!path) continue;
    const references = collectThemeAssetReferences(theme.css, path);
    if (references.invalid.length > 0) {
      throw new ProjectArchiveError(
        'invalid-theme-reference',
        `The theme “${theme.name}” has an invalid local asset reference: ${references.invalid.join(', ')}.`,
      );
    }
    for (const reference of references.paths) themeReferences.add(reference);
  }

  themeArtifacts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const allThemesUnderThemesDirectory = themeArtifacts.length > 0
    && themeArtifacts.every(theme => theme.path.toLowerCase().startsWith('themes/'));
  const { prepared: assets, contents: assetContents, references } = await prepareAssets(
    input.markdown,
    input.assets ?? [],
    [...themeReferences],
  );
  const assetPathSet = new Set(assets.map(asset => asset.path.toLowerCase()));
  const unbundledReferences = references.filter(reference => !assetPathSet.has(reference.toLowerCase()));
  const activeThemeIsLocal = themes.some(theme => theme.name === themeName);
  const themeWarning = activeThemeIsLocal || BUILTIN_THEMES.has(themeName)
    ? null
    : `The active theme “${themeName}” is not registered locally in this browser; no local theme CSS was included.`;

  const readme = buildReadme(themeArtifacts, assets.map(asset => asset.path), allThemesUnderThemesDirectory);
  const files = new Map<string, Uint8Array>();
  files.set('deck.md', markdownBytes);
  for (const [path, bytes] of themeContents) files.set(path, bytes);
  for (const [path, bytes] of assetContents) files.set(path, bytes);
  files.set('README.md', encoder.encode(readme));

  const generatedFiles = ['README.md'];
  const themeSetConfig = themeArtifacts.length === 0
    ? ''
    : allThemesUnderThemesDirectory
      ? 'themeSet: ./themes\n'
      : `themeSet:\n${themeArtifacts.map(theme => `  - ${JSON.stringify(`./${theme.path}`)}`).join('\n')}\n`;
  const marpConfig = `${themeSetConfig}html: false\n`;
  files.set('.marprc.yml', encoder.encode(marpConfig));
  generatedFiles.push('.marprc.yml');
  if (themeArtifacts.length > 0) {
    const settings = `${JSON.stringify({
      'markdown.marp.themes': themeArtifacts.map(theme => `./${theme.path}`),
    }, null, 2)}\n`;
    files.set('.vscode/settings.json', encoder.encode(settings));
    generatedFiles.push('.vscode/settings.json');
  }

  const manifest: ProjectManifest = {
    format: PROJECT_ARCHIVE_FORMAT,
    version: PROJECT_ARCHIVE_VERSION,
    scope: 'authoring',
    sourcePath: 'deck.md',
    sourceBytes: markdownBytes.length,
    sourceSha256: await sha256Hex(markdownBytes),
    themeName,
    themePaths: themeArtifacts,
    themeWarning,
    assets,
    unbundledReferences,
    generatedFiles: [...generatedFiles, 'manifest.json'].sort(),
    privacy: 'Exact Markdown source is included, including speaker notes, resources, scripts and private or unlabelled comments. This archive is for authoring and is not a public distribution artifact.',
  };

  const entries: { path: string; bytes: Uint8Array }[] = [];
  for (const [path, bytes] of files) entries.push({ path, bytes });
  entries.push({ path: 'manifest.json', bytes: encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`) });

  return {
    bytes: createStoredZip(entries),
    manifest,
    filename: exportFileName(input.title ?? '', input.date ?? '', 'zip', 'project'),
    files: entries.map(entry => entry.path).sort(),
  };
}
