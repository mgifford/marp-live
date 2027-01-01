import { describe, expect, it } from 'vitest';
import { buildProjectAssetDataUrls, normalizeProjectAssetPath } from '../project-assets';

describe('project asset helpers', () => {
  it('normalizes relative references and ignores non-relative or data references', () => {
    expect(normalizeProjectAssetPath('./Assets/Icon.PNG?v=2#preview')).toBe('assets/icon.png');
    expect(normalizeProjectAssetPath('/assets/space%20name.svg')).toBe('assets/space name.svg');
    expect(normalizeProjectAssetPath('assets\\nested\\image.webp')).toBe('assets/nested/image.webp');
    expect(normalizeProjectAssetPath('https://example.com/image.png')).toBeNull();
    expect(normalizeProjectAssetPath('data:image/png;base64,AAAA')).toBeNull();
    expect(normalizeProjectAssetPath('#image')).toBeNull();
    expect(normalizeProjectAssetPath('')).toBeNull();
  });

  it('builds a normalized data-URL render map with bounded total bytes', () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><title>Icon</title></svg>');
    const result = buildProjectAssetDataUrls([
      { path: 'Assets/Icon.PNG', mimeType: 'image/png', bytes: png },
      { path: './assets/mark.svg', mimeType: 'image/svg+xml', bytes: svg },
    ]);
    expect(result.totalBytes).toBe(png.length + svg.length);
    expect([...result.dataUrls.keys()]).toEqual(['assets/icon.png', 'assets/mark.svg']);
    expect(result.dataUrls.get('assets/icon.png')).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...png))}`);
    expect(result.dataUrls.get('assets/mark.svg')).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('rejects an asset map over the total project asset limit', () => {
    expect(() => buildProjectAssetDataUrls([
      { path: 'assets/huge.png', mimeType: 'image/png', bytes: new Uint8Array(20 * 1024 * 1024 + 1) },
    ])).toThrow(/total limit/);
  });
});
