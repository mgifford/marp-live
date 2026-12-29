# Phase 3 evidence and handoff (3.6)

Snapshot: 29 December 2026, after merged #35 (`040de15544b754616799891684d4abc24add4d28`). This is the Phase 3.6 evidence and handoff record for [the accepted readiness plan](phase-3-readiness.md). Phase 3A/3B implementation slices 3.1–3.5 are delivered within their documented scope. This is not a WCAG/ATAG conformance statement and does not start Phase 4 or #9/#12.

## Decision

**Ready to hand off the delivered Phase 3 scope to Phase 4 planning; not ready to claim accessibility acceptance.** The remaining manual ledger rows are unexecuted, and the scoped omissions below are intentional rather than silently passed. The work stays Marp Core–only, static-hosted, local-first and within the unchanged load budget.

## Delivered slices and evidence

| Slice | Capability | Primary evidence |
| --- | --- | --- |
| 3.1 #23 | Four presentation appearance modes; runtime-only state, source/export unchanged. | [presentation appearance](presentation-appearance.md), 4 appearance screenshots, `presentation-appearance.spec.ts`. |
| 3.2 #10 | Renderer-derived theme/size catalog, Deck design dialog with preview/apply/undo, expanded native Markdown templates. | [design system](design-system.md), [design dialog screenshot](screenshots/design-dialog.png), `design-system.spec.ts`, `design.test.ts`. |
| 3.3 #10 | Rendered geometry overflow/near-edge check, printable-control fix, example decks, theme/custom/print screenshots. | [readability and examples](readability-and-examples.md), [overflow screenshot](screenshots/layout-check-overflow.png), `layout-check.test.ts`, `layout-check.spec.ts`. |
| 3.4 #11 | Marp-token review findings, source navigation, local ignore/restore, basis/severity counts. | [review](review.md), [review screenshot](screenshots/review-panel-findings.png), `review-rules.test.ts`, `review-panel.spec.ts`. |
| 3.5 #11 | Preview→accept/cancel repairs, editable link/alt proposals, broader heuristics, contrast/uncertainty, author guide. | [repair and editorial aid](repair-and-editorial.md), [repair screenshot](screenshots/review-repair-preview.png), `contrast.test.ts`, `ACCESSIBILITY.md`. |
| 3.6 | This evidence consolidation, parity decisions and final gate record. | This page; updated README/ATAG/readiness links. |

Representative examples remain loadable from [docs/examples](examples/README.md): accessible workshop, custom theme and deliberate overflow. Existing appearance/workspace screenshots cover light, dark, enhanced, forced colors, reduced motion and narrow layout; [readability and examples](readability-and-examples.md#example-decks) is the index.

## Final verification at this snapshot

- `pnpm install --frozen-lockfile` — pass; lockfile unchanged.
- `pnpm lint` / `pnpm type-check` — clean.
- `pnpm exec vitest run` — **98 passed** across 16 files.
- `BASE_URL=/marp-live/ pnpm build` and `pnpm test:browser` — **79 passed**.
- `BASE_URL=/marp-live/ pnpm measure --check` — pass. Cold **1,276,491 bytes / 8 requests**, **1.8% headroom** under the unchanged 1,300,000-byte cap; three-run medians: cold 1,100 ms, warm 950, diagram 909, math 395, long-60 527 (timings not gated).
- `pnpm audit --audit-level high` clean; SBOM 368 components (142 production, 226 development-only); no dependency added during 3.1–3.5.
- Latest code and docs pass `git diff --check`; docs links resolve.
- Deployment chain: main runs [52349733563](https://github.com/mgifford/marp-live/actions/runs/52349733563) (#31), [52429198798](https://github.com/mgifford/marp-live/actions/runs/52429198798) (#32), [52432139404](https://github.com/mgifford/marp-live/actions/runs/52432139404) (#33), [52434753152](https://github.com/mgifford/marp-live/actions/runs/52434753152) (#34) and [52438123365](https://github.com/mgifford/marp-live/actions/runs/52438123365) (#35) all passed verify/deploy/production-verify. Independent `pnpm verify:production` passed at each merged revision.

## Parity decisions (#16)

The detailed legacy conversion mapping stays in the [source-tools legacy parity matrix](source-tools.md#legacy-parity-matrix). This is the Phase 3 delta, recorded as fork capabilities and explicit gaps rather than assuming an old feature list is current.

| Capability | Status in this fork | Classification / rationale |
| --- | --- | --- |
| Marp Core renderer and native Marp Markdown dialect | Preserved and sole slide renderer. | Native; no second dialect. |
| Opt-in legacy conversion (old `::` dialect) | Preview + warnings + apply/undo; still only explicit File-menu route. | Compatibility layer; lossy/unsupported cases documented in the matrix. |
| Presentation appearance modes | Added #23 (3.1); in-memory session state, no source/export change. | Fork enhancement beyond the old editor; not legacy parity. |
| Theme chooser and template catalogue | Added #10 (3.2); themes/sizes read from renderer; 11 native templates. | Fork enhancement; no custom theme-file import UI. |
| Geometry/readability check, contrast sampling | Added #10/#11 (3.3/3.5); heuristic boxes and sampled solid-background contrast. | Fork enhancement; uncertainty is explicit, never a pass. |
| Deterministic review, local ignore/restore, preview repairs | Added #11 (3.4/3.5); token/source maps and unique-range previews. | Fork enhancement; no autonomous rewrite. |
| Legacy `titleSlideQr` / `titleSlideQrUrl` | Removed with warning; add an ordinary QR image/link if needed. | Intentional omission; optional local QR deferred. |
| Legacy custom `themeStylesheet`, `slideWidth`/`slideHeight`, `color*` and layout directives | Removed/converted with warnings where applicable; use Marp theme/size/style or native Markdown. | Intentional loss; details in legacy parity matrix. |
| Legacy captions/editorial settings, reveal fragments, `::iframe`, `::svg`, `::slide-bg` | Removed or flattened with warnings; no network/embed or reveal simulation. | Intentional omissions/unsupported; no #17 captions or #15 AI implementation. |
| Audience view and synchronized presenter tools | Not implemented. | #12 and #9 remain out of scope for this phase. |
| ZIP/notes handout/PDF export, full print design | Not implemented; standalone HTML/Markdown/JSON and print media control hiding exist. | #14; not claimed. |
| Offline caching | Not implemented beyond local draft storage. | #13; not claimed. |
| Template thumbnails/live preview, broader custom-theme import review, optional QR | Deferred. | Explicit remaining Phase 3 issues; do not claim from current slices. |

No upstream contribution or licensing conclusion is made here; #16 remains the collaboration/provenance tracker.

## Unresolved manual checks and limits

- [Manual ledger](accessibility-manual-tests.md): **every execution row is Not executed**. This includes real NVDA/VoiceOver, keyboard-only human sessions, actual 200%/400% zoom, physical touch, OS forced colors/contrast/motion, and projector/print checks. New rows include `M-APPEAR-01`, `M-DESIGN-01`, `M-LAYOUT-01`, `M-REVIEW-01`, `M-REPAIR-01` and `M-HEUR-01`.
- [ATAG/WCAG baseline](ATAG.md) is a self-evaluation with scoped statuses and no conformance claim. The Part B tally is 20 met-scoped, 21 partial, 8 not applicable, 10 not evaluated, 4 not met; automation is not a substitute for the missing manual evidence.
- Known automated limits: contrast cannot be established over gradients/images/transparency/custom CSS; alt and diagram description presence cannot establish adequacy; heading skips, generic link phrases and plain-language tips are heuristics; geometry cannot judge reading order/overlap/meaning; SVG/MathJax text is excluded from contrast sampling; browser/AT math pronunciation quality is manual.
- No claim is made for #9 presenter, #12 audience, #13 offline, #14 exports/print, #15 AI, #17 captions or #16 community outcomes.

## Recommended next steps

1. Start Phase 4 planning from this record and keep scope boundaries explicit (#9/#12/#14 etc. as separate issues).
2. Complete the highest-value manual rows, especially keyboard + screen reader for the delivered review/repair flows, zoom/reflow, forced colors, projector contrast and print. Record actual versions, environment, evidence and date.
3. Close #11 only after its manual acceptance evidence exists; keep #10/#24 open for deferred template/QR/theme review and manual gaps as appropriate.
4. Address deferred Phase 3 quality items in small reviewable slices: template thumbnails/live previews, optional local QR, broader custom-theme review, reading-order and language-sensitive spelling/plain-language analysis.
5. Re-run the same gate and production verification for every subsequent PR; do not raise the load budget without explicit review.

## Post-handoff update

After this record merged, Phase 4A started: **#12 clean audience view** is implemented separately in [audience view](audience-view.md). Phase 4B presenter synchronization (#9) is implemented in [presenter view](presenter-view.md) on this branch. The Phase 3 handoff records the snapshot at #35; it does not imply acceptance of later slices.

## Evidence index

- [Phase 3 readiness plan](phase-3-readiness.md)
- [ATAG/WCAG baseline](ATAG.md) · [Manual ledger](accessibility-manual-tests.md)
- [Design system](design-system.md) · [Presentation appearance](presentation-appearance.md) · [Audience view](audience-view.md) · [Presenter view](presenter-view.md)
- [Readability and examples](readability-and-examples.md) · [Examples](examples/README.md)
- [Review](review.md) · [Repair and editorial aid](repair-and-editorial.md) · [Accessibility guide](../ACCESSIBILITY.md)
- [Load budget](load-budget.md) · [Dependency security](dependency-security.md) · [Source tools and legacy parity](source-tools.md#legacy-parity-matrix)
