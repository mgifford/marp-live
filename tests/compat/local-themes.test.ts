import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  clearLocalThemes,
  getMarpThemeCatalog,
  registerLocalTheme,
  renderDeck,
  renderAudienceMarp,
  renderMarp,
} from '../../src/lib/marp';
import { buildProjectAssetDataUrls } from '../../src/lib/project-assets';

const root = process.cwd();
const compatibilityRoot = path.join(root, 'tests', 'fixtures', 'compatibility');
const themeCss = readFileSync(path.join(compatibilityRoot, 'project', 'theme.css'), 'utf8');
const themeDeck = readFileSync(path.join(compatibilityRoot, 'project', 'theme-css.md'), 'utf8');
const assetThemeCss = readFileSync(path.join(compatibilityRoot, 'theme-assets', 'themes', 'asset-fixture.css'), 'utf8');
const assetThemeDeck = readFileSync(path.join(compatibilityRoot, 'theme-assets', 'deck.md'), 'utf8');
const assetSvg = readFileSync(path.join(compatibilityRoot, 'theme-assets', 'assets', 'accessibility-mark.svg'));

describe('shared compatibility theme registration', () => {
  beforeEach(() => clearLocalThemes());
  afterEach(() => clearLocalThemes());

  it('registers the shared theme fixture, inherits default sizes and applies its CSS without exposing notes', async () => {
    const record = await registerLocalTheme(themeCss, { sourceName: 'project/theme.css' });
    expect(record).toMatchObject({
      name: 'compat-fixture',
      sourceName: 'project/theme.css',
      imports: ['default'],
      author: null,
      license: null,
    });
    expect(record.sizes.map(size => size.name)).toEqual(expect.arrayContaining(['16:9', '4:3']));
    expect(record.width).toBe(1280);
    expect(record.height).toBe(720);
    const catalog = await getMarpThemeCatalog();
    expect(catalog.find(theme => theme.name === 'compat-fixture')).toMatchObject({
      origin: 'local',
      width: 1280,
      height: 720,
    });
    const html = await renderMarp(themeDeck);
    expect(html).toContain('#0b3b6f');
    expect(html).toContain('#0b4fa8');
    expect(html).toContain('Theme CSS fixture');
    expect(html).not.toContain('THEME_CSS_PRIVATE_NOTE');
  });

  it('resolves relative theme assets only for a project-imported theme and keeps its CSS source exact', async () => {
    await expect(registerLocalTheme(assetThemeCss, { sourceName: 'asset-fixture.css' }))
      .rejects.toMatchObject({ code: 'local-asset-reference' });

    const record = await registerLocalTheme(assetThemeCss, {
      sourceName: 'themes/asset-fixture.css',
      sourcePath: 'themes/asset-fixture.css',
    });
    expect(record.sourcePath).toBe('themes/asset-fixture.css');
    expect(record.css).toBe(assetThemeCss);

    const { dataUrls } = buildProjectAssetDataUrls([{
      path: 'assets/accessibility-mark.svg',
      mimeType: 'image/svg+xml',
      bytes: new Uint8Array(assetSvg),
    }]);
    const rendered = await renderDeck(assetThemeDeck, 'light', undefined, false, { projectAssets: dataUrls });
    expect(rendered.html).toContain('data:image/svg+xml;base64,');
    expect(rendered.html).not.toContain("url('../assets/accessibility-mark.svg')");
    const audienceHtml = await renderAudienceMarp(assetThemeDeck, 'light', dataUrls);
    expect(audienceHtml).toContain('data:image/svg+xml;base64,');
    expect(audienceHtml).not.toContain("url('../assets/accessibility-mark.svg')");
    expect(record.css).toBe(assetThemeCss);

    const withoutAssets = await renderDeck(assetThemeDeck, 'light', undefined, false, { projectAssets: new Map() });
    expect(withoutAssets.html).not.toContain("url('../assets/accessibility-mark.svg')");
    expect(withoutAssets.html).toContain('data:,');
  });
});
