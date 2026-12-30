# Theme and template foundation (Phase 3.2 / #10)

Snapshot: 28 December 2026, after merged main `eb7b676` (PR #32), plus the 3.3 readability/example slice on this branch. This is the second part of #10 required by [the Phase 3 readiness plan](phase-3-readiness.md): a renderer-derived theme chooser, a native-Markdown template registry and the safety boundaries for custom CSS. The rendered geometry check, example decks and screenshots are in [readability and examples](readability-and-examples.md); optional QR remains deferred.

## Deck design dialog

**File → Deck design…** opens an accessible dialog with:

- **Theme** — populated from Marp's live `themeSet`, not a hardcoded list. With the installed Marp Core the built-ins are `default`, `gaia` and `uncover`; an unknown theme already named in the source is retained as an option so it is not silently lost.
- **Slide size** — the presets declared by the chosen Marp theme's `size` metadata. For the built-in themes these are `16:9 (1280 × 720)` and `4:3 (960 × 720)`. “Theme default” removes a `size` directive. The fixed aspect ratio is never silently changed by layout code.
- **Slide numbers** — Theme default / Show / Hide, written as the native Marp `paginate` directive only when explicitly selected.
- **Source change preview** — a changed-lines-only diff. Apply is disabled until a choice differs from the source. Cancel or Escape changes nothing and returns focus to the File menu.
- **Apply design** — writes only the changed front-matter fields, as one normal undoable source edit. Unknown YAML keys, comments, non-target fields and body text are unchanged. Undo restores the completed edit and Redo reapplies it. If the source has no front matter, applying adds a front-matter block before the body (with BOM/EOL-aware editing).

The dialog reads and edits **front matter only**. A later inline global directive in the source can override front matter; the dialog says so and does not claim to represent every runtime directive. If the front matter is invalid YAML or a target field is a collection, the dialog refuses to read/preview it, reports an alert and leaves the source untouched. Field/path parsing uses the existing `yaml` document model; no Markdown regex splitting was added.

The pure helpers are in `src/lib/design.ts`: `readDeckDesign`, `diffDeckDesign` and `updateDeckDesign`. `getMarpThemeCatalog()` in `src/lib/marp.ts` reads `Marp.themeSet.themes()` and each theme's `size` metadata. The shared bounded line diff is `src/lib/line-diff.ts` (also re-exported as the legacy-migration diff for compatibility).

### Theme catalog view

The built-in catalog at this snapshot:

| Theme | Default canvas | Presets from the renderer |
| --- | --- | --- |
| default | 1280 × 720 | 16:9 (1280 × 720), 4:3 (960 × 720) |
| gaia | 1280 × 720 | 16:9 (1280 × 720), 4:3 (960 × 720) |
| uncover | 1280 × 720 | 16:9 (1280 × 720), 4:3 (960 × 720) |

The UI does not rely on this table: unit coverage calls `getMarpThemeCatalog()` and recenters the table on what Marp reports. If a future theme adds presets they become options automatically. A custom/unknown source theme remains visible but the dialog cannot discover declarations that are not loaded into the Marp renderer.

## Template registry

`MARKDOWN_TEMPLATES` in `src/lib/insertions.ts` is the catalog used by the template buttons. Every template is ordinary, editable Marp Markdown inserted at the caret/selection through the existing undoable edit path; there is no new renderer or proprietary syntax. Placeholders are selected after insertion so they are easy to replace. Title and Closing remain metadata-aware explicit slide generators (tests cover them separately).

| Template | What it inserts | Accessibility/content notes |
| --- | --- | --- |
| Title slide | Explicit lead slide from Deck settings/title | Normal heading hierarchy; missing metadata falls back to the deck title. |
| Section heading | `lead` class section heading with a short introduction | Use one per section; content remains plain Markdown. |
| Standard content | Heading, one-sentence summary and two bullets | A compact, unfussy content pattern. |
| Text + image | Heading, explanatory text and image with a descriptive alt placeholder | Replace both the placeholder text and example image; alt text quality is an author judgment. |
| Two-column layout | Two-column native Markdown table | The existing layout template; no CSS dependency. |
| Comparison table | Three-column option/strength/trade-off table | Native table headers, no merged-cell tricks. |
| Quote | Blockquote and attribution | Quotation text/attribution are editable placeholders. |
| Callout | Blockquote with a bold “Key point” | Text, not colour or shape alone, carries the emphasis. |
| Chart or diagram | Mermaid flowchart with `accTitle` and `accDescr` | The Mermaid image has a non-empty alternative from the labels; replace with the real title/description and a useful text alternative for complex diagrams. |
| Code example | Fenced JavaScript block | Portable fenced Markdown; a language label is included. |
| Math example | Inline and display math with a heading | MathJax gets a TeX-derived accessible name in preview/export; spoken-math quality is still manual (`M-AT-01/03`). |
| References | Heading and a linked reference list | Visible references are normal Markdown links; support comments remain available in Insert. |
| Closing slide | Explicit closing slide from Deck settings | Metadata-driven, editable normal Markdown; generated only on request. |

The Templates menu is scrollable on short/narrow viewports and keeps its keyboard behaviour (arrow/Home/End focus retention and Escape returning focus to the summary). Tests cover the full menu order, Quote insertion/Undo and a Mermaid template with its accessibility metadata. Unit tests assert every registry entry produces selected, non-legacy block content and the expected native syntax.

## Custom CSS and theme safety

- Use Marp front matter `style: |` or a loaded theme for custom CSS. This application does not add a new remote CSS loader, theme-file import, raw HTML bypass or sandbox/CSP relaxation in this slice. A future imported theme file must be explicitly reviewed and kept inside the existing sandbox/static constraints.
- CSS is rendered in the sandboxed preview/export document; it may still affect readability. Use plain, scoped selectors, avoid hiding text or relying on colour alone, and inspect at 320 px and 200%/400% zoom. Background gradients need the `backgroundColor` caveat documented in [presentation appearance](presentation-appearance.md).
- The editor chrome uses its own styles and is not affected by authored deck CSS. Theme selection is a source edit, not an editor-theme change.
- Unknown YAML/directives are preserved; no dialog silently rewrites a custom theme name. Validate custom CSS and theme declarations manually; no external imports or assets are fetched by this slice beyond author-provided content.
- **QR is deferred.** No new dependency or tracking/network service was added. When implemented it should be local-generated with a plain URL fallback; it is not a prerequisite for this foundation.

## Evidence and limits

- `tests/browser/design-system.spec.ts`: dialog theme/size/pagination options, changed-lines preview, Cancel/Escape focus, axe, Apply→Undo→Redo, autosave/reload, invalid YAML refusal, unknown-theme retention, template-menu order and Quote/Chart insertion.
- Unit: `design.test.ts` (read/diff/update, comments/unknown keys/CRLF/BOM, malformed/non-scalar refusal), `marp.test.ts` catalog discovery, `insertions.test.ts` every template. Shared diff regression remains in `legacy-migration.test.ts`.
- Totals: **152 unit / 104 browser tests** on this branch; lint/type, base-path build, audit and budget pass. No dependency was added.
- The rendered geometry check, example decks and screenshots are documented in [readability and examples](readability-and-examples.md). Template thumbnails/live preview and optional QR are deferred; they must not be claimed from this slice.
- Manual keyboard/screen-reader review of the new Design dialog and expanded Templates menu is recorded as **Not executed** in the manual ledger (`M-DESIGN-01`); automated axe/keyboard tests are evidence, not a manual pass or ATAG/WCAG conformance claim.

![Deck design dialog showing source change preview](screenshots/design-dialog.png)

The screenshot is reproducible with `pnpm build && node scripts/capture-design-system.mjs`.
