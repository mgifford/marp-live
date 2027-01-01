# Readability, geometry checks and examples (Phase 3.3 / #10)

Snapshot: 28 December 2026, after merged #32 (`eb7b676`). This is the readability/evidence slice of #10. It adds a conservative rendered-geometry check, loadable example decks, screenshots and a print control fix. It does not add automatic resizing, clipping or content rewriting, and it does not replace #11 editorial review.

## What **Advanced → Check slide layout…** does

The dialog measures the actual rendered DOM of every Marp slide and reports only geometry heuristics:

- **Overflow** — the browser reports `scrollHeight > clientHeight + 1px` or `scrollWidth > clientWidth + 1px` for the slide content. The message includes the rendered pixel sizes. This catches content that Marp's fixed slide box will clip.
- **Near edge / dense (heuristic)** — no scroll overflow, but the union of rendered content boxes reaches at least 92% of the slide height, 97% of its width, or fills at least 82% of its height. These are warning signals to review, not failures.

Thresholds live as exported constants in `src/lib/layout-check.ts`; the classification is pinned by unit tests. The comparison is against rendered DOM geometry, not a character count or a line guess.

### How measurement works and stays safe

- The measurement runs on request in the existing sandboxed preview document. It temporarily restores all slides to their layout (removing preview/presentation hiding classes if present), measures scroll and content bounds, and restores the classes synchronously before painting. It posts numeric measurements back through the validated iframe message channel.
- The report is requested with a numbered token; stale responses are ignored. The dialog shows a loading status and a timeout/error message rather than hanging forever.
- **No source change happens.** There is no auto-fit, font shrinking, clipping, rewriting or bypassing of Marp's fixed aspect ratio. The author sees the finding and can choose **Show slide N**, which closes the dialog and moves the editor caret to that slide; it does not edit the text.
- The dialog explains the heuristic and its limits in visible text. Its status region reports clean/warning counts; each finding has a text label, measured detail and named navigation button. It is included in the automated axe scan and keyboard/focus tests (`Escape` closes; the Advanced summary regains focus). The manual ledger row is `M-LAYOUT-01`, still **Not executed**.

### Limits — do not treat this as a correctness check

- It measures boxes only. It cannot decide whether content overlaps, is in a sensible reading order, is meaningful, has adequate contrast, or is a useful diagram alternative.
- It can be misled by transforms, shadows, custom CSS, `![bg]` layers and intentional near-edge decorative elements. It is a screen-layout heuristic; review flagged slides in the preview and presentation/projector. Never use the clean result as a WCAG/ATAG conformance claim.
- It reports against the current Marp theme/size and rendered viewport; switching theme, content or size can change the outcome. Re-run it after changing design.
- It is not a spell/grammar checker, accessibility auditor, link checker or overflow-fixer. Those are #11/Phase 3B work and manual review tasks.
- The report uses DOM bounds and `scrollHeight`, so a slide with content clipped by authored CSS without scroll overflow can be missed. Treat no-warning as “no geometry indicator found”, not “guaranteed fit”.

## Example decks

Load any file from [docs/examples](examples/README.md) via **File → Open Markdown or JSON…**. They are ordinary native Marp Markdown, with no scripts, tracking or required remote assets.

| Example | Purpose |
| --- | --- |
| [accessible-workshop.md](examples/accessible-workshop.md) | Four-slide accessible baseline: headings, native table, link, Mermaid with `accTitle`/`accDescr`, math and labelled speaker notes. |
| [design-showcase.md](examples/design-showcase.md) | More sophisticated local design: `gaia` theme with a scoped solid palette, table, code, link and closing slide. No remote assets. |
| [editorial-review.md](examples/editorial-review.md) | Intentional learning example with exactly three review findings: H2→H4 jump, generic link text and an image with no text alternative. |
| [custom-theme.md](examples/custom-theme.md) | Scoped local `style` customization demonstrating the supported authored-CSS path; not a theme upload or remote import. |
| [overflow-warning.md](examples/overflow-warning.md) | Deliberately overfull deck for the geometry check. It should show an overflow finding, never a silent edit. |

Representative screenshots (all `1280×900` unless noted; all generated from the production build and checked into docs):

| Evidence | Screenshot(s) |
| --- | --- |
| Built-in themes on the accessible workshop | [default](screenshots/example-theme-default.png), [gaia](screenshots/example-theme-gaia.png), [uncover](screenshots/example-theme-uncover.png) |
| Safe custom theme | [custom theme](screenshots/example-custom-theme.png) |
| Presentation appearance — authored and runtime light/dark/enhanced | [original](screenshots/presentation-appearance-original.png), [light](screenshots/presentation-appearance-light.png), [dark](screenshots/presentation-appearance-dark.png), [enhanced](screenshots/presentation-appearance-dark-enhanced.png) |
| Forced colors and narrow workspace | [high contrast](screenshots/workspace-high-contrast.png), [narrow](screenshots/workspace-narrow.png) |
| Rendered overflow warning dialog | [layout-check-overflow.png](screenshots/layout-check-overflow.png) |
| Print-media rendering of the exported custom-theme example | [example-print.png](screenshots/example-print.png) |

Reduced-motion behavior has no distinct still image: it is tested by emulating `prefers-reduced-motion: reduce` and checking that transitions/animations are removed while content and focus remain available (see the workspace/editor tests). That is a behavior check, not a visual difference.

### Print-media fix and limits

Browser print media used to retain the **Present slides** button at the top even though it is not part of the deck. `@media print` now hides `#deck-start` and `#deck-controls`; a browser regression asserts both are hidden in print media. The clean [example print capture](screenshots/example-print.png) is generated with `page.emulateMedia({ media: 'print' })` on standalone exported HTML. This is a print-media rendering check, not a claim about a printer/PDF engine or paper layout. Link-URL disclosure, serif print typography, `@page` margins, orphan/widow control and full handout/PDF pagination remain #14; the [print guidance](https://github.com/mgifford/ACCESSIBILITY.md/blob/main/examples/PRINT_ACCESSIBILITY_BEST_PRACTICES.md) marks some of these as print accessibility improvements.

The new screenshot script is `scripts/capture-layout-examples.mjs` (run after `pnpm build`); it reads the example decks and writes the theme/custom/overflow/print images. Earlier screenshots remain reproducible with their own scripts: `capture-workspace-screenshots.mjs`, `capture-presentation-appearance.mjs` and `capture-design-system.mjs`.

## Evidence summary

- Current unit/browser totals on this branch: **198 unit / 114 browser tests**. This slice added 4 `layout-check.test.ts` cases and 2 browser dialog tests; the print assertion extends an existing browser test. Later review/repair/contrast tests are included in the current total.
- `tests/browser/layout-check.spec.ts`: clean deck → no warnings, overflow deck → measured warning, `Show slide 1` focus/caret, dialog axe scan, no source edits, Escape/focus restoration.
- `src/lib/__tests__/layout-check.test.ts`: no warning for normal metrics, height/width overflow, explicitly heuristic near-edge/dense labels, malformed message validation.
- The current `docs/design-system.md` and [ATAG baseline](ATAG.md) link here for the remaining #10 readability/example work.
- Load budget remains within 1.30 MB; exact final numbers are in [load budget](load-budget.md). No dependency, CSP or sandbox change. Manual geometry/projector/print review (`M-LAYOUT-01`) is explicitly unexecuted.

## Deliberately deferred

Template thumbnail/live-preview UI, an optional local QR generator, more advanced custom-theme import/review, and automated editorial/contrast diagnostics (#11) are not part of this slice. QR remains deferred and no dependency/network/service was added. Do not claim those from this page or from a clean geometry report.
