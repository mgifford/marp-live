# GitHub Pages deployment and revision verification

The production site is [mgifford.github.io/marp-live/](https://mgifford.github.io/marp-live/).
It is published by `.github/workflows/checks.yml` only on a successful `main`
build. Pull requests verify the build but do not deploy.

## 28 December 2026 release-blocker evidence

The main run after Phase 2C ([run 52308459728](https://github.com/mgifford/marp-live/actions/runs/52308459728),
commit `19e58daaa9fe99874888750eb19664611709cce4`) had a successful `verify`
job (all audit, lint, type, unit, browser, SBOM and load-budget steps) but its
`deploy` job failed during `Set up job` with:

```text
Unable to resolve action `actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f61346`,
unable to find version `368f82528645a54fb793d4d04e342629a3f61346`
```

The workflow pin was one character off the official `v5.0.1` tag commit. GitHub's
API shows the tag points to `368f82528645a54fb793d4d04e342629a3f51346` (release
published 2026-09-01); that commit and its `action.yml` exist. The typo
`…a3f61346` has no commit, so this was action-resolution failure, not a Pages
permissions/environment problem or a statement that the official SHA is invalid.
The pin was correct before Phase 1D commit `5b1b28f` accidentally changed the
last part of the SHA.

The public site remained the Phase 1C deployment: on 28 December its HTML
referenced old hashed assets (`index-8epFq20W.js`, plus the old
`vendor-mermaid` module) and `/vite.svg`, had `last-modified` 27 December
04:42:56 GMT, and returned HTTP 404 for `/marp-live/revision.json`. HTTP 200
alone therefore did not mean the requested revision was deployed.

## What the workflow does now

- The deploy step uses the reviewed official `v5.0.1` tag commit
  `actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346`.
- `pnpm build` runs `vite build`, then writes `dist/revision.json` through
  `scripts/write-build-revision.mjs`. On GitHub Actions `revision` is
  `GITHUB_SHA` (the exact main commit being deployed), with the ref, package
  version, base path and public build time. Local builds fall back to git HEAD.
  No secret or token is included.
- After `deploy` succeeds on `main`, the `production-verify` job runs
  `pnpm verify:production` with `EXPECTED_REVISION: ${{ github.sha }}` and
  `PRODUCTION_URL: https://mgifford.github.io/marp-live/`. It runs only for
  this repository's main branch and does not change PR deployment rules.
- Permissions, environment approval, artifact upload, the `/marp-live/` base
  path and existing verification safeguards are unchanged. The smoke job has
  read-only repository contents and no extra deployment permission.

## `scripts/verify-production.mjs`

The verifier is dependency-light Node plus the already-installed Playwright
Chromium. It fails non-zero and prints a diagnosis hint; it never writes to the
site or changes browser storage outside its temporary browser context.

1. **Exact revision first.** `revision.json` is fetched with a random
   cache-busting query and `cache-control: no-cache`. Its `schemaVersion` must
   be 1, its `basePath` must equal the URL path, and its `revision` must equal
   `EXPECTED_REVISION`. If Pages is still serving the previous deployment or
   the new manifest has not propagated, it retries (default 120 seconds; the
   workflow allows 180 seconds) before failing with the last observed value.
2. **Index and assets under the subpath.** It fetches `index.html` with another
   cache-busting query, extracts its script/link URLs, requires them to be
   same-origin and under `/marp-live/`, fetches every asset, and checks status,
   non-empty body and JavaScript/CSS content type. A stale absolute asset path
   such as `/vite.svg` or a missing hashed file fails.
3. **Interactive production smoke** in a fresh headless Chromium context:
   - default workspace, preview position, outline toggle and accessible splitter;
   - File menu entries for New/Open, **Convert legacy deck…**, **Deck settings…**
     and all three exports, plus the real opt-in legacy conversion preview:
     warning/diff presence, unchanged editor before Apply, Apply, reload and the
     recovery banner;
   - Format, Insert and Templates source-tool menus;
   - a synthetic Unicode draft with a labelled note: type it, observe
     `dirty` → `saving` → `saved`, reload, require `Draft restored from this device` and the
     exact source, and see the speaker note in the Support panel;
   - native source insertion (bold) and undo;
   - present fullscreen, slide position, End to the last migrated slide, Escape
     exit and return of focus to the Present fullscreen button.
   - page errors, failed same-origin responses and third-party requests fail the
     smoke.

The smoke uses a unique timestamp/prefix marker and a throwaway browser context,
so there is no cross-run draft state and no production data is edited.

### Cache and retry behaviour

GitHub Pages commonly serves HTML with a short cache lifetime (the pre-fix
production response had `cache-control: max-age=600`) and keeps hashed assets
immutable. The verifier never trusts a plain 200: manifest and HTML requests
include a random query parameter and no-cache headers. If the just-finished
deployment has not propagated, revision polling retries at a bounded interval
until the deadline; mismatches and HTTP errors are retried, not accepted.
After the deadline it reports the last observed revision/status so a stale
Pages cache is distinguishable from a broken build. Do not disable the
revision check to get past a cache lag; re-run the workflow or the verifier,
then inspect the deploy log and Pages environment approval if it persists.

## Local rehearsal and diagnosis

```bash
# Build exactly like production (revision comes from GITHUB_SHA when supplied)
GITHUB_SHA="$(git rev-parse HEAD)" BASE_URL=/marp-live/ pnpm build
pnpm exec vite preview --host 127.0.0.1 --port 4173 --strictPort

# In another terminal (use a WHATWG-fetch-safe port, not 4190)
EXPECTED_REVISION="$(node -e 'console.log(require("./dist/revision.json").revision)')" \
  PRODUCTION_URL=http://127.0.0.1:4173/marp-live/ pnpm verify:production

# Against the real deployment (after a merge)
EXPECTED_REVISION="$(git rev-parse HEAD)" pnpm verify:production
```

`pnpm verify:production` runs against `https://mgifford.github.io/marp-live/`
by default. Override with `PRODUCTION_URL`, `EXPECTED_REVISION`,
`PRODUCTION_VERIFY_TIMEOUT_MS` (default 120000) or
`PRODUCTION_VERIFY_INTERVAL_MS` (default 5000). The browser test
`tests/browser/deployment.spec.ts` runs the verifier against the local built
subpath, and checks that a deliberately wrong revision fails.

If deployment or verification fails:

1. Read the Checks run's `verify`, `deploy` and `production-verify` jobs. A
   deploy-step failure before the action runs is usually an action reference,
   permission or environment issue; a verifier failure is usually stale cache
   or a missing/wrong asset.
2. Before changing any pin, check the official release/tag commit, for example
   `gh api repos/actions/deploy-pages/git/ref/tags/v5.0.1`, and compare the
   exact commit ID and `action.yml`.
3. Fetch `https://mgifford.github.io/marp-live/revision.json?verify=<timestamp>`
   and compare it with `github.sha`; also check whether `index.html` references
   asset paths under `/marp-live/` and whether those URLs return content.
4. Check that the `github-pages` environment approval was granted and that the
   Pages source is GitHub Actions. Do not bypass the deployment workflow or push
   directly to `main`.
5. Re-run production verification after the cache/deployment settles. A full
   workflow re-run on the same main commit is the reproducible escalation path.


## Local rehearsal evidence (28 December 2026)

- A local build with `GITHUB_SHA` and `BASE_URL=/marp-live/` wrote a manifest
  matching its revision; `verify:production` passed against a local preview on
  port 4173 (revision manifest, two subpath assets, workspace/outline, File
  menu, local draft save/reload, source tool/undo and presentation controls).
- The same verifier with a deliberately wrong `EXPECTED_REVISION` exited 1
  with the last observed revision.
- A temporary copy of the build with the main script asset removed exited 1 on
  that asset's HTTP 404 after the revision manifest matched.
- Before the fix, the verifier against the real site exited 1: with a short
  timeout its last result was `revision.json returned HTTP 404`.

After the #27 fix merged, main run
[52319957398](https://github.com/mgifford/marp-live/actions/runs/52319957398)
completed `verify` (2m5s), `deploy` (10s) and `production-verify` (35s);
production reported `c95ca60d512f43bd5d7531271364ea1154cb97f1`. After #28 merged,
main run
[52327419618](https://github.com/mgifford/marp-live/actions/runs/52327419618)
completed `verify` (2m4s), `deploy` (21s) and `production-verify` (40s) for
`02c4828a0e8e96af0ed7fff5028a850e1f808d19`; an independent
`EXPECTED_REVISION=$(git rev-parse HEAD) pnpm verify:production` also passed,
and production `revision.json` reported that exact main revision. The
earlier pre-fix failure was real: `revision.json` returned HTTP 404 and
production served the old Phase 1C build. The deployment diagnosis and
cache/retry runbook above are the resolution record for #26.

After the #29 acceptance changes merged, main run
[52337388791](https://github.com/mgifford/marp-live/actions/runs/52337388791)
also completed: `verify` 2m21s, `deploy` 9s and `production-verify` 40s for
`3bd2bf6c6dbb20289e908cc9199bdeefcb5058b8`. Production `revision.json` reports
that revision. An independent `EXPECTED_REVISION=$(git rev-parse HEAD)
pnpm verify:production` passed, including the expanded legacy
migration/recovery smoke that this acceptance PR introduced. The deployed
smoke is the proof for the post-merge check; no production settings or
permissions were changed.
