# Workspace design and accessibility record (Phases 2A–2C)

This page records the authoring workspace delivered for issue #6 and refreshed for
Phase 2B (#4), Phase 2C (#8) and the Phase 2 acceptance review (#6/#24). The draft-storage, import/export, undo and
conflict details are in [local drafts, files and recovery](local-drafts.md); the
source-tool matrix and legacy mapping are in
[Marp-native source tools and legacy migration](source-tools.md). It follows
the interaction model of the [Markdown Slides Editor](https://github.com/mgifford/markdown-slides-editor)
while keeping Marp Core as the only Markdown/slide renderer. The Svelte
components are original implementations; no AGPL source or assets were copied.

The reference review used the live [editor view](https://github.com/mgifford/markdown-slides-editor/blob/main/src/modules/views/editor-view.js),
[app styles](https://github.com/mgifford/markdown-slides-editor/blob/main/styles/app.css),
[STYLES.md](https://github.com/mgifford/markdown-slides-editor/blob/main/STYLES.md)
and [ACCESSIBILITY.md](https://github.com/mgifford/markdown-slides-editor/blob/main/ACCESSIBILITY.md).
It confirmed the header actions, resizable editor/preview split, collapsible
outline, presenter support area, pane switcher and keyboard-accessible
divider that shape this workspace.

## Captured states

These captures are regenerated with `pnpm build && node scripts/capture-workspace-screenshots.mjs`.

### Desktop — 1440 × 900

![Desktop workspace with editable source on the left, the active slide in the centre and outline/presenter support on the right](screenshots/workspace-desktop.png)

Capture state: default deck, second slide active from the outline, outline and
presenter support rail open. The numbered badges are the annotation:


1. **Header** — product name, deck title and truthful save status (the capture
   shows `Starter deck — edits save on this device`), **Save now** (disabled
   while there are no unsaved changes), **File** menu (New, Open Markdown/JSON,
   legacy conversion, Deck settings and all exports), editor-theme picker,
   Present fullscreen, Help and Advanced. Every control is implemented; there
   are no placeholder actions.
2. **Markdown source** — visible heading, short syntax hint, Undo/Redo,
   Insert slide break, the Format, Insert and Templates menus, and the native
   textarea. The source is never replaced by an editor abstraction.
3. **Preview** — one Marp-rendered slide at a time, Previous/Next, an
   `aria-live="polite"` position (`Slide 2 of 5`) and the outline toggle. The
   outline selection has moved the source caret to the second slide.
4. **Outline, review and support** — the visible review summary/entry opens the support pane; the pane holds Review findings, a Marp-derived slide outline with subheadings and `aria-current="true"`, plus current slide, next slide and speaker notes. This capture shows a clean review and the empty speaker-notes state.
5. **Window splitter** — a focusable separator between editor and preview.
   Arrow keys resize, Shift+Arrow moves faster, Home/End reach the limits and
   double-click resets. Its 44 px hit area is wider than its visual thumb; the
   **Editor width** range in Advanced is an alternative control.

The rail is collapsible from the Preview header. With it closed, the preview
gets the full width; the setting is retained on the device, separately from
the Markdown.

### Narrow — 390 × 844

![Narrow workspace using the Preview tab, with pane tabs above the active slide](screenshots/workspace-narrow.png)

Capture state: Preview pane selected. Badges: **1** header, **2** pane
switcher, **3** Preview pane. The header wraps instead of scrolling
sideways. The `Edit`, `Preview` and `Support` tabs use the WAI-ARIA tabs
pattern: left/right arrows and Home/End move selection and focus, and each tab
controls the matching panel. Inactive panes are hidden with `hidden`, not
removed, so textarea content and focus targets survive every switch.
Activating an outline slide returns to the editor and moves the caret there,
as the original editor did.

### Forced colors — 1280 × 800

![Forced-colors workspace with a selected outline row and a visible primary button label](screenshots/workspace-high-contrast.png)

Capture state: `forcedColors: active`, dark color preference, reduced motion,
outline open and the second slide active. Badges: **1** header, **2** outline/support panel, **3** selected outline row. Borders, focus indicators, the
selected outline row and disabled controls use system colors. The primary
button deliberately uses ButtonFace/ButtonText; using Highlight/HighlightText
for a custom filled button produced an unreadable block in Chromium's forced
colors mode, so the test asserts that it matches the normal Help button.

## Deliberate differences from the original editor

| Original pattern | Phase 2A decision | Reason / follow-up |
| --- | --- | --- |
| Large insertion toolbar for bold, lists, notes, layouts, Mermaid, SVG, … | Undo/Redo, Insert slide break and grouped **Format / Insert / Templates** menus | Phase 2C (#8) supplies selection-aware native Markdown insertions, support comments and explicit title/closing templates; legacy conversion is opt-in. See [source tools](source-tools.md). |
| Open/import, local draft, autosave, clear/reset | One local draft with a File menu, validated Markdown/JSON import, autosave and reload recovery, confirmed new/reset/clear actions | Phase 2B (#4) MVP. Named multi-deck library, history browsing and cross-device handoff are still future work; see [local drafts](local-drafts.md). |
| Slide outline built from the legacy parser | Marp-derived outline and source map | Uses Marp's own slide tokens, `map` line indexes and rendered heading text. It also lists real subheadings and ignores fenced `---`/headings. |
| Full-deck/compact preview and separate audience output | One active slide in the workspace preview | Keeps the current slide legible while editing. Export and presentation still use the complete Marp deck; audience view is Phase 4A (#12). |
| Presenter notes/resources/script prompts | Current slide, next slide and labelled HTML-comment speaker notes, resources and script | Phase 2C parses all three support kinds from Marp comments; the separate presenter window is a later phase (#9). |
| Dedicated theme menu, external stylesheet, editorial hints | Editor theme picker only; Deck settings edits optional metadata | Deck themes stay in Marp front matter/directives. Phase 2C flags or removes legacy stylesheet/hint fields on conversion. Design-system and review work is #10/#11. |
| Legacy `::` layouts, `Note:` labels, reveal markers and synthetic generated slides | One draft with native Marp editing; explicit opt-in **Convert legacy deck…** previews a line diff/warning list | Old syntax is inactive during normal editing. Converted title/closing slides become normal Markdown; unsupported/lossy constructs are warned. See [source tools](source-tools.md). |
| Drag divider with pointer only | Focusable separator plus an Advanced range control | A keyboard-only user must be able to resize. The range is also the explicit value/percent fallback. |
| Original DOM injected as strings | Svelte components and CSS custom-property tokens | Preserves the interaction model without copying AGPL implementation or styling wholesale. |

The native Marp syntax and rendering pipeline remain the editing path. The only
legacy-dialect reader is the explicitly opt-in migration preview; it does not
add a second slide renderer or parser to normal authoring.

## Slide structure and focus behaviour

- `renderDeck()` in `src/lib/marp.ts` returns the existing standalone HTML plus
  a `DeckOutline`. `buildDeckOutline()` in `src/lib/deck.ts` walks Marp's
  per-slide Markdown-It tokens from the same render. Slide boundaries come
  from `marpit_slide_open.map`, heading lines from `heading_open.map`, notes
  from Marp's non-directive comment list, and the first heading is the slide
  title (otherwise `Untitled slide`).
- The editor reports its zero-based caret line on input, keyup, click and
  focus. `getSlideIndexForLine()` uses the Marp-derived start lines. Moving
  the caret changes the preview slide; Previous/Next, an outline slide or an
  outline subheading sets the caret to the matching Marp source line.
  Programmatic selection comes from a numbered request (not a mirrored text
  value), so caret-driven preview updates and button-driven caret updates do
  not loop.
- Previous/Next keep focus on the button and disable at the first/last slide.
  Activating an outline button moves focus to the editor (and to the Edit
  pane on narrow screens), matching the reference editor. Opening/closing the
  outline keeps focus on its toggle; `aria-expanded` and `aria-controls` stay
  accurate.
- Outline rows use `aria-current="true"`; the live slide position is a
  polite, atomic status. The preview iframe is still sandboxed with only
  `allow-scripts` and its CSP is unchanged.
- The Help dialog is a native modal `<dialog>`; Escape and Close return focus
  to Help. Focus stayed on the outline toggle in the browser suite, and the
  splitter, outline, help and pane tabs were exercised by keyboard.
- Theme, reduced motion, forced colors, `prefers-contrast: more`, and 320 px
  reflow are handled in CSS. Editor theme preference is stored with the layout
  (`marp-live:layout:v1`) and does not invert authored slide colors.

## Automated evidence

`pnpm lint`, `pnpm type-check`, `pnpm exec vitest run` and `pnpm test:browser`
pass with 0 lint errors, 0 Svelte/TypeScript warnings, 141 unit tests and 101
Chromium tests at this commit. Phase 2B adds draft, import, confirmation,
recovery, quota/fallback, undo and multi-tab coverage; its detail is in
[local drafts](local-drafts.md#coverage). Phase 2C adds metadata/settings,
source-tool insertions, support sections, templates, legacy conversion and
warning/diff coverage; its detail is in [source tools](source-tools.md#fixtures-and-verification).

Workspace browser coverage includes:

- caret → active preview and Previous/Next → caret round trips, first/last
  boundaries, and only the active slide shown in the embedded preview;
- a Marp-derived outline that ignores fenced separators/headings, selects
  subheadings, and returns to the editor;
- keyboard splitter arithmetic, `aria-valuenow` updates, pointer drag and
  double-click reset; layout preference round trip through `localStorage`
  with a sentinel proving Markdown did not enter storage;
- all three narrow pane tabs via arrow keys, content preservation, focus
  movement, and outline selection returning to Edit;
- Help dialog focus return on Escape and Close;
- forced-colors primary-button regression;
- the deployment verifier accepts the built revision and rejects a wrong revision;
- Phase 2C: metadata settings save/undo/reload and unknown-YAML retention,
  language/spellcheck attributes, selection-preserving insertions and support
  panel sections, explicit template slides, legacy preview/warnings/diff and
  opt-in apply/recovery;
- Phase 2B reliability: paused-clock Save now, immediate-reload journal
  recovery, delayed-initialization gating, newer localStorage fallback
  reconciliation, cleared-draft tabs, storage/focus rechecks, failed restore
  backup retention, large escaped JSON import and failed recovery-write
  visibility;
- acceptance (`accessibility-acceptance.spec.ts`): skip link and focus order,
  untitled-slide outline mapping, rejected-fullscreen alert and retry, preview
  render-error recovery, prefers-contrast/reduced-motion tokens, document
  language, exported template axe scans in normal/presentation modes, and a
  dark-theme axe scan; and
- Phase 3.4 review: token-derived findings with severity/basis labels, per-slide
  counts, source-linked navigation and locally persisted ignore/restore;
- Phase 3.3 readability: rendered-geometry overflow/near-edge check (heuristic),
  print controls hidden, example decks and theme/print screenshots;
- Phase 3.2 design foundation: Deck design dialog (renderer-listed themes/sizes,
  pagination, diff preview, Cancel/Apply/undo, malformed-YAML refusal) and
  expanded native-Markdown template registry (full menu order, Quote and
  Mermaid insertion);
- presentation appearance: four runtime modes, keyboard type-ahead/focus,
  source/export/layout invariants, computed contrast across built-in themes and
  gradient fixtures, advanced background-image preservation, standalone HTML
  control; and
- axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) with outline
  open, Help dialog, File menu, confirmation dialog, Deck settings, legacy
  migration preview, Format/Insert/Templates menus and narrow tabs visible (the
  authored iframe is excluded and tested separately).

Unit coverage for `buildDeckOutline()` includes front matter, headings,
untitled slides, comments versus Marp directive comments, fenced separators
and source-line lookup. `layout.test.ts` covers malformed/out-of-range stored
preferences and storage failures.

## Manual checks still outstanding

These are not claimed as complete. They remain tracked with #6, the
presentation checks in `docs/presentation-accessibility.md`, the full
criterion-level status in [ATAG](ATAG.md), and the reproducible scripts plus
blank execution ledger in [manual accessibility test plan](accessibility-manual-tests.md).
The row below records the gap at this snapshot; no manual session has been
executed for it.

| Check | Status |
| --- | --- |
| VoiceOver + Safari: header, tabs, resizer, outline, Help focus order and announcements | Outstanding |
| NVDA + Firefox or Chrome: same flows | Outstanding |
| Real 200% and 400% browser zoom (in addition to 320–390 px reflow) | Outstanding |
| Windows High Contrast / platform forced-colors device pass | Outstanding (emulation only) |
| Touch target and gesture pass on a physical phone/tablet | Outstanding |
| Complete keyboard-only authoring, presentation and export pass | Automated interactions pass; manual pass outstanding |
| Screen-reader pass on File menu, confirm dialogs, save-status announcements and recovery/conflict banners | Outstanding |
| Keyboard/screen-reader pass on Deck settings, legacy migration preview/diff, editor toolbar menus and support sections | Automated interactions pass; manual pass outstanding |

Screenshots and automated axe results are evidence, not a WCAG conformance
claim. Authored slide content, external images/fonts and exported documents
require their own review as described in `docs/presentation-accessibility.md`.
