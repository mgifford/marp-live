/**
 * Write a public, cache-safe revision manifest into the production build.
 *
 * GitHub Actions supplies GITHUB_SHA for the commit (or PR merge) being built.
 * Local builds fall back to git HEAD so the same checks can be rehearsed.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || null;
  } catch {
    return null;
  }
}

const revision = (process.env.GITHUB_SHA || process.env.BUILD_REVISION || git(['rev-parse', 'HEAD']) || '').trim();
if (!revision) {
  throw new Error('Could not determine a build revision. Set GITHUB_SHA or BUILD_REVISION.');
}
const branch = git(['branch', '--show-current']);
const ref = (process.env.GITHUB_REF || process.env.BUILD_REF || (branch ? `refs/heads/${branch}` : '')).trim() || null;
const basePath = (process.env.BASE_URL || '/').replace(/\/?$/, '/');
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

const manifest = {
  schemaVersion: 1,
  application: 'marp-live',
  version: packageJson.version,
  revision,
  ref,
  basePath,
  builtAt: new Date().toISOString(),
  source: process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local',
};

await mkdir(dist, { recursive: true });
await writeFile(path.join(dist, 'revision.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote dist/revision.json for ${revision}${ref ? ` (${ref})` : ''}.`);
