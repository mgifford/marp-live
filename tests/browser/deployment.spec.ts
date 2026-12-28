import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

test('production verifier accepts the built subpath revision and rejects a wrong revision', async ({ request, baseURL }) => {
  test.setTimeout(180_000);
  const manifestResponse = await request.get(new URL('revision.json', baseURL).href);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.schemaVersion).toBe(1);
  expect(manifest.application).toBe('marp-live');
  expect(manifest.basePath).toBe(new URL('./', baseURL).pathname);
  expect(manifest.revision).toMatch(/^[0-9a-f]{40}$/);
  if (process.env.GITHUB_SHA) expect(manifest.revision).toBe(process.env.GITHUB_SHA);

  const script = resolve('scripts/verify-production.mjs');
  const env = {
    ...process.env,
    PRODUCTION_URL: baseURL,
    EXPECTED_REVISION: manifest.revision,
    PRODUCTION_VERIFY_TIMEOUT_MS: '20000',
    PRODUCTION_VERIFY_INTERVAL_MS: '100',
  };
  const passed = spawnSync(process.execPath, [script], {
    cwd: resolve('.'),
    env,
    encoding: 'utf8',
    timeout: 120_000,
  });
  expect(passed.status, passed.stderr || passed.stdout).toBe(0);
  expect(passed.stdout).toContain(`Production verification passed for ${manifest.revision}`);

  const failed = spawnSync(process.execPath, [script], {
    cwd: resolve('.'),
    env: {
      ...env,
      EXPECTED_REVISION: '0000000000000000000000000000000000000000',
      PRODUCTION_VERIFY_TIMEOUT_MS: '500',
      PRODUCTION_VERIFY_INTERVAL_MS: '100',
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect(failed.status).toBe(1);
  expect(failed.stderr).toContain('did not match 0000000000000000000000000000000000000000');
});
