# Marp Core v5 and optional plugin evaluation (#55)

> **Decision update — 1 January 2027:** Marp Live has migrated to Marp Core 5.1.0. See [the v5 migration guide](marp-v5-migration.md) for the adopted core + MathJax + lazy Shiki policy, retained Mermaid 10 adapter, current load figures, CLI handoff and rollback. This document remains the historical evaluation that recommended staying on v4.4.0; its recommendation table, version statements, sizes and manual-evidence notes describe that evaluation snapshot unless the migration guide says otherwise.

Status: historical isolated evaluation, 31 December 2026. This was a research and decision-support slice, **not a production upgrade at that time**. The production dependency then remained `@marp-team/marp-core` 4.4.0. No dependency, lockfile, app source, CSP or initial-load budget was changed by this evaluation; the later [v5 migration](marp-v5-migration.md) supersedes its stay-on-v4 recommendation.

The reproducible harness is [scripts/evaluate-marp-v5.mjs](../scripts/evaluate-marp-v5.mjs). It installs exact evaluation packages into a temporary directory, builds throwaway browser fixtures and writes a machine-readable report. It is not part of `pnpm verify` or CI and never enters the app bundle.

## Recommendation

| Candidate | Decision | Reason |
| --- | --- | --- |
| Marp Core 5.1.0 lightweight | **Experiment** | The stable lightweight core is much smaller (about 170 KB gzip for the renderer fixture versus 1.17 MB for 4.4.0), but it silently drops math and code highlighting unless plugins are registered. It is not a drop-in upgrade. |
| Official Shiki plugin | **Defer / do not adopt as the default yet** | Its browser entry imports every bundled grammar. Loading it lazily still adds about **1.44 MB gzip** and **2 requests**, taking a code deck to about 1.61 MB for the renderer alone. It also replaces `.hljs-*` classes with `--marp-shiki-*` variables and breaks existing custom-theme code styles. Revisit only with selective language loading (upstream support or a reviewed custom integration). |
| Official Mermaid/Pele plugin | **Experiment, blocked on accessibility fixes** | It renders the shared diagram types consistently in Node and removes the separate browser renderer. However, Pele emits duplicate `pele-title`/`pele-desc` ids across diagrams, so labelled-by can resolve to the wrong diagram; unlabelled diagrams have no accessible name. Current Mermaid 10.x output is wrapped in an `<img>` with an alt fallback. |
| Official MathJax plugin | **Experiment / preferred v5 math candidate** | It preserves the fixture's math text and makes no remote requests. MathJax v4 emits several `role="img"` SVGs for one inline expression; the current index-based labeller would mislabel or leave fragments unlabelled. Fix labelling and verify with AT before adoption. |
| Official KaTeX plugin | **Defer as a default; experiment only with local fonts** | It produces MathML plus an annotation and has the smallest plugin chunk, but its default CSS references **60 jsDelivr font URLs**. On the fixture, the browser attempted 6 requests (woff2/woff/ttf fallbacks) with networking aborted. `fontPath` removes all remote references, but local font assets and packaging must be solved first. |
| v5 `full` entrypoint | **Reject** | It registers all plugins, including both math engines, and has the largest browser cost (about 2.61 MB gzip for the fixture). Use the lightweight core plus explicitly chosen plugins only. |
| v4.4.1 patch | **Consider a separate, reviewed patch upgrade** | Zero semantic differences from 4.4.0 on the shared fixtures, one fewer lock-level concern, and a slightly smaller standalone bundle. This evaluation does not upgrade production dependencies. |

**Overall:** keep stable v4.4.0 in production for now. A future v5 candidate should start with the lightweight core, select one math implementation, and solve Shiki size plus the MathJax/Mermaid accessibility adapters before it can be reviewed for integration.

## Upstream and pinned versions

Checked against the official npm registry on 31 December 2026:

- `@marp-team/marp-core` **5.1.0** is stable; `latest` and `next` both point to it. It is the first stable v5 release. Marp's [v5.1.0 release notes](https://github.com/marp-team/marp-core/releases/tag/v5.1.0) identify the stable release and the Mermaid renderer replacement (`beautiful-mermaid` → `pele`). The [v4→v5 migration guide](https://github.com/marp-team/marp-core/blob/main/docs/migration-v5.md) documents the plugin split.
- `@marp-team/marp-core` **4.4.1** is the latest stable v4 patch. The production fixture baseline remains **4.4.0** and is installed with the production-matched Marpit 3.2.3 and markdown-it 14.4.0.
- v5 requires Node **≥20.19**; this repository already requires Node ≥22.12. Node here was 22.23.5.
- v5 optional peers: `shiki` ^4.0.2, `pele` ^1.13.0, `katex` ^0.18.2 || ^0.19.0, `@mathjax/src` ^4.1.3 and the four MathJax font-extension packages at ^4.1.3.

The harness records the live npm dist-tags, engines, peer ranges and release times in its report. The exact evaluation versions were:

| Package | Version | License |
| --- | --- | --- |
| Marp Core (production baseline) | 4.4.0 | MIT |
| Marp Core (latest v4 patch) | 4.4.1 | MIT |
| Marp Core (evaluated stable v5) | 5.1.0 | MIT |
| `shiki` | 4.8.3 | MIT |
| `pele` | 1.13.0 | MIT |
| `katex` | 0.19.6 | MIT |
| `@mathjax/src` and font extensions | 4.1.3 | Apache-2.0 |
| `jsdom` | 31.3.0 | MIT |

Resolved v4.4.0 evaluation dependencies: Marpit 3.2.3, markdown-it 14.4.0, KaTeX 0.18.2 (the repository's existing override). Resolved v5 evaluation dependencies: Marpit 3.2.4, markdown-it 15.3.0. The harness uses production's `html: false`, `script: false` and text-emoji options, and applies the shared MIT theme fixture to every renderer variant.

## Method

- Reuses the [shared #59 fixtures](marp-compatibility.md) and validates their source hashes before rendering. No separate deck fixtures were invented for the base matrix.
- Compares normalized semantics, not raw HTML: slides/order/viewBoxes, headings, links, images, tables, code languages, math presence, SVG counts, scripts/event handlers, text, remote CSS references and private sentinels.
- Measures renderer initialization, first project render with initialization, and warm project/code/math/Mermaid renders.
- Builds real Vite browser applications for the renderer variants, serves them with gzip and measures response body/header bytes and request counts. These measurements exclude the editor application shell and diagnostics; they compare renderer/plugin chunks, not the production route budget.
- Applies the app's current standalone HTML wrapper to each result for export sizes and Chromium Letter PDF sizes.
- Probes remote output in Chromium under the current CSP shape with networking aborted, and runs the current Mermaid 10.9.8 adapter against the same diagram subset.
- Runs `npm audit --omit=dev` against the isolated v4 production-matched graph and the v5 graph with all optional peers.

## Compatibility and output

All variants preserved slide count, viewBoxes, headings, links, image alternatives, table semantics, source privacy sentinels and zero scripts/handlers in the shared fixture. `project-16x9` has four 1280×720 slides. The differences below are against v4.4.0.

| Variant | Semantic differences | HTML bytes | CSS bytes | HTML+CSS gzip | Math | Code languages in HTML |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| v4.4.0 | 0 (baseline) | 11,632 | 52,518 | 11,094 | preserved | js, mermaid |
| v4.4.1 | 0 | 11,632 | 52,599 | 11,131 | preserved | js, mermaid |
| v5.1.0 lightweight | 3 | 3,881 | 46,708 | 7,871 | **dropped** | js, mermaid |
| v5.1.0 + Shiki | 3 | 5,044 | 46,708 | 7,982 | **dropped** | js, mermaid (highlighted) |
| v5.1.0 + Mermaid | 5 | 5,805 | 48,505 | 8,831 | **dropped** | js |
| v5.1.0 + KaTeX | 3 | 7,295 | 128,323 | 13,801 | preserved (different markup) | js, mermaid |
| v5.1.0 + MathJax | 1 | 12,943 | 54,216 | 12,531 | preserved (4 SVGs) | js, mermaid |
| v5.1.0 curated (Shiki+Mermaid+MathJax) | 4 | 15,300 | 56,013 | 13,534 | preserved | js |
| v5.1.0 full | 4 | 15,300 | 56,013 | 13,534 | preserved | js |

The lightweight-core diffs include the loss of math and the Mermaid fence/rendering assumptions. With Mermaid enabled, the fence becomes inline SVG, so the `mermaid` language and `<pre>` are no longer present in the HTML. That is expected for the plugin but breaks the current compatibility snapshot's fence expectation and the app's `code.language-mermaid` fallback check. The raw-HTML, unsupported-diagram and heading-skip negative fixtures remained negative/safe in every variant; no private sentinel appeared in public HTML or CSS.

### Timing (indicative, one machine, Node 22.23.5)

| Variant | Init | First project render + init | Warm project | Warm code | Warm math | Warm Mermaid |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v4.4.0 | 4.37 ms | 27.72 ms | 13.04 ms | 7.85 ms | 11.50 ms | 7.52 ms |
| v4.4.1 | 3.56 ms | 25.12 ms | 12.87 ms | 7.99 ms | 11.68 ms | 7.79 ms |
| v5 lightweight | 3.36 ms | 13.65 ms | 7.98 ms | 7.16 ms | 7.05 ms | 7.11 ms |
| v5 + Shiki | 3.24 ms | 13.63 ms | 8.86 ms | 8.02 ms | 6.95 ms | 7.31 ms |
| v5 + Mermaid | 3.25 ms | 14.19 ms | 8.38 ms | 7.51 ms | 7.42 ms | 7.57 ms |
| v5 + KaTeX | 3.24 ms | 24.80 ms | 22.49 ms | 7.15 ms | 16.77 ms | 7.11 ms |
| v5 + MathJax | 3.27 ms | 35.32 ms | 27.87 ms | 7.01 ms | 27.45 ms | 6.99 ms |
| v5 curated | 3.30 ms | 33.93 ms | 28.28 ms | 7.76 ms | 26.94 ms | 7.40 ms |
| v5 full | 3.36 ms | 34.26 ms | 28.48 ms | 7.92 ms | 27.60 ms | 7.52 ms |

The core is faster, Mermaid 10 remains the existing browser adapter, and Shiki's per-render cost is not dramatic in Node; its dominant cost is browser code transfer. MathJax v4 is slower on math than v4's MathJax v3 path and KaTeX is between them. Timings are not gated and should not be used as a universal performance promise.

## Browser transfer (gzip, real chunks)

The browser fixture reports the renderer chunks only. The current production route also includes the editor shell, so the absolute production route is not the same as these numbers.

| Scenario | Initial requests | Initial gzip | Feature requests | Feature gzip | Total requests | Total gzip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v4.4.0 plain | 2 | 1,172,069 | 0 | 0 | 2 | 1,172,069 |
| v5.1.0 lightweight plain | 2 | 169,874 | 0 | 0 | 2 | 169,874 |
| v5 + Shiki (code) | 2 | 169,874 | 2 | **1,438,484** | 4 | **1,608,358** |
| v5 + Mermaid (diagram) | 2 | 169,874 | 2 | 254,254 | 4 | 424,128 |
| v5 + KaTeX (math) | 2 | 169,874 | 2 | 80,856 | 4 | 250,730 |
| v5 + MathJax (math) | 2 | 169,874 | 2 | 669,957 | 4 | 839,831 |
| v5 curated (full project) | 2 | 169,874 | 7 | 2,363,006 | 9 | 2,532,880 |
| v5 full (full project) | 2 | 169,874 | 6 | 2,443,746 | 8 | 2,613,620 |

Shiki is the decisive blocker: its feature chunk is about 9.0 MB raw / 1.44 MB gzip. The v5 Shiki browser entry statically imports all language modules, so dynamically loading the plugin does not make the grammar set selective. Lazy loading only avoids paying for Shiki on decks with no code. Curated/full also cross the app's unchanged 1.30 MB initial cap if fetched as part of a cold code/math/diagram deck; the 1.30 MB budget is not relaxed by this evaluation.

The browser tests also confirm that `project-16x9` produces a relative image request and that the lightweight core alone costs about 170 KB gzip. The large savings are real, but they arrive with missing features unless plugins are chosen.

## Export and print sizes

Using the current standalone HTML wrapper and Chromium print-to-PDF for the shared project:

| Variant | Standalone HTML | Standalone gzip | Chromium Letter PDF |
| --- | ---: | ---: | ---: |
| v4.4.0 | 83,830 | 15,214 | 362,866 |
| v4.4.1 | 83,911 | 15,239 | 362,866 |
| v5 lightweight | 70,269 | 11,897 | 362,537 |
| v5 + Shiki | 71,432 | 11,994 | 362,689 |
| v5 + Mermaid | 73,990 | 12,876 | 369,576 |
| v5 + KaTeX (local font path) | 155,298 | 17,859 | 366,892 |
| v5 + MathJax | 86,839 | 16,615 | 360,130 |
| v5 curated | 90,993 | 17,643 | 367,273 |
| v5 full | 90,993 | 17,644 | 367,273 |

PDF sizes are a relative browser probe using the existing wrapper; KaTeX local font files were not shipped in the evaluation, so its PDF is an estimate rather than a production layout measurement. The shared fixture remains four 16:9 slides; print pagination/visual quality needs the existing #14 manual pass regardless of engine.

## Network, security and offline behavior

- **Shiki, MathJax, Mermaid and lightweight core:** zero remote CSS/HTML resource URLs in the shared fixture; the generated output made zero remote requests under the CSP probe.
- **KaTeX default:** the generated CSS lists **60 remote jsDelivr font URLs**. With networking aborted, Chromium attempted 6 font requests for the fixture (six fallback formats across two used font families); an ordinary online run loaded the two woff2 files. Setting `fontPath` removed all remote references and all requests. Shipping local KaTeX fonts would be required before any adoption.
- **Current CSP:** the app's existing `style-src 'unsafe-inline'`, `font-src https: data:` and nonce-based script policy allow the generated inline styles and existing export wrapper. No CSP relaxation, remotely loaded script, arbitrary runtime plugin, or full-build default is proposed. KaTeX's remote font behavior conflicts with the no-default-third-party-request rule unless fonts are local.
- **SVG safety probe:** a diagram label containing an `<img src=x onerror=alert(1)>` produced no script elements, event-handler attributes or embedded `<img>` from Pele. Mermaid 10.9.8 under `securityLevel: 'strict'` likewise produced no scripts or handlers in the tested probes. This is a bounded probe, not an SVG sanitizer audit.
- **Dependency audit:** `npm audit --omit=dev` reported zero advisories at every severity for both the production-matched v4.4.0 graph and the v5 graph with all optional peers. This is an isolated audit, not a replacement for the repository audit/SBOM gates.
- **Privacy and source:** every shared fixture retained the exact source hash; no private note/script/unlabelled-comment sentinel appeared in HTML or CSS. No external theme or untrusted imported configuration was executed.

## Accessibility and migration risks

### MathJax v4 label mapping

On the shared project, two math tokens (`a^2+b^2=c^2` and `E=mc^2`) become:

- v4.4.0: 2 `.MathJax` containers and **2** `svg[role="img"]` elements;
- v5.1.0 + MathJax: 2 containers and **4** `svg[role="img"]` elements.

The v5 inline expression is split into three SVG image fragments, while the display expression is one SVG. Current [`presentation-math.ts`](../src/lib/presentation-math.ts) assigns one source per SVG by document order. Unchanged, it labels the fragments as different expressions and gives the final display SVG the generic fallback `"mathematical expression"`. A migration must label each `.MathJax` container from its source/token (or use a better MathML/AT strategy), then verify the result with NVDA/VoiceOver. The current automated check only proves presence/markup, not useful spoken math.

### Mermaid/Pele accessibility

Both the current adapter and Pele rendered the same nine tested diagram types: flowchart, sequence, state, class, ERD, XY chart, Gantt, pie and mindmap. Unsupported `plantuml` and invalid syntax were preserved as source in both paths.

The differences matter:

- **Current Mermaid 10.9.8:** valid diagrams are rendered to an SVG then placed in an `<img>` with `alt` from `accTitle`/`accDescr`, or a code-text fallback when labels are absent. The tested unlabelled diagrams still received an alt fallback. Unsupported/invalid input stays source and is not rendered.
- **v5 Pele:** diagrams become **inline SVG**. `accTitle`/`accDescr` produce `<title>`/`<desc>` and `aria-labelledby`/`aria-describedby`, but there is no fallback name when they are absent. In a two-labelled-plus-one-unlabelled probe, Pele emitted duplicate `pele-title` and `pele-desc` ids; the second diagram resolved to the **first** diagram's "Flow one" name, and the unlabelled diagram had no name. All nine unlabelled type probes were unnamed.
- **Fallback/renderer migration:** if the official Mermaid plugin is registered, valid fences become SVG, but invalid/unsupported fences remain `pre > code.language-mermaid`. Marp Live's `renderDeck` currently detects that marker and calls its existing Mermaid 10 adapter. That would silently introduce a second renderer. A migration must remove or narrow that fallback when the official plugin owns Mermaid rendering, and must not claim parity for syntax beyond these fixtures.

The plugin output is consistent and server-renderable, which is attractive for static exports and offline use, but duplicate ids and missing names are accessibility blockers. Fix upstream/adaptor behavior, add unique IDs/labels, and repeat the manual AT/visual checks before proposing adoption. No upstream comment or issue was filed by this slice; upstream contact still requires maintainer approval under #16/#52.

### Shiki/theme compatibility

v5 replaces `.hljs-*` styling with `--marp-shiki-*` CSS variables and `pre.shiki.marp-shiki` / `span.line` markup. Existing local/custom themes that style `.hljs` classes will lose their intended code appearance; they need migration guidance and review. The current runtime presentation-appearance rules also override descendant colors for contrast modes, so code-token contrast in those modes needs the existing theme/contrast review rather than being inferred from the default palette. The default fixture's light/dark contrast is not a claim about arbitrary authored themes.

### KaTeX semantics and fonts

KaTeX emitted `.katex` with MathML plus an `annotation` containing the TeX for both expressions. That is a useful semantic baseline, but it still needs manual AT verification, and its default remote-font behavior is unacceptable unless `fontPath` and local font assets are shipped. If both MathJax and KaTeX are registered, v5's `math` option chooses the preferred engine; adopting both by default would duplicate capabilities and add cost. Pick one.

## Manual evidence and remaining work

No manual accessibility, visual, print-to-projector or assistive-technology pass was performed for any v5/plugin variant. That remains an explicit gap, not a pass:

- Use the [manual test plan](accessibility-manual-tests.md) and its [AT scenarios](accessibility-manual-tests.md#L71) when a candidate build exists.
- Compare math output with NVDA/VoiceOver, including inline expressions split across SVG fragments; inspect Mermaid accessible names/descriptions with multiple diagrams and forced colors/zoom; inspect Shiki code in light/dark/custom themes; and run the existing [M-EXPORT-01](accessibility-manual-tests.md#L233) and [M-MARPV5-01](accessibility-manual-tests.md#L269) print/export and migration checks.
- The native fixture, theme, privacy, and diagnostic expectations remain tracked in #59. The fixture-level results here are automated evidence only; no WCAG/ATAG claim is made.
- #59's “nightly/scheduled or opt-in prerelease plugin matrix” acceptance is addressed here only as an **opt-in** harness, not a scheduled CI job. The stable production contract and 1.30 MB cap remain unchanged.
- VS Code, Marp CLI v5/plugin comparison, PDF/PPTX parity and broader Mermaid syntax coverage were not executed. Those are future evidence, not inferred from these results.

## Reproduce

From the repository root, after `pnpm install` and `pnpm exec playwright install chromium`:

```bash
pnpm evaluate:marp-v5
# or, reusing a completed temporary install:
node scripts/evaluate-marp-v5.mjs --workdir /tmp/marp-live-v5-eval-run --skip-install
```

The default work directory is under the OS temp directory and the default report is `artifacts/marp-v5-evaluation.json` (generated artifacts are not tracked). The command installs exact evaluation versions with npm into that temporary directory, so it needs registry access and should not be used as an offline build step. It leaves `package.json` dependencies, `pnpm-lock.yaml`, `dist/`, CSP and the normal test/load/audit gates untouched.
