/**
 * Measure the browser-visible load cost of the production build.
 *
 * Usage: pnpm build && pnpm measure
 * Options: --json <file> writes the raw scenario data; --check enforces the
 * documented byte/request budgets (timings are recorded, not gated).
 *
 * Each scenario uses a fresh browser context (cold cache) except for the
 * warm-reload scenario, which reloads the context used by the plain scenario.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.MEASURE_PORT || 4180);
const basePath = process.env.BASE_URL || '/';
const url = new URL(basePath.endsWith('/') ? basePath : `${basePath}/`, `http://${host}:${port}`).href;
const jsonIndex = process.argv.indexOf('--json');
const checkBudgets = process.argv.includes('--check');
const jsonPath = jsonIndex === -1 ? null : process.argv[jsonIndex + 1];

await access(path.join(root, 'dist/index.html')).catch(() => {
  throw new Error('No production build found. Run pnpm build first.');
});

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', host, '--port', String(port), '--strictPort'],
  { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
);
let serverOutput = '';
server.stdout.on('data', chunk => { serverOutput += chunk; });
server.stderr.on('data', chunk => { serverOutput += chunk; });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The preview server has not finished starting.
    }
    await sleep(100);
  }
  throw new Error(`Preview server did not start at ${url}\n${serverOutput}`);
}

function watchResponses(page) {
  const responses = [];
  page.on('response', response => {
    responses.push({ at: performance.now(), response });
  });
  return responses;
}

async function responseSizes(responses, since = 0) {
  const records = [];
  for (const entry of responses) {
    if (entry.at < since) continue;
    const { response } = entry;
    try {
      const request = response.request();
      const sizes = await request.sizes();
      const body = await response.body();
      records.push({
        url: response.url(),
        resourceType: request.resourceType(),
        status: response.status(),
        // Chromium reports -1 encoded bytes for responses served from its cache.
        cached: sizes.responseBodySize < 0,
        encodedBodyBytes: Math.max(0, sizes.responseBodySize),
        responseHeaderBytes: Math.max(0, sizes.responseHeadersSize),
        decodedBodyBytes: body.length,
      });
    } catch {
      // Some navigations do not expose a body once they have been replaced.
    }
  }
  return records;
}

function summarize(records) {
  const round = value => Math.round(value);
  return {
    requests: records.length,
    cachedRequests: records.filter(item => item.cached).length,
    encodedBodyBytes: round(records.reduce((total, item) => total + item.encodedBodyBytes, 0)),
    networkBytes: round(records.reduce((total, item) => total + item.encodedBodyBytes + item.responseHeaderBytes, 0)),
    decodedBodyBytes: round(records.reduce((total, item) => total + item.decodedBodyBytes, 0)),
    resources: records,
  };
}

async function waitForPreview(page) {
  const frame = page.frameLocator('iframe[title="Slide preview"]');
  await frame.locator('section h1').first().waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForLoadState('networkidle');
  return frame;
}

async function navigationTiming(page) {
  return page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0];
    const paints = Object.fromEntries(
      performance.getEntriesByType('paint').map(entry => [entry.name, Math.round(entry.startTime)]),
    );
    return {
      domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
      loadMs: navigation ? Math.round(navigation.loadEventEnd) : null,
      firstContentfulPaintMs: paints['first-contentful-paint'] ?? null,
    };
  });
}

const plainDeck = `# Plain deck\n\nA short deck with no diagrams or math.\n\n---\n\n## Second slide\n\n- One point\n- Another point`;

const diagramDeck = `# Diagram\n\n\`\`\`mermaid\ngraph LR\n  A[Markdown] --> B[Slides]\n\`\`\``;

const codeDeck = `# Code\n\n\`\`\`js\nconst answer = 42;\n\`\`\``;

const mathDeck = `# Math\n\nEuler: $e^{i\\pi}+1=0$`;

const longDeck = Array.from({ length: 60 }, (_, index) =>
  `## Slide ${index + 1}\n\n- A point about slide ${index + 1}\n- Another point`,
).join('\n\n---\n\n');

const routeSession = {
  version: 1,
  id: 'measure-route',
  title: 'Route measure',
  markdown: '# Route measure\n\nText for the route.\n\n---\n\n## Second slide\n\nMore text.',
  appearance: 'original',
  createdAt: 1,
};
const routeScenarios = [
  { name: 'audience-cold', path: 'audience/?session=measure-route#slide=1', ready: page => page.locator('.audience-progress').waitFor({ state: 'visible', timeout: 30000 }) },
  { name: 'presenter-cold', path: 'presenter/?session=measure-route#slide=1', ready: page => page.locator('#presenter-main h2').first().waitFor({ state: 'visible', timeout: 30000 }) },
];

const browser = await chromium.launch();
const results = {};

try {
  await waitForServer();

  const plainContext = await browser.newContext();
  const plainPage = await plainContext.newPage();
  const plainResponses = watchResponses(plainPage);
  const plainStart = performance.now();
  await plainPage.goto(url);
  await waitForPreview(plainPage);
  results['plain-cold'] = {
    elapsedMs: Math.round(performance.now() - plainStart),
    timing: await navigationTiming(plainPage),
    ...summarize(await responseSizes(plainResponses)),
  };

  const warmResponses = watchResponses(plainPage);
  const warmStart = performance.now();
  await plainPage.reload();
  await waitForPreview(plainPage);
  results['warm-reload'] = {
    elapsedMs: Math.round(performance.now() - warmStart),
    timing: await navigationTiming(plainPage),
    ...summarize(await responseSizes(warmResponses)),
  };
  await plainContext.close();

  for (const scenario of routeScenarios) {
    const context = await browser.newContext();
    await context.addInitScript(session => {
      localStorage.setItem('marp-live:audience-sessions:v1', JSON.stringify([session]));
    }, routeSession);
    const page = await context.newPage();
    const responses = watchResponses(page);
    const start = performance.now();
    await page.goto(new URL(scenario.path, url).href);
    await scenario.ready(page);
    await page.waitForLoadState('networkidle');
    results[scenario.name] = {
      elapsedMs: Math.round(performance.now() - start),
      timing: await navigationTiming(page),
      ...summarize(await responseSizes(responses)),
    };
    await context.close();
  }

  const scenarios = [
    { name: 'diagram', deck: diagramDeck, ready: frame => frame.locator('img.mermaid-diagram').first() },
    { name: 'code', deck: codeDeck, ready: frame => frame.locator('section pre.shiki.marp-shiki code.language-js').first() },
    { name: 'math', deck: mathDeck, ready: frame => frame.locator('section .MathJax').first() },
    { name: 'long-60', deck: longDeck, ready: frame => frame.locator('section').nth(59) },
  ];

  for (const scenario of scenarios) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const responses = watchResponses(page);
    await page.goto(url);
    await waitForPreview(page);

    const start = performance.now();
    await page.getByRole('textbox', { name: 'Markdown' }).fill(scenario.deck);
    const frame = page.frameLocator('iframe[title="Slide preview"]');
    await scenario.ready(frame).waitFor({ state: 'visible', timeout: 30000 });
    const elapsedMs = Math.round(performance.now() - start);
    // The page already reached network idle before the edit. Give late lazy
    // chunks a moment to finish without waiting for a second load-state event.
    await page.waitForTimeout(750);

    results[scenario.name] = {
      elapsedMs,
      ...summarize(await responseSizes(responses, start)),
    };
    await context.close();
  }

  console.log('\nBrowser load measurements (encoded bytes; includes request response headers in networkBytes)');
  console.log('scenario      elapsed ms   requests   cached   body bytes   network bytes   decoded bytes');
  for (const [name, result] of Object.entries(results)) {
    console.log(
      name.padEnd(13),
      String(result.elapsedMs ?? '').padStart(10),
      String(result.requests).padStart(10),
      String(result.cachedRequests ?? 0).padStart(8),
      String(result.encodedBodyBytes).padStart(12),
      String(result.networkBytes).padStart(15),
      String(result.decodedBodyBytes).padStart(15),
    );
  }

  if (checkBudgets) {
    const budgets = {
      'plain-cold': { requests: 8, encodedBodyBytes: 1_300_000 },
      diagram: { requests: 16, encodedBodyBytes: 150_000 },
      code: { requests: 1, encodedBodyBytes: 1_500_000 },
      math: { requests: 0, encodedBodyBytes: 0 },
      'long-60': { requests: 0, encodedBodyBytes: 0 },
      'warm-reload': { requests: 1, networkBytes: 2_000 },
      'audience-cold': { requests: 8, encodedBodyBytes: 1_300_000 },
      'presenter-cold': { requests: 8, encodedBodyBytes: 1_300_000 },
    };
    const failures = [];
    for (const [name, limits] of Object.entries(budgets)) {
      for (const [metric, limit] of Object.entries(limits)) {
        const actual = results[name][metric];
        if (actual > limit) {
          failures.push(`${name}.${metric}: ${actual} exceeds budget ${limit}`);
        }
      }
    }
    if (failures.length) {
      for (const failure of failures) console.error(`BUDGET FAILED: ${failure}`);
      process.exitCode = 1;
    } else {
      console.log('\nLoad budgets met (see scripts/measure-load.mjs for the thresholds).');
    }
  }

  if (jsonPath) {
    await mkdir(path.dirname(path.resolve(jsonPath)), { recursive: true });
    await writeFile(jsonPath, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`\nWrote ${jsonPath}`);
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
