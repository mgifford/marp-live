# Upstream diagnostics research and scoped proposal (`#52` + `#16`)

Snapshot: 30 December 2026. This page records the upstream review and a draft
proposal for maintainer review. **Nothing has been posted externally**, no
package has been published, and no upstream project has endorsed or accepted
the proposal. The original `marcjazz/marp-live#1` thread remains open with no
comments as of this review.

## What was reviewed

Official guidance:

- [Marp team contributing guidelines](https://github.com/marp-team/.github/blob/master/CONTRIBUTING.md)
  and [support policy](https://github.com/marp-team/.github/blob/master/SUPPORT.md).
- [Marp for VS Code contributing guide](https://github.com/marp-team/marp-vscode/blob/main/.github/CONTRIBUTING.md).
- [Marp Core contributing guide](https://github.com/marp-team/marp-core/blob/main/.github/CONTRIBUTING.md).
- [Marp CLI contributing guide](https://github.com/marp-team/marp-cli/blob/main/.github/CONTRIBUTING.md).

Existing project areas:

- [Marp for VS Code diagnostics](https://github.com/marp-team/marp-vscode#diagnostics),
  its diagnostic providers under `src/diagnostics/`, and the experimental
  `slide-content-overflow` implementation.
- [Marp for VS Code #519](https://github.com/marp-team/marp-vscode/issues/519)
  and [#523](https://github.com/marp-team/marp-vscode/pull/523): the
  experimental preview-only `slide-content-overflow` diagnostic.
- [Marp for VS Code #526](https://github.com/marp-team/marp-vscode/issues/526):
  open follow-up for remote-image loading, CSS animation resize and throttled
  observation.
- [Marp Core #392](https://github.com/marp-team/marp-core/issues/392): open
  MathJax contextual menu and accessibility issue, including maintainer
  comments about avoiding browser JavaScript in core output.
- Marp org issue searches for `diagnostics`, `accessibility`, `alt text` and
  `contrast`, plus the Marp discussions/Safe centering context in
  [Marp Core v4 changes](https://github.com/orgs/marp-team/discussions/533).
- [Original Marp Live #1](https://github.com/marcjazz/marp-live/issues/1) (open,
  no replies at review).

## Upstream contribution constraints

The org guideline explicitly focuses the ecosystem on slide authoring and asks
maintainers/contributors to avoid scope creep. Feature requests should first be
discussed in GitHub Discussions, and an issue should contain one theme. Search
existing issues first; use the project's issue form for bugs, not the issue
tracker as a support forum. Security issues go to `security@marp.app`, not a
public issue.

New features or syntax need clear benefit and strong incentive. For syntax and
new Marp features, the team prefers a third-party plugin and real-world use
before official integration. Pull requests need a related issue, project
formatting/linting, meaningful tests (many projects enforce 95% coverage), and
must follow the repository's tooling. Maintainers update changelogs. Marp for
VS Code uses npm and Jest; Marp Live's pnpm scripts are not automatically the
upstream workflow.

## Existing diagnostics and overlap

| Marp area | Existing capability | Relationship to this proposal |
| --- | --- | --- |
| Marp for VS Code directive diagnostics | Seven source/directive checks: `define-math-global-directive`, `deprecated-color-setting-shorthand`, `deprecated-dollar-prefix`, `ignored-math-global-directive`, `overloading-global-directive`, `unknown-size`, `unknown-theme`. Several have VS Code Quick Fixes. | No overlap with the Marp Live source review rules. A future adapter could sit beside this collection, but it should not replace directive/diagnostic ownership. |
| Marp for VS Code preview overflow | Experimental opt-in `slide-content-overflow` warns when preview content escapes the theme's safe area; only available while Markdown preview is open. #526 tracks resize/remote-image limitations. | Do not duplicate or port `layout-geometry` as a competing overflow check. Any eventual integration must align messages/settings or leave geometry to the extension. |
| Marp Core MathJax accessibility | Open #392. Maintainers minimized browser JavaScript/third-party runtime in Core output; they said accessibility elements provided by Core without browser JavaScript are worth considering, but maintainers lack MathJax expertise. | Share minimal fixtures/evidence only after maintainer interest; do not add a duplicate issue or claim that Marp Live's `aria-label` is complete spoken math. |
| Marp CLI | Export/conversion tool (HTML, PDF, PPTX, images) with CLI workflows; it is not positioned as a Markdown linter. | Marp Live's Node JSON harness is proof of reuse, not a competing `marp-cli` export feature. No CLI proposal is ready. |
| Marp Live portable source diagnostics | Versioned source contract, browser/headless parity, Node JSON harness, optional rendered adapter and #59 compatibility fixtures. | Candidate reusable artifact for another consumer. It remains local/unpublished until a second consumer and maintainer interest are demonstrated. |

## Ownership map and proposed sequence

| Concern | Natural owner | Current status | Proposed action |
| --- | --- | --- | --- |
| Markdown parsing, Marp tokens, themes, native rendering | Marp Core / Marp Team | Existing stable ecosystem; Marp Live reuses it through one adapter. | No new syntax, renderer or tokenizer proposal. |
| MathJax/spoken math semantics | Marp Core (`#392`) | Open, with maintainer security/runtime constraints. | After approval, contribute a minimal fixture/evidence note about token-derived labels; no duplicate issue and no promise of full spoken math. |
| VS Code directive diagnostics and Quick Fixes | Marp for VS Code | Existing seven diagnostics. | No change from this work; a source review adapter would be additive. |
| VS Code preview safe-area overflow | Marp for VS Code (`#519`, `#523`, `#526`) | Experimental and preview-only with known resize limits. | Do not duplicate `layout-geometry`; defer any mapping until extension maintainers ask. |
| Portable source review rules (`front-matter`, `document-language`, `image-alt`, `image-alt-quality`, `heading-level`, `link-text`, `diagram-description`, `notes-only`, `plain-language`) | Marp Live for now; candidate contribution to a tool consumer | Implemented in `src/lib/diagnostics/`, schema/ruleset v1. | Ask whether an optional source-diagnostics feed fits another Marp tool; keep it unpublished and do not force a package split before a second consumer. |
| Rendered contrast/geometry measurements | Browser/consumer-specific adapter | Pure rendered adapter exists in Marp Live; browser measurement stays in the editor Preview. | Keep DOM measurement outside portable core; no upstream adoption claim. |
| JSON/Node harness and CI use | Marp Live proof harness | `scripts/diagnostics.mjs` + compatibility fixtures. | Proof for discussion only; not a published CLI/package and not a `marp-cli` replacement. |
| Captions, AI, offline shell | Marp Live `#17`, `#15`, `#13` | Separate phases. | Explicitly out of this diagnostics proposal. |

## Scoped proposal for maintainer review (not posted)

Recommended venue: a **GitHub Discussion in `marp-team/marp`** first, as the
org guideline requests for feature ideas. Only after maintainer response should
someone open a single-theme issue in `marp-team/marp-vscode` (if the extension
wants to consume the feed) or comment on `marp-team/marp-core#392` (for math
evidence). Do not cross-post all three.

Potential discussion title:

> Would a portable, source-only accessibility diagnostics feed be useful to Marp tools?

Draft body:

> Marp for VS Code already has directive diagnostics and an experimental
> preview-overflow warning. Separately, the Markdown source contains
> deterministic accessibility signals — missing/invalid document language,
> images without a deliberate alt distinction, missing Mermaid `accTitle`/
> `accDescr`, heading-level skips and generic link/plain-language patterns.
>
> In Marp Live we have a browser-independent source-diagnostics contract that
> runs on real Marp Core tokens (no second parser or new syntax), emits versioned
> JSON (rule id/version, severity, detected vs heuristic basis, source span,
> evidence, uncertainty, WCAG references and proposal-only repairs), and matches
> the browser editor review on shared compatibility fixtures. A small Node
> harness proves reuse, and rendered contrast/geometry remain explicitly
> unavailable unless browser measurements are supplied.
>
> Would an optional integration of deterministic source rules be in scope for
> Marp for VS Code, or is this better as a community/third-party consumer? If
> in scope, would you prefer a read-only JSON feed first, with an experimental
> setting and no Quick Fixes initially? We would not duplicate
> `slide-content-overflow`, change Marp syntax, add a Core/CLI dependency, or
> publish a package before a second consumer exists.
>
> Evidence: Marp Live's diagnostics contract, shared compatibility fixtures and
> reproducible JSON harness (local links/commands to be supplied in the review
> thread after maintainer approval).

Suggested initial scope if maintainers express interest:

1. Start with read-only source findings from the portable contract, starting
   with the deterministic checks (`document-language`, `image-alt`,
   `diagram-description`) and keeping heuristic rules optional or off by
   default.
2. Put UI/Quick Fix ownership and consent/undo behavior in Marp for VS Code;
   reuse proposal data only after preview/confirmation.
3. Leave safe-area overflow with the existing VS Code diagnostic and leave
   MathJax accessibility evidence with Core #392. Contrast remains a browser
   adapter concern.
4. Defer package publication or repository splitting until an upstream
   maintainer or real second consumer indicates demand.

## Evidence packet ready for review

- [Diagnostics contract](diagnostics-contract.md): report shape, rule versions,
  ignore/configuration semantics, privacy, unavailable rendered checks and
  optional rendered adapter.
- [Golden fixture](../tests/fixtures/diagnostics-golden.md) and the shared
  [compatibility fixtures](../tests/fixtures/compatibility/manifest.json).
- Reproduce:
  `node scripts/diagnostics.mjs tests/fixtures/diagnostics-golden.md`
  and
  `node scripts/diagnostics.mjs tests/fixtures/compatibility/negative/heading-skip.md`.
- `src/lib/__tests__/diagnostics-contract.test.ts` and
  `tests/compat/diagnostics-harness.test.ts` cover browser/headless/CLI parity,
  determinism, source spans, privacy sentinels and rendered availability.

## Open decisions and non-claims

- Maintainer review is required before posting the draft or opening any
  upstream issue/comment.
- No upstream maintainer has reviewed or accepted this proposal; no package,
  issue, discussion comment or pull request has been published externally.
- No upstream code/assets were copied during this review; Marp Live's MIT
  notice and dependency provenance remain unchanged. Any future upstream
  contribution will follow the target repository's contribution, review and
  disclosure requirements.
- The proposal is not a WCAG/ATAG conformance claim, not a new Marp syntax or
  plugin, not a replacement for Marp CLI, and not a duplicate of VS Code's
  preview overflow diagnostic.
