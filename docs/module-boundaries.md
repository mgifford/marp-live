# Module boundaries — #51 implementation slices 1–7

Status: the behavior-preserving implementation slices of #51 (1–7) are merged;
#51 remains open for maintainer acceptance. See the
[module dependency map](module-dependency-map.md) for the consolidated
dependency graph, final before/after timings and contract/evidence index.

> **Historical scope:** the load figures on this page record the #51 slices.
> The later Marp Core v5 migration changes the current routes: all cold routes
> are at **8 requests**, with editor **966,528**, audience **914,365** and
> presenter **917,702** encoded body bytes. See [the current load budget](load-budget.md)
> and [the v5 migration guide](marp-v5-migration.md) for current values.

## Starting evidence

At the beginning of this slice `src/main.ts` statically imported `App.svelte`, `AudienceApp.svelte` and `PresenterApp.svelte`; all three HTML entry pages (`index.html`, `audience/index.html`, `presenter/index.html`) loaded that one module and picked the Svelte component from the mount-target id. As a result the audience and presenter routes downloaded almost the whole editor startup graph (about 1.29 MB each cold).

`src/lib/marp.ts` remains the single rendering adapter with Marp Core. No second parser, renderer, wrapper, or runtime was introduced.

## Change

- `src/main.ts` now imports only the editor `App.svelte` and mounts `#app`.
- New `src/audience.ts` imports/mounts only `AudienceApp.svelte`; `audience/index.html` references it.
- New `src/presenter.ts` imports/mounts only `PresenterApp.svelte`; `presenter/index.html` references it.
- `build.cssCodeSplit: false` keeps one shared CSS bundle so the split does not add two more stylesheet requests on every route.
- Shared modules (Marp adapter, presentation runtime, sync, appearance, review, exports) are unchanged and still shared. No new dependencies; CSP/sandbox and Vite base path unchanged.

`src/lib/__tests__/route-entries.test.ts` guards the boundary by reading the three raw entry modules and HTML references. Browser and build tests exercise the real entries.

## Measured result

Route-aware scenarios are now part of `scripts/measure-load.mjs`; they seed a local audience session then load the real audience/presenter UIs, not just their HTML. Before is an untouched `origin/main` worktree at `6061419` with the same script; after is this branch. Medians of three local runs, encoded body bytes:

| Scenario | Requests before → after | Body bytes before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Editor cold | 6 → 7 | 1,295,983 → 1,288,840 (−7,143) | 1,138 → 1,066 |
| Audience cold | 4 → 7 | 1,293,598 → 1,251,105 (−42,493) | 710 → 687 |
| Presenter cold | 4 → 7 | 1,293,620 → 1,254,414 (−39,206) | 691 → 695 |

The cold editor remains under the unchanged **1,300,000-byte** cap at **1,288,840 bytes**, 11,160 bytes (~0.9%) headroom. The editor and both route cases use 7 requests and stay within the existing 8-request budget. Warm reload (1 request, 0 body), diagram/math/long-deck incremental costs and their budgets are unchanged in shape; current numbers and budgets are in [load budget](load-budget.md). A variant with per-route CSS was measured at 9/8/8 requests, so it was not kept. Aggregate elapsed times are noisy; the modest before/after deltas are not presented as a speed win.

## Why this split and what remains

The split demonstrates a measured byte saving for both non-editor routes while preserving the one Marp renderer and all existing features. It avoids loading editor code in audience/presenter startup; it does not yet reduce the dominant shared Marp chunk or reorganize the adapter.

Remaining #51 work as of the first slice (future, separate PRs):

- split the Marp adapter into typed render result, metadata/source mapping, optional enhancements and pure HTML/runtime wrapper;
- separate source projection/privacy from rendering and stop needless double renders;
- make review and export projection explicit service calls instead of always-on work in presentation paths;
- separate browser-dependent diagnostics from pure token checks;
- move editor-only panels/export builders further behind demand boundaries;
- measure the cost of each change (first useful render, long-deck, warm, optional chunks) before deciding.

Slices 3–7 below complete the adapter, review, export-reuse, browser-diagnostics
and optional-enhancement items in this plan. Remaining #51 work is the final
dependency/evidence map and acceptance review. No generalized plugin framework
or npm package split is planned. This record should not be read as completing
#51.

## Slice 2 — explicit render work and redundant projection

Historical note: slice 2 added a `review` render option. Slice 4 below removes that option and review from the render result entirely; review is now an explicit editor-only service.

`renderDeck` now accepts optional `{ review, enhanceMermaid }` work flags (defaults true for the editor Preview). Callers declare what they actually consume:

- Editor Preview keeps editorial review and Mermaid enhancement on.
- AudienceApp and PresenterApp pass `review: false`; their review result was always discarded.
- `renderMarp` skips review. `renderAudienceMarp`'s projection-only first pass skips review and Mermaid; its public render skips review.
- Handout/notes/bundle builders skip review entirely; projection-only passes skip Mermaid; `buildExportBundle` reuses the already-derived public projection for `audience.html` rather than calling the two-pass `renderAudienceMarp` again. A public-only bundle now uses **4** full-deck `renderDeck` calls instead of 5 (7→6 with speaker material), and none of those paths run editorial review. The source is projected before every public render; no privacy boundary changed.
- This is not the end of the boundary work: `buildHandoutDocument` still does a data render + public render, and export builders still share responsibilities that can be separated further.

Indicative warmed 5-sample microbench on the accessible-workshop fixture in vitest/jsdom (medians; timing is noisy and not a gate): audience export **71.6 → 59.7 ms**, handout **106.6 → 92.8 ms**, export bundle **233.4 → 171.4 ms**. The same warmed method was run in an untouched `origin/main` (`a6c6213`) worktree for the baseline. Cold-load routes add about 50 bytes each for the option checks (editor 1,288,840→1,288,888; audience 1,251,105→1,251,158; presenter 1,254,414→1,254,466), all 7 requests and still below the same 1.30 MB byte cap/8-request budget. No dependency, vendor, CSP or output semantics changed.

## Slice 3 — native render adapter and presentation document

The next extraction leaves one official Marp Core boundary and thin orchestration in `src/lib/marp.ts`:

- **`src/lib/marp-native.ts`** owns lazy Marp Core import/config, the typed `NativeMarpRender` result (`html`, `css`, per-slide comment arrays and token arrays) and the renderer-derived theme catalog. `renderNativeMarp()` is the single adapter call; no DOM, review or document policy lives there.
- **`src/lib/presentation-html.ts`** owns language canonicalization, presentation-appearance CSS, the HTML document wrapper, CSP/nonce generation and the embedded presentation runtime. It has no Marp Core import.
- **`src/lib/marp.ts`** (819→208 lines) still orchestrates metadata/outline, review, optional enhancements, audience projection and export helpers and re-exports the existing `getMarpThemeCatalog`/types so callers stay compatible. Existing APIs and output semantics are unchanged.

`renderer-boundaries.test.ts` exercises the native result contract and wrapper contract and guards the source import boundaries (adapter has the only `new Marp(`, document builder has the HTML/CSP wrapper, orchestrator has neither). This is a boundary extraction, not the complete service refactor: review still needs its own explicit service split and further export-render reuse remains.

Cold routes add about 56–58 bytes after extraction (editor 1,288,888→1,288,944; audience 1,251,158→1,251,214; presenter 1,254,466→1,254,524), still 7 requests and inside the unchanged 1.30 MB / 8-request budgets. Body bytes, requests and budgets are deterministic; elapsed samples remain noisy and non-gated.

## Slice 4 — explicit editorial-review service

`renderDeck` no longer computes, returns or catches editorial review. It returns the typed `slideTokens` produced for the existing render so the editor can hand them to the explicit review boundary.

- New **`src/lib/review-service.ts`** is the only application caller of `reviewDeck`. `reviewRenderedDeck({markdown, deck, slideTokens})` returns `{review, reviewError}`, keeping the same safe failure message when a review throws.
- `Preview.svelte` (editor only) explicitly calls that service after rendering and passes its result to `onDeckChange`. AudienceApp, PresenterApp, `renderMarp`, `renderAudienceMarp`, handout/notes and bundle exports no longer accept or pass a review flag.
- `RenderDeckOptions` now has only `enhanceMermaid`; `RenderedDeck` has no `review`/`reviewError` fields. This is intentional API tightening, with all review-dependent tests migrated to the explicit service.
- `renderer-boundaries.test.ts` now also guards that `marp.ts` has no `reviewDeck` reference and that `review-service.ts` owns it. The service imports pure review/token types only (no DOM/editor imports).

Cold route deltas after this split: editor 1,288,944→1,289,070 (+126 bytes for the explicit service boundary), audience 1,251,214→1,245,923 (−5,291), presenter 1,254,524→1,249,270 (−5,254). All 7 requests; editor headroom 10,930 bytes under the unchanged 1.30 MB cap. **157 unit / 104 browser** tests remain green; no dependency/CSP/privacy/output semantics changed.

## Slice 5 — export render reuse

`buildExportBundle` now uses its original render for the deck/outline and its single projected public render for both `audience.html` and the handout slide HTML. After slice 2, a public-only bundle used **4** full-deck `renderDeck` calls and a bundle with speaker material used **6**; both now use **2**: one original render and one public render. No review runs in these paths.

- `export-handout.ts` exposes synchronous `buildHandoutDocumentFromRendered({deck, publicHtml}, rawOptions)` and the typed `RenderedHandoutSource`. `buildHandoutDocument()` remains the standalone two-render convenience wrapper (an original data render with Mermaid off, then a public render), with its contract unchanged.
- The public `handout.html` (no speaker material) and the opt-in `speaker/handout.html` share the rendered deck and public HTML. Selected notes/resources/script still come only from the explicit options. `publicHtml` is always produced from `renderDeck(rendered.audienceMarkdown)`; an unprojected render is never used for public slides. The artifact set, privacy boundary, CSP and output semantics are unchanged.
- New `export-render-reuse.test.ts` mocks the renderer, builds a speaker bundle and asserts exactly **2** `renderDeck` calls plus both handout artifacts.

Indicative warmed 5-sample vitest/jsdom medians on `accessible-workshop.md`, using the same method in an untouched `origin/main` (`ea63a12`) worktree: standalone handout **88.7→88.5 ms** (expected unchanged), public bundle **149.1→97.3 ms** (about 35% lower). Timings are noisy and not gated. Deterministic cold-load bytes after reuse: editor 1,289,070→**1,289,066** (−4), audience **1,245,923** and presenter **1,249,270** unchanged, all 7 requests; editor headroom is **10,934 bytes** under the unchanged 1.30 MB cap. **158 unit / 104 browser** tests; lint, type-check, build, audit and SBOM pass.

## Slice 6 — editor-only DOM diagnostics

The shared presentation runtime no longer embeds layout/contrast measurement code. `wrapInHtmlDocument` accepts typed `PresentationDocumentOptions.diagnosticsScript` and appends it inside the existing nonce-protected runtime script; `renderDeck` exposes it as an option. `Preview.svelte` is the only opt-in via `PRESENTATION_DIAGNOSTICS_SCRIPT` from new `presentation-diagnostics.ts`, which is bundled into the already lazy Preview chunk. Audience, presenter, standalone and export renders omit it.

- DOM geometry and contrast measurement plus the `layout-report`/`contrast-report` message handlers moved into `presentation-diagnostics.ts`; the shared runtime retains presentation, navigation, appearance, sync and preview theme/selection messages.
- Diagnostic requests are unchanged: editor Preview still sends `request-layout-report` and `request-contrast-report` and receives the same payloads. The existing layout and contrast browser tests pass, the CSP nonce is unchanged and the preview still has exactly one script element.
- Contract tests cover default omission versus explicit inclusion, single-script/nonce preservation, and source boundaries. The editor remains the only application opt-in.

Measured deterministic output on `accessible-workshop.md`: default rendered HTML length **87,381→78,454**; exported `audience.html` **87,385→78,458 bytes** (−8,927); `handout.html` remains **13,065 bytes**. Cold route bytes after the split: editor **1,289,066→1,289,438** (+372, because diagnostics now live in its lazy Preview chunk), audience **1,245,923→1,243,943** (−1,980), presenter **1,249,270→1,247,288** (−1,982); all 7 requests; editor headroom **10,562 bytes** under the unchanged 1.30 MB cap. Timings remain noisy and not gated. **161 unit / 104 browser** tests; lint, type-check, build, audit and SBOM pass. No dependency, CSP, privacy or output-semantics change.

## Slice 7 — optional enhancement boundary

`marp.ts` no longer contains the Mermaid rendering or MathJax labeling implementation. MathJax accessibility labels live in `presentation-math.ts` and are applied unconditionally as before. Mermaid moves to `presentation-mermaid.ts`; `renderDeck` detects actual `pre > code.language-mermaid` blocks, optionally imports that module, and preserves the editable source if the wrapper or Mermaid fails. `enhanceMermaid: false` skips the dynamic import entirely. No second parser or dialect was introduced.

- `presentation-mermaid.ts` owns the lazy `import('mermaid')`, strict security configuration, SVG title/description-to-alt behavior, per-diagram source fallback and DOM-only enhancement. It contains no diagnostics.
- `presentation-math.ts` owns token traversal and MathJax aria-label assignment. Keeping this small module static preserves the math scenario's zero additional requests.
- `presentation-enhancements.test.ts` mocks the optional module to verify it is called only when a Mermaid fence exists and enhancement is enabled, and guards that `marp.ts` no longer owns Mermaid or MathJax implementation.

Measured deterministic cost: editor **1,289,438→1,289,136** (−302), audience **1,243,943→1,243,641** (−302), presenter **1,247,288→1,246,988** (−300); all 7 requests, editor headroom **10,864 bytes** under the unchanged 1.30 MB cap. The Mermaid diagram increment is **14→15 requests** and **139,904→140,642 body bytes** (+738) for the 1.2 KB lazy wrapper chunk, still inside the 16-request/150 KB budget. Math and 60-slide scenarios remain at 0 additional requests and bytes. **163 unit / 104 browser** tests; lint, type-check, build, measure, audit and SBOM pass. No dependency, CSP, privacy or output-semantics change.
