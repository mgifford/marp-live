# ATAG 2.0 and WCAG 2.2 AA accessibility baseline

**Evaluation snapshot:** 29 December 2026, merged main `c797aa6` (after PR #38), the Phase 4B presenter branch and the heading-order review follow-up on this branch.

**Scope:** the Marp Live web authoring UI, its preview, and representative exported standalone HTML.

**Status:** baseline self-evaluation, not a conformance claim, certification or accessibility audit report.

Marp Live is a single-page, web-based authoring tool. It has no non-web UI, no accounts and no server copy of content. ATAG 2.0 is the organizing framework; its A.1.1.1 refers to WCAG 2.0, while this project targets **WCAG 2.2 AA** as an additional current goal and aims for AAA text contrast only where practical. That framing follows at [Issue #24](https://github.com/mgifford/marp-live/issues/24) and [Issue #3](https://github.com/mgifford/marp-live/issues/3).

This document does not claim ATAG or WCAG conformance. It maps criteria to current evidence, gaps and next procedures. “Met (scoped)” means the stated automated or inspected evidence passed for the scoped path; it is not a claim for untested states, author-created content, assistive-technology speech quality, or a full audit. “Not evaluated” is an open gap, not a failure assertion; “not applicable” means the criterion’s condition is absent in the reviewed feature set. AAA criteria are recorded even where not targeted.

## Evidence map

- **ACC** — `tests/browser/accessibility-acceptance.spec.ts`: skip link, tab order, untitled outline, fullscreen rejection, render-error recovery, media preferences, exported template/output axe and document lang.
- **EDIT** — `tests/browser/editor.spec.ts`: axe, theme/forced-colors/reflow, Marp/Mermaid/math/sandbox/export, presentation controls.
- **WORK** — `tests/browser/workspace.spec.ts`: caret/preview/outline sync, splitter, pane tabs, help dialog and axe states.
- **TOOLS** — `tests/browser/source-tools.spec.ts`: settings, toolbar/menus, support comments, templates, legacy conversion and axe.
- **PRESENT** — `tests/browser/presentation-appearance.spec.ts`: runtime appearance control, keyboard/source/lifecycle, palette contrast, gradient and media preservation, standalone output.
- **DESIGN** — `tests/browser/design-system.spec.ts`: Deck design dialog theme/size/pagination options, changed-lines preview, axe, Cancel/Apply/undo, malformed YAML, unknown theme retention, template menu insertion.
- **LAYOUT** — `tests/browser/layout-check.spec.ts` and `src/lib/__tests__/layout-check.test.ts`: rendered geometry overflow/near-edge warnings, dialog axe/focus/navigation, no source changes; `docs/readability-and-examples.md` records the limits and example evidence.
- **REVIEW** — `tests/browser/review-panel.spec.ts`, `src/lib/__tests__/review-rules.test.ts` and `review.test.ts`: Marp-token-derived language/metadata/heading/image/link findings, counts/basis labels, source navigation, local ignore/restore, clean/malformed and compact states; `docs/review.md` records limits.
- **AUDIENCE** — `tests/browser/audience-view.spec.ts` and `src/lib/__tests__/audience.test.ts`: clean snapshot route, base-path deep links/reload, keyboard + iframe sync, TOC/focus, appearance persistence, invalid-state recovery and missing-session error; [audience view](audience-view.md) records limits.
- **PRESENTER** — `tests/browser/presenter-view.spec.ts`, `src/lib/__tests__/presentation-sync.test.ts`, `presenter-timer.test.ts` and `presenter-preferences.test.ts`: native current/next previews, notes privacy, bidirectional sync/isolation/reconnect, invalid-state recovery, timer, persisted layout, forced colors and focus; [presenter view](presenter-view.md) records authority and limits.
- **EXPORT** — `tests/browser/export-privacy.spec.ts`, `handout.spec.ts`, `src/lib/__tests__/export-names.test.ts`, `export-source.test.ts`, `export-handout.test.ts`: exact-vs-audience privacy sentinels, safe filenames, semantic handout headings/ids/links, opt-in speaker material, CSP nonce, notes export, browser-PDF page counts and deterministic ZIP manifest/asset boundaries; [export inventory](export-inventory.md) and [handout and notes](handout-and-notes.md) record limits.
- **EDITORIAL** — `tests/browser/review-panel.spec.ts`, `src/lib/__tests__/review-rules.test.ts`, `contrast.test.ts` and `review.test.ts`: preview-fix dialogs, editable repairs with autosave/undo, broader heuristics, computed contrast and uncertainty; [repair and editorial aid](repair-and-editorial.md) and [ACCESSIBILITY.md](../ACCESSIBILITY.md) record the practical checklist and limits.
- **DRAFT** — `tests/browser/draft.spec.ts` and `tests/browser/draft-reliability.spec.ts`: save/recovery/undo, imports, conflict, storage failures and multi-tab behaviour.
- **UNIT** — `src/lib/__tests__/`: deck/outline, Marp rendering, metadata, insertions, legacy conversion, draft/storage, layout and security-sensitive paths.
- **AXE** — axe-core scans in Playwright with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`; the sandboxed authored iframe is excluded in editor scans and representative exported top-level HTML is scanned separately.
- **Manual scenarios** — [accessibility manual test plan](accessibility-manual-tests.md). No live screen-reader, actual-zoom, physical-touch or OS high-contrast session has been executed for this snapshot; those are explicitly tracked there.
- At this snapshot: **180 unit tests and 108 Chromium browser tests** pass. Chrome for Testing 161.0.8219.4 through Playwright 1.66.1 on macOS 27.3 arm64. The counts include the Phase 3.1–3.6, Phase 4A audience, Phase 4B presenter, heading-order follow-up, discoverability/starter, export, print and offline-bundle slices. Automated results are indicators, not conformance.

## Part A — accessibility of the authoring tool UI

ATAG Part A success criteria. Levels come from ATAG 2.0; an asterisk means the criterion inherits the WCAG 2.0 target (A to AAA) rather than a single ATAG level.

| Criterion | Level | Applicability and status | Evidence, rationale and next verification |
| --- | --- | --- | --- |
| [A.1.1.1 Web-Based Accessible (WCAG)](https://www.w3.org/TR/ATAG20/#sc_a111) | A–AAA* | partial — Automated axe scans pass for tested authoring states (light, dark and dialogs) and representative exported output. The WCAG 2.2 AA overlay below is the criterion-level target; manual AT and several criteria remain open. | AXE: EDIT, WORK, TOOLS, DRAFT, ACC. Manual: M-AT-01/02/03 and the WCAG overlay. |
| [A.1.2.1 Accessibility Guidelines](https://www.w3.org/TR/ATAG20/#sc_a121) | A | not applicable — Marp Live is a web-based authoring UI; there is no non-web authoring interface. | No procedure. |
| [A.1.2.2 Platform Accessibility Services](https://www.w3.org/TR/ATAG20/#sc_a122) | A | not applicable — No non-web authoring interface or platform accessibility-service surface. | No procedure. |
| [A.2.1.1 Text Alternatives for Rendered Non-Text Content](https://www.w3.org/TR/ATAG20/#sc_a211) | A | partial — Markdown image alt text reaches preview/export; Mermaid alt comes from accTitle/accDescr; MathJax SVGs now receive a TeX-source aria-label. Actual AT determination of equivalents (especially math) is unverified. | ACC exported alt and MathJax label; UNIT marp/deck; Manual M-AT-01/03. |
| [A.2.1.2 Alternatives for Rendered Time-Based Media](https://www.w3.org/TR/ATAG20/#sc_a212) | A | not applicable — The editing view does not render time-based media. | No procedure. |
| [A.2.2.1 Editing-View Status Indicators](https://www.w3.org/TR/ATAG20/#sc_a221) | A | partial — Save, error, recovery and slide-position states use text plus role=status/alert; field errors use aria-invalid. Native spellcheck underline is user-agent-owned; announcement quality is manual. | ACC, EDIT, WORK, DRAFT, TOOLS; Manual M-AT-01/03 and M-DRAFT-01. |
| [A.2.2.2 Access to Rendered Text Properties](https://www.w3.org/TR/ATAG20/#sc_a222) | AA | not applicable — Authors edit the source textarea; the tool does not expose directly editable rendered text properties. | No procedure. |
| [A.3.1.1 Keyboard Access (Minimum)](https://www.w3.org/TR/ATAG20/#sc_a311) | A | met (scoped) — Keyboard paths cover skip link, header, menus, toolbar, textarea, splitter, pane tabs, dialogs and presentation; native file picker remains UA-owned. | ACC tab order and skip link; WORK; TOOLS; EDIT; Manual M-KB-01 and M-PRES-01. |
| [A.3.1.2 No Keyboard Traps](https://www.w3.org/TR/ATAG20/#sc_a312) | A | met (scoped) — Native dialogs contain focus and restore it on Escape/Close; tested tab and Shift+Tab paths reach controls and exit. No trap observed in tested states. | WORK Help dialog; TOOLS settings/migration; ACC tab order; Manual M-KB-02. |
| [A.3.1.3 Efficient Keyboard Access](https://www.w3.org/TR/ATAG20/#sc_a313) | AA | met (scoped) — Undo/redo keys, toolbar arrow/Home/End, pane-tab keys, splitter keys and presentation shortcuts provide efficient access. | EDIT, WORK, TOOLS, ACC; Manual M-KB-01/03. |
| [A.3.1.4 Keyboard Access (Enhanced)](https://www.w3.org/TR/ATAG20/#sc_a314) | AAA | not evaluated — AAA key-access target; scoped keyboard evidence exists but there is no formal AAA evaluation. | No AAA claim; manual M-KB-01. |
| [A.3.1.5 Customize Keyboard Access](https://www.w3.org/TR/ATAG20/#sc_a315) | AAA | not met — Keyboard commands are not user-remappable. AAA is not the current target. | Future enhancement; no current scenario. |
| [A.3.1.6 Present Keyboard Commands](https://www.w3.org/TR/ATAG20/#sc_a316) | AAA | partial — Help and docs describe main commands; toolbar arrow instructions are in source-tools docs rather than all in the Help dialog. | TOOLS docs and UNIT; Manual M-TOOLS-01. |
| [A.3.2.1 Auto-Save (Minimum)](https://www.w3.org/TR/ATAG20/#sc_a321) | A | met (scoped) — No authoring-session time limit; 600 ms autosave, Save now, journal recovery and persistent draft are tested. | DRAFT and DRAFT-RELIABILITY; Manual M-DRAFT-01. |
| [A.3.2.2 Timing Adjustable](https://www.w3.org/TR/ATAG20/#sc_a322) | A | met (scoped) — No authoring-session time limit is imposed. | Inspection of UI and DRAFT tests. |
| [A.3.2.3 Static Input Components](https://www.w3.org/TR/ATAG20/#sc_a323) | A | met (scoped) — No moving input components; reduced-motion CSS removes animation and transitions. | ACC prefers-reduced-motion assertions; EDIT. |
| [A.3.2.4 Content Edits Saved (Extended)](https://www.w3.org/TR/ATAG20/#sc_a324) | AAA | met (scoped) — Autosave is always on and Save now is explicit; drafts persist between sessions. | DRAFT and DRAFT-RELIABILITY; Manual M-DRAFT-01. |
| [A.3.3.1 Static View Option](https://www.w3.org/TR/ATAG20/#sc_a331) | A | not applicable — No visual time-based playback in the editing view. | No procedure. |
| [A.3.4.1 Navigate By Structure](https://www.w3.org/TR/ATAG20/#sc_a341) | AA | met (scoped) — Marp-derived slide/heading outline supports selection and source jumps; heading, untitled-slide, fence and front-matter mapping is tested. | WORK outline and untitled tests; UNIT deck. Manual M-KB-03. |
| [A.3.4.2 Navigate by Programmatic Relationships](https://www.w3.org/TR/ATAG20/#sc_a342) | AAA | not evaluated — AAA; navigation between programmatic relationships beyond slide/heading structure is not formally assessed. | No AAA claim; Manual M-KB-03. |
| [A.3.5.1 Text Search](https://www.w3.org/TR/ATAG20/#sc_a351) | AA | partial — The textarea supports the browser user-agent Find/Find Next feature; no in-app search, match focus or no-match report was tested. | Browser Find is a UA feature under the ATAG web note; manual M-KB-01. |
| [A.3.6.1 Independence of Display](https://www.w3.org/TR/ATAG20/#sc_a361) | A | met (scoped) — Theme and layout changes do not rewrite Markdown; a sentinel remains absent from layout storage. The Phase 3.1 presentation appearance is separately runtime-only and leaves source, export defaults and layout storage untouched. | WORK layout sentinel; EDIT theme-preserves-document test; PRESENT. |
| [A.3.6.2 Save Settings](https://www.w3.org/TR/ATAG20/#sc_a362) | AA | met (scoped) — Editor width, outline, mobile pane, theme and spellcheck preferences persist separately from the draft. | WORK layout persistence and reload; layout unit tests. |
| [A.3.6.3 Apply Platform Settings](https://www.w3.org/TR/ATAG20/#sc_a363) | AA | partial — System color scheme, forced-colors, reduced-motion and prefers-contrast CSS is emulated and passes scoped tests; a real OS-settings pass is outstanding. | ACC, EDIT; Manual M-FC-01 and M-PREF-01. |
| [A.3.7.1 Preview (Minimum)](https://www.w3.org/TR/ATAG20/#sc_a371) | A | met (scoped) — Preview is an iframe using the running browser engine; Marp, Mermaid and math render in it. This is not a UAAG audit. | EDIT rendering tests; ACC; Manual M-PRES-01/M-EXPORT-01. |
| [A.3.7.2 Preview (Enhanced)](https://www.w3.org/TR/ATAG20/#sc_a372) | AAA | not evaluated — AAA; the preview user agent is not selectable. | Future consideration only; no AAA claim. |
| [A.4.1.1 Content Changes Reversible (Minimum)](https://www.w3.org/TR/ATAG20/#sc_a411) | A | met (scoped) — Undo/redo, confirmations, recovery backup, journal and conflict choices make authoring changes reversible or confirmed. | WORK, TOOLS, DRAFT, DRAFT-RELIABILITY. |
| [A.4.1.2 Settings Change Confirmation](https://www.w3.org/TR/ATAG20/#sc_a412) | A | met (scoped) — Layout reset is available; theme and preference changes are reversible; destructive content changes require confirmation. | WORK layout reverse; DRAFT confirmations. |
| [A.4.1.3 Content Changes Reversible (Enhanced)](https://www.w3.org/TR/ATAG20/#sc_a413) | AAA | met (scoped) — Up to 50 in-memory undo steps cover typing and structural actions; history clears on reload as permitted. | DRAFT undo/redo; TOOLS toolbar undo; UNIT. |
| [A.4.2.1 Describe Accessibility Features](https://www.w3.org/TR/ATAG20/#sc_a421) | A | met (scoped) — The Help dialog and docs explain keyboard, splitter, pane-tab, presentation, save/recovery and undo features. | Help dialog in APP; workspace/source-tools docs; Manual M-KB-01. |
| [A.4.2.2 Document All Features](https://www.w3.org/TR/ATAG20/#sc_a422) | AA | partial — Help and docs cover delivered features, but there is no exhaustive feature index tied to this evaluation. | Docs review; future doc index. |

## Part B — support for producing accessible content

ATAG Part B success criteria. Part B is incremental with issues #11 and #24; the current checker is partial and its limits are recorded rather than implied to be complete.

| Criterion | Level | Applicability and status | Evidence, rationale and next verification |
| --- | --- | --- | --- |
| [B.1.1.1 Content Auto-Generation After Authoring Sessions (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b111) | A–AAA* | not applicable — No content is automatically generated after an authoring session; save/export only serialise authored source. | No procedure. |
| [B.1.1.2 Content Auto-Generation During Authoring Sessions (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b112) | A–AAA* | partial — Explicit title/closing templates insert ordinary Markdown; the image helper seeds editable alt text; Mermaid includes accTitle/accDescr. Generated content is not automatically accessibility-checked. | TOOLS template/toolbar tests; ACC exported template; Manual M-TOOLS-01. |
| [B.1.2.1 Restructuring and Recoding Transformations (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b121) | A–AAA* | partial — Opt-in legacy conversion shows warnings and a line diff before applying and never silently deletes content. It is not an accessibility-preservation checker. | TOOLS; UNIT legacy fixtures; Manual M-TOOLS-01. |
| [B.1.2.2 Copy-Paste Inside Authoring Tool (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b122) | A–AAA* | not evaluated — Native textarea copy/paste is expected to preserve Markdown source; structured copy/paste with AT was not tested. | Manual M-KB-01 / M-TOOLS-01. |
| [B.1.2.3 Optimizations Preserve Accessibility](https://www.w3.org/TR/ATAG20/#sc_b123) | A | met (scoped) — Markdown and JSON round-trip byte-for-byte; import/export/storage do not optimise or rewrite source. | UNIT draft; DRAFT browser; Manual M-EXPORT-01. |
| [B.1.2.4 Text Alternatives for Non-Text Content are Preserved](https://www.w3.org/TR/ATAG20/#sc_b124) | A | met (scoped) — Image alt text and MathJax labels are preserved through preview and exported HTML. | ACC exported fixture; UNIT marp/deck; Manual M-AT-01. |
| [B.2.1.1 Accessible Content Possible (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b211) | A–AAA* | met (scoped) — Authors can write semantic Markdown; the rich fixture and template output passes axe; raw HTML is intentionally disabled. Authored styling remains the author responsibility. | ACC rich export and axe; EDIT/TOOLS; Manual M-AT-01. |
| [B.2.2.1 Accessible Option Prominence (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b221) | A–AAA* | not evaluated — No comparative audit of whether accessible authoring choices are at least as prominent as inaccessible choices. | Future manual/design review. |
| [B.2.2.2 Setting Accessibility Properties (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b222) | A–AAA* | partial — Deck language, optional metadata and Markdown image alt are editable; there is no general accessibility-property inspector. | TOOLS settings; Manual M-TOOLS-01. |
| [B.2.3.1 Alternative Content is Editable (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b231) | A–AAA* | met (scoped) — Image alt text is editable Markdown; the insertion helper leaves its placeholder selected; exported alt is verified. | UNIT insertions; TOOLS; ACC. |
| [B.2.3.2 Automating Repair of Text Alternatives](https://www.w3.org/TR/ATAG20/#sc_b232) | A | met (scoped) — The tool does not automatically repair or guess text alternatives. | Code inspection and AI/absent features; Manual M-TOOLS-01. |
| [B.2.3.3 Save for Reuse](https://www.w3.org/TR/ATAG20/#sc_b233) | AAA | not met — AAA; saved/reused alt text is not implemented. | Future enhancement; no current scenario. |
| [B.2.4.1 Accessible Template Options (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b241) | A–AAA* | partial — Title, closing and comparison templates exist; representative template export passes axe, but this is not a reviewed accessible-template library. | TOOLS templates; ACC exported template axe; Manual M-TOOLS-01. |
| [B.2.4.2 Identify Template Accessibility](https://www.w3.org/TR/ATAG20/#sc_b242) | AA | not evaluated — Template selection has no accessibility distinction labels; whether any template is non-accessible has not been formally assessed. | Future review; M-TOOLS-01. |
| [B.2.4.3 Author-Created Templates](https://www.w3.org/TR/ATAG20/#sc_b243) | AA | not applicable — There is no author-created template selection mechanism; authors edit source directly. | No procedure. |
| [B.2.4.4 Accessible Template Options (Enhanced)](https://www.w3.org/TR/ATAG20/#sc_b244) | AAA | not evaluated — AAA; all templates have not been audited to WCAG AA. | No AAA claim; M-TOOLS-01. |
| [B.2.5.1 Accessible Pre-Authored Content Options](https://www.w3.org/TR/ATAG20/#sc_b251) | AA | not evaluated — Starter/pre-authored content has not been audited as a set of accessible options. | Future review of starter deck; Manual M-AT-01. |
| [B.2.5.2 Identify Pre-Authored Content Accessibility](https://www.w3.org/TR/ATAG20/#sc_b252) | AA | not applicable — There is no pre-authored content selection mechanism. | No procedure. |
| [B.3.1.1 Checking Assistance (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b311) | A–AAA* | partial — Deterministic review checks document language, malformed metadata, deck-wide heading order (first heading and deep jumps), empty image alt and link text from Marp tokens; it does not cover all WCAG criteria and is not a conformance result. | REVIEW browser/unit tests; `docs/review.md`; Manual M-REVIEW-01 (not executed). |
| [B.3.1.2 Help Authors Decide](https://www.w3.org/TR/ATAG20/#sc_b312) | A | partial — Findings distinguish detected patterns from heuristics and include plain why/suggestion text; they do not decide every accessibility question and some checks are deferred. | REVIEW browser tests; `docs/review.md`; Manual M-REVIEW-01. |
| [B.3.1.3 Help Authors Locate](https://www.w3.org/TR/ATAG20/#sc_b313) | A | partial — Each finding names its slide/source line and has Go to source, which moves focus/caret to that line; deck-wide findings point at the front matter. Not every criterion or content type has a check yet. | REVIEW browser tests (including compact tabs); Manual M-REVIEW-01. |
| [B.3.1.4 Status Report](https://www.w3.org/TR/ATAG20/#sc_b314) | AA | partial — The review panel reports active totals, per-slide counts, errors/warnings/heuristics and local ignored items. It is not a complete criterion-level conformance report. | REVIEW browser tests; `docs/review.md`; Manual M-REVIEW-01. |
| [B.3.1.5 Programmatic Association of Results](https://www.w3.org/TR/ATAG20/#sc_b315) | AA | partial — Findings are grouped under their slide/source line in semantic lists with textual title/why/suggestion and keyboard navigation; no formal AT validation of all associations yet. | REVIEW browser/axe tests; Manual M-REVIEW-01. |
| [B.3.2.1 Repair Assistance (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b321) | A–AAA* | partial — Findings include corrective text suggestions; some have Preview fix with editable text where needed, before/after Markdown, Apply/Cancel and one-step undo. Only unique safe source ranges are offered, many findings need manual content and nothing is auto-applied. | REVIEW/EDITORIAL browser+unit tests; [repair and editorial aid](repair-and-editorial.md); Manual M-REPAIR-01. |
| [B.4.1.1 Features Active by Default](https://www.w3.org/TR/ATAG20/#sc_b411) | A | partial — Plain-text source, alt helper, language setting, keyboard supports and the deterministic review panel are available without activation; the review only covers its documented subset. | TOOLS/ACC/REVIEW; Manual M-TOOLS-01 and M-REVIEW-01. |
| [B.4.1.2 Option to Reactivate Features](https://www.w3.org/TR/ATAG20/#sc_b412) | A | partial — The built-in spellcheck toggle can be re-enabled; a complete accessibility-support feature inventory is not complete. | TOOLS spellcheck test; Manual M-TOOLS-01. |
| [B.4.1.3 Feature Deactivation Warning](https://www.w3.org/TR/ATAG20/#sc_b413) | AA | not evaluated — No warning is associated with the spellcheck preference; its status as an accessibility-support deactivation has not been adjudicated. | Future review. |
| [B.4.1.4 Feature Prominence](https://www.w3.org/TR/ATAG20/#sc_b414) | AA | not evaluated — Prominence of accessible-content support against spelling/grammar features has not been formally reviewed. | Future review. |
| [B.4.2.1 Model Practice (WCAG)](https://www.w3.org/TR/ATAG20/#sc_b421) | A–AAA* | partial — Docs and fixtures demonstrate semantic Markdown, alt text and Mermaid descriptions; this is not a comprehensive model-practice tutorial. | README/docs examples; Manual M-TOOLS-01. |
| [B.4.2.2 Feature Instructions](https://www.w3.org/TR/ATAG20/#sc_b422) | A | partial — Help and docs include instructions for keyboard, insertion helpers, language and recovery; not all support features are documented in-app. | Help; workspace/source-tools docs. |
| [B.4.2.3 Tutorial](https://www.w3.org/TR/ATAG20/#sc_b423) | AAA | not met — No guided accessible-authoring tutorial. | Future docs work. |
| [B.4.2.4 Instruction Index](https://www.w3.org/TR/ATAG20/#sc_b424) | A | not met — No instruction index for accessible-content support features. | Future docs work. |

**Part B gaps for the Phase 3 roadmap:** the deterministic review checker covers only its documented subset; broader contrast/spelling/reading-order diagnostics (#11/#24), accessible-template identification (#10/#24), repairs for the remaining findings and a tutorial/index remain. Part B implementation is incremental and is not a prerequisite for starting Phase 3 work, as #24 states.

### ATAG status tally

**met (scoped)**: 20, **not applicable**: 8, **not evaluated**: 10, **not met**: 4, **partial**: 21.

## WCAG 2.2 AA overlay for A.1.1.1

The following criterion-level overlay is the project’s current WCAG 2.2 AA target. It covers the authoring UI and representative exported output. It is not a claim about arbitrary author content; author-provided colours, external media, font choices and slide layouts still need separate review (see [presentation accessibility](presentation-accessibility.md)).

| Criterion | Level | Status and rationale | Evidence / procedure |
| --- | --- | --- | --- |
| [1.1.1 Non-text Content](https://www.w3.org/TR/WCAG22/#x1-1-1-non-text-content) | A | partial — Image alt reaches preview/export; Mermaid alt and MathJax aria-labels are present. Actual AT and author-provided alt quality are manual. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.2.1 Audio-only and Video-only (Prerecorded)](https://www.w3.org/TR/WCAG22/#x1-2-1-audio-only-and-video-only-prerecorded) | A | not applicable — No prerecorded audio-only or video-only content in the authoring chrome. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.2.2 Captions (Prerecorded)](https://www.w3.org/TR/WCAG22/#x1-2-2-captions-prerecorded) | A | not applicable — No prerecorded captions content in the authoring chrome. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.2.3 Audio Description or Media Alternative (Prerecorded)](https://www.w3.org/TR/WCAG22/#x1-2-3-audio-description-or-media-alternative-prerecorded) | A | not applicable — No prerecorded media alternative surface in the authoring chrome. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.2.4 Captions (Live)](https://www.w3.org/TR/WCAG22/#x1-2-4-captions-live) | AA | not applicable — No live audio or video in the authoring chrome. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.2.5 Audio Description (Prerecorded)](https://www.w3.org/TR/WCAG22/#x1-2-5-audio-description-prerecorded) | AA | not applicable — No prerecorded audio description content in the authoring chrome. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.3.1 Info and Relationships](https://www.w3.org/TR/WCAG22/#x1-3-1-info-and-relationships) | A | met (scoped) — Semantic landmarks, headings, lists, tables, labels and native controls; axe passes. Authored content semantics are author-controlled. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.3.2 Meaningful Sequence](https://www.w3.org/TR/WCAG22/#x1-3-2-meaningful-sequence) | A | met (scoped) — DOM and keyboard order follow header, editor, splitter, preview; ACC tab-order trace. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.3.3 Sensory Characteristics](https://www.w3.org/TR/WCAG22/#x1-3-3-sensory-characteristics) | A | met (scoped) — Instructions name controls and commands in text rather than by colour or shape alone. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.3.4 Orientation](https://www.w3.org/TR/WCAG22/#x1-3-4-orientation) | AA | met (scoped) — Layout works at desktop, 390 px and 320 px viewport orientations; manual device rotation not run. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.3.5 Identify Input Purpose](https://www.w3.org/TR/WCAG22/#x1-3-5-identify-input-purpose) | AA | not applicable — Inputs set deck metadata rather than collecting the user’s personal data; no autocomplete purpose applies. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.1 Use of Color](https://www.w3.org/TR/WCAG22/#x1-4-1-use-of-color) | A | partial — Controls use text and borders/native affordances as well as colour; selected/outline states need manual verification. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.2 Audio Control](https://www.w3.org/TR/WCAG22/#x1-4-2-audio-control) | A | not applicable — No audio plays automatically. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.3 Contrast (Minimum)](https://www.w3.org/TR/WCAG22/#x1-4-3-contrast-minimum) | AA | met (scoped) — Axe finds no contrast violations in tested light/dark chrome; measured token pairs meet 4.5:1. The runtime presentation palettes sampled at least 7.78:1 (light), 8.53:1 (light enhanced), 11.23:1 (dark) and 18.76:1 (dark enhanced) across three built-in themes and gradient fixtures. The default sampled-AA warning is visible before opening Review; no warning is shown for a clean sample. Authored colours excluded. | Automated: axe/Playwright; PRESENT and `docs/presentation-appearance.md`. Manual: M-AT-01/02/03 and M-APPEAR-01. |
| [1.4.4 Resize Text](https://www.w3.org/TR/WCAG22/#x1-4-4-resize-text) | AA | not evaluated — Actual 200% browser zoom and OS magnification require manual evidence (M-ZOOM-01). Viewport reflow is not a substitute. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.5 Images of Text](https://www.w3.org/TR/WCAG22/#x1-4-5-images-of-text) | AA | met (scoped) — Authoring chrome uses no images of text; authored slide images are author content. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.10 Reflow](https://www.w3.org/TR/WCAG22/#x1-4-10-reflow) | AA | met (scoped) — 320 CSS px and narrow pane tests show no horizontal page scroll; fixed-aspect slide canvas is a documented presentation exception. Actual 400% zoom is manual. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.11 Non-text Contrast](https://www.w3.org/TR/WCAG22/#x1-4-11-non-text-contrast) | AA | partial — Measured token pairs and focus rings exceed 3:1; axe passes. Actual rendered gradients/custom author CSS are not reliably checkable. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.12 Text Spacing](https://www.w3.org/TR/WCAG22/#x1-4-12-text-spacing) | AA | not evaluated — WCAG text-spacing override has not been run; manual M-REFLOW-01. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [1.4.13 Content on Hover or Focus](https://www.w3.org/TR/WCAG22/#x1-4-13-content-on-hover-or-focus) | AA | met (scoped) — Disclosure menus are native details, closed by Escape/outside pointer, no hover-only content; title attributes are supplemental. Manual hover/focus verification pending. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.1.1 Keyboard](https://www.w3.org/TR/WCAG22/#x2-1-1-keyboard) | A | met (scoped) — Keyboard-only tests cover skip link, header, menu, toolbar, textarea, splitter, pane tabs, dialogs and presentation. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.1.2 No Keyboard Trap](https://www.w3.org/TR/WCAG22/#x2-1-2-no-keyboard-trap) | A | met (scoped) — Dialog focus containment plus Escape/Close restores focus; tab and Shift+Tab transitions tested; no trap found. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.1.4 Character Key Shortcuts](https://www.w3.org/TR/WCAG22/#x2-1-4-character-key-shortcuts) | A | met (scoped) — Undo/redo use Ctrl/Cmd; slide keys operate only in presentation mode; Help explains shortcuts. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.2.1 Timing Adjustable](https://www.w3.org/TR/WCAG22/#x2-2-1-timing-adjustable) | A | met (scoped) — No authoring-session time limit. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.2.2 Pause, Stop, Hide](https://www.w3.org/TR/WCAG22/#x2-2-2-pause-stop-hide) | A | not applicable — No auto-playing, blinking or time-limited moving authoring content. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.3.1 Three Flashes or Below Threshold](https://www.w3.org/TR/WCAG22/#x2-3-1-three-flashes-or-below-threshold) | A | not applicable — No flashing content is produced by the authoring UI. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.1 Bypass Blocks](https://www.w3.org/TR/WCAG22/#x2-4-1-bypass-blocks) | A | met (scoped) — Skip link is first, visible on focus and moves focus to the source editor (ACC). | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.2 Page Titled](https://www.w3.org/TR/WCAG22/#x2-4-2-page-titled) | A | met (scoped) — The page has a title; exported HTML has a title. Authored-title quality is separate. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.3 Focus Order](https://www.w3.org/TR/WCAG22/#x2-4-3-focus-order) | A | met (scoped) — ACC tab order and dialog focus tests follow DOM/reading order; manual judgment remains for complex states. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.4 Link Purpose (In Context)](https://www.w3.org/TR/WCAG22/#x2-4-4-link-purpose-in-context) | A | met (scoped) — App link names are descriptive; authored link text is author responsibility. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.5 Multiple Ways](https://www.w3.org/TR/WCAG22/#x2-4-5-multiple-ways) | AA | not applicable — Single-page authoring tool with no set of web pages requiring multiple navigation routes. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.6 Headings and Labels](https://www.w3.org/TR/WCAG22/#x2-4-6-headings-and-labels) | AA | met (scoped) — Headings and form labels are present; axe passes; authored slide headings are author-controlled. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.7 Focus Visible](https://www.w3.org/TR/WCAG22/#x2-4-7-focus-visible) | AA | met (scoped) — Global focus-visible outline is applied; keyboard tests confirm focus remains visible for tested controls; M-FC-01 verifies OS forced colors. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.4.11 Focus Not Obscured (Minimum)](https://www.w3.org/TR/WCAG22/#x2-4-11-focus-not-obscured-minimum) | AA | not evaluated — Focus-not-obscured geometry has not been measured for all scrolling/narrow states; manual M-ZOOM-01/M-REFLOW-01. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.1 Pointer Gestures](https://www.w3.org/TR/WCAG22/#x2-5-1-pointer-gestures) | A | not applicable — No multipoint or path gesture is required; splitter drag has keyboard and range alternatives. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.2 Pointer Cancellation](https://www.w3.org/TR/WCAG22/#x2-5-2-pointer-cancellation) | A | partial — Native buttons activate on release. Pointer dragging is incremental and reversible; no pointer-cancellation test was recorded. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.3 Label in Name](https://www.w3.org/TR/WCAG22/#x2-5-3-label-in-name) | A | met (scoped) — Visible button/label text matches accessible names in tested controls; axe passes. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.4 Motion Actuation](https://www.w3.org/TR/WCAG22/#x2-5-4-motion-actuation) | A | not applicable — No motion-actuated input. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.7 Dragging Movements](https://www.w3.org/TR/WCAG22/#x2-5-7-dragging-movements) | AA | met (scoped) — The divider drag has arrow/Home/End keyboard control and the Advanced width range; double-click resets. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [2.5.8 Target Size (Minimum)](https://www.w3.org/TR/WCAG22/#x2-5-8-target-size-minimum) | AA | met (scoped) — Visible controls measured at least 24 px; the 14 px divider has a 46 px pointer hit area via pseudo-element. Axe reports no target-size issue; physical touch remains M-TOUCH-01. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.1.1 Language of Page](https://www.w3.org/TR/WCAG22/#x3-1-1-language-of-page) | A | met (scoped) — The preview/export document lang now follows validated deck lang metadata (e.g. fr-CA); invalid or absent values fall back to en. Unit and ACC tests. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.1.2 Language of Parts](https://www.w3.org/TR/WCAG22/#x3-1-2-language-of-parts) | AA | partial — Deck-level lang is fixed; per-passage language changes are not exposed by the current source editing model. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.2.1 On Focus](https://www.w3.org/TR/WCAG22/#x3-2-1-on-focus) | A | met (scoped) — Focusing controls does not open windows or unexpectedly change context; focus state is used for navigation/status. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.2.2 On Input](https://www.w3.org/TR/WCAG22/#x3-2-2-on-input) | A | met (scoped) — Typing updates the preview; theme/metadata changes update shown state without unexpected context change. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.2.3 Consistent Navigation](https://www.w3.org/TR/WCAG22/#x3-2-3-consistent-navigation) | AA | not applicable — Single-page authoring tool; no multi-page navigation to compare. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.2.4 Consistent Identification](https://www.w3.org/TR/WCAG22/#x3-2-4-consistent-identification) | AA | met (scoped) — The same controls keep consistent labels and roles across tested states. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.2.6 Consistent Help](https://www.w3.org/TR/WCAG22/#x3-2-6-consistent-help) | A | met (scoped) — Help is consistently available in the header. Manual M-KB-01. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.1 Error Identification](https://www.w3.org/TR/WCAG22/#x3-3-1-error-identification) | A | met (scoped) — Errors use explanatory alert text; deck-settings field errors set aria-invalid and move focus. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.2 Labels or Instructions](https://www.w3.org/TR/WCAG22/#x3-3-2-labels-or-instructions) | A | met (scoped) — Native labels, hints, visible instructions and titles are present; axe passes. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.3 Error Suggestion](https://www.w3.org/TR/WCAG22/#x3-3-3-error-suggestion) | AA | partial — Import, draft and field errors suggest recovery/export actions; not every error path has been checked for suggestions. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.4 Error Prevention (Legal, Financial, Data)](https://www.w3.org/TR/WCAG22/#x3-3-4-error-prevention-legal-financial-data) | AA | met (scoped) — Destructive actions require confirmation, offer export and keep a recovery copy; DRAFT tests. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.7 Redundant Entry](https://www.w3.org/TR/WCAG22/#x3-3-7-redundant-entry) | A | not applicable — No multi-step re-entry of previously supplied personal information. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/TR/WCAG22/#x3-3-8-accessible-authentication-minimum) | AA | not applicable — No authentication or cognitive function test. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [4.1.2 Name, Role, Value](https://www.w3.org/TR/WCAG22/#x4-1-2-name-role-value) | A | met (scoped) — Native controls, ARIA names/roles/states and dialogs; axe passes with no violations in tested authoring states. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |
| [4.1.3 Status Messages](https://www.w3.org/TR/WCAG22/#x4-1-3-status-messages) | AA | partial — Status messages use aria-live/polite and alert; actual screen-reader announcement timing still needs manual M-DRAFT-01/M-AT-01. | Automated: axe/Playwright where scoped; Manual: M-AT-01/02/03 and relevant scenario. |

### WCAG 2.2 AA status tally

**met (scoped)**: 30, **not applicable**: 15, **not evaluated**: 3, **partial**: 7.

## Measured authoring-chrome contrast

These are calculated ratios for the named design tokens, not a replacement for scanning actual rendered text or checking author CSS. The current CSS was also scanned by axe in light, dark and forced-colors-emulated states without violations in tested states. Authored slide colours, gradients and custom CSS need separate evaluation and may be impossible to check reliably if background imagery is involved.

| Token pair (light unless noted) | Ratio |
| --- | ---: |
| text #17212b on surface #ffffff | 16.29:1 |
| muted #4b5b6a on white | 6.99:1 |
| muted on subtle #f4f7fa | 6.50:1 |
| accent #0b57c2 on white / white on accent | 6.65:1 |
| focus #0a4a9e on white | 8.45:1 |
| dark text #edf2f8 on #18212b | 14.45:1 |
| dark muted #b4c2d1 on #18212b | 8.97:1 |
| dark accent #8fc7ff on #18212b | 9.12:1 |
| dark focus #9ed4ff on #18212b | 10.31:1 |
| border-strong #64748b on white | 4.76:1 |
| dark border-strong #8ea1b5 on #18212b | 6.13:1 |

## Phase 3.1 update — presentation appearance (#23)

The runtime appearance selector (Original/Light/Dark plus their enhanced-contrast levels) is integrated in the in-page and standalone presentation; see [presentation appearance](presentation-appearance.md) for the three-layer state model, palettes, contrast samples, independent light/dark enhanced levels, default AA warning, lifecycle, tested 44 px control and limitations. It does not alter Markdown, authored themes, export defaults or undo history. The original baseline statuses above are not a conformance claim; manual projector/bright-room and AT evidence for this new control remains in the unexecuted `M-APPEAR-01` ledger.

## Phase 3.2 update — theme and template foundation (#10)

The renderer-backed theme/size catalog, Deck design dialog and expanded template registry are documented in [design system](design-system.md). They add explicit, previewed and undoable YAML front-matter edits and native Markdown templates; unknown YAML, comments and front matter are preserved. These changes do not alter the scoped statuses above. Manual review of the new dialog/menu is recorded in the still-unexecuted `M-DESIGN-01` ledger.

## Phase 3.3 update — readability and examples (#10)

The rendered-geometry slide layout check, print-control fix, example decks and screenshots are documented in [readability and examples](readability-and-examples.md). It is a heuristic from rendered boxes, not a correctness or conformance result and never edits/shrinks source. Manual review is tracked as `M-LAYOUT-01` (not executed).

## Phase 3.4 update — deterministic review (#11)

The support pane now includes the Marp-token-derived review findings documented in [review](review.md). It distinguishes detected patterns from heuristics, links to source lines without edits, and persists local ignore/restore. Manual review remains outstanding (`M-REVIEW-01`). Broader contrast/spelling/repair work and `ACCESSIBILITY.md` stay in 3.5; no conformance claim.

## Phase 3.5 update — repair preview and broader editorial aid (#11)

Preview→accept/cancel fixes, editable alt/link proposals, heading and plain-language repairs, Mermaid/alt-quality/notes-only/plain-language heuristics and computed contrast/uncertainty sampling are documented in [repair and editorial aid](repair-and-editorial.md). The starter invert slide contrast defect was fixed. [ACCESSIBILITY.md](../ACCESSIBILITY.md) now gives the practical author checklist. Manual rows `M-REPAIR-01` and `M-HEUR-01` remain **Not executed**; this is not conformance.

## Phase 4A update — clean audience view (#12)

The standalone audience snapshot route is documented in [audience view](audience-view.md). It has its own file entry, local session snapshot, deep links, keyboard/touch controls, TOC dialog, runtime appearance and fullscreen fallback. No editor or presenter notes are rendered. Progressive disclosure/reveal remained intentionally unimplemented at 4A; presenter sync is now documented in [presenter view](presenter-view.md). Manual `M-AUDIENCE-01` remains Not executed.

## Phase 4B update — presenter workspace and synchronized audience (#9)

The [presenter view](presenter-view.md) adds native current/next previews, presenter-only speaker support, an actionable outline and a local timer. Same-session slide/appearance state is synchronized both ways with session-scoped revision ordering, BroadcastChannel plus storage-event fallback, reconnect and invalid-state correction. Layout order/size/minimize/lock are persisted and keyboard-operable. Captions, reveal, offline handoff and remote sync remain deferred; manual `M-PRESENTER-01` remains Not executed.

## What is still not established

- No live NVDA + Firefox/Chrome, VoiceOver + Safari, keyboard-only human session, actual browser 200%/400% zoom, physical touch, real Windows high-contrast or speech-input session has been recorded for this revision. The [manual test plan](accessibility-manual-tests.md) gives exact scripts and a blank execution record.
- No formal ATAG conformance claim. ATAG 2.0 Level AA would require the applicable Part A and Part B criteria; many Part B capabilities are intentionally future work.
- Automated axe checks cannot establish authored-slide accessibility, text-alternative quality, reading order meaningfulness, contrast of author-provided colours, or screen-reader announcements.
- The MathJax text alternative is derived from the TeX source (`aria-label`). It removes the unnamed-image barrier but is not a curated spoken-math description; manual math review remains, and complex notation may need author-provided explanation.
- No complete accessibility checker or editorial diagnostics, accessible template identification, automatic repair for every finding or tutorial (#24 Part B) yet; 3.4/3.5 cover only the documented deterministic checks and scoped repairs in [review](review.md) and [repair and editorial aid](repair-and-editorial.md).

## Reproduce the automated evidence

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm type-check && pnpm exec vitest run
BASE_URL=/marp-live/ pnpm build
BASE_URL=/marp-live/ pnpm test:browser
pnpm measure --check
pnpm audit --audit-level high && pnpm sbom
```

See [workspace design](workspace-design.md), [presentation accessibility](presentation-accessibility.md), [local drafts](local-drafts.md) and [source tools](source-tools.md) for feature-level limitations. This baseline should be updated when features land; rerun the tagged scans on the changed states rather than treating this snapshot as permanent.
