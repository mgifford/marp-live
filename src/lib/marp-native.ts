import type { DeckToken } from './deck';
import {
  MAX_LOCAL_THEME_BYTES,
  collectThemeAssetReferences,
  normalizeThemeSourcePath,
  rewriteThemeAssetUrls,
  scanThemeCss,
} from './theme-css';

type MarpCore = typeof import('@marp-team/marp-core').default;
type MarpInstance = InstanceType<MarpCore>;
type MarpThemeLike = {
  name: string;
  width?: string;
  height?: string;
  widthPixel?: number;
  heightPixel?: number;
  meta?: Readonly<Record<string, unknown>>;
  importRules?: { value: string }[];
};

let marpClass: MarpCore | null = null;

async function getMarpClass(): Promise<MarpCore> {
  if (marpClass) return marpClass;
  try {
    const marpModule = await import('@marp-team/marp-core');
    marpClass = (marpModule.Marp || marpModule.default || marpModule) as MarpCore;
    return marpClass;
  } catch (error) {
    console.error('Failed to load Marp Core:', error);
    throw new Error('Failed to load Marp Core', { cause: error });
  }
}

function createMarp(Marp: MarpCore): MarpInstance {
  return new Marp({
    html: false,
    script: false,
    emoji: { shortcode: true, unicode: true },
  });
}

type MarkdownToken = { type?: string; info?: string; children?: MarkdownToken[] };

/**
 * Marp Core v5 highlights only fenced code with a language, so inspect the
 * real Markdown tokens instead of guessing from lines. This also finds fences
 * nested in lists or block quotes, and avoids loading Shiki for unlabeled,
 * indented or Mermaid-only code.
 */
function shouldLoadShiki(marp: MarpInstance, markdown: string): boolean {
  const tokens = marp.markdown.parse(markdown, {}) as MarkdownToken[];
  const stack = [...tokens];
  while (stack.length) {
    const token = stack.pop();
    if (!token) continue;
    if (token.type === 'fence') {
      const language = (token.info ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      if (language && language !== 'mermaid') return true;
    }
    if (token.children?.length) stack.push(...token.children);
  }
  return false;
}

async function createRenderMarp(
  Marp: MarpCore,
  markdown: string,
  projectAssets?: ReadonlyMap<string, string>,
): Promise<MarpInstance> {
  const marp = createMarp(Marp);
  const mathjax = await import('@marp-team/marp-core/plugins/mathjax');
  marp.use(mathjax.default());
  if (shouldLoadShiki(marp, markdown)) {
    const shiki = await import('@marp-team/marp-core/plugins/shiki');
    marp.use(shiki.default());
  }
  applyLocalThemes(marp, projectAssets);
  return marp;
}

function parsePixels(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseThemeSizes(value: unknown): { name: string; width: number; height: number }[] {
  const entries = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return entries.flatMap(entry => {
    if (typeof entry !== 'string') return [];
    const [name, width, height] = entry.trim().split(/\s+/);
    const widthPx = parsePixels(width);
    const heightPx = parsePixels(height);
    return name && widthPx > 0 && heightPx > 0 ? [{ name, width: widthPx, height: heightPx }] : [];
  });
}

export interface MarpThemeSummary {
  name: string;
  width: number;
  height: number;
  sizes: { name: string; width: number; height: number }[];
  origin?: 'builtin' | 'local';
}

export interface NativeMarpRender {
  html: string;
  css: string;
  comments: string[][];
  slideTokens: DeckToken[][];
}

export type LocalThemeErrorCode =
  | 'empty'
  | 'oversize'
  | 'forbidden-css'
  | 'remote-reference'
  | 'local-asset-reference'
  | 'invalid-source-path'
  | 'invalid-theme'
  | 'duplicate-name'
  | 'unknown-import'
  | 'theme-in-use';

export class LocalThemeError extends Error {
  readonly code: LocalThemeErrorCode;
  readonly details: string[];

  constructor(code: LocalThemeErrorCode, message: string, details: string[] = [], options?: ErrorOptions) {
    super(message, options);
    this.name = 'LocalThemeError';
    this.code = code;
    this.details = [...details];
  }
}

export interface LocalThemeRecord {
  name: string;
  css: string;
  bytes: number;
  sourceName: string | null;
  sourcePath: string | null;
  author: string | null;
  license: string | null;
  imports: string[];
  width: number;
  height: number;
  sizes: { name: string; width: number; height: number }[];
  warnings: string[];
}

const localThemes = new Map<string, LocalThemeRecord>();
let themeCatalog: MarpThemeSummary[] | null = null;
const EMPTY_PROJECT_ASSETS: ReadonlyMap<string, string> = new Map();

function applyLocalThemes(
  marp: MarpInstance,
  projectAssets: ReadonlyMap<string, string> = EMPTY_PROJECT_ASSETS,
): void {
  for (const theme of localThemes.values()) {
    const css = theme.sourcePath
      ? rewriteThemeAssetUrls(theme.css, theme.sourcePath, projectAssets)
      : theme.css;
    marp.themeSet.add(css);
  }
}

function summarizeThemes(marp: MarpInstance): MarpThemeSummary[] {
  const entries = [...marp.themeSet.themes()] as unknown as MarpThemeLike[];
  const byName = new Map(entries.map(theme => [theme.name, theme]));
  const localNames = new Set(localThemes.keys());
  const memo = new Map<string, MarpThemeSummary>();
  const visiting = new Set<string>();

  const summarize = (theme: MarpThemeLike): MarpThemeSummary => {
    const cached = memo.get(theme.name);
    if (cached) return cached;
    const origin = localNames.has(theme.name) ? 'local' as const : 'builtin' as const;
    if (visiting.has(theme.name)) {
      return { name: theme.name, width: 0, height: 0, sizes: [], origin };
    }
    visiting.add(theme.name);
    let width = theme.widthPixel ?? parsePixels(theme.width);
    let height = theme.heightPixel ?? parsePixels(theme.height);
    let sizes = parseThemeSizes(theme.meta?.size);
    if (!width || !height || !sizes.length) {
      for (const rule of theme.importRules ?? []) {
        const imported = byName.get(rule.value);
        if (!imported || imported === theme) continue;
        const inherited = summarize(imported);
        if (!width && inherited.width) width = inherited.width;
        if (!height && inherited.height) height = inherited.height;
        if (!sizes.length && inherited.sizes.length) sizes = inherited.sizes.map(size => ({ ...size }));
      }
    }
    if (!width && sizes.length) width = sizes[0].width;
    if (!height && sizes.length) height = sizes[0].height;
    visiting.delete(theme.name);
    const summary: MarpThemeSummary = { name: theme.name, width, height, sizes, origin };
    memo.set(theme.name, summary);
    return summary;
  };

  return entries.map(summarize);
}

function metadataText(value: unknown): string | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
}

/** Single typed boundary around official Marp Core. No DOM or review policy belongs here. */
export async function renderNativeMarp(
  markdown: string,
  options: { projectAssets?: ReadonlyMap<string, string> } = {},
): Promise<NativeMarpRender> {
  const Marp = await getMarpClass();
  const marp = await createRenderMarp(Marp, markdown, options.projectAssets);
  const result = marp.render(markdown);
  const slideTokens = (marp as unknown as { lastSlideTokens?: DeckToken[][] }).lastSlideTokens ?? [];
  return { html: result.html, css: result.css, comments: result.comments, slideTokens };
}

/** Theme and size information read directly from the Marp renderer, not a hardcoded list. */
export async function getMarpThemeCatalog(): Promise<MarpThemeSummary[]> {
  if (themeCatalog) return themeCatalog;
  const Marp = await getMarpClass();
  const marp = createMarp(Marp);
  applyLocalThemes(marp);
  themeCatalog = summarizeThemes(marp);
  return themeCatalog;
}

/**
 * Validate and register one local theme for this browser session. Standalone
 * themes must be self-contained; project themes may carry a source path and
 * resolve their relative assets against the current project asset set.
 * Marp Core's ThemeSet remains the authoritative parser/registry.
 */
export async function registerLocalTheme(
  css: string,
  options: { sourceName?: string; sourcePath?: string } = {},
): Promise<LocalThemeRecord> {
  if (!css.trim()) {
    throw new LocalThemeError('empty', 'The theme CSS file is empty.');
  }
  const bytes = new TextEncoder().encode(css).length;
  if (bytes > MAX_LOCAL_THEME_BYTES) {
    throw new LocalThemeError(
      'oversize',
      `The theme CSS is ${bytes} bytes; the limit is ${MAX_LOCAL_THEME_BYTES} bytes.`,
      [String(bytes), String(MAX_LOCAL_THEME_BYTES)],
    );
  }
  const scan = scanThemeCss(css);
  if (scan.forbiddenConstructs.length) {
    throw new LocalThemeError(
      'forbidden-css',
      `The theme contains unsafe or unsupported CSS: ${scan.forbiddenConstructs.join(', ')}.`,
      scan.forbiddenConstructs,
    );
  }
  if (scan.remoteReferences.length) {
    throw new LocalThemeError(
      'remote-reference',
      `The theme references remote resources, which are blocked: ${scan.remoteReferences.join(', ')}.`,
      scan.remoteReferences,
    );
  }
  const sourcePath = options.sourcePath ? normalizeThemeSourcePath(options.sourcePath) : null;
  if (options.sourcePath?.trim() && !sourcePath) {
    throw new LocalThemeError(
      'invalid-source-path',
      `The theme source path must be a safe project-relative CSS path: ${options.sourcePath}.`,
      [options.sourcePath],
    );
  }
  if (scan.localAssetReferences.length) {
    if (!sourcePath) {
      throw new LocalThemeError(
        'local-asset-reference',
        `The theme references local assets, which require an authoring-project import with matching asset files (or self-contained data: URLs): ${scan.localAssetReferences.join(', ')}.`,
        scan.localAssetReferences,
      );
    }
    const invalid = collectThemeAssetReferences(css, sourcePath).invalid;
    if (invalid.length) {
      throw new LocalThemeError(
        'local-asset-reference',
        `The theme references local assets outside the project or with unsafe paths: ${invalid.join(', ')}.`,
        invalid,
      );
    }
  }

  const Marp = await getMarpClass();
  const probe = createMarp(Marp);
  const builtinNames = new Set([...probe.themeSet.themes()].map(theme => theme.name));
  const existingLocalNames = new Set(localThemes.keys());
  for (const theme of localThemes.values()) probe.themeSet.add(theme.css);
  let theme: MarpThemeLike;
  try {
    theme = probe.themeSet.add(css) as unknown as MarpThemeLike;
  } catch (error) {
    throw new LocalThemeError(
      'invalid-theme',
      `The theme CSS could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
      [],
      { cause: error },
    );
  }
  if (builtinNames.has(theme.name)) {
    throw new LocalThemeError(
      'duplicate-name',
      `The theme name “${theme.name}” matches a built-in Marp theme.`,
      [theme.name],
    );
  }
  if (existingLocalNames.has(theme.name)) {
    throw new LocalThemeError(
      'duplicate-name',
      `A local theme named “${theme.name}” is already registered.`,
      [theme.name],
    );
  }

  const imports = (theme.importRules ?? []).map(rule => rule.value);
  for (const importName of imports) {
    if (/^(?:https?:)?\/\//i.test(importName) || /^(?:data|blob):/i.test(importName)) {
      throw new LocalThemeError(
        'remote-reference',
        `The theme imports a remote stylesheet, which is blocked: ${importName}.`,
        [importName],
      );
    }
    if (importName.startsWith('.') || importName.startsWith('/') || importName.includes('/') || /\.css(?:[?#].*)?$/i.test(importName)) {
      throw new LocalThemeError(
        'local-asset-reference',
        `The theme imports a local CSS file, which is not supported by this registration slice: ${importName}.`,
        [importName],
      );
    }
    if (!builtinNames.has(importName) && !existingLocalNames.has(importName)) {
      throw new LocalThemeError(
        'unknown-import',
        `The theme imports unknown theme “${importName}”. Register local dependencies first or use a built-in Marp theme.`,
        [importName],
      );
    }
  }

  const summary = summarizeThemes(probe).find(item => item.name === theme.name);
  const meta = theme.meta ?? {};
  const author = metadataText(meta.author);
  const license = metadataText(meta.license);
  const warnings: string[] = [];
  if (!author) warnings.push('No @author metadata was found. Confirm provenance before sharing this theme.');
  if (!license) warnings.push('No @license metadata was found. Confirm redistribution permission before sharing this theme.');

  const record: LocalThemeRecord = {
    name: theme.name,
    css,
    bytes,
    sourceName: options.sourceName?.trim() || null,
    sourcePath,
    author,
    license,
    imports,
    width: summary?.width ?? 0,
    height: summary?.height ?? 0,
    sizes: summary?.sizes ?? [],
    warnings,
  };
  localThemes.set(record.name, record);
  themeCatalog = null;
  return record;
}

/** In-memory, reversible local theme list for the current browser session. */
export function listLocalThemes(): LocalThemeRecord[] {
  return [...localThemes.values()].map(theme => ({
    ...theme,
    imports: [...theme.imports],
    sizes: theme.sizes.map(size => ({ ...size })),
    warnings: [...theme.warnings],
  }));
}

export function removeLocalTheme(name: string): boolean {
  const dependents = [...localThemes.values()]
    .filter(theme => theme.name !== name && theme.imports.includes(name))
    .map(theme => theme.name);
  if (dependents.length) {
    throw new LocalThemeError(
      'theme-in-use',
      `The theme “${name}” is imported by ${dependents.join(', ')}. Remove dependent themes first.`,
      dependents,
    );
  }
  const removed = localThemes.delete(name);
  if (removed) themeCatalog = null;
  return removed;
}

export function clearLocalThemes(): void {
  localThemes.clear();
  themeCatalog = null;
}
