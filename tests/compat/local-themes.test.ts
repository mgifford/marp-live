import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  clearLocalThemes,
  getMarpThemeCatalog,
  registerLocalTheme,
  renderMarp,
} from '../../src/lib/marp';

const root = process.cwd();
const compatibilityRoot = path.join(root, 'tests', 'fixtures', 'compatibility');
const themeCss = readFileSync(path.join(compatibilityRoot, 'project', 'theme.css'), 'utf8');
const themeDeck = readFileSync(path.join(compatibilityRoot, 'project', 'theme-css.md'), 'utf8');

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
});
