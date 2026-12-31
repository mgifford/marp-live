# Marp compatibility contract and fixtures (#59)

Status: first implementation slice, 30 December 2026. This is a shared test-inventory and comparison layer, not a second renderer. Marp Live keeps Marp Core as its only slide engine, and the official CLI is a dev-only reference for stable native semantics.

## Contract at a glance

- **Contract manifest:** `tests/fixtures/compatibility/manifest.json` — schema version, tested versions, fixture expectations and SHA-256 of each source fixture.
- **Fixture project:** `tests/fixtures/compatibility/project/` — a self-contained 16:9 deck, 4:3 deck, MIT-licensed standard theme CSS and an original SVG image. All assets are local; no remote fonts, images or scripts.
- **Negative inputs:** `tests/fixtures/compatibility/negative/` — raw HTML, an unsupported diagram fence and a heading-skip deck. They are isolated so normal fixtures stay clean.
- **Reusable existing fixtures** are referenced from the manifest rather than copied: native directives (`tests/fixtures/native-marp.md`), export privacy (`export-privacy.md`), bundle privacy (`export-bundle.md`), accessible workshop and custom-theme examples.
- **Harness:** `tests/compat/marp-compatibility.test.ts` runs `renderDeck` from the app and the official CLI, compares normalized semantic fields and writes `artifacts/marp-compatibility-report.json`. It is part of `pnpm exec vitest run`, or run `pnpm test:compat` directly.
- **CI:** the ordinary checks workflow runs the harness and uploads the compatibility report alongside SBOM/load evidence. No browser is needed for the CLI's HTML conversion. The CLI is fetched by exact version with `pnpm dlx` and never enters the production Vite bundle or the locked app dependency graph.

## Tool versions and provenance

Checked against the official npm registry on 30 December 2026:

- `@marp-team/marp-cli` **4.5.1** stable — invoked at an exact version through `pnpm dlx @marp-team/marp-cli@4.5.1` for the contract only. It is **not** in the app dependency graph or production bundle. The current CLI transitively pulls three high-severity dev advisories via puppeteer/browser automation (`extract-zip`, `zod`); adding it as a devDependency broke the existing audit gate, so it runs in an isolated dlx environment. This is a deliberate, documented dev-tool trade-off; the normal `pnpm audit` gate remains unchanged and no audit exception was added.
- Its bundled `@marp-team/marp-core` **4.4.0** (matches this app's stable dependency).
- Node **22.23.5** locally; the report records the actual Node version of each run.
- Upstream Core **5.1.0** is the first stable v5 release and **4.4.1** is the latest stable v4 patch. Neither is used by this stable contract: production remains pinned to 4.4.0. [#55's isolated evaluation](marp-v5-evaluation.md) owns the v5/plugin comparison and has no production effect.
- The report records the Marp Live checkout commit (`GITHUB_SHA` in CI, otherwise `git rev-parse HEAD`) and the CLI version banner. CI needs registry access for the pinned dlx fetch; the CLI is only pointed at trusted fixture files and its HTML conversion path needs no browser. No imported config is executed (`--no-config-file`).

Fixture theme, SVG and decks are original, MIT-licensed files authored in this repository (see `tests/fixtures/compatibility/project/LICENSE`); no third-party media is included. The theme imports only Marp's built-in `default` theme. The manifest contains SHA-256 for every new fixture and the report hashes the reused existing fixtures.

## What is compared (and what is not)

The comparator normalizes both outputs to a semantic snapshot: slide count and order, slide viewBox/aspect ratio, document language, heading levels/text, link text/targets, image alt/src, table count, code-fence languages, math presence, theme attr, section-level script/event-handler counts and visible text. It checks fixture expectations as well as cross-checking both tools against them. `notesInclude` confirms the speaker-note sentinels exist in both note stores, and `publicExcludes` confirms the audience projection/HTML excludes private notes, resources, script and unlabelled comments.

It deliberately does **not** compare generated HTML byte-for-byte, runtime wrapper CSS, bundled JS, screenshots, fonts or pixel output. A failure means a normalized native semantic contract changed or a fixture expectation is wrong. A pass is not an accessibility/conformance verdict.

### Known intentional differences (reported, not regressions)

1. **External theme CSS:** Marp CLI loads `theme.css` via `--theme-set` and applies `compat-fixture`. Marp Live's default compatibility harness does not auto-load project CSS, so it still records the fallback; #54 now provides explicit local-theme registration and a separate test registers the shared theme fixture. The shared 16:9 deck therefore uses built-in `default` plus native front-matter `style` in the default comparison, not an external theme.
2. **Mermaid:** the fixture contains a valid accessible Mermaid fence. Stock CLI HTML retains the fence text/code; Marp Live's optional browser Mermaid adapter turns it into an inert image when browser geometry is available. The jsdom compatibility snapshot asserts the fence is present in both and does not demand rendered diagram geometry. Existing browser Mermaid tests cover enhancement and invalid-fence fallback.
3. **Theme CSS/structure/visual design:** generated wrapper, marp theme CSS and exact JavaScript vary by tool/version; only semantic fields are compared.
4. **Math output:** the contract checks presence of math content in both; the exact MathJax/KaTeX structure is not required to match.

Unsupported-source cases (for example a `plantuml` fence) remain ordinary code text; no diagram renderer is promised. Raw HTML is escaped with Marp Live's `html: false` policy and the CLI's default. The raw-HTML negative fixture must contain zero section scripts or inline event-handler attributes in both tools.

## Fixture results at this slice

| Fixture | Checks | Result |
| --- | --- | --- |
| `project-16x9` | 4 slides, all 1280×720, lang en-CA, headings 1/2/3/3, links, image alt/src, table, js+mermaid code fences, math, notes sentinels, privacy exclusion | pass in both |
| `four-three` | 1 slide 960×720, fr-CA, relative image, default theme | pass in both |
| `theme-css` | CLI applies `compat-fixture`; default Marp Live harness falls back; explicit `registerLocalTheme()` path is covered separately in `tests/compat/local-themes.test.ts`; one slide/text/language match | pass with recorded intentional difference |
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
- The v5/plugin matrix is an isolated, opt-in evaluation in [#55's report](marp-v5-evaluation.md) and [the evaluation harness](../scripts/evaluate-marp-v5.mjs). It is not a scheduled CI job and does not change production. No production upgrade is proposed.
- No external-theme import/relative project round-trip yet (#54); the 4:3/size and relative image *semantic* cases are present now, and theme registration is reported as an intentional difference.
- No manual screen-reader/ATAG claim. The fixture includes descriptive image alt text/headings/links but adequacy still needs human review.
