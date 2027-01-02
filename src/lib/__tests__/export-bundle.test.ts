import bundleFixture from '../../../tests/fixtures/export-bundle.md?raw';
import { describe, expect, it } from 'vitest';
import { buildExportBundle, BUNDLE_FORMAT, BUNDLE_VERSION } from '../export-bundle';

function readZip(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('No EOCD');
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let n = 0; n < count; n += 1) {
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const offset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + nameLength));
    const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    out[name] = bytes.slice(dataStart, dataStart + size);
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const hash = async (bytes: Uint8Array): Promise<string> => {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', copy)), byte => byte.toString(16).padStart(2, '0')).join('');
};

describe('deterministic offline export bundle', () => {
  it('creates deterministic public-only artifacts, checks the manifest and excludes speaker sentinels', async () => {
    const first = await buildExportBundle(bundleFixture, { notes: false, resources: false, script: false });
    const second = await buildExportBundle(bundleFixture, { notes: false, resources: false, script: false });
    expect(first.bytes).toEqual(second.bytes);
    expect(first.filename).toBe('bundle-fixture-2026-03-22-bundle.zip');
    expect(first.manifest).toMatchObject({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, scope: 'public', sourcePath: 'deck.md', manifestPath: 'manifest.json' });
    expect(first.manifest.artifacts.every(artifact => artifact.audience === 'public')).toBe(true);
    expect(first.manifest.artifacts.map(artifact => artifact.path)).toEqual(['audience.html', 'deck.md', 'handout.html']);
    const files = readZip(first.bytes);
    expect(Object.keys(files)).toEqual(['audience.html', 'deck.md', 'handout.html', 'manifest.json']);
    expect(JSON.parse(decode(files['manifest.json']))).toEqual(first.manifest);
    for (const [path, content] of Object.entries(files)) {
      expect(decode(content)).not.toContain('BUNDLE_PRIVATE_');
      const artifact = first.manifest.artifacts.find(item => item.path === path);
      if (artifact) {
        expect(artifact.bytes).toBe(content.length);
        expect(artifact.sha256).toBe(await hash(content));
      } else expect(path).toBe('manifest.json');
    }
    expect(first.manifest.unbundledReferences).toEqual(expect.arrayContaining([
      expect.objectContaining({ url: 'https://example.com/remote.png', status: 'not-bundled' }),
      expect.objectContaining({ url: 'images/local.png', status: 'not-bundled' }),
    ]));
  });

  it('includes speaker artifacts only when speaker material is opted in and keeps public artifacts clean', async () => {
    const result = await buildExportBundle(bundleFixture, { notes: true, resources: true, script: true });
    expect(result.manifest.scope).toBe('speaker');
    const speakerArtifacts = result.manifest.artifacts.filter(artifact => artifact.audience === 'speaker');
    expect(speakerArtifacts.map(artifact => artifact.path)).toEqual(['speaker/handout.html', 'speaker/speaker-notes.md']);
    const files = readZip(result.bytes);
    for (const path of ['audience.html', 'deck.md', 'handout.html']) expect(decode(files[path])).not.toContain('BUNDLE_PRIVATE_');
    expect(decode(files['speaker/handout.html'])).toContain('BUNDLE_PRIVATE_NOTES');
    expect(decode(files['speaker/handout.html'])).toContain('BUNDLE_PRIVATE_SCRIPT');
    expect(decode(files['speaker/speaker-notes.md'])).toContain('BUNDLE_PRIVATE_RESOURCES');
    expect(decode(files['speaker/speaker-notes.md'])).toContain('BUNDLE_PRIVATE_SCRIPT');
  });

  it('bundles only explicitly supplied local assets and rewrites public references', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const result = await buildExportBundle(bundleFixture, { notes: false, resources: false, script: false }, [{ name: 'local.png', mimeType: 'image/png', bytes: png }]);
    const files = readZip(result.bytes);
    expect(Object.keys(files)).toContain('assets/local.png');
    expect(files['assets/local.png']).toEqual(png);
    const assetArtifact = result.manifest.artifacts.find(artifact => artifact.path === 'assets/local.png');
    expect(assetArtifact).toMatchObject({ audience: 'public', kind: 'asset', mimeType: 'image/png', bytes: png.length });
    expect(assetArtifact?.sha256).toBe(await hash(png));
    expect(decode(files['deck.md'])).toContain('(assets/local.png)');
    expect(decode(files['audience.html'])).toContain('src="assets/local.png"');
    expect(decode(files['handout.html'])).toContain('src="assets/local.png"');
    expect(result.manifest.unbundledReferences.map(reference => reference.url)).toEqual(['https://example.com/remote.png']);
    const reverse = await buildExportBundle(bundleFixture, { notes: false, resources: false, script: false }, [{ name: 'local.png', mimeType: 'image/png', bytes: png }]);
    expect(reverse.bytes).toEqual(result.bytes);
  });

  it('embeds the current project assets in public HTML and handout when supplied', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const source = '# Project asset\n\n![Local image](images/local.png)';
    const result = await buildExportBundle(
      source,
      { notes: false, resources: false, script: false },
      [],
      new Map([['images/local.png', dataUrl]]),
    );
    const files = readZip(result.bytes);
    expect(decode(files['audience.html'])).toContain(`src="${dataUrl}"`);
    expect(decode(files['handout.html'])).toContain(`src="${dataUrl}"`);
    expect(decode(files['deck.md'])).toContain('![Local image](images/local.png)');
  });
});
