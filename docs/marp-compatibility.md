# Marp compatibility contract and fixtures (#59)

Status: shared contract first implemented 30 December 2026; updated for the Marp Core v5 migration on 1 January 2027. This is a shared test-inventory and comparison layer, not a second renderer. Marp Live keeps Marp Core as its only slide engine, and the official CLI is a dev-only reference for stable native semantics.

## Contract at a glance

- **Contract manifest:** `tests/fixtures/compatibility/manifest.json` — schema version, tested versions, fixture expectations and SHA-256 of each source fixture.
- **Fixture project:** `tests/fixtures/compatibility/project/` — a self-contained 16:9 deck, 4:3 deck, MIT-licensed standard theme CSS and an original SVG image. All assets are local; no remote fonts, images or scripts.
- **Negative inputs:** `tests/fixtures/compatibility/negative/` — raw HTML, an unsupported diagram fence and a heading-skip deck. They are isolated so normal fixtures stay clean.
- **Reusable existing fixtures** are referenced from the manifest rather than copied: native directives (`tests/fixtures/native-marp.md`), export privacy (`export-privacy.md`), bundle privacy (`export-bundle.md`), accessible workshop and custom-theme examples.
- **Harness:** `tests/compat/marp-compatibility.test.ts` runs `renderDeck` from the app and the official CLI, compares normalized semantic fields and writes `artifacts/marp-compatibility-report.json`. The CLI conversion uses `--engine tests/compat/marp-live-engine.mjs`, a functional engine that matches Marp Live's curated v5 plugins. It is part of `pnpm exec vitest run`, or run `pnpm test:compat` directly.
- **CI:** the ordinary checks workflow runs the harness and uploads the compatibility report alongside SBOM/load evidence. No browser is needed for the CLI's HTML conversion. The CLI is fetched by exact version with `pnpm dlx` and never enters the production Vite bundle or the locked app dependency graph.

## Tool versions and provenance

Checked against the official npm registry on 30 December 2026 and updated for the v5 migration on 1 January 2027:

- `@marp-team/marp-cli` **4.5.1** exact — invoked at an exact version through `pnpm dlx @marp-team/marp-cli@4.5.1` for the contract only. It is **not** in the app dependency graph or production bundle. Version 4.5.2 was published on 31 December 2026; this migration keeps the previously reviewed 4.5.1 pin rather than re-pinning the CLI. The pinned CLI transitively pulls three high-severity dev advisories via puppeteer/browser automation (`extract-zip`, `zod`); adding it as a devDependency broke the existing audit gate, so it runs in an isolated dlx environment. This is a deliberate, documented dev-tool trade-off; the normal `pnpm audit` gate remains unchanged and no audit exception was added.
- That CLI normally bundles a `@marp-team/marp-core` **4.x** engine (4.4.0 in the 30 December snapshot; a fresh 1 January resolution reported 4.4.1). Running the contract from this repository makes the CLI report `@marp-team/marp-core v5.1.0` from the user-installed dependency. The conversion then uses the explicit functional engine rather than the CLI's default `@marp-team/marp-core/full` entrypoint: the engine creates a lightweight `Marp` instance and registers MathJax and Shiki, matching Marp Live's curated v5 set. It deliberately leaves Mermaid as source. This avoids the CLI's `full` Pele path, which is not used by the app and logs a missing-Pele error on a Mermaid fixture when Pele is absent.
- Node **22.23.5** locally; the report records the actual Node version of each run.
- **Production uses Core 5.1.0** after the v5 migration; see [the v5 migration guide](marp-v5-migration.md). Upstream Core **5.1.0** is the first stable v5 release and **4.4.1** is the latest stable v4 patch. [#55's isolated evaluation](marp-v5-evaluation.md) remains the historical alternative comparison; it is not an adoption recommendation after the migration.
- The report records the Marp Live checkout commit (`GITHUB_SHA` in CI, otherwise `git rev-parse HEAD`) and the CLI version banner. CI needs registry access for the pinned dlx fetch; the CLI is only pointed at trusted fixture files and its HTML conversion path needs no browser. No imported config is executed (`--no-config-file`).

Fixture theme, SVG and decks are original, MIT-licensed files authored in this repository (see `tests/fixtures/compatibility/project/LICENSE`); no third-party media is included. The theme imports only Marp's built-in `default` theme. The manifest contains SHA-256 for every new fixture and the report hashes the reused existing fixtures.

## What is compared (and what is not)

The comparator normalizes both outputs to a semantic snapshot: slide count and order, slide viewBox/aspect ratio, document language, heading levels/text, link text/targets, image alt/src, table count, code-fence languages, math presence, theme attr, section-level script/event-handler counts and visible text. It checks fixture expectations as well as cross-checking both tools against them. `notesInclude` confirms the speaker-note sentinels exist in both note stores, and `publicExcludes` confirms the audience projection/HTML excludes private notes, resources, script and unlabelled comments.

It deliberately does **not** compare generated HTML byte-for-byte, runtime wrapper CSS, bundled JS, screenshots, fonts or pixel output. A failure means a normalized native semantic contract changed or a fixture expectation is wrong. A pass is not an accessibility/conformance verdict.

### Known intentional differences (reported, not regressions)

1. **External theme CSS:** Marp CLI loads `theme.css` via `--theme-set` and applies `compat-fixture`. Marp Live's default compatibility harness does not auto-load project CSS, so it still records the fallback; #54 now provides explicit local-theme registration and a separate test registers the shared theme fixture. The shared 16:9 deck therefore uses built-in `default` plus native front-matter `style` in the default comparison, not an external theme.
2. **Mermaid:** the fixture contains a valid accessible Mermaid fence. Stock CLI HTML retains the fence text/code; the curated v5 engine used by this contract also retains it. Marp Live's optional browser Mermaid adapter turns it into an inert image when browser geometry is available. The jsdom compatibility snapshot asserts the fence is present in both and does not demand rendered diagram geometry. Existing browser Mermaid tests cover enhancement and invalid-fence fallback and the v5 migration keeps the Mermaid 10 adapter rather than Pele.
3. **Theme CSS/structure/visual design:** generated wrapper, marp theme CSS and exact JavaScript vary by tool/version; only semantic fields are compared.
4. **Math output:** the contract checks presence of math content in both; the exact MathJax/KaTeX structure is not required to match.

Unsupported-source cases (for example a `plantuml` fence) remain ordinary code text; no diagram renderer is promised. Raw HTML is escaped with Marp Live's `html: false` policy and the CLI's default. The raw-HTML negative fixture must contain zero section scripts or inline event-handler attributes in both tools.

## Fixture results at this slice

| Fixture | Checks | Result |
| --- | --- | --- |
| `project-16x9` | 4 slides, all 1280×720, lang en-CA, headings 1/2/3/3, links, image alt/src, table, js+mermaid code fences, math, notes sentinels, privacy exclusion | pass in both |
| `four-three` | 1 slide 960×720, fr-CA, relative image, default theme | pass in both |
| `theme-css` | CLI applies `compat-fixture`; default Marp Live harness falls back; explicit `registerLocalTheme()` path is covered separately in `tests/compat/local-themes.test.ts`; one slide/text/language match | pass with recorded intentional difference |
| `theme-assets` | CLI applies `asset-fixture` whose CSS references a relative SVG asset; the default Marp Live harness falls back, while explicit project-theme registration and render-only data-URL resolution are covered in `tests/compat/local-themes.test.ts` and the project-import browser test; one slide/text/language match | pass with recorded intentional difference |
| `negative-raw-html` | 1 slide, 0 section scripts/handlers, literal text preserved | pass in both |
| `negative-unsupported-diagram` | 1 slide, `plantuml` code preserved, no mermaid claim | pass in both |
| `negative-heading-skip` | H1→H4 heading levels preserved | pass in both |

Existing byte-for-byte source round-trip, export privacy and theme/contrast tests remain the authoritative evidence for exact Markdown and public/private boundaries; this harness adds cross-tool semantic checks and reuses those fixture paths instead of cloning them.

## Reproduce

```bash
pnpm install --frozen-lockfile
pnpm test:compat
# or the normal suite:
pnpm exec vitest run
# machine-readable output:
cat artifacts/marp-compatibility-report.json
```

`pnpm build`, the browser suite, audit/SBOM/load gates and production verification stay unchanged. The pinned CLI invocation is a dev-only dlx step and is not installed in the app dependency graph; compare `artifacts/load-measurements.json` and the production bundle before deciding otherwise.

## Not covered / next slices

- **Marp for VS Code manual comparison remains untested**; no result is inferred from CLI or screenshots.
- No PDF/PPTX/image export checks here; the CLI HTML path is browserless, while those formats need a browser. They remain documented limits in print/CLI guidance.
- The v5/plugin matrix remains an isolated, opt-in historical evaluation in [#55's report](marp-v5-evaluation.md) and [the evaluation harness](../scripts/evaluate-marp-v5.mjs). Production adoption is recorded separately in [the v5 migration guide](marp-v5-migration.md). The matrix is not a scheduled CI job, and the migration does not run the evaluation harness as a gate.
- External-theme registration, theme-relative assets, relative project/asset handoff and generated CLI config are covered separately by #54 tests in [project interchange](project-interchange.md). This semantic contract still records the default `theme-css` and `theme-assets` fallbacks as intentional differences because it does not auto-load `--theme-set` CSS.
- No manual screen-reader/ATAG claim. The fixture includes descriptive image alt text/headings/links but adequacy still needs human review.
