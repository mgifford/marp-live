import { describe, expect, it } from 'vitest';
import {
  collectThemeAssetReferences,
  normalizeThemeSourcePath,
  resolveThemeAssetPath,
  rewriteThemeAssetUrls,
} from '../theme-css';

describe('project theme asset paths', () => {
  it('normalizes safe project-relative CSS paths and rejects escapes', () => {
    expect(normalizeThemeSourcePath('./themes/asset.css')).toBe('themes/asset.css');
    expect(normalizeThemeSourcePath('theme.css')).toBe('theme.css');
    expect(normalizeThemeSourcePath('themes\\nested\\asset.CSS')).toBe('themes/nested/asset.CSS');
    expect(normalizeThemeSourcePath('../asset.css')).toBeNull();
    expect(normalizeThemeSourcePath('/asset.css')).toBeNull();
    expect(normalizeThemeSourcePath('theme.txt')).toBeNull();
    expect(normalizeThemeSourcePath('themes/a:b.css')).toBeNull();
  });

  it('resolves theme-relative, root-relative and fragment URLs', () => {
    expect(resolveThemeAssetPath('themes/asset.css', '../assets/mark.svg')).toBe('assets/mark.svg');
    expect(resolveThemeAssetPath('theme.css', './assets/mark.svg')).toBe('assets/mark.svg');
    expect(resolveThemeAssetPath('themes/asset.css', '/assets/mark.svg')).toBe('assets/mark.svg');
    expect(resolveThemeAssetPath('themes/asset.css', '../assets/sprite.svg#mark')).toBe('assets/sprite.svg');
    expect(resolveThemeAssetPath('themes/asset.css', '../../outside.svg')).toBeNull();
    expect(resolveThemeAssetPath('themes/asset.css', 'https://example.com/mark.svg')).toBeNull();
    expect(resolveThemeAssetPath('themes/asset.css', 'data:image/svg+xml,<svg/>')).toBeNull();
    expect(resolveThemeAssetPath('themes/asset.css', '#mark')).toBeNull();
  });

  it('collects local asset references and ignores comments, strings and non-local URLs', () => {
    const css = [
      '/* url("../ignored.svg") */',
      'section { background: url("../assets/a.svg"), url(data:image/png;base64,AAAA); }',
      'section::after { content: "url(../string.svg)"; }',
      '.remote { background: url("https://example.com/a.png"); }',
      '.escape { background: url("../../outside.svg"); }',
    ].join('\n');
    expect(collectThemeAssetReferences(css, 'themes/asset.css')).toEqual({
      paths: ['assets/a.svg'],
      invalid: ['../../outside.svg'],
    });
  });

  it('rewrites only render CSS urls to data URLs and neutralizes unresolved local assets', () => {
    const css = [
      '/* url("../assets/comment.svg") */',
      '@font-face { font-family: Demo; src: url("../assets/font.woff2") format("woff2"); }',
      'section { background: url("../assets/mark.svg#mark"), url("https://example.com/remote.svg"); }',
      'section::after { content: "url(../assets/text.svg)"; }',
      '.missing { background: url("../assets/missing.svg"); }',
    ].join('\n');
    const assets = new Map([
      ['assets/font.woff2', 'data:font/woff2;base64,AAAA'],
      ['assets/mark.svg', 'data:image/svg+xml;base64,BBBB'],
    ]);
    const rewritten = rewriteThemeAssetUrls(css, 'themes/asset.css', assets);
    expect(rewritten).toContain('url("data:font/woff2;base64,AAAA")');
    expect(rewritten).toContain('url("data:image/svg+xml;base64,BBBB#mark")');
    expect(rewritten).toContain('url("../assets/comment.svg")');
    expect(rewritten).toContain('content: "url(../assets/text.svg)"');
    expect(rewritten).toContain('url("https://example.com/remote.svg")');
    expect(rewritten).toContain('url("data:,")');
  });
});
