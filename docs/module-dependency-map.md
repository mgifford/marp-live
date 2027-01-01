# Module dependency map and #51 acceptance evidence

Snapshot: `main` after #68 (`09bab10`, 30 December 2026). Implementation slices
1–7 are merged. #51 remains open for maintainer acceptance; this page records
the interface map and evidence for that review.

> **Historical scope:** this page records the #51 snapshot after #68. The later
> Marp Core v5 migration changes the current dependency and load totals. Current
> routes are all **8 requests** with editor **966,528**, audience **914,365** and
> presenter **917,702** encoded body bytes; see [the load budget](load-budget.md)
> and [the v5 migration guide](marp-v5-migration.md). Numbers below are kept as
> the #51 evidence and are not current route counts.

## Route entries and shared runtime

Only the mounted route is imported by its entry module:

```text
src/main.ts      -> App.svelte          -> editor workspace
src/audience.ts  -> AudienceApp.svelte  -> audience view
src/presenter.ts -> PresenterApp.svelte -> presenter view
```

The audience and presenter entries do not import the editor app, Preview,
review, export builders, diagnostics or legacy migration. All three routes use
the same Marp orchestration and presentation runtime.

### Shared rendering and presentation modules

| Module | Responsibility | Runtime dependencies and load rule |
| --- | --- | --- |
| `src/lib/marp-native.ts` | The only Marp Core adapter: native HTML/CSS, comments/tokens and the renderer-derived theme catalog. | Lazy `@marp-team/marp-core` import. No DOM, review or document policy. Used by `marp.ts`. |
| `src/lib/marp.ts` | Orchestration: metadata/outline, source projection, document wrapping and optional enhancements. | Uses `marp-native`, `deck`, `metadata`, `export-source`, `presentation-html`, `presentation-math` and optional `presentation-mermaid`. No raw Marp construction, review, diagnostics or export-builder code. |
| `src/lib/presentation-html.ts` | Language handling, appearance CSS, CSP/nonce wrapper and the shared presentation/navigation runtime. | Depends on `presentation-appearance` only. No Marp Core or diagnostics implementation. |
| `src/lib/presentation-math.ts` | MathJax SVG text alternatives from Marp tokens. | Depends on token types only. Kept static so inline math needs no additional request. |
| `src/lib/presentation-mermaid.ts` | Optional Mermaid rendering with strict security settings and source fallback. | Dynamically imported by `marp.ts` only for an actual Mermaid fence when enhancement is enabled; it then lazily imports `mermaid`. No diagnostics. |
| `src/lib/export-source.ts` | Pure audience source projection and speaker-comment removal. | Depends on token types only. The privacy boundary for public Markdown/HTML. |
| `src/lib/deck.ts`, `src/lib/metadata.ts` | Typed outline/source mapping and YAML-frontmatter metadata. | Pure parser/token helpers; no DOM, renderer, review or export UI. Used by rendering and editor flows. |
| `src/lib/presentation-appearance.ts` | Appearance values, validation and CSS-token selection. | Shared by the wrapper and route components; no Marp or app-state dependency. |

### Editor-only, export-only and optional modules

| Area | Modules | When loaded / why separate |
| --- | --- | --- |
| Editor workspace | `App.svelte`, workspace components, drafts, design, insertions and local preferences. | Editor entry only. |
| Lazy editor Preview | `src/components/Preview.svelte`, `src/lib/review-service.ts`, `src/lib/presentation-diagnostics.ts`. | Imported after the editor mounts. `review-service` is the only application caller of `reviewDeck`; diagnostics are the only DOM measurement code and are passed into the wrapper only by Preview. |
| Pure diagnostic classifiers | `src/lib/layout-check.ts`, `src/lib/contrast.ts`. | Report validation/classification and review-finding mapping only; they do not measure the DOM. Used by editor/Preview. |
| Export builders | `src/lib/export-handout.ts`, `src/lib/export-bundle.ts`, `src/lib/zip.ts`, `src/lib/export-names.ts`. | Dynamically imported from the File menu. They share the public projection and renderer; a bundle reuses one original and one public render for both handouts. No editor UI, localStorage payload or review imports. |
| Migration converter | `src/lib/legacy-migration.ts`. | Lazy only when the explicit conversion action is used. |
| Optional diagrams | `src/lib/presentation-mermaid.ts`. | Loaded only for a Mermaid fence and enabled enhancement. Plain and math-only decks do not request it. |
| Captions and AI | No runtime modules yet. | Phase 6 `#17` and Phase 7 `#15` are not loaded or imported by any current route. |

### Why the shared boundary is this size

All render surfaces must produce the same Marp semantics, privacy projection and
portable HTML, so the native adapter, metadata/outline, projection and
presentation document live in the shared core. Editor state and UI, review
analysis, diagnostics measurement, export builders and the legacy converter do
not belong in that shared core and are loaded only by the action that needs
them. Optional Mermaid and the future caption/AI providers are opt-in rather
than startup dependencies. The complete slice-by-slice decisions and contract
tests are in [module boundaries](module-boundaries.md).

## Final #51 measurements

Route loads are median-of-three local Playwright/Chromium measurements from
`scripts/measure-load.mjs`. Before is an untouched `origin/main` worktree at
`6061419` (the commit immediately before the route-entry slice) measured with
the same script; after is the #68 `main` snapshot. Interaction time is
wall-clock from the edit/navigation action until the target slide DOM is
visible; it is noisy and not gated. Bytes and request counts are deterministic.

| Scenario | Requests before → after | Encoded body bytes before → after | Interaction median ms before → after |
| --- | ---: | ---: | ---: |
| Editor cold | 6 → 7 | 1,295,983 → 1,289,136 (−6,847) | 1,138 → 1,037 |
| Audience cold | 4 → 7 | 1,293,598 → 1,243,641 (−49,957) | 710 → 667 |
| Presenter cold | 4 → 7 | 1,293,620 → 1,246,988 (−46,632) | 691 → 670 |

The editor remains under the unchanged 1,300,000-byte cap with **10,864 bytes**
headroom. All three cold routes are at **7 requests**, inside the unchanged
8-request budget. The split deliberately trades extra shared requests for much
smaller route-specific code; the totals remain within both budgets.

| Incremental scenario | Requests before → after | Encoded body bytes before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Warm reload (same context) | 1 → 1 | 0 → 0 | 931 → 920 |
| First Mermaid diagram, after load | 9 → 15 | 67,556 → 140,642 | 931 → 908 |
| Inline math, after load | 0 → 0 | 0 → 0 | 395 → 374 |
| 60-slide update | 0 → 0 | 0 → 0 | 954 → 538 |

The Mermaid row includes the optional wrapper and diagram chunks; it remains
inside the 16-request/150,000-byte diagram budget. Inline math and long-deck
updates still make no additional requests. Warm reload remains one request with
no body.

### Parse/render and export timing

Warmed five-sample vitest/jsdom medians on `docs/examples/accessible-workshop.md`.
Before is the same untouched `6061419` worktree with the same test method and
current locked dependencies; after is the #68 snapshot.

| Path | Before median | After median | Change |
| --- | ---: | ---: | ---: |
| Full `renderDeck` | 35.9 ms | 36.1 ms | effectively flat / noise |
| Public audience export (`renderAudienceMarp`) | 87.0 ms | 73.9 ms | about 15% lower |
| Standalone handout | 106.3 ms | 87.2 ms | about 18% lower |
| Public export bundle | 220.8 ms | 97.9 ms | about 56% lower |

`renderDeck` no longer runs editorial review; the editor now calls
`reviewRenderedDeck` explicitly, so this row compares render orchestration
rather than the complete editor comment-checking cycle. The export improvements
combine removal of unused review/projection work, reuse of the public render and
the editor-only diagnostics split. These are indicative local timings, not
gated performance claims.

## Contract, fixture and delivery evidence

| Boundary | Public contract / source | Tests and delivery evidence |
| --- | --- | --- |
| Native Marp adapter and compatibility | `renderNativeMarp`, `getMarpThemeCatalog`, `NativeMarpRender` in `marp-native.ts`; shared fixtures in `tests/fixtures/compatibility/`. | `marp.test.ts`, `renderer-boundaries.test.ts`, `tests/compat/marp-compatibility.test.ts`; [Marp compatibility](marp-compatibility.md). |
| Pure metadata, outline and source projection | `parseDeckMetadataFromSource`, `buildDeckOutline`, `projectAudienceMarkdown`. | `metadata.test.ts`, `deck.test.ts`, `export-source.test.ts`, `review-rules.test.ts`; privacy fixtures in export tests. |
| Presentation document and runtime | `wrapInHtmlDocument` and `PresentationDocumentOptions`; appearance options in `presentation-appearance.ts`. | `renderer-boundaries.test.ts`, `marp.test.ts`, `presentation-diagnostics.test.ts`, browser presentation/audience/presenter specs. |
| Review boundary | `reviewRenderedDeck`, `ReviewInput`, `ReviewOutcome`; the existing review rules/report shape. | `review.test.ts`, `review-rules.test.ts`, `review-failure.test.ts`, browser `review-panel.spec.ts`. |
| Optional enhancements | `PRESENTATION_DIAGNOSTICS_SCRIPT`; `labelMathJax`; `renderMermaidDiagrams`; `enhanceMermaid` option. | `presentation-diagnostics.test.ts`, `presentation-enhancements.test.ts`, `mermaid.test.ts`, math assertions in `marp.test.ts`. |
| Export/privacy/reuse | `buildHandoutDocumentFromRendered`, `RenderedHandoutSource`, `buildExportBundle`, deterministic stored ZIP. | `export-handout.test.ts`, `export-bundle.test.ts`, `export-source.test.ts`, `export-render-reuse.test.ts`, browser privacy/handout/bundle specs. |
| Route-specific startup | `src/main.ts`, `src/audience.ts`, `src/presenter.ts` and their HTML entries. | `route-entries.test.ts`, browser editor/audience/presenter/deployment specs, and the route measurements above. |
| Existing behavior surfaces | Drafts, storage, source tools, keyboard/focus, responsive/axe, audience/presenter sync. | The full unit and Chromium browser suites; manual ledger in [ATAG/WCAG baseline](ATAG.md) and [accessibility manual tests](accessibility-manual-tests.md). |

Current automated baseline on this branch: **199 unit tests / 115 Chromium
browser tests** (163 unit tests at the #68 snapshot plus 7 portable diagnostics
tests, 7 local-theme tests, 3 theme-storage tests, 5 authoring-project archive
tests, 8 authoring-project import tests and 3 project-assets tests (plus 2 marp
renderer and 1 audience-session case); 104 browser tests plus 2 local-theme UI
tests, 1 theme-persistence test, 1 CSS-export test, 3 authoring-project archive
browser tests and 4 authoring-project import/folder browser tests).
The suites include axe scans, keyboard/focus checks, drafts, source tools,
audience/presenter sync, export privacy and deployment smoke checks. Manual AT,
real print/PDF and projector checks remain recorded separately as unexecuted
where applicable; automated results are not a conformance claim.

The merged #68 revision `09bab10` passed the main verification, deployment and
production-verify jobs in workflow run `52854937608`, which checks the deployed
revision. The final documentation-only acceptance PR must repeat the same
exact-revision check after its merge.

## Acceptance boundaries and residual work

- The cold cap is unchanged at **1.30 MB**; at the #51 snapshot the editor was
  10,864 bytes below it and all routes were at 7 requests. After the subsequent
  Marp Core v5 migration the current routes are at 8 requests and the editor is
  966,528 bytes (333,472 bytes of headroom); see [the load budget](load-budget.md).
- No new npm packages or multi-repo split were introduced by the #51 slices.
  The later v5 migration adds Shiki and MathJax dependencies; the lockfile,
  SBOM and audit gates remain green, and no caption/AI provider is loaded.
- CSP, sandboxing and no-default-third-party-request behavior are unchanged.
  Review failure keeps the preview usable; Mermaid failure preserves editable
  source; missing export assets remain reported rather than fetched.
- #52 (reusable diagnostics), #54 (project interchange) and #13 (offline shell)
  reuse these contracts and remain separate work where their own acceptance is
  still open. The #55 decision is recorded in the historical
  [v5 evaluation](marp-v5-evaluation.md) and implemented in the
  [v5 migration guide](marp-v5-migration.md). #14/#24 manual acceptance evidence
  remains separate.

This page records the implementation and automated evidence; it does not by
itself close #51. Maintainer acceptance and the post-merge exact-revision
deployment check are still required.
