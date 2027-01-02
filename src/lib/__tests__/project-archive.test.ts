import { describe, expect, it } from 'vitest';
import {
  buildAuthoringProject,
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_VERSION,
  ProjectArchiveError,
  type ProjectAssetInput,
  type ProjectThemeInput,
} from '../project-archive';

function readZip(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('No EOCD');
  const count = view.getUint16(eocd + 10, true);
  let position = view.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let n = 0; n < count; n += 1) {
    const size = view.getUint32(position + 24, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const offset = view.getUint32(position + 42, true);
    const name = new TextDecoder().decode(bytes.slice(position + 46, position + 46 + nameLength));
    const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    out[name] = bytes.slice(dataStart, dataStart + size);
    position += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const hash = async (bytes: Uint8Array): Promise<string> => {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', copy)), byte => byte.toString(16).padStart(2, '0')).join('');
};

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const THEMES: ProjectThemeInput[] = [
  {
    name: 'base-theme',
    css: '/* @theme base-theme */\n@import "default";\nsection { background: #fff; }\n',
    author: 'Fixture Author',
    license: 'MIT',
    imports: ['default'],
  },
  {
    name: 'project-theme',
    css: '/* @theme project-theme */\n@import "base-theme";\nsection { color: #111; }\n',
    author: 'Fixture Author',
    license: 'MIT',
    imports: ['base-theme'],
  },
  {
    name: 'unused-theme',
    css: '/* @theme unused-theme */\n@import "default";\n',
    imports: ['default'],
  },
];

const SOURCE = '\uFEFF---\r\nmarp: true\r\ntheme: project-theme\r\ntitle: Project fixture\r\ndate: 2026-03-22\r\n---\r\n\r\n# Project fixture\r\n\r\n![Local illustration](images/local.png)\r\n\r\n![Remote illustration](https://example.com/remote.png)\r\n\r\n![Missing illustration](images/missing.png)\r\n\r\n<!-- notes: PROJECT_PRIVATE_NOTES -->\r\n';

describe('editable authoring project archive', () => {
  it('preserves exact source and writes the active theme closure, selected assets, settings, README and manifest', async () => {
    const assets: ProjectAssetInput[] = [
      { name: 'local.png', bytes: PNG },
      { name: 'logo.svg', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title></svg>') },
    ];
    const result = await buildAuthoringProject({
      markdown: SOURCE,
      title: 'Project fixture',
      date: '2026-03-22',
      themeName: 'project-theme',
      themes: THEMES,
      assets,
    });
    const second = await buildAuthoringProject({
      markdown: SOURCE,
      title: 'Project fixture',
      date: '2026-03-22',
      themeName: 'project-theme',
      themes: THEMES,
      assets,
    });
    expect(result.bytes).toEqual(second.bytes);
    expect(result.manifest).toEqual(second.manifest);
    expect(result.filename).toBe('project-fixture-2026-03-22-project.zip');
    expect(result.files).toEqual([
      '.marprc.yml',
      '.vscode/settings.json',
      'README.md',
      'assets/logo.svg',
      'deck.md',
      'images/local.png',
      'manifest.json',
      'themes/base-theme.css',
      'themes/project-theme.css',
    ]);
    const files = readZip(result.bytes);
    expect(Object.keys(files).sort()).toEqual(result.files);
    expect(Array.from(files['deck.md'])).toEqual(Array.from(new TextEncoder().encode(SOURCE)));
    expect(decode(files['deck.md'])).toContain('PROJECT_PRIVATE_NOTES');
    expect(Array.from(files['images/local.png'])).toEqual(Array.from(PNG));
    expect(Array.from(files['assets/logo.svg'])).toEqual(Array.from(assets[1].bytes));
    expect(decode(files['themes/base-theme.css'])).toBe(THEMES[0].css);
    expect(decode(files['themes/project-theme.css'])).toBe(THEMES[1].css);
    expect(files['themes/unused-theme.css']).toBeUndefined();
    expect(files['deck.md']).not.toEqual(new TextEncoder().encode(SOURCE.replace(/\r\n/g, '\n')));
    expect(decode(files['.marprc.yml'])).toBe('themeSet: ./themes\nhtml: false\n');

    const settings = JSON.parse(decode(files['.vscode/settings.json'])) as { 'markdown.marp.themes': string[] };
    expect(settings).toEqual({
      'markdown.marp.themes': ['./themes/base-theme.css', './themes/project-theme.css'],
    });
    const readme = decode(files['README.md']);
    expect(readme).toContain('@marp-team/marp-cli@4.5.1');
    expect(readme).toContain('Marp Core 5.1.0');
    expect(readme).toContain('curated MathJax + Shiki setup');
    expect(readme).toContain('full` entrypoint');
    expect(readme).toContain('--theme-set ./themes');
    expect(readme).toContain('.marprc.yml');
    expect(readme).toContain('--allow-local-files');
    expect(readme).toContain('private authoring material');
    expect(readme).not.toContain('PROJECT_PRIVATE_NOTES');
    expect(readme).not.toContain('https://example.com/remote.png');

    const manifest = JSON.parse(decode(files['manifest.json']));
    expect(manifest).toEqual(result.manifest);
    expect(manifest).toMatchObject({
      format: PROJECT_ARCHIVE_FORMAT,
      version: PROJECT_ARCHIVE_VERSION,
      scope: 'authoring',
      sourcePath: 'deck.md',
      sourceBytes: new TextEncoder().encode(SOURCE).length,
      sourceSha256: await hash(new TextEncoder().encode(SOURCE)),
      themeName: 'project-theme',
      themeWarning: null,
    });
    expect(manifest.themePaths.map((theme: { path: string }) => theme.path)).toEqual([
      'themes/base-theme.css',
      'themes/project-theme.css',
    ]);
    expect(manifest.assets.map((asset: { path: string }) => asset.path)).toEqual(['assets/logo.svg', 'images/local.png']);
    expect(manifest.assets.find((asset: { path: string }) => asset.path === 'images/local.png')).toMatchObject({
      bytes: PNG.length,
      sha256: await hash(PNG),
      mimeType: 'image/png',
    });
    expect(manifest.unbundledReferences).toEqual(['images/missing.png']);
    expect(manifest.privacy).toContain('Exact Markdown source is included');
    for (const path of ['README.md', '.vscode/settings.json', '.marprc.yml']) expect(decode(files[path])).not.toContain('PROJECT_PRIVATE_NOTES');
  });

  it('warns when the active theme is not local and omits settings when there are no themes', async () => {
    const result = await buildAuthoringProject({
      markdown: '---\nmarp: true\ntheme: partner-theme\n---\n\n# Deck\n',
      themeName: 'partner-theme',
      themes: [],
    });
    const files = readZip(result.bytes);
    expect(Object.keys(files).sort()).toEqual(['.marprc.yml', 'README.md', 'deck.md', 'manifest.json']);
    expect(files['.vscode/settings.json']).toBeUndefined();
    expect(decode(files['.marprc.yml'])).toBe('html: false\n');
    expect(result.manifest.themeWarning).toContain('partner-theme');
    expect(decode(files['README.md'])).toContain('no theme CSS was copied');
    expect(decode(files['README.md'])).not.toContain('--theme-set');

    const builtIn = await buildAuthoringProject({
      markdown: '---\nmarp: true\ntheme: gaia\n---\n\n# Deck\n',
      themeName: 'gaia',
      themes: [],
    });
    expect(builtIn.manifest.themeWarning).toBeNull();
  });

  it('rejects unsafe paths and unsupported or ambiguous assets without fetching remote references', async () => {
    const base = { markdown: '# Deck\n', themes: [] };
    await expect(buildAuthoringProject({ ...base, assets: [{ name: '../evil.png', bytes: PNG }] }))
      .rejects.toMatchObject({ name: 'ProjectArchiveError', code: 'invalid-path' });
    await expect(buildAuthoringProject({ ...base, assets: [{ name: '/absolute.png', bytes: PNG }] }))
      .rejects.toMatchObject({ code: 'invalid-path' });
    await expect(buildAuthoringProject({ ...base, assets: [{ name: 'script.js', bytes: new Uint8Array([1]) }] }))
      .rejects.toMatchObject({ code: 'unsupported-asset' });
    await expect(buildAuthoringProject({ ...base, assets: [{ name: 'theme.css', bytes: new TextEncoder().encode('section{}') }] }))
      .rejects.toMatchObject({ code: 'unsupported-asset' });
    await expect(buildAuthoringProject({
      markdown: '# Deck\n\n![One](assets/logo.png)\n\n![Two](images/logo.png)\n',
      themes: [],
      assets: [{ name: 'logo.png', bytes: PNG }],
    })).rejects.toMatchObject({ code: 'ambiguous-asset' });
    await expect(buildAuthoringProject({
      markdown: '# Deck\n',
      themes: [],
      assets: [
        { name: 'one.png', path: 'images/logo.png', bytes: PNG },
        { name: 'two.png', path: 'images/LOGO.png', bytes: PNG },
      ],
    })).rejects.toMatchObject({ code: 'duplicate-path' });
  });

  it('enforces bounded asset count, per-file size and total size', async () => {
    const base = { markdown: '# Deck\n', themes: [] };
    await expect(buildAuthoringProject({
      ...base,
      assets: Array.from({ length: 101 }, (_, index) => ({ name: `image-${index}.png`, bytes: PNG })),
    })).rejects.toMatchObject({ name: 'ProjectArchiveError', code: 'too-many-assets' });
    await expect(buildAuthoringProject({
      ...base,
      assets: [{ name: 'huge.png', bytes: new Uint8Array(5 * 1024 * 1024 + 1) }],
    })).rejects.toMatchObject({ code: 'asset-too-large' });
    const fourMiB = new Uint8Array(4 * 1024 * 1024 + 1);
    await expect(buildAuthoringProject({
      ...base,
      assets: Array.from({ length: 5 }, (_, index) => ({ name: `part-${index}.png`, bytes: fourMiB })),
    })).rejects.toMatchObject({ code: 'total-too-large' });
  });

  it('preserves a project theme path and bundles its relative asset with an explicit CLI themeSet', async () => {
    const css = '/* @theme asset-theme */\n@import "default";\nsection { background-image: url("./assets/logo.svg"); }\n';
    const result = await buildAuthoringProject({
      markdown: '---\nmarp: true\ntheme: asset-theme\n---\n\n# Theme assets\n',
      themeName: 'asset-theme',
      themes: [{ name: 'asset-theme', css, sourcePath: 'asset-theme.css' }],
      assets: [{ name: 'logo.svg', path: 'assets/logo.svg', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title></svg>') }],
    });
    const files = readZip(result.bytes);
    expect(decode(files['asset-theme.css'])).toBe(css);
    expect(files['assets/logo.svg']).toBeDefined();
    expect(decode(files['.marprc.yml'])).toBe('themeSet:\n  - "./asset-theme.css"\nhtml: false\n');
    expect(JSON.parse(decode(files['.vscode/settings.json']))).toEqual({
      'markdown.marp.themes': ['./asset-theme.css'],
    });
    expect(result.manifest.themePaths).toEqual([
      expect.objectContaining({ name: 'asset-theme', path: 'asset-theme.css' }),
    ]);
    expect(result.manifest.assets.map(asset => asset.path)).toEqual(['assets/logo.svg']);
    expect(result.manifest.unbundledReferences).toEqual([]);
    const readme = decode(files['README.md']);
    expect(readme).toContain('`themeSet` listing the included theme file paths');
    expect(readme).toContain('pass the included theme file paths to `--theme-set` explicitly');
  });

  it('reports a theme asset that was not included in the project archive', async () => {
    const css = '/* @theme asset-theme */\n@import "default";\nsection { background-image: url("../assets/missing.svg"); }\n';
    const result = await buildAuthoringProject({
      markdown: '---\nmarp: true\ntheme: asset-theme\n---\n\n# Missing theme asset\n',
      themeName: 'asset-theme',
      themes: [{ name: 'asset-theme', css, sourcePath: 'themes/asset-theme.css' }],
      assets: [],
    });
    expect(result.manifest.unbundledReferences).toEqual(['assets/missing.svg']);
    expect(decode(readZip(result.bytes)['.marprc.yml'])).toBe('themeSet: ./themes\nhtml: false\n');
  });

  it('uses the expected error type and readable message for invalid project input', async () => {
    try {
      await buildAuthoringProject({ markdown: '# Deck\n', themes: [{ name: 'empty', css: '   ' }], themeName: 'empty' });
      throw new Error('Expected the empty theme to be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectArchiveError);
      expect((error as ProjectArchiveError).code).toBe('empty-theme');
      expect((error as Error).message).toContain('empty');
    }
  });
});
