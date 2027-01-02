# Dependency security and supply-chain evidence

Snapshot: 2026-12-28, pnpm 10.28.0, Node.js 22.23.5, lockfile on main
`3bd2bf6c6dbb20289e908cc9199bdeefcb5058b8` (after #29). The acceptance re-run
(199 unit / 115 browser tests) still reported zero advisories at every severity. Re-run the commands
below after changing dependencies; this is a point-in-time record, not a claim
that future advisories do not exist.

## Marp Core v5 migration snapshot (1 January 2027)

Snapshot: Marp Core v5 migration branch, pnpm 10.28.0, Node.js 22.23.5. This
supersedes the 28 December 2026 totals below for the current lockfile.

- `pnpm audit --json` reports **0 critical, 0 high, 0 moderate, 0 low** across
  **421 dependency entries**.
- `pnpm audit --audit-level high` (production and development) and `pnpm audit
  --prod --audit-level high` both exit 0.
- `pnpm sbom` writes **420 components**: **196 production** and **224
  development-only**.
- The migration adds exact direct dependencies: `@marp-team/marp-core@5.1.0`,
  `shiki@4.8.3`, `@mathjax/src@4.1.3` and the four MathJax font extensions at
  4.1.3. `mermaid` remains `^10.9.8`; `yaml` is unchanged. The old Core 4
  highlight.js path is no longer in the graph.
- The existing `katex` 0.18.2 override is still active for Core 5.1.0 and
  Mermaid 10.9.8; the `@xmldom/xmldom` 0.9.12 override is still used by
  `@mathjax/src` 4.1.3 → `speech-rule-engine`. Neither override was removed or
  widened, and no audit ignore or exception was added.

The full gate and SBOM are re-run after the migration; see [the migration
guide](marp-v5-migration.md) for the behavioural and load evidence. This
snapshot is point-in-time advisory data, not a guarantee about future
advisories.

## Baseline (main at 9fbd5f8)

`pnpm audit --json` reported **50 high-or-critical and 39 moderate-or-low
findings** across 624 dependencies: 5 critical, 31 high, 34 moderate, 5 low.
The critical work was development-toolchain code (Vite, Vitest, Tinypool and
cross-spawn). The existing production-only gate was green but only covered
high severity production dependencies; `pnpm audit --prod` still reported two
low KaTeX advisories.

The important problems were not in Marp rendering itself:

- Vite 5.4.21, Vitest 1.6.1 and their worker/launcher dependencies had critical
  development-server findings.
- The build also pulled in unused `vite-plugin-node-polyfills`/`util` chains
  with vulnerable crypto and URL helpers.
- Nested build-time packages (brace-expansion, minimatch, picomatch, postcss,
  js-yaml, qs, semver, ws, cross-spawn and others) were behind patched
  releases.

## Changes

- Svelte 4.2.20 → 5.63.0 and migrated the three components to runes plus the
  Svelte 5 `mount()` API. Legacy event directives and reactive statements were
  removed so `svelte-check` reports zero warnings.
- Vite 5.4.21 → 8.4.6 (Rolldown build), `@sveltejs/vite-plugin-svelte` 3.1.2 →
  7.4.0, Vitest 1.6.1 → 5.1.2, `@vitest/ui` 1.6.1 → 5.1.2, jsdom 23.2.0 →
  31.3.0 and svelte-check 3.8.6 → 4.8.2.
- ESLint 8.57.1 → 10.17.0 with a flat `eslint.config.js`, `@typescript-eslint`
  6.21.0 → 8.77.0 and `eslint-plugin-svelte` 2.46.1 → 3.24.1.
- Removed unused dependencies: `vite-plugin-node-polyfills`,
  `vite-plugin-lib-inject-css`, `vite-plugin-string` and `util`. The build,
  unit suite and browser suite were verified without the polyfill plugin.
- Kept TypeScript 5.9.3 rather than taking the TypeScript 7 release because
  `@typescript-eslint` 8.77 declares support for TypeScript `<6.1.0`.
- Raised the Node engine requirement to `>=22.12.0` for Vite 8.
- Added two narrow, documented overrides because no released parent range
  covers the patched versions yet:
  - `katex` → 0.18.2 (used by Marp Core and Mermaid; fixes the low prototype
    pollution advisory). Inline math and Mermaid rendering were re-tested.
  - `@xmldom/xmldom` → 0.9.12 (used by MathJax's speech-rule-engine; the
    parent pinned 0.9.8). XML parsing is not exposed to author input through
    this application.
- Browser rendering no longer calls a CDN: Marp's Twemoji image conversion is
  disabled, so emoji stay as text; the starter deck no longer uses remote
  images/CSS and the unresolved `/vite.svg` favicon request was removed.
- Phase 2C adds direct dependency `yaml` 2.9.1 for targeted Deck settings edits
  that preserve unknown front matter. The opt-in legacy migration module is a
  lazy chunk; its YAML use shares the dependency. `pnpm audit --audit-level
  high` remains clean (369 locked dependencies).

## After

`pnpm audit --audit-level high` (production **and** development dependencies)
exits 0. `pnpm audit --json` reports **0 critical, 0 high, 0 moderate, 0 low**
for 369 locked dependencies at this snapshot. `pnpm audit --prod
--audit-level high` is also clean.

**Removal condition for the overrides:** delete each override when
`@marp-team/marp-core`/`mermaid` accept a patched KaTeX range and
`mathjax-full`/`speech-rule-engine` accept a patched xmldom range. The
maintainers own that follow-up; Dependabot will surface new ranges.

## Reproduce

```bash
pnpm install --frozen-lockfile
pnpm audit --json
pnpm audit --audit-level high
pnpm audit --prod --audit-level high
pnpm sbom      # writes artifacts/marp-live.cdx.json (CycloneDX 1.5)
```

At the 28 December snapshot the generated SBOM contained 368 components: 142
production and 226 development-only. CI uploads the SBOM and load measurements
as the `dependency-and-load-evidence` artifact.

## Snapshot interpretation after #28

At that snapshot `pnpm audit --json` metadata reported 369 dependency entries
and zero vulnerabilities, and a fresh `pnpm sbom` artifact contained 368
components: 142 production and 226 development-only. The audit count is the package-manager
dependency total; the CycloneDX component list is deduplicated by
`name@version`. Neither field is an advisory total, so this is not an
inconsistency. No advisories remain, including the earlier high/critical
development findings; the two overrides and their removal conditions below are
still active. The fixed lockfile, audit, SBOM and load evidence are checked by
`checks.yml`, and the weekly `dependency-audit.yml` continues to poll for new
advisories.

## Gates and follow-up

- `checks.yml` audits all dependencies at high severity, runs
  `pnpm install --frozen-lockfile`, and runs lint, type-check, unit, build,
  browser tests, SBOM generation and the load budget check.
- All GitHub Actions are pinned to commit SHAs with a version comment;
  checkout credentials are not persisted. Workflow permissions remain
  read-only except the existing Pages deployment job.
- A weekly `dependency-audit.yml` workflow audits the default branch between
  pushes; Dependabot covers npm and GitHub Actions updates weekly, grouping
  minor and patch updates while leaving majors isolated for review.
- Audit findings that cannot be fixed from this repository must be recorded
  here with the advisory, affected path, owner and the condition for removal
  rather than suppressed. Do not add `--ignore` rules to make the gate green.

## Unresolved / limitations

- SBOM generation uses the installed pnpm dependency graph; it is an
  inventory, not a licence review or provenance attestation.
- GitHub security advisory data changes continuously. A green `pnpm audit` is
  a point-in-time signal; the scheduled audit and manual review remain needed.
- These checks cover npm dependencies. They do not replace browser sandbox,
  CSP, author-content and accessibility testing.
