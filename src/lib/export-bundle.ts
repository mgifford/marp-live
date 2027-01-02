import type { HandoutOptions } from './export-handout';
import { buildHandoutDocumentFromRendered, buildSpeakerNotesMarkdown, normalizeHandoutOptions } from './export-handout';
import { exportFileName } from './export-names';
import { renderDeck } from './marp';
import { createStoredZip } from './zip';

export const BUNDLE_FORMAT = 'marp-live-bundle';
export const BUNDLE_VERSION = 1;

export type BundleAudience = 'public' | 'speaker';

export interface BundleAssetInput {
  name: string;
  mimeType?: string;
  bytes: Uint8Array;
}

export interface BundleArtifact {
  path: string;
  mimeType: string;
  bytes: number;
  sha256: string;
  audience: BundleAudience;
  kind: 'source' | 'audience-html' | 'handout' | 'speaker-notes' | 'speaker-handout' | 'asset';
}

export interface UnbundledReference {
  url: string;
  kind: string;
  status: 'not-bundled';
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  scope: BundleAudience;
  sourcePath: string;
  sourceBytes: number;
  sourceSha256: string;
  options: HandoutOptions;
  artifacts: BundleArtifact[];
  unbundledReferences: UnbundledReference[];
  manifestPath: string;
  assetPolicy: string;
}

export interface ExportBundleResult {
  bytes: Uint8Array;
  manifest: BundleManifest;
  filename: string;
}

const encoder = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function artifactBase(path: string, mimeType: string, audience: BundleAudience, kind: BundleArtifact['kind']): Omit<BundleArtifact, 'bytes' | 'sha256'> {
  return { path, mimeType, audience, kind };
}

async function withChecksum(base: Omit<BundleArtifact, 'bytes' | 'sha256'>, content: Uint8Array): Promise<BundleArtifact> {
  return { ...base, bytes: content.length, sha256: await sha256Hex(content) };
}


async function stableNonce(html: string): Promise<string> {
  const match = /script-src 'nonce-([a-f0-9]+)'/.exec(html);
  if (!match) return html;
  const randomNonce = match[1];
  const parts = html.split(randomNonce);
  const canonical = (await sha256Hex(encoder.encode(parts.join('__MARP_LIVE_NONCE__')))).slice(0, 32);
  return parts.join(canonical);
}

function mimeForFileName(name: string): string {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const known: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', css: 'text/css', mp4: 'video/mp4', webm: 'video/webm',
  };
  return known[extension] ?? 'application/octet-stream';
}

function safeAssetFileName(original: string): string {
  const base = original.replace(/\\/g, '/').split('/').pop() ?? 'asset';
  const cleaned = base.normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^\.+/, '').slice(0, 80).replace(/[.-]+$/, '');
  return cleaned || 'asset';
}

function addAssetPath(name: string, used: Set<string>): string {
  const safe = safeAssetFileName(name);
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const extension = dot > 0 ? safe.slice(dot) : '';
  let candidate = `assets/${safe}`;
  for (let suffix = 2; used.has(candidate); suffix += 1) candidate = `assets/${stem}-${suffix}${extension}`;
  used.add(candidate);
  return candidate;
}

function isRelativeReference(value: string): boolean {
  return value.length > 0 && !value.startsWith('#') && !value.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(value);
}

function referenceBase(value: string): string | null {
  try {
    return decodeURIComponent(value.split(/[?#]/)[0].split('/').pop() ?? '');
  } catch {
    return value.split(/[?#]/)[0].split('/').pop() ?? null;
  }
}

function rewriteMarkdownImages(markdown: string, assetByBase: Map<string, string>): string {
  return markdown.replace(/(!\[[^\]]*\]\()([^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'))?\))/g, (whole, before: string, target: string, after: string) => {
    if (!isRelativeReference(target)) return whole;
    const replacement = assetByBase.get(referenceBase(target) ?? '');
    return replacement ? `${before}${replacement}${after}` : whole;
  });
}

function rewriteHtmlAssets(html: string, assetByBase: Map<string, string>): string {
  if (assetByBase.size === 0) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let changed = false;
  const attributes: [string, string][] = [
    ['img[src]', 'src'], ['source[src]', 'src'], ['video[src]', 'src'], ['video[poster]', 'poster'],
    ['audio[src]', 'src'], ['object[data]', 'data'], ['embed[src]', 'src'], ['iframe[src]', 'src'],
  ];
  for (const [selector, attribute] of attributes) {
    for (const element of Array.from(doc.querySelectorAll<HTMLElement>(selector))) {
      const value = element.getAttribute(attribute);
      if (!value || !isRelativeReference(value)) continue;
      const replacement = assetByBase.get(referenceBase(value) ?? '');
      if (replacement) {
        element.setAttribute(attribute, replacement);
        changed = true;
      }
    }
  }
  return changed ? `<!DOCTYPE html>\n${doc.documentElement.outerHTML}` : html;
}

function collectAssetReferences(html: string): { url: string; kind: string }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = new Map<string, string>();
  const add = (value: string | null, kind: string): void => {
    if (!value || value.startsWith('data:') || value.startsWith('blob:') || value.startsWith('#') || found.has(value)) return;
    found.set(value, kind);
  };
  for (const element of Array.from(doc.querySelectorAll('img[src], source[src], video[src], video[poster], audio[src], iframe[src], embed[src], object[data], link[href], script[src]'))) {
    const attribute = element.tagName.toLowerCase() === 'object' ? 'data' : element.tagName.toLowerCase() === 'link' ? 'href' : element.hasAttribute('poster') ? 'poster' : 'src';
    add(element.getAttribute(attribute), element.tagName.toLowerCase());
  }
  for (const styleElement of Array.from(doc.querySelectorAll('style'))) {
    for (const match of (styleElement.textContent ?? '').matchAll(/url\(\s*['"]?([^'")]+)/g)) {
      const url = match[1];
      if (!url.startsWith('data:') && !url.startsWith('blob:')) add(url, 'style');
    }
  }
  return Array.from(found, ([url, kind]) => ({ url, kind }));
}

function sortArtifacts(artifacts: BundleArtifact[]): BundleArtifact[] {
  return artifacts.sort((a, b) => {
    if (a.audience !== b.audience) return a.audience === 'public' ? -1 : 1;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
}

/**
 * Build a deterministic stored ZIP. The exact source is never embedded: the
 * public source is the audience projection. Speaker artifacts exist only when
 * at least one optional speaker-material checkbox is enabled.
 */
export async function buildExportBundle(
  markdown: string,
  rawOptions: unknown,
  assets: readonly BundleAssetInput[] = [],
  projectAssets?: ReadonlyMap<string, string>,
): Promise<ExportBundleResult> {
  const options = normalizeHandoutOptions(rawOptions);
  const hasSpeakerMaterial = options.notes || options.resources || options.script;
  const rendered = await renderDeck(markdown, 'light', undefined, false, { enhanceMermaid: false });
  const assetRows = [...assets].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const used = new Set(['deck.md', 'audience.html', 'handout.html', 'manifest.json', 'speaker/handout.html', 'speaker/speaker-notes.md']);
  const assetByBase = new Map<string, string>();
  const preparedAssets: { path: string; bytes: Uint8Array; mimeType: string }[] = [];
  for (const asset of assetRows) {
    const path = addAssetPath(asset.name, used);
    const basename = referenceBase(asset.name) ?? asset.name;
    if (!assetByBase.has(basename)) assetByBase.set(basename, path);
    preparedAssets.push({ path, bytes: asset.bytes, mimeType: asset.mimeType?.trim() || mimeForFileName(asset.name) });
  }

  const publicSource = rewriteMarkdownImages(rendered.audienceMarkdown, assetByBase);
  const publicSourceBytes = encoder.encode(publicSource);
  // Reuse the public projection already derived above; a second projection pass would be redundant.
  const publicRender = await renderDeck(rendered.audienceMarkdown, 'light', undefined, false, { projectAssets });
  const publicHtml = await stableNonce(rewriteHtmlAssets(publicRender.html, assetByBase));
  const renderedHandout = { deck: rendered.deck, publicHtml: publicRender.html };
  const publicHandout = await stableNonce(rewriteHtmlAssets(buildHandoutDocumentFromRendered(renderedHandout, {
    notes: false, resources: false, script: false, layout: options.layout,
  }), assetByBase));

  const entries: { artifact: BundleArtifact; bytes: Uint8Array }[] = [];
  async function add(path: string, mimeType: string, audience: BundleAudience, kind: BundleArtifact['kind'], content: Uint8Array): Promise<void> {
    entries.push({ artifact: await withChecksum(artifactBase(path, mimeType, audience, kind), content), bytes: content });
  }
  await add('deck.md', 'text/markdown;charset=utf-8', 'public', 'source', publicSourceBytes);
  await add('audience.html', 'text/html;charset=utf-8', 'public', 'audience-html', encoder.encode(publicHtml));
  await add('handout.html', 'text/html;charset=utf-8', 'public', 'handout', encoder.encode(publicHandout));

  if (hasSpeakerMaterial) {
    const speakerHandout = await stableNonce(rewriteHtmlAssets(buildHandoutDocumentFromRendered(renderedHandout, options), assetByBase));
    const speakerNotes = buildSpeakerNotesMarkdown(rendered.deck, options);
    await add('speaker/handout.html', 'text/html;charset=utf-8', 'speaker', 'speaker-handout', encoder.encode(speakerHandout));
    await add('speaker/speaker-notes.md', 'text/markdown;charset=utf-8', 'speaker', 'speaker-notes', encoder.encode(speakerNotes));
  }
  for (const asset of preparedAssets) {
    await add(asset.path, asset.mimeType, 'public', 'asset', asset.bytes);
  }
  const artifacts = entries.map(entry => entry.artifact);
  sortArtifacts(artifacts);

  const unbundledReferences: UnbundledReference[] = collectAssetReferences(publicHtml)
    .filter(reference => !new Set(preparedAssets.map(asset => asset.path)).has(reference.url))
    .map(reference => ({ ...reference, status: 'not-bundled' as const }));
  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    scope: hasSpeakerMaterial ? 'speaker' : 'public',
    sourcePath: 'deck.md',
    sourceBytes: publicSourceBytes.length,
    sourceSha256: await sha256Hex(publicSourceBytes),
    options,
    artifacts,
    unbundledReferences,
    manifestPath: 'manifest.json',
    assetPolicy: 'Only local assets explicitly selected for the bundle are included under assets/. Remote and unresolved references are reported here and never fetched by the exporter.',
  };
  const manifestBytes = encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`);
  return {
    bytes: createStoredZip([...entries.map(entry => ({ path: entry.artifact.path, bytes: entry.bytes })), { path: 'manifest.json', bytes: manifestBytes }]),
    manifest,
    filename: exportFileName(rendered.deck.title, rendered.deck.metadata.date ?? '', 'zip', 'bundle'),
  };
}
