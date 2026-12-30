# Phase 3 readiness plan (3A design system and 3B authoring review)

Status: **plan accepted; slices 3.1–3.6 are implemented and handed off in [the Phase 3 handoff](phase-3-handoff.md). Phase 4A (#12 audience view) and Phase 4B (#9 presenter view) are implemented on this branch; see [audience view](audience-view.md) and [presenter view](presenter-view.md).** Prepared 28 December 2026 against merged main [`3bd2bf6`](https://github.com/mgifford/marp-live/commit/3bd2bf6c6dbb20289e908cc9199bdeefcb5058b8), immediately after PR #29 and its production verification. This plan turns the current Phase 2 acceptance record into a small, ordered set of implementation slices for issues [#10 (Phase 3A)](https://github.com/mgifford/marp-live/issues/10), [#11 (Phase 3B)](https://github.com/mgifford/marp-live/issues/11), [#23 (presentation appearance)](https://github.com/mgifford/marp-live/issues/23) and the continuing evaluation in [#24](https://github.com/mgifford/marp-live/issues/24).

The plan does not reopen the scope of #12 (audience view), #9 (presenter view), #14 (exports), #13 (offline), #17 (captions), #15 (AI) or #16 (community). It does not authorize a rewrite of Marp rendering or a second Markdown dialect.

## Readiness verdict

**Ready to start Phase 3 after this plan is accepted.** The Phase 2 stabilization and acceptance gate is complete for everything currently verifiable in this repository:

| Area | Evidence | Residual |
| --- | --- | --- |
| Local-first draft safety (#4) | Closed; 12 reliability regressions plus existing draft tests cover reload journals, delayed init, fallback reconciliation, conflicts, clears and failed restores. | No known functional blocker. |
| Toolchain/security/performance (#5) | Closed; frozen lockfile, full audit at zero, SBOM, base-path build, **66 unit + 58 browser** tests at plan acceptance (98/79 after 3.5), unchanged 1.30 MB budget (cold **1,257,532** bytes / 8 requests, 3.4% headroom). | Point-in-time advisory state; re-run per release. |
| Workspace (#6) | Workspace, outline, tabs, splitter, skip link, tab order, Help focus and axe evidence recorded. | Actual 200%/400% browser zoom and physical-touch session remain unexecuted; tracked in #24/manual ledger. |
| Presentation (#7) | Controls, boundaries, fullscreen rejection/retry, render-error recovery, standalone export, sandbox isolation and axe evidence recorded. | Same manual zoom/touch/screen-reader gap; not claimed as passed. |
| Source tools/migration (#8) | Closed; metadata, source tools, support comments, templates, opt-in migration, recovery and production migration/recovery smoke pass. | Manual toolbar/dialog screen-reader review tracked as M-TOOLS-01. |
| ATAG/WCAG baseline (#24) | `docs/ATAG.md` maps all 63 ATAG criteria and 55 WCAG 2.2 A/AA criteria; `docs/accessibility-manual-tests.md` has scenarios and an explicit **Not executed** ledger. | No conformance claim; live AT/zoom/touch records and all Part B features remain open. |
| Deployment | Post-#29 main run 52337388791: verify 2m21s, deploy 9s, production-verify 40s; production revision `3bd2bf6`. | Every future PR still needs its own deploy and production verification. |

The manual gaps are **acceptance debt**, not permission to claim coverage, and not a reason to pretend a manual session happened. They do not block starting implementation, but they must be scheduled by #24 before closing #6/#7 or making a conformance statement. The production deploy has no unresolved blocker.

## Scope and non-negotiable constraints

### In scope for the next implementation sequence

1. **#23 presentation appearance** — a temporary, reversible presentation-time choice: Original, Light, Dark and independent enhanced-contrast levels on either Light or Dark. It must not mutate Markdown, authored theme/directives, export defaults or undo history.
2. **#10 design system** — a theme menu based on what Marp actually supports; size/aspect/pagination; an explicit, editable Markdown template catalogue; safe custom-CSS guidance; local QR only if adopted; measured overflow/density feedback and accessible examples.
3. **#11 authoring review** — a source-linked, non-destructive review panel combining deterministic checks and clearly labelled human-review heuristics, optional local spelling/plain-language help, and explicit repair previews.
4. **#24 evaluation upkeep** — update criterion statuses and manual evidence for each slice.

### Out of scope until their own phases

- A separate audience route/window (#12), synchronized presenter window/timer (#9), ZIP/notes handout/print/PDF export (#14), offline caching (#13), captioning (#17), AI assistance (#15) and upstream/community work (#16).
- #23 here is only the existing in-page presentation; the later audience-mode control and presenter sync are #12/#9. A shared appearance model should make them possible without guessing later.
- QR, advanced design, actual timer/reveal behavior and external theme libraries are explicitly not prerequisites. Do not add a second dialect to emulate legacy syntax; conversion remains opt-in through #8.

### Non-negotiable product boundaries

- **Marp Core is the only slide renderer and source is canonical.** Derive theme metadata, slide boundaries, notes and source mappings from the existing Marp tokens/rendered output (`src/lib/deck.ts`, `src/lib/marp.ts`); do not regex-split a deck or start a parallel parser.
- **Native Marp syntax and unknown front matter survive.** All generated templates and repairs are explicit, previewable Markdown with undo, never invisible transformations.
- **Static, local-first, no accounts/telemetry/required network.** Keep the existing subpath deployment. No automatic remote stylesheet, image or font fetch; QR must be local and offer the plain URL.
- **Sandbox/CSP stay at least as strict.** Authored slide content stays inside the opaque-origin sandbox. Editor chrome and review data are not styled by author CSS.
- **No new heavy dependency or budget relaxation without review.** Preserve the 1,300,000-byte budget; lazy-load optional features when they would affect the plain cold load. Update `docs/load-budget.md` with any deliberate change.
- **No silent rewriting.** A suggestion never changes markdown until an explicit preview/apply action, and that action is undoable.

## Contracts to settle before feature code

These are proposed interfaces, not new prescribed filenames; they are the small decisions that prevent 3A and 3B from growing separate models.

1. **Display state is three separate layers.**
   - `editorPreference`: UI Light/Dark/System, already persisted separately in the layout preference.
   - `authoredDesign`: Markdown front matter/directives (`theme`, `size`, `style`, classes); the exported default and undo history.
   - `presentationAppearance`: ephemeral `original | light | dark | enhanced` state for the current show. It is not stored into Markdown or layout preferences unless a later issue explicitly requests a session preference. Default is `original`; switching keeps slide/reveal position and focuses an explicit named control.
2. **Finding model.** One rule id + title + persistent rationale, a classification (`machine-confirmed`, `needs-human-judgment`, `informational`), severity, slide index + source line when known, and an optional explicit fix descriptor (`before`, candidate Markdown, explanation, reversible). Unmapped/no-certainty results say so rather than inventing a location. `known limitations` and manual follow-up are part of the data, not a footnote.
3. **Theme/template metadata is data, not branches.** Enumerate built-in themes from the renderer's theme set; record sizes/aspect from theme metadata rather than hardcoding. Templates are a registry of editable Markdown templates plus the existing metadata helpers, each validated by rendering a fixture. A template insert is an ordinary undoable source edit.
4. **Review runs on a pure model.** Keep rendering/token mapping and review rules separate so Vitest can exercise true/false positives without a browser. The UI only formats findings and handles navigation, ignore/restore (local preference, never editing source) and explicit repair previews.
5. **Performance is measured per slice.** New review or theme code must not push the plain cold load over budget; optional code is dynamically imported only if it remains genuinely on-demand. No render on every keystroke; reuse the existing debounce/render tokens.

## Proposed implementation sequence

Each slice should normally be its own focused PR with tests and updated #24 evidence. Stop for review after a slice; do not merge unrelated later-phase features into it.

### Slice 0 — plan acceptance (this document)

No implementation. Reviewer questions: accept the three-layer appearance model, the finding classification/source-map contract, and the first-slice order below. If accepted, proceed to 3.1.

### Slice 3.1 — #23 presentation appearance (first implementation slice)

**Goal:** a presenter can adjust the in-page presentation for the room without touching source or OS settings.

- Extend the presentation runtime with a labelled keyboard-accessible control for Original / Light / Dark plus Light/Dark enhanced levels. Keep it separate from the editor theme picker and from authored `theme`/`style`/`backgroundColor`.
- Apply the temporary override via a scoped runtime layer that does not mutate `markdown`, exports or undo. Preserve current slide index and focus; do not reset the Marp document. Avoid blanket image/diagram/logo inversion.
- Document the accepted rendering model for backgrounds, text, links, tables, code, math/Mermaid, custom CSS/gradients and media. The enhanced levels aim for 7:1 sampled text where practical, not a blanket AAA or WCAG conformity claim.
- Tests: state separation and source byte equality; no export/history change; keyboard/focus/fullscreen; light/dark/enhanced/forced colors/reduced motion; representative built-in themes and the gradient/custom-style example from #23; screenshots and real-device/projector guidance.
- Add manual row(s) to the #24 ledger and update the matrix. Do not claim complete contrast coverage from computed colors alone.

### Slice 3.2 — #10 theme and template foundation

**Goal:** a coherent, Marp-faithful design system with real native output.

- Add a theme/size/pagination chooser whose choices come from Marp-supported themes and actual metadata; preview the source edit and record a single undo step. Leave unknown directives intact.
- Add a versioned, fixture-validated template registry for title, section, content, text+image, comparison/column, quote, callout, chart/diagram, code, math, references and closing. Each is ordinary Markdown with classes/directives and meaningful alt text; no synthetic renderer rules.
- Define the safe custom-CSS path: explicit author source edits or reviewed files, scoped to slides, with no weakening of CSP/sandbox. Document unsupported external CSS/assets and fallback behavior.
- Add local QR and plain-URL option only if it can be done without tracking/service or new budget pressure; otherwise document it as deferred rather than adding a checkbox.

### Slice 3.3 — #10 readability, overflow and examples

- Measure rendered Marp geometry (not character counts) for overflow/density; surface warnings with a clear "heuristic" label and manual-check guidance. Never silently shrink text or clip content.
- Provide representative example decks and screenshots for built-in/custom themes, light/dark/enhanced, forced colors, reduced motion, narrow workspace, overflow and print; keep native Marp interoperability.
- Add acceptance/unit/browser evidence and update the dependency, load and ATAG records.

### Slice 3.4 — #11 deterministic review engine and panel

**Goal:** useful, honest findings in the authoring workspace before adding speculative language/AI assistance.

- Start with machine-confirmable or strongly supported rules where source mapping is reliable: heading hierarchy, missing image alt, clearly generic link text, document language missing/invalid, malformed metadata and explicit author-marked decorative images. Keep heuristics and confidence visibly separate.
- Use Marp tokens and rendered geometry/source maps; link each finding to the correct slide/source without moving focus unexpectedly. No automatic edits.
- Build the review panel with total/per-slide counts, severity, "why" explanations, actions to navigate, ignore/restore locally and an accessible empty/loading/error state.
- Add fixtures for true positives, false positives, intentional exceptions, unknown markup and no-source-map cases. Cover narrow/reflow, forced colors, keyboard and AT announcements.

### Slice 3.5 — #11 repair preview and broader editorial aid

- Add explicit preview→accept/cancel fixes with before/after Markdown and undo; the default remains unchanged. Add a separate undo path so preview/apply never corrupts draft autosave.
- Extend to careful heuristics: suspicious/non-descriptive alternatives, diagram descriptions, reading-order/density, missing notes-only warnings, contrast and optional spelling/plain-language suggestions. Label every heuristic and limitation; allow ignore/undo; do not require AI or network.
- Keep contrast evaluation separate for editor chrome vs authored/presented/exported content. Gradient/image/custom-CSS uncertainty is reported as uncertainty, never a pass.
- Update `docs/ATAG.md`, `docs/accessibility-manual-tests.md`, and create/link `ACCESSIBILITY.md` with the practical author checklist; close #11 only when its own acceptance and manual evidence are met.

### Slice 3.6 — Phase 3 evidence and handoff to Phase 4

- Re-run the full gate (frozen lockfile, audit, SBOM, lint/types, unit/browser at `/marp-live/`, budget, build, production verification).
- Publish representative screenshots/examples and a concise decision record: delivered 3A/3B, intentional omissions, unresolved manual checks and links to #12/#9/#14. Update the #16 parity matrix and documentation.
- Do not start #12/#9 implementation as part of this slice.

## Test and accessibility plan by slice

- **Unit (Vitest):** pure review rules and source maps; template/markdown rendering snapshots; theme metadata; finding classifications and fix representations; no automatic source mutation.
- **Browser (Playwright Chromium):** theme/chooser keyboard and dialog focus; no loss of editor source or undo; appearance state persistence/independence; preview re-render behavior; source-linked navigation; review panel live counts and ignore/restore; narrow reflow; forced colors/reduced motion; exported output unchanged unless explicitly changed; axe scans in light, dark and newly added states.
- **False-positive corpus:** fixtures for decorative images, intentionally generic links in context, custom themes, gradients, fenced code/directives, missing metadata and diagrams. Distinguish a warning from a confirmed finding in the UI and tests.
- **Manual ledger:** add new M-* scenarios for review panel, theme chooser, repair preview, new appearance controls and contrast uncertainty. No "met" from automation alone. Keep a current AT/browser/OS execution row for every claim.
- **Regression/security:** no third-party requests by default; no CSP/sandbox weakening; exact Markdown round-trip; unsupported YAML is preserved; no review process sends content to a service.
- **Performance gate:** run `pnpm measure --check` on every slice; record cold bytes/requests, lazy chunk behavior and render timing. Budget exception needs explicit rationale, not a hidden threshold change.

## Risks and controls

| Risk | Control / decision |
| --- | --- |
| Color override breaks authored themes or inverses media | Scoped presentation layer; explicit safe tokens and rules per element; no blanket filter; screenshot/difference checks and manual review of custom CSS/gradients. |
| Enhanced contrast sounds like guaranteed AAA | Wording/help and docs say "aim where practical"; record measured uncertainty; no conformance claim. |
| Finding locations are wrong because Marp transforms content | Use token/source maps; if no reliable line, omit location and say so; fixtures for modified/synthetic content. |
| Regex heuristics create noisy false positives | Start deterministic; classification and rationale; per-rule fixtures; ignore/restore without editing source; don't close #11 without manual review. |
| Templates become a second dialect | Registry of native Markdown, no custom runtime syntax; validate every template through Marp; legacy syntax remains conversion-only. |
| Review or theme code increases cold load | Lazy optional modules; remeasure every slice; share Marp token data; keep 1.3 MB cap. |
| Appearance switches lose slide/focus state | Maintain existing document where possible; explicit state model; tests for slide index, focus and export byte equality. |
| Manual accessibility debt gets buried | #24 stays open; ledger has blank rows rather than invented passes; link rows from #10/#11 acceptance. |

## Decisions requested before implementation

1. Accept the **three-layer appearance model** and default `original`; #23 is the first implementation slice.
2. Accept the **finding contract** and the rule order (deterministic first, heuristics later), with no automatic edits.
3. Confirm explicit PR slicing and evidence expectation above; #24 records remain the source of truth for accessibility status.
4. Confirm the existing **1.30 MB cold budget** and no-remote-asset/CSP boundaries remain as stated; any later exception needs a measured review.

Once these are accepted, start slice 3.1 on a new PR from main. Do not begin Phase 3 implementation inside this planning PR.
