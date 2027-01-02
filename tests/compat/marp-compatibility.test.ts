import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderDeck } from '../../src/lib/marp';

const root = process.cwd();
const compatibilityRoot = path.join(root, 'tests', 'fixtures', 'compatibility');
const manifest = JSON.parse(readFileSync(path.join(compatibilityRoot, 'manifest.json'), 'utf8'));
const cliSpec = `@marp-team/marp-cli@${manifest.versions.marpCli}`;
const cliEngine = path.join(root, 'tests', 'compat', 'marp-live-engine.mjs');
const tempRoot = mkdtempSync(path.join(tmpdir(), 'marp-live-compat-'));
const dlxCacheRoot = process.env.XDG_CACHE_HOME ?? path.join(tempRoot, 'pnpm-cache');
mkdirSync(dlxCacheRoot, { recursive: true });
afterAll(() => rmSync(tempRoot, { recursive: true, force: true }));

const normalizeText = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim();
const hash = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

function runDlx(args: string[]) {
  return spawnSync('pnpm', ['dlx', cliSpec, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, XDG_CACHE_HOME: dlxCacheRoot },
  });
}

function versionOutput(): string {
  const result = runDlx(['--version']);
  if (result.status !== 0) throw new Error(`Could not run ${cliSpec}: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function runCli(fixture: { id: string; path: string; themeSet?: string }): string {
  const output = path.join(tempRoot, `${fixture.id}.html`);
  const args = ['--no-config-file', '--engine', cliEngine];
  if (fixture.themeSet) args.push('--theme-set', path.join(compatibilityRoot, fixture.themeSet));
  args.push('-o', output, '--', path.join(compatibilityRoot, fixture.path));
  const result = runDlx(args);
  if (result.status !== 0) {
    throw new Error(`Marp CLI failed for ${fixture.id} (exit ${result.status}): ${result.stderr || result.stdout}`);
  }
  return readFileSync(output, 'utf8');
}

function snapshot(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const svgs = Array.from(doc.querySelectorAll('svg[data-marpit-svg]'));
  const sections = svgs.map(svg => {
    const candidates = Array.from(svg.querySelectorAll('foreignObject > section'));
    return candidates.find(section => {
      const mode = section.getAttribute('data-marpit-advanced-background');
      return mode !== 'background' && mode !== 'pseudo';
    }) ?? candidates[0];
  }).filter((section): section is Element => Boolean(section));
  const headings = sections.flatMap(section => Array.from(section.querySelectorAll('h1,h2,h3,h4,h5,h6')));
  const links = sections.flatMap(section => Array.from(section.querySelectorAll('a[href]')));
  const images = sections.flatMap(section => Array.from(section.querySelectorAll('img')));
  const codes = sections.flatMap(section => Array.from(section.querySelectorAll('code')));
  const languages = codes.flatMap(code => {
    const match = /(?:^|\s)language-([^\s]+)/.exec(code.className || '');
    return match ? [match[1]] : [];
  });
  let sectionScripts = 0;
  let sectionEventHandlers = 0;
  for (const section of sections) {
    sectionScripts += section.querySelectorAll('script').length;
    for (const element of [section, ...Array.from(section.querySelectorAll('*'))]) {
      for (const attribute of Array.from(element.attributes)) {
        if (/^on/i.test(attribute.name)) sectionEventHandlers += 1;
      }
    }
  }
  const text = sections.map(section => normalizeText(section.textContent)).join('\n');
  return {
    slides: sections.length,
    viewBoxes: svgs.map(svg => svg.getAttribute('viewBox')),
    language: doc.documentElement.lang,
    headingLevels: headings.map(heading => Number(heading.tagName.slice(1))),
    headingTexts: headings.map(heading => normalizeText(heading.textContent)),
    linkTexts: links.map(link => normalizeText(link.textContent)),
    linkHrefs: links.map(link => link.getAttribute('href')),
    imageAlts: images.map(image => image.getAttribute('alt')),
    imageSrcs: images.map(image => image.getAttribute('src')),
    tableCount: sections.reduce((count, section) => count + section.querySelectorAll('table').length, 0),
    codeFenceLanguages: languages,
    hasMath: Boolean(doc.querySelector('mjx-container, .MathJax')),
    hasMermaid: languages.includes('mermaid'),
    theme: sections[0]?.getAttribute('data-theme') ?? null,
    sectionScripts,
    sectionEventHandlers,
    text,
  };
}

function snapshotNotesFromCli(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.querySelectorAll('.bespoke-marp-note')).map(note => normalizeText(note.textContent)).join('\n');
}

describe('Marp compatibility contract', () => {
  it('compares shared native semantics with the pinned stable Marp CLI and writes a report', async () => {
    const cliVersion = versionOutput();
    expect(cliVersion).toContain(`@marp-team/marp-cli v${manifest.versions.marpCli}`);
    expect(cliVersion).toContain(`@marp-team/marp-core v${manifest.versions.marpCore}`);

    const report = {
      schemaVersion: manifest.schemaVersion,
      contract: manifest.name,
      generatedAt: new Date().toISOString(),
      versions: {
        marpCli: manifest.versions.marpCli,
        marpCore: manifest.versions.marpCore,
        cliVersionOutput: cliVersion,
        node: process.version,
        marpLiveCommit: process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
        execution: 'Vitest/jsdom for Marp Live; official Marp CLI HTML conversion in Node (no browser for HTML), using the installed Marp Core v5',
        cliInvocation: `pnpm dlx ${cliSpec} with --engine tests/compat/marp-live-engine.mjs (isolated, dev-only, not in the app dependency graph)`,
      },
      fixtures: [] as unknown[],
      reusedFixtures: manifest.existingFixtures.map((relativePath: string) => {
        const bytes = readFileSync(path.join(root, relativePath));
        return { path: relativePath, bytes: bytes.length, sha256: hash(bytes) };
      }),
      intentionalDifferences: [
        'The compatibility harness does not auto-load external --theme-set CSS; the theme-css fixture verifies that the official CLI applies compat-fixture while Marp Live falls back and preserves the source. Explicit local-theme registration is covered separately (#54).',
        'Mermaid is an optional Marp Live browser enhancement; this jsdom comparison verifies the shared mermaid fence remains in source and does not require rendered geometry equality.',
        'Generated HTML structure and CSS are intentionally not compared byte-for-byte; only normalized semantic fields are compared.',
      ],
      notClaimed: [
        'No pixel, font-stack or screenshot equivalence across tools.',
        'No Marp for VS Code manual comparison; it remains untested.',
        'The opt-in v5/plugin matrix lives outside this stable contract (#55).',
        'No ATAG/WCAG conformance claim from automated fixtures.',
      ],
    };

    for (const fixture of manifest.fixtures) {
      const source = readFileSync(path.join(compatibilityRoot, fixture.path), 'utf8');
      expect(hash(source)).toBe(fixture.sourceSha256);
      const live = await renderDeck(source, 'light');
      const liveSnapshot = snapshot(live.html);
      const cliHtml = runCli(fixture);
      const cliSnapshot = snapshot(cliHtml);
      const comparisons: Record<string, { expected: unknown; marpLive: unknown; marpCli: unknown; ok: boolean }> = {};
      const specialFields = new Set(['notesInclude', 'publicExcludes', 'textIncludes', 'cliTheme']);
      for (const [field, expected] of Object.entries(fixture.expect)) {
        if (specialFields.has(field)) continue;
        // The external-theme fixture documents a deliberate current difference, not common behavior.
        if (fixture.cliTheme && field === 'theme') continue;
        for (const [tool, actual] of [['live', liveSnapshot[field]], ['cli', cliSnapshot[field]]] as const) {
          expect(actual, `${fixture.id} ${tool} ${field}`).toEqual(expected);
        }
        comparisons[field] = { expected, marpLive: liveSnapshot[field], marpCli: cliSnapshot[field], ok: true };
      }
      if (fixture.cliTheme) {
        expect(cliSnapshot.theme).toBe(fixture.cliTheme);
        expect(liveSnapshot.theme).not.toBe(fixture.cliTheme);
        comparisons.theme = { expected: `CLI ${fixture.cliTheme}; Live does not auto-load --theme-set CSS in this contract`, marpLive: liveSnapshot.theme, marpCli: cliSnapshot.theme, ok: true };
      }
      if (fixture.expect.notesInclude) {
        const cliNotes = snapshotNotesFromCli(cliHtml);
        const liveNotes = live.deck.slides.flatMap(slide => slide.notes).join('\n');
        for (const sentinel of fixture.expect.notesInclude) {
          expect(cliNotes).toContain(sentinel);
          expect(liveNotes).toContain(sentinel);
        }
      }
      if (fixture.expect.textIncludes) {
        for (const text of fixture.expect.textIncludes) {
          expect(liveSnapshot.text).toContain(text);
          expect(cliSnapshot.text).toContain(text);
        }
      }
      if (fixture.expect.publicExcludes) {
        for (const sentinel of fixture.expect.publicExcludes) {
          expect(live.audienceMarkdown).not.toContain(sentinel);
          expect(live.html).not.toContain(sentinel);
        }
      }
      if ('sectionScripts' in fixture.expect) {
        expect(liveSnapshot.sectionScripts).toBe(0);
        expect(cliSnapshot.sectionScripts).toBe(0);
      }
      if ('sectionEventHandlers' in fixture.expect) {
        expect(liveSnapshot.sectionEventHandlers).toBe(0);
        expect(cliSnapshot.sectionEventHandlers).toBe(0);
      }
      report.fixtures.push({
        id: fixture.id,
        path: fixture.path,
        kind: fixture.kind,
        sourceSha256: fixture.sourceSha256,
        comparisons,
        live: liveSnapshot,
        cli: cliSnapshot,
        differences: fixture.intentionalDifferences ?? [],
        outcome: 'pass',
      });
    }

    expect(report.fixtures).toHaveLength(manifest.fixtures.length);
    mkdirSync(path.join(root, 'artifacts'), { recursive: true });
    writeFileSync(path.join(root, 'artifacts', 'marp-compatibility-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  }, 120000);
});
