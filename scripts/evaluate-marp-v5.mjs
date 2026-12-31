/**
 * Isolated evaluation of stable Marp Core v4.4.0 against the stable v4.4.1 patch,
 * stable Marp Core v5.1.0 lightweight, and the official optional plugins.
 *
 * This is deliberately NOT part of the normal CI or app build:
 * - it installs exact evaluation packages into a temporary directory;
 * - it builds throwaway browser fixtures with Vite;
 * - it needs registry access and the locked Playwright Chromium browser.
 *
 * Production package.json, pnpm-lock.yaml, app sources, CSP and the 1.30 MB
 * initial-load cap are never changed by this script.
 *
 * Usage:
 *   node scripts/evaluate-marp-v5.mjs
 *   node scripts/evaluate-marp-v5.mjs --workdir /tmp/marp-live-v5-eval --json artifacts/marp-v5-evaluation.json
 *   node scripts/evaluate-marp-v5.mjs --skip-install
 *
 * Run from the repository root after `pnpm install` and `pnpm exec playwright install chromium`.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, createServer as createViteServer } from 'vite';
import { chromium } from '@playwright/test';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compatibilityRoot = path.join(repo, 'tests/fixtures/compatibility');
const args = new Map();
const flags = new Set();
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (arg === '--help' || arg === '-h') {
    console.log('Usage: node scripts/evaluate-marp-v5.mjs [--workdir <dir>] [--json <file>] [--skip-install]');
    process.exit(0);
  }
  if (arg === '--skip-install') {
    flags.add(arg);
    continue;
  }
  if (arg === '--workdir' || arg === '--json') {
    const value = process.argv[index + 1];
    if (!value) throw new Error(`${arg} needs a value`);
    args.set(arg, value);
    index += 1;
    continue;
  }
  throw new Error(`Unknown argument: ${arg}`);
}
const workdir = path.resolve(args.get('--workdir') ?? path.join(os.tmpdir(), 'marp-live-v5-eval'));
const jsonPath = path.resolve(args.get('--json') ?? path.join(repo, 'artifacts/marp-v5-evaluation.json'));
const skipInstall = flags.has('--skip-install');

const PINNED = {
  v4Core: '4.4.0',
  v4Latest: '4.4.1',
  v5Core: '5.1.0',
  shiki: '4.8.3',
  pele: '1.13.0',
  katex: '0.19.6',
  katexProductionOverride: '0.18.2',
  mathjax: '4.1.3',
  jsdom: '31.3.0',
};

const v4Env = path.join(workdir, 'env-v4');
const v5Env = path.join(workdir, 'env-v5');

function run(command, commandArgs, { cwd, env = {}, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0 && !allowFailure) {
        reject(new Error(`${command} ${commandArgs.join(' ')} failed (${code}):\n${stderr || stdout}`));
      } else {
        resolve({ code, stdout, stderr });
      }
    });
  });
}

function packageJson(name, dependencies, extra = {}) {
  return `${JSON.stringify({
    name,
    private: true,
    type: 'module',
    dependencies,
    ...extra,
  }, null, 2)}\n`;
}

async function installEnvironment(directory, name, dependencies, extra) {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'package.json'), packageJson(name, dependencies, extra));
  if (skipInstall) {
    try {
      await stat(path.join(directory, 'node_modules'));
      return;
    } catch {
      throw new Error(`--skip-install was passed but ${path.join(directory, 'node_modules')} does not exist`);
    }
  }
  await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: directory,
    env: {
      npm_config_cache: path.join(workdir, '.npm-cache'),
      npm_config_update_notifier: 'false',
    },
  });
}

async function auditProductionGraph(directory) {
  const result = await run('npm', ['audit', '--omit=dev', '--json'], {
    cwd: directory,
    env: {
      npm_config_cache: path.join(workdir, '.npm-cache'),
      npm_config_update_notifier: 'false',
    },
    allowFailure: true,
  });
  try {
    const data = JSON.parse(result.stdout);
    return {
      exitCode: result.code,
      vulnerabilities: data.metadata?.vulnerabilities ?? null,
    };
  } catch {
    return { exitCode: result.code, error: `Could not parse npm audit output: ${result.stderr.slice(0, 300)}` };
  }
}

async function packageVersion(directory, name) {
  try {
    const data = JSON.parse(await readFile(path.join(directory, 'node_modules', name, 'package.json'), 'utf8'));
    return data.version;
  } catch {
    return null;
  }
}

async function packageLicense(directory, name) {
  try {
    const data = JSON.parse(await readFile(path.join(directory, 'node_modules', name, 'package.json'), 'utf8'));
    return typeof data.license === 'string' ? data.license : null;
  } catch {
    return null;
  }
}

async function registryMetadata() {
  const result = await run('npm', [
    'view',
    '@marp-team/marp-core',
    'dist-tags',
    'engines',
    'peerDependencies',
    'time',
    '--json',
  ], {
    cwd: v5Env,
    env: {
      npm_config_cache: path.join(workdir, '.npm-cache'),
      npm_config_update_notifier: 'false',
    },
    allowFailure: true,
  });
  if (result.code !== 0) return { error: `npm view failed (${result.code}): ${result.stderr.slice(0, 300)}` };
  try {
    const data = JSON.parse(result.stdout);
    return {
      distTags: data['dist-tags'] ?? null,
      engines: data.engines ?? null,
      peerDependencies: data.peerDependencies ?? null,
      releaseTimes: {
        [PINNED.v4Core]: data.time?.[PINNED.v4Core] ?? null,
        [PINNED.v4Latest]: data.time?.[PINNED.v4Latest] ?? null,
        [PINNED.v5Core]: data.time?.[PINNED.v5Core] ?? null,
      },
    };
  } catch {
    return { error: `Could not parse npm view output: ${result.stdout.slice(0, 300)}` };
  }
}

const V4_DEPENDENCIES = {
  '@marp-team/marp-core': PINNED.v4Core,
  '@marp-team/marpit': '3.2.3',
  'markdown-it': '14.4.0',
  katex: PINNED.katexProductionOverride,
};
const V4_OVERRIDES = {
  katex: PINNED.katexProductionOverride,
  '@xmldom/xmldom': '0.9.12',
};
const V5_DEPENDENCIES = {
  '@marp-team/marp-core': PINNED.v5Core,
  // Npm alias for the latest v4 stable patch. Its Marpit requirement is ^3.2.4,
  // which is shared safely with v5.
  marp4: `npm:@marp-team/marp-core@${PINNED.v4Latest}`,
  shiki: PINNED.shiki,
  pele: PINNED.pele,
  katex: PINNED.katex,
  '@mathjax/src': PINNED.mathjax,
  '@mathjax/mathjax-bbm-font-extension': PINNED.mathjax,
  '@mathjax/mathjax-bboldx-font-extension': PINNED.mathjax,
  '@mathjax/mathjax-dsfont-font-extension': PINNED.mathjax,
  '@mathjax/mathjax-mhchem-font-extension': PINNED.mathjax,
};

const text = value => (value ?? '').replace(/\s+/g, ' ').trim();

function snapshot(html, css = '') {
  const doc = new JSDOM(html).window.document;
  const svgs = [...doc.querySelectorAll('svg[data-marpit-svg]')];
  const sections = svgs.map(svg => [...svg.querySelectorAll('foreignObject > section')].find(section => {
    const mode = section.getAttribute('data-marpit-advanced-background');
    return mode !== 'background' && mode !== 'pseudo';
  }) ?? svg.querySelector('foreignObject > section')).filter(Boolean);
  const headings = sections.flatMap(section => [...section.querySelectorAll('h1,h2,h3,h4,h5,h6')]);
  const links = sections.flatMap(section => [...section.querySelectorAll('a[href]')]);
  const images = sections.flatMap(section => [...section.querySelectorAll('img')]);
  const code = sections.flatMap(section => [...section.querySelectorAll('code')]);
  const languages = code.map(element => /(?:^|\s)language-([^\s]+)/.exec(element.className || '')?.[1] ?? '').filter(Boolean);
  let sectionScripts = 0;
  let sectionEventHandlers = 0;
  for (const section of sections) {
    sectionScripts += section.querySelectorAll('script').length;
    for (const element of [section, ...section.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) {
        if (/^on/i.test(attribute.name)) sectionEventHandlers += 1;
      }
    }
  }
  const remoteCssUrls = [...new Set([
    ...[...css.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^)"']+)/gi)].map(match => match[1]),
    ...[...css.matchAll(/@import\s+["']?((?:https?:)?\/\/[^;"']+)/gi)].map(match => match[1]),
  ])];
  return {
    slides: sections.length,
    viewBoxes: svgs.map(svg => svg.getAttribute('viewBox')),
    theme: sections[0]?.getAttribute('data-theme') ?? null,
    headings: headings.map(heading => [heading.tagName, text(heading.textContent)]),
    links: links.map(link => [text(link.textContent), link.getAttribute('href')]),
    images: images.map(image => [image.getAttribute('alt'), image.getAttribute('src')]),
    tableCount: sections.reduce((count, section) => count + section.querySelectorAll('table').length, 0),
    codeLanguages: languages,
    hasMath: Boolean(doc.querySelector('mjx-container, .MathJax, .katex')),
    inlineSvgCount: sections.reduce((count, section) => count + section.querySelectorAll('svg').length, 0),
    hasMermaidFence: languages.includes('mermaid'),
    sectionScripts,
    sectionEventHandlers,
    text: sections.map(section => text(section.textContent)).join('\n'),
    htmlBytes: Buffer.byteLength(html),
    cssBytes: Buffer.byteLength(css),
    gzipCombinedBytes: gzipSync(Buffer.from(html + css)).length,
    remoteCssUrls,
    privateSentinelLeak: /COMPAT_PRIVATE_|COMPAT_UNLABELLED_/.test(html + css),
  };
}

function collectMathTokens(tokens) {
  const sources = [];
  const visit = list => {
    for (const token of list ?? []) {
      if (token.type === 'marp_math_inline' || token.type === 'marp_math_block') {
        sources.push((token.content ?? '').replace(/\s+/g, ' ').trim());
      }
      if (token.children?.length) visit(token.children);
    }
  };
  for (const slide of tokens ?? []) visit(slide);
  return sources;
}

function renderQuietly(marp, markdown) {
  const warn = console.warn;
  const error = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    return marp.render(markdown);
  } finally {
    console.warn = warn;
    console.error = error;
  }
}

function inlineTags(html) {
  const doc = new JSDOM(html).window.document;
  return [...doc.querySelectorAll('svg')].map(svg => ({
    class: svg.getAttribute('class'),
    role: svg.getAttribute('role'),
    ariaLabel: svg.getAttribute('aria-label'),
    ariaLabelledby: svg.getAttribute('aria-labelledby'),
    ariaDescribedby: svg.getAttribute('aria-describedby'),
    title: svg.querySelector('title')?.textContent?.trim() ?? null,
    desc: svg.querySelector('desc')?.textContent?.trim() ?? null,
  }));
}

function duplicateIds(html) {
  const doc = new JSDOM(html).window.document;
  const counts = new Map();
  for (const element of doc.querySelectorAll('[id]')) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count }));
}

function mathProbe(marp, markdown) {
  const result = renderQuietly(marp, markdown);
  const doc = new JSDOM(result.html).window.document;
  const sources = collectMathTokens(marp.lastSlideTokens);
  return {
    mathTokens: sources.length,
    mathJaxContainers: doc.querySelectorAll('.MathJax').length,
    mathJaxSvgImages: doc.querySelectorAll('.MathJax svg[role="img"]').length,
    katexMathMl: doc.querySelectorAll('.katex math').length,
    mathJaxSvgStructure: inlineTags(result.html).filter(item => item.role === 'img').slice(0, 5),
    note: 'Current presentation-math.ts labels one source per .MathJax svg[role=img]; v5 MathJax splits an inline expression across multiple SVG images.',
  };
}

const MERMAID_TYPES = {
  flowchart: 'flowchart LR\n  A[Start] --> B[End]',
  sequence: 'sequenceDiagram\n  Alice->>Bob: Hi',
  state: 'stateDiagram-v2\n  [*] --> Still',
  class: 'classDiagram\n  class BankAccount\n  BankAccount : +balance',
  erd: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
  xychart: 'xychart-beta\n  title "Sales"\n  x-axis [jan, feb]\n  bar [5, 8]',
  gantt: 'gantt\n  title A plan\n  dateFormat YYYY-MM-DD\n  section S\n  A task :a1, 2026-01-01, 2d',
  pie: 'pie title Pets\n  "Dogs" : 386',
  mindmap: 'mindmap\n  root((mindmap))',
  unsupported: 'plantuml\n  @startuml\n  Alice -> Bob\n  @enduml',
  invalid: 'flowchart LR\n  A -->',
};

function mermaidProbe(marp) {
  const render = code => `---\nmarp: true\n---\n# Diagram\n\n\`\`\`mermaid\n${code}\n\`\`\`\n`;
  const typeResults = {};
  for (const [name, code] of Object.entries(MERMAID_TYPES)) {
    const result = renderQuietly(marp, render(code));
    const doc = new JSDOM(result.html).window.document;
    const svg = doc.querySelector('section svg.pele');
    const pre = doc.querySelector('section pre > code.language-mermaid');
    typeResults[name] = {
      rendered: Boolean(svg),
      preservedSource: Boolean(pre),
      class: svg?.getAttribute('class') ?? null,
      title: svg?.querySelector('title')?.textContent?.trim() ?? null,
      desc: svg?.querySelector('desc')?.textContent?.trim() ?? null,
      role: svg?.getAttribute('role') ?? null,
      named: Boolean(svg?.getAttribute('aria-label') || svg?.getAttribute('aria-labelledby') || svg?.querySelector('title')),
    };
  }
  const multi = `---\nmarp: true\n---\n# Two labelled diagrams and one unlabelled\n\n\`\`\`mermaid\nflowchart LR\n  accTitle: Flow one\n  accDescr: First flow.\n  A --> B\n\`\`\`\n\n\`\`\`mermaid\nsequenceDiagram\n  accTitle: Sequence two\n  accDescr: Second diagram.\n  Alice->>Bob: Hello\n\`\`\`\n\n\`\`\`mermaid\nflowchart LR\n  C --> D\n\`\`\`\n`;
  const multiResult = renderQuietly(marp, multi);
  const multiDoc = new JSDOM(multiResult.html).window.document;
  const diagrams = [...multiDoc.querySelectorAll('section svg.pele')];
  const accessible = diagrams.map(svg => {
    const labelledBy = svg.getAttribute('aria-labelledby');
    const describedBy = svg.getAttribute('aria-describedby');
    const name = svg.getAttribute('aria-label') || (labelledBy ? labelledBy.split(/\s+/).map(id => multiDoc.getElementById(id)?.textContent ?? '').join(' ').trim() : '');
    const description = describedBy ? describedBy.split(/\s+/).map(id => multiDoc.getElementById(id)?.textContent ?? '').join(' ').trim() : '';
    return { name, description, labelledBy, describedBy };
  });
  const unsafe = renderQuietly(marp, render('flowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B'));
  const unsafeDoc = new JSDOM(unsafe.html).window.document;
  const unsafeSection = unsafeDoc.querySelector('section');
  return {
    types: typeResults,
    multiDiagram: {
      rendered: diagrams.length,
      duplicateIds: duplicateIds(multiResult.html),
      labelled: accessible.filter(item => item.name).length,
      unlabelled: accessible.filter(item => !item.name).length,
      accessibleNames: accessible,
    },
    safety: {
      scriptElements: unsafeDoc.querySelectorAll('script').length,
      eventHandlerAttributes: unsafeSection ? [...unsafeSection.querySelectorAll('*')].flatMap(element => [...element.attributes].filter(attribute => /^on/i.test(attribute.name))).length : null,
      embeddedImgElements: unsafeDoc.querySelectorAll('img').length,
    },
  };
}

async function loadModules() {
  const importFrom = async (directory, relative) => import(pathToFileURL(path.join(directory, relative)).href);
  const v4 = await importFrom(v4Env, 'node_modules/@marp-team/marp-core/lib/marp.js');
  const v4latest = await importFrom(v5Env, 'node_modules/marp4/lib/marp.js');
  const v5 = await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/index.mjs');
  const v5Full = await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/full.mjs');
  const jsdom = await importFrom(v5Env, 'node_modules/jsdom/lib/api.js');
  return {
    V440: v4.Marp || v4.default,
    V441: v4latest.Marp || v4latest.default,
    V5: v5.Marp,
    V5Full: v5Full.Marp,
    shiki: (await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/plugins/shiki/index.mjs')).default,
    mermaid: (await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/plugins/mermaid/index.mjs')).default,
    katex: (await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/plugins/katex/index.mjs')).default,
    mathjax: (await importFrom(v5Env, 'node_modules/@marp-team/marp-core/lib/plugins/mathjax/index.mjs')).default,
    JSDOM: jsdom.JSDOM,
  };
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const fixtures = [];
for (const fixture of JSON.parse(await readFile(path.join(compatibilityRoot, 'manifest.json'), 'utf8')).fixtures) {
  fixtures.push({
    ...fixture,
    source: await readFile(path.join(compatibilityRoot, fixture.path), 'utf8'),
  });
}
for (const fixture of fixtures) {
  const actual = createHash('sha256').update(fixture.source).digest('hex');
  if (actual !== fixture.sourceSha256) throw new Error(`Fixture hash mismatch for ${fixture.id}: ${actual}`);
}
const themeCss = await readFile(path.join(compatibilityRoot, 'project/theme.css'), 'utf8');
const projectSource = fixtures.find(fixture => fixture.id === 'project-16x9')?.source;
if (!projectSource) throw new Error('The shared project-16x9 fixture is missing');

await installEnvironment(v4Env, 'marp-live-v5-eval-v4', V4_DEPENDENCIES, {
  overrides: V4_OVERRIDES,
  devDependencies: { jsdom: PINNED.jsdom },
});
await installEnvironment(v5Env, 'marp-live-v5-eval-v5', V5_DEPENDENCIES, {
  devDependencies: { jsdom: PINNED.jsdom },
});

const modules = await loadModules();
const JSDOM = modules.JSDOM;
const options = { html: false, script: false, emoji: { shortcode: true, unicode: true } };
const makeVariant = {
  'v4.4.0': () => new modules.V440(options),
  'v4.4.1': () => new modules.V441(options),
  'v5.1.0-lightweight': () => new modules.V5(options),
  'v5.1.0-shiki': () => new modules.V5(options).use(modules.shiki()),
  'v5.1.0-mermaid': () => new modules.V5(options).use(modules.mermaid()),
  'v5.1.0-katex': () => new modules.V5(options).use(modules.katex()),
  'v5.1.0-mathjax': () => new modules.V5(options).use(modules.mathjax()),
  'v5.1.0-curated': () => new modules.V5(options).use(modules.shiki()).use(modules.mermaid()).use(modules.mathjax()),
  'v5.1.0-full': () => new modules.V5Full(options),
};
const hasMermaidPlugin = new Set(['v5.1.0-mermaid', 'v5.1.0-curated', 'v5.1.0-full']);
const codeBench = '---\nmarp: true\nlang: en\n---\n\n# Code\n\n```js\nconst value = [1, 2, 3].map((n) => n * 2);\nconsole.log(value);\n```\n';
const mathBench = '---\nmarp: true\nlang: en\n---\n\n# Math\n\nInline $a^2+b^2=c^2$ and display:\n\n$$\\int_0^1 x^2 dx = \\frac{1}{3}$$\n';
const mermaidBench = '---\nmarp: true\nlang: en\n---\n\n# Mermaid\n\n```mermaid\nflowchart LR\n  accTitle: Two step flow\n  accDescr: A start step points to an end step.\n  A[Start] --> B[End]\n```\n';

const nodeResults = {};
for (const [name, make] of Object.entries(makeVariant)) {
  const fixtureResults = {};
  for (const fixture of fixtures) {
    try {
      const marp = make();
      marp.themeSet.add(themeCss);
      const rendered = marp.render(fixture.source);
      fixtureResults[fixture.id] = snapshot(rendered.html, rendered.css);
    } catch (error) {
      fixtureResults[fixture.id] = { error: error instanceof Error ? error.message : String(error) };
    }
  }
  const instance = make();
  instance.themeSet.add(themeCss);
  const warm = (source, count = 5) => {
    instance.render(source);
    const times = [];
    for (let index = 0; index < count; index += 1) {
      const start = performance.now();
      instance.render(source);
      times.push(performance.now() - start);
    }
    return median(times);
  };
  const initTimes = [];
  for (let index = 0; index < 5; index += 1) {
    const start = performance.now();
    make();
    initTimes.push(performance.now() - start);
  }
  const firstTimes = [];
  for (let index = 0; index < 3; index += 1) {
    const start = performance.now();
    const marp = make();
    marp.themeSet.add(themeCss);
    marp.render(projectSource);
    firstTimes.push(performance.now() - start);
  }
  const mathMarp = make();
  const diagramMarp = make();
  nodeResults[name] = {
    fixtures: fixtureResults,
    timingsMs: {
      initializeMedian: +median(initTimes).toFixed(2),
      firstProjectRenderWithInitMedian: +median(firstTimes).toFixed(2),
      warmProjectRenderMedian: +warm(projectSource).toFixed(2),
      warmCodeMedian: +warm(codeBench).toFixed(2),
      warmMathMedian: +warm(mathBench).toFixed(2),
      warmMermaidMedian: +warm(mermaidBench).toFixed(2),
    },
    mathAccessibility: mathProbe(mathMarp, mathBench),
    mermaid: hasMermaidPlugin.has(name) ? mermaidProbe(diagramMarp) : null,
  };
}

const baseline = nodeResults['v4.4.0'];
const comparedFields = [
  'slides', 'viewBoxes', 'theme', 'headings', 'links', 'images', 'tableCount',
  'codeLanguages', 'hasMath', 'inlineSvgCount', 'hasMermaidFence', 'sectionScripts',
  'sectionEventHandlers', 'text', 'remoteCssUrls', 'privateSentinelLeak',
];
for (const [name, result] of Object.entries(nodeResults)) {
  if (name === 'v4.4.0') continue;
  const differences = [];
  for (const [fixtureId, actualFixture] of Object.entries(result.fixtures)) {
    const baselineFixture = baseline.fixtures[fixtureId];
    if (actualFixture.error || baselineFixture.error) {
      if (actualFixture.error !== baselineFixture.error) {
        differences.push({ fixtureId, error: actualFixture.error, baselineError: baselineFixture.error });
      }
      continue;
    }
    for (const field of comparedFields) {
      if (JSON.stringify(actualFixture[field]) !== JSON.stringify(baselineFixture[field])) {
        differences.push({ fixtureId, field, baseline: baselineFixture[field], actual: actualFixture[field] });
      }
    }
  }
  result.differencesFromV440 = differences;
}

// ---- Browser-built fixtures: measure real chunks and requests, not just lib-mode sizes. ----
const v4Browser = path.join(v4Env, 'browser');
const v5Browser = path.join(v5Env, 'browser');
await mkdir(v4Browser, { recursive: true });
await mkdir(v5Browser, { recursive: true });

const browserHtml = title => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body><main><h1>${title}</h1><p id="status">loading</p><div id="result"></div></main>
<script type="module" src="/main.js"></script></body></html>
`;

await writeFile(path.join(v4Browser, 'index.html'), browserHtml('Marp v4 evaluation'));
await writeFile(path.join(v4Browser, 'main.js'), `import { Marp } from '@marp-team/marp-core';
const marp = new Marp({ html: false, script: false });
window.renderFeature = async (_name, markdown) => {
  try {
    const started = performance.now();
    const result = marp.render(markdown);
    const renderMs = Math.round(performance.now() - started);
    document.getElementById('result').innerHTML = result.html;
    document.getElementById('status').textContent = 'ready v4 ' + renderMs + 'ms';
    return { ms: renderMs, html: result.html.length, css: result.css.length };
  } catch (error) {
    const message = String(error?.stack || error);
    document.getElementById('status').textContent = 'error v4 ' + message;
    return { error: message };
  }
};
document.getElementById('status').textContent = 'base ready';
`);

const v5FeatureEntries = {
  shiki: `const plugin = (await import('@marp-team/marp-core/plugins/shiki')).default; return () => new Marp(options).use(plugin());`,
  mermaid: `const plugin = (await import('@marp-team/marp-core/plugins/mermaid')).default; return () => new Marp(options).use(plugin());`,
  katex: `const plugin = (await import('@marp-team/marp-core/plugins/katex')).default; return () => new Marp(options).use(plugin());`,
  mathjax: `const plugin = (await import('@marp-team/marp-core/plugins/mathjax')).default; return () => new Marp(options).use(plugin());`,
};
await writeFile(path.join(v5Browser, 'index.html'), browserHtml('Marp v5 evaluation'));
await writeFile(path.join(v5Browser, 'main.js'), `import { Marp } from '@marp-team/marp-core';
const options = { html: false, script: false };
const features = {
  lightweight: async () => () => new Marp(options),
  ${Object.entries(v5FeatureEntries).map(([name, body]) => `${name}: async () => { ${body} }`).join(',\n  ')},
  curated: async () => {
    const [shiki, mermaid, mathjax] = await Promise.all([
      import('@marp-team/marp-core/plugins/shiki'),
      import('@marp-team/marp-core/plugins/mermaid'),
      import('@marp-team/marp-core/plugins/mathjax'),
    ]);
    return () => new Marp(options).use(shiki.default()).use(mermaid.default()).use(mathjax.default());
  },
  full: async () => (await import('@marp-team/marp-core/full')).Marp,
};
window.renderFeature = async (name, markdown) => {
  document.getElementById('status').textContent = 'loading ' + name;
  try {
    const make = await features[name]();
    const marp = name === 'full' ? new make(options) : make();
    const started = performance.now();
    const result = marp.render(markdown);
    const renderMs = Math.round(performance.now() - started);
    document.getElementById('result').innerHTML = result.html;
    document.getElementById('status').textContent = 'ready ' + name + ' ' + renderMs + 'ms';
    return { ms: renderMs, html: result.html.length, css: result.css.length };
  } catch (error) {
    const message = String(error?.stack || error);
    document.getElementById('status').textContent = 'error ' + name + ' ' + message;
    return { error: message };
  }
};
document.getElementById('status').textContent = 'base ready';
`);

const distV4 = path.join(workdir, 'dist-v4');
const distV5 = path.join(workdir, 'dist-v5');
for (const [appRoot, outDir] of [[v4Browser, distV4], [v5Browser, distV5]]) {
  await build({
    configFile: false,
    logLevel: 'silent',
    root: appRoot,
    build: { outDir, emptyOutDir: true, minify: 'oxc', chunkSizeWarningLimit: 20000 },
  });
  await mkdir(path.join(outDir, 'assets'), { recursive: true });
  await cp(
    path.join(compatibilityRoot, 'project/assets/accessibility-mark.svg'),
    path.join(outDir, 'assets/accessibility-mark.svg'),
  );
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
async function startServer(root, overrides = {}) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      let body;
      if (Object.hasOwn(overrides, pathname)) {
        body = overrides[pathname];
      } else {
        const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
        if (!file.startsWith(root + path.sep)) throw new Error('outside root');
        body = await readFile(file);
      }
      const extension = path.extname(pathname === '/' ? 'index.html' : pathname);
      const headers = { 'content-type': MIME[extension] ?? 'application/octet-stream', 'cache-control': 'no-store' };
      const compressible = ['.html', '.js', '.mjs', '.css', '.svg'].includes(extension);
      if (compressible && request.headers['accept-encoding']?.includes('gzip')) {
        const compressed = gzipSync(body);
        headers['content-encoding'] = 'gzip';
        headers['content-length'] = String(compressed.length);
        response.writeHead(200, headers);
        response.end(compressed);
      } else {
        headers['content-length'] = String(body.length);
        response.writeHead(200, headers);
        response.end(body);
      }
    } catch {
      response.writeHead(404, { 'cache-control': 'no-store' });
      response.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

function watchResponses(page) {
  const responses = [];
  page.on('response', response => responses.push({ at: performance.now(), response }));
  return responses;
}
async function responseRecords(responses, since = 0, initial = false) {
  const records = [];
  for (const entry of responses) {
    if ((entry.at >= since) === initial) continue;
    try {
      const { response } = entry;
      const request = response.request();
      const sizes = await request.sizes();
      const body = await response.body();
      records.push({
        url: response.url(),
        resourceType: request.resourceType(),
        status: response.status(),
        cached: sizes.responseBodySize < 0,
        encodedBodyBytes: Math.max(0, sizes.responseBodySize),
        responseHeaderBytes: Math.max(0, sizes.responseHeadersSize),
        decodedBodyBytes: body.length,
      });
    } catch {
      // Responses replaced by navigation or aborted by a route do not expose a body.
    }
  }
  return records;
}
function summarize(records) {
  return {
    requests: records.length,
    cachedRequests: records.filter(record => record.cached).length,
    encodedBodyBytes: Math.round(records.reduce((sum, record) => sum + record.encodedBodyBytes, 0)),
    networkBytes: Math.round(records.reduce((sum, record) => sum + record.encodedBodyBytes + record.responseHeaderBytes, 0)),
    decodedBodyBytes: Math.round(records.reduce((sum, record) => sum + record.decodedBodyBytes, 0)),
    resources: records,
  };
}

const simpleDeck = '# Plain\n\nText only.';
const browserCases = {
  v4: [
    { name: 'plain', deck: simpleDeck },
    { name: 'project', deck: projectSource },
    { name: 'code', deck: codeBench },
    { name: 'math', deck: mathBench },
    { name: 'mermaid', deck: mermaidBench },
  ],
  v5: [
    { name: 'plain-lightweight', feature: 'lightweight', deck: simpleDeck },
    { name: 'code-shiki', feature: 'shiki', deck: codeBench },
    { name: 'math-katex', feature: 'katex', deck: mathBench },
    { name: 'math-mathjax', feature: 'mathjax', deck: mathBench },
    { name: 'diagram-mermaid', feature: 'mermaid', deck: mermaidBench },
    { name: 'project-curated', feature: 'curated', deck: projectSource },
    { name: 'project-full', feature: 'full', deck: projectSource },
  ],
};
const browserResults = {};
const browser = await chromium.launch();
const chromiumVersion = await browser.version();
try {
  for (const [label, root, cases] of [['v4.4.0', distV4, browserCases.v4], ['v5.1.0', distV5, browserCases.v5]]) {
    const { server, url } = await startServer(root);
    try {
      for (const scenario of cases) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const page = await context.newPage();
        const responses = watchResponses(page);
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForFunction(() => document.getElementById('status')?.textContent?.startsWith('base ready'), null, { timeout: 60000 });
        const since = performance.now();
        const result = await page.evaluate(({ feature, markdown }) => window.renderFeature(feature, markdown), {
          feature: scenario.feature ?? 'v4',
          markdown: scenario.deck,
        });
        if (result?.error) throw new Error(`${label}/${scenario.name}: ${result.error}`);
        await page.waitForTimeout(250);
        const initial = summarize(await responseRecords(responses, since, true));
        const feature = summarize(await responseRecords(responses, since, false));
        browserResults[`${label}/${scenario.name}`] = {
          initial,
          feature,
          total: {
            requests: initial.requests + feature.requests,
            encodedBodyBytes: initial.encodedBodyBytes + feature.encodedBodyBytes,
            networkBytes: initial.networkBytes + feature.networkBytes,
            decodedBodyBytes: initial.decodedBodyBytes + feature.decodedBodyBytes,
          },
          renderMs: result.ms,
        };
        await context.close();
      }
    } finally {
      server.close();
    }
  }

  // Remote-request behavior of generated output under the app's current CSP shape.
  const networkSources = {
    'v4.4.0': () => new modules.V440(options).render(projectSource),
    'v5.1.0-katex-default': () => new modules.V5(options).use(modules.katex()).render(projectSource),
    'v5.1.0-katex-local-fonts': () => new modules.V5(options).use(modules.katex({ fontPath: '/assets/katex-fonts/' })).render(projectSource),
    'v5.1.0-curated': () => new modules.V5(options).use(modules.shiki()).use(modules.mermaid()).use(modules.mathjax()).render(projectSource),
    'v5.1.0-full': () => new modules.V5Full(options).render(projectSource),
  };
  const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src https: data:; base-uri 'none'; form-action 'none'; object-src 'none'";
  const networkResults = {};
  for (const [name, render] of Object.entries(networkSources)) {
    const { html, css } = render();
    const remoteCssUrls = [...new Set([
      ...[...css.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^)"']+)/gi)].map(match => match[1]),
      ...[...css.matchAll(/@import\s+["']?((?:https?:)?\/\/[^;"']+)/gi)].map(match => match[1]),
    ])];
    const context = await browser.newContext();
    const page = await context.newPage();
    const requested = [];
    await page.route('**/*', route => {
      const request = route.request();
      if (/^https?:/i.test(request.url())) requested.push({ url: request.url(), resourceType: request.resourceType() });
      void route.abort();
    });
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${css.replace(/<\/style/gi, '\\3c ')}</style></head><body>${html}</body></html>`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(700);
    networkResults[name] = {
      requests: requested.length,
      hosts: [...new Set(requested.map(item => new URL(item.url).host))],
      remoteCssUrlCount: remoteCssUrls.length,
      method: 'Requests observed with network access deliberately aborted, so fallback font formats may be attempted.',
      urls: requested.map(item => item.url),
    };
    await context.close();
  }

  // Current browser adapter (Mermaid 10.x) on the same diagram subset.
  const currentMermaidHtml = `<!doctype html><html><body><div id="root"></div><script type="module">
import mermaid from '/node_modules/mermaid/dist/mermaid.esm.min.mjs';
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', flowchart: { htmlLabels: false } });
window.runDiagram = async (code, id) => {
  try {
    const { svg } = await mermaid.render(id, code);
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const title = parsed.querySelector('title')?.textContent?.trim() || '';
    const desc = parsed.querySelector('desc')?.textContent?.trim() || '';
    return {
      ok: parsed.documentElement.localName === 'svg',
      role: parsed.documentElement.getAttribute('role'),
      title,
      desc,
      alt: [title, desc].filter(Boolean).join('. ') || 'Mermaid diagram: ' + code.trim(),
      labelledby: parsed.documentElement.getAttribute('aria-labelledby'),
      scriptElements: parsed.querySelectorAll('script').length,
      eventHandlerAttributes: [...parsed.querySelectorAll('*')].flatMap(element => [...element.attributes].filter(attribute => /^on/i.test(attribute.name))).length,
      length: svg.length,
    };
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 300) };
  }
};
</script></body></html>`;
  const mermaidServer = await startServer(repo, { '/eval-mermaid10.html': Buffer.from(currentMermaidHtml) });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${mermaidServer.url}/eval-mermaid10.html`);
    await page.waitForTimeout(500);
    const currentMermaid = {};
    let index = 0;
    for (const [name, code] of Object.entries(MERMAID_TYPES)) {
      currentMermaid[name] = await page.evaluate(({ source, id }) => window.runDiagram(source, id), { source: code, id: `eval-${index += 1}` });
    }
    currentMermaid.labeled = await page.evaluate(
      ({ source, id }) => window.runDiagram(source, id),
      {
        source: 'flowchart LR\n  accTitle: Review flow\n  accDescr: Draft leads to review.\n  A --> B',
        id: `eval-${index += 1}`,
      },
    );
    networkResults.currentMermaid10 = currentMermaid;
    await page.close();
  } finally {
    mermaidServer.server.close();
  }

  // Standalone export and print-to-PDF sizes through the app's actual HTML wrapper.
  const vite = await createViteServer({
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true },
  });
  let wrapInHtmlDocument;
  try {
    wrapInHtmlDocument = (await vite.ssrLoadModule('/src/lib/presentation-html.ts')).wrapInHtmlDocument;
  } finally {
    await vite.close();
  }
  const exportRoot = path.join(workdir, 'export-root');
  await rm(exportRoot, { recursive: true, force: true });
  await mkdir(path.join(exportRoot, 'assets'), { recursive: true });
  await cp(
    path.join(compatibilityRoot, 'project/assets/accessibility-mark.svg'),
    path.join(exportRoot, 'assets/accessibility-mark.svg'),
  );
  const exportServer = await startServer(exportRoot);
  const exportResults = {};
  try {
    for (const [name, make] of Object.entries(makeVariant)) {
      const rendered = make().render(projectSource);
      const exported = wrapInHtmlDocument(rendered.html, rendered.css, 'light', 'en-CA');
      await writeFile(path.join(exportRoot, 'index.html'), exported);
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto(exportServer.url, { waitUntil: 'load' });
      await page.emulateMedia({ media: 'print' });
      await page.waitForTimeout(100);
      const pdf = await page.pdf({
        format: 'Letter',
        printBackground: true,
        preferCSSPageSize: false,
        margin: { top: '0', bottom: '0', left: '0', right: '0' },
      });
      await page.close();
      exportResults[name] = {
        renderHtmlBytes: Buffer.byteLength(rendered.html),
        renderCssBytes: Buffer.byteLength(rendered.css),
        exportHtmlBytes: Buffer.byteLength(exported),
        exportGzipBytes: gzipSync(Buffer.from(exported)).length,
        pdfBytes: pdf.length,
      };
    }
  } finally {
    exportServer.server.close();
  }

  const audits = {
    'v4.4.0-production-graph': await auditProductionGraph(v4Env),
    'v5.1.0-full-optional-peers': await auditProductionGraph(v5Env),
  };
  const repoPackage = JSON.parse(await readFile(path.join(repo, 'package.json'), 'utf8'));
  const upstream = await registryMetadata();
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    upstream: {
      checkedAt: new Date().toISOString().slice(0, 10),
      evaluated: {
        v4Production: PINNED.v4Core,
        v4LatestPatch: PINNED.v4Latest,
        v5: PINNED.v5Core,
      },
      registry: upstream,
    },
    environment: {
      platform: process.platform,
      architecture: process.arch,
      node: process.version,
      chromiumVersion,
      playwrightTestVersion: await (async () => {
        try {
          return JSON.parse(await readFile(path.join(repo, 'node_modules/@playwright/test/package.json'), 'utf8')).version;
        } catch {
          return null;
        }
      })(),
      playwrightTest: repoPackage.devDependencies?.['@playwright/test'] ?? null,
      currentMermaid: await packageVersion(repo, 'mermaid'),
    },
    pins: PINNED,
    fixtures: fixtures.map(fixture => ({
      id: fixture.id,
      path: fixture.path,
      sourceSha256: fixture.sourceSha256,
    })),
    resolved: {
      v4: {
        marpCore: await packageVersion(v4Env, '@marp-team/marp-core'),
        marpit: await packageVersion(v4Env, '@marp-team/marpit'),
        markdownIt: await packageVersion(v4Env, 'markdown-it'),
        katex: await packageVersion(v4Env, 'katex'),
        jsdom: await packageVersion(v4Env, 'jsdom'),
      },
      v5: {
        marpCore: await packageVersion(v5Env, '@marp-team/marp-core'),
        marp4Alias: await packageVersion(v5Env, 'marp4'),
        marpit: await packageVersion(v5Env, '@marp-team/marpit'),
        markdownIt: await packageVersion(v5Env, 'markdown-it'),
        shiki: await packageVersion(v5Env, 'shiki'),
        pele: await packageVersion(v5Env, 'pele'),
        katex: await packageVersion(v5Env, 'katex'),
        mathjax: await packageVersion(v5Env, '@mathjax/src'),
        jsdom: await packageVersion(v5Env, 'jsdom'),
      },
    },
    licenses: {
      '@marp-team/marp-core': await packageLicense(v5Env, '@marp-team/marp-core'),
      shiki: await packageLicense(v5Env, 'shiki'),
      pele: await packageLicense(v5Env, 'pele'),
      katex: await packageLicense(v5Env, 'katex'),
      '@mathjax/src': await packageLicense(v5Env, '@mathjax/src'),
    },
    audits,
    node: nodeResults,
    browser: browserResults,
    network: networkResults,
    exportAndPrint: exportResults,
    limitations: [
      'This is an isolated Node/browser evaluation, not a production integration or conformance result.',
      'Timings are single-machine medians for shared fixtures; they are indicative and not gated.',
      'The current app shell, editor diagnostics and custom local-theme code are not included in the browser chunks.',
      'The PDF probe uses the current export wrapper and a print Letter page; KaTeX local font assets are not shipped, so its PDF size is a relative estimate.',
      'Mermaid syntax beyond the shared fixture and the explicit diagram probes is untested; manual AT and visual comparison remain outstanding.',
      'No production dependency, lockfile, CSP, build output or 1.30 MB load budget is changed by this evaluation.',
    ],
  };
  await mkdir(path.dirname(jsonPath), { recursive: true });
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

  for (const [name, result] of Object.entries(nodeResults)) {
    const project = result.fixtures['project-16x9'];
    console.log(`${name}: differences=${result.differencesFromV440?.length ?? 0} html=${project.htmlBytes} css=${project.cssBytes} gzip=${project.gzipCombinedBytes} math=${project.hasMath} code=${project.codeLanguages.join(',')}`);
  }
  for (const [name, result] of Object.entries(browserResults)) {
    console.log(`${name}: requests=${result.total.requests} encoded=${result.total.encodedBodyBytes} decoded=${result.total.decodedBodyBytes}`);
  }
  console.log(`Audits: v4=${JSON.stringify(audits['v4.4.0-production-graph'].vulnerabilities)} v5=${JSON.stringify(audits['v5.1.0-full-optional-peers'].vulnerabilities)}`);
  console.log(`Wrote ${jsonPath}`);
} finally {
  await browser.close();
}
