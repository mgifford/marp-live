# Marp-native source tools and legacy migration (Phase 2C)

This page records [#8](https://github.com/mgifford/marp-live/issues/8) and the
mapping decisions behind it. It is both the authoring guide for the new source
tools and the reference for the opt-in legacy converter.

The implementation was checked against the running old editor's code and its
authoring rules at `mgifford/markdown-slides-editor` commit
[`75fa1a4`](https://github.com/mgifford/markdown-slides-editor/tree/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8):
[`editor-view.js`](https://github.com/mgifford/markdown-slides-editor/blob/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8/src/modules/views/editor-view.js)
(toolbar strings, selection handling),
[`parser.js`](https://github.com/mgifford/markdown-slides-editor/blob/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8/src/modules/parser.js)
(front matter, generated slides, notes/resources/script, reveal syntax),
[`directives.js`](https://github.com/mgifford/markdown-slides-editor/blob/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8/src/modules/directives.js)
(layout directive contract) and
[`AUTHORING.md`](https://github.com/mgifford/markdown-slides-editor/blob/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8/AUTHORING.md) /
[`AI_AUTHORING.md`](https://github.com/mgifford/markdown-slides-editor/blob/75fa1a4e34b122a18bd6f28387af211e6dc2d0e8/AI_AUTHORING.md).
The old `::` grammar is **not** an accepted syntax in normal Marp Live editing;
it is only recognised inside the opt-in **Convert legacy deck…** preview.

Marp Core remains the only renderer. Normal authoring uses native Markdown,
Marp front matter/directives, Markdown math, Mermaid code fences, and plain
HTML comments for presenter support. Raw HTML remains disabled; imported
legacy `::iframe`, `::slide-bg` and raw `<svg>` content does not become active
markup.

## Authoring in Marp Live

### Presenter support comments

Speaker notes were already HTML comments in Phase 2A. Phase 2C adds optional
labels so one comment can mean a note, a resource list or a delivery script.
Unlabelled comments still mean speaker notes, and Marp directive comments
such as `<!-- _class: invert -->` are never treated as support text.

```md
<!-- notes:
The opening should take about 90 seconds.
-->

<!-- resources:
- [Reference article](https://example.com/article)
-->

<!-- script:
A fuller delivery script goes here.
-->
```

Support is read from Marp's parsed comments, not by splitting the source or
rendering comments on slides. The Support panel shows **Speaker notes**,
**Resources** and **Script** separately for the active slide. Each support
comment is a block; labelled and unlabelled speaker-note blocks list together.

### Deck settings and optional metadata

**File → Deck settings…** edits only these optional front matter fields:

| Field | Purpose in this phase |
| --- | --- |
| `title`, `subtitle` | Workspace title (when present) and the title-slide template. |
| `date`, `location`, `speakers` | Display lines in the title-slide template; speakers are semicolon-separated. |
| `lang` | BCP 47 language tag that sets the editor spellcheck language. |
| `durationMinutes` | Positive number of minutes, retained for presenter timing tools. |
| `closingTitle`, `closingPrompt` | Heading and message for the closing-slide template. |
| `contactEmail`, `contactUrl`, `presentationUrl`, `socialLinks` | Contact and link information for the closing-slide template. |

Untouched YAML values and comments are carried through the document model rather
than rebuilt from a flat object; collection whitespace may normalise when a
field is saved. The spellcheck checkbox is a layout preference (stored beside theme and split
width, not in the deck). The textarea's browser-native spellcheck attribute
is on by default, and `lang` is set from the deck metadata so dictionaries
follow the deck language. A valid `lang` also labels the preview and standalone
export document (`<html lang>`); invalid values fall back to English rather
than entering malformed HTML. Empty fields are removed. Unknown YAML keys,
nested values, comments and Marp directives are preserved; edits use a YAML
Document and only change the named keys. Invalid YAML or a bad language tag is
reported without changing the draft. Metadata saves enter normal undo history
and autosave; they are not a deck replacement.

Marp still owns `marp`, `theme`, `paginate`, `class`, `style`, `size` and all
other Marp directives. These are not interpreted by the settings form.

### Source toolbar and templates

The editor's **Format**, **Insert** and **Templates** menus put native
Markdown at the current selection or caret. Selected text is wrapped or reused
as the placeholder; after inserting, the placeholder remains selected so it can
be replaced immediately. All insertions are a single undo step.

- **Format**: Heading 2 (replaces a heading marker on the current line), bold,
  italic, bullet list (selected lines), link, image with descriptive alt text.
- **Insert**: fenced code block, `$…$` inline math, a Mermaid diagram, and the
  three labelled support comments above. The Mermaid example includes
  `accTitle:` and `accDescr:` (no `%%` prefix) so its rendered image has a
  title and description.
- **Templates**: a two-column comparison table, an explicit title slide and an
  explicit closing slide. The title/closing templates read Deck settings and
  insert ordinary Markdown with `<!-- _class: lead -->`. No slide is generated
  invisibly, and title/closing insertions still use the same undo history.
- **Insert slide break** remains a direct toolbar action.

The comparison table is a real Markdown table with header cells, not a fake
image or raw HTML. Markdown math remains handled by the existing Marp math
pipeline. Mermaid code fences are rendered only for actual Mermaid blocks and
complex diagrams still need a visible structured alternative; the template's
description is a starting point, not a substitute for a review.

### Keyboard and selection

The toolbar remains a labelled toolbar: Tab reaches every control, and
←/→/↑/↓ plus Home/End move among the top-level toolbar controls. Menus are
native `<details>` disclosures; Escape closes an open menu and returns focus
to its summary, and an outside pointer press closes them. Undo/redo shortcuts
and the existing history limit are unchanged.

## Legacy parity matrix

For Phase 3 feature-parity decisions (presentation appearance, theme/template/review/repair additions and intentional omissions), see [the Phase 3 handoff](phase-3-handoff.md#parity-decisions-16). This section remains the detailed legacy conversion mapping.

Classifications: **Native** = already valid Marp/Markdown; **Converted** = a
content-preserving rewrite; **Lossy** = content is kept but its old styling or
behaviour is not; **Unsupported** = removed and called out (with a fallback
where possible). The converter never silently drops readable text.

| Old editor workflow / source evidence | Phase 2C behaviour | Classification |
| --- | --- | --- |
| Front matter and unknown instructions (`parser.js` `extractMetadataAndContent`, Marp directives) | Existing Marp source and unknown YAML stay in place. Deck settings only edits the named metadata keys. | Native |
| Title, subtitle, date, location, speakers metadata (`AUTHORING.md` table; `createTitleSlide`) | Same optional fields in Deck settings; used by the title-slide template and workspace title. | Native metadata / template |
| `Language` alias and language names (`parser.js` `resolveLanguage`) | `Language` maps to `lang` when possible; `lang` wins if both exist; unrecognised names warn. Editing uses a BCP 47 field. | Converted |
| `durationMinutes` countdown setting | Field is retained and editable. The presenter countdown itself is not part of Phase 2C. | Metadata retained; timer pending |
| `contactEmail`, `contactUrl`, `presentationUrl`, `socialLinks` (`createClosingSlide`) | Fields remain optional metadata and feed the explicit closing-slide template. `publishedUrl` maps to `presentationUrl` when needed. | Converted metadata / template |
| `titleSlideQr`, `titleSlideQrUrl` QR generation (`createTitleSlide`) | QR flags removed with a warning. No QR generator is added; add an ordinary QR image or link if needed. | Unsupported |
| `titleSlide`, `closingSlide`, `titleSlideNumber`, `closingSlideNumber` (`parser.js` generated-slide splice) | Generated as explicit normal Markdown slides at the old positions (including negative closing positions), then the flags are removed. The same templates are available from the toolbar. | Converted |
| `Note:`, `Resources:`, `Script:` and `::notes` / `::resources` / `::script` (`parser.js` support sections) | Rewritten to labelled HTML support comments; plain comments remain notes. | Converted |
| `::center`, `::large`, `::small`, `::step`, `::big-stat`, `::figure` (`directives.js` layout styles) | Wrapper removed and content kept in reading order. Size, centring and reveal grouping are not reproduced. | Lossy |
| `::quote`, `::callout` | Converted to Markdown blockquotes; old pull-quote/callout styling is lost. | Lossy |
| `::code` | Converted to a native fenced code block, keeping its language argument. | Converted |
| `::mermaid` | Converted to a native `mermaid` code fence. A warning is added when `accTitle`/`accDescr` are missing. | Converted |
| `::table` | Unwrapped to a native Markdown table. | Converted |
| `::column-left`, `::column-right` and suffix variants (`directives.js` canonical names) | Blocks are flattened in reading order; the old side-by-side grid is gone. Use the comparison template to rebuild a comparison as a real table. | Lossy |
| `::media-left`, `::media-right`, `::split-left`, `::split-right`, `::image-hero` (internal `---` sections) | Sections are kept in order and flattened to one column; no internal `---` leaks through as a slide break. | Lossy |
| `::svg` | Figure wrapper removed; Markdown image content stays. Raw `<svg>` markup is kept as text with a warning because raw HTML is disabled. | Lossy / unsupported markup |
| `::iframe` | Embed removed; an HTTP(S) URL becomes a plain link and other content is kept. The sandbox is not weakened for arbitrary embeds. | Unsupported |
| `::slide-bg` | Decorative inline-SVG background layer omitted with a warning. | Unsupported |
| Unknown `::name` directive | Opening/closing markers removed, content kept, explicit warning. | Unsupported |
| `slideWidth`, `slideHeight` | Removed with a warning; use Marp `size` presets or a compatible theme. The old custom pixel dimensions are not exact in Marp Core. | Lossy |
| `themeStylesheet`, legacy `color*` fields | External stylesheet field removed with a warning; colour override fields are preserved but not interpreted. Use a trusted Marp theme or `style` front matter. | Unsupported / metadata only |
| `captionsProvider`, `captionsSource`, `editorialHints`, `warn*` settings | Removed with explicit warnings; live captions and editorial hints are not part of Marp Live. | Unsupported |
| `theme` value not in Marp Core's built-ins (`default`, `gaia`, `uncover`) | Kept but flagged: use a built-in theme or supply a compatible theme. Old `default-high-contrast` is not silently treated as a supported theme. | Unsupported |
| `[>]`, `[<]`, `[>>]`, `[<<]` block/list markers; `{>…}`, `{<…}` inline fragments; `on-click`/`off-click` modifiers | Markers/modifiers are removed and content is always visible in reading order with a warning. No reveal behaviour is mimicked. | Unsupported |
| Native math, Marp sources and Mermaid/`::code` fences | Math stays native; inline math insertion uses `$…$`. Mermaid and code parse through Marp as before. | Native / converted |
| Old insertion toolbar (bold, list, slide break, notes, resource, script, columns, callout, quote, Mermaid, SVG, etc.) | New Format/Insert/Templates menus insert native Markdown/Marp and preserve selection; old proprietary wrappers are not emitted. | Native equivalents |
| Old AI authoring guide's strict `::` syntax | Not accepted in normal editor input. Help and this guide show only Marp-valid examples; the opt-in converter reports old syntax explicitly. | Intentional difference |

## Opt-in legacy conversion

Use **File → Convert legacy deck…**, choose a Markdown file, then review the
preview before doing anything else:

1. The source is decoded as strict UTF-8 and checked against the same 1 MB
   limit as other imports. The original file is never modified.
2. The dialog lists each warning kind — **Converted**, **Lossy** or **Not
   carried over** — with occurrence counts when the same change repeats.
3. A line diff marks added lines with `+` and removed lines with `-`; unchanged
   lines remain visible. **Export converted Markdown** downloads the candidate
   without applying it.
4. **Apply converted deck** is the only action that replaces the editor content.
   It keeps a recovery copy of the current draft, enters undo history and uses
   the normal autosave path. There is no apply button when the source is already
   native Marp and unchanged.

The converter is deliberately explicit: `::` is only interpreted in this
File-menu route. Normal opening/importing treats it as literal Markdown, and a
warning list is always shown before application. A malformed legacy YAML block
stops the preview with an error rather than editing anything.

## Fixtures and verification

Sample fixtures live in `tests/fixtures/`:

- `legacy-deck.md` — support sections, quote/callout, code, Mermaid, generated
  title/closing slides, layout flattening, revealed content and an unknown
  directive.
- `legacy-unsupported.md` — iframe, SVG, background layer, style/theme/timing
  metadata and other warning paths.
- `native-marp.md` — native Marp input with unknown YAML and legacy-looking
  syntax inside fenced code; the converter returns it exactly unchanged.

Unit coverage is in `src/lib/__tests__/legacy-migration.test.ts` (unchanged
native input, conversion, warnings, generated-slide positions, CRLF/BOM, diff
and malformed YAML), `insertions.test.ts` (selection/placeholder output and
templates), `metadata.test.ts` (unknown YAML and targeted edits), plus expanded
`deck.test.ts` support/metadata cases. Browser coverage in
`tests/browser/source-tools.spec.ts` exercises the settings dialog, toolbar
undo, support panel, explicit templates, the migration preview/apply/recovery
flow and axe scans of the new dialogs/menus.

## Acceptance verification (28 December 2026)

The integrated main after #28 was checked against #8: `docs/source-tools.md`
maps the old editor workflows and code sources; unit tests cover metadata,
unknown YAML, selection/undo, support comments, templates and legacy fixtures;
browser tests cover settings, toolbar, support panel, templates, migration and
axe; and production #26/#28 verification exercised source tools and undo.
The acceptance pass additionally fixed document language propagation and
MathJax SVG naming (see [ATAG](ATAG.md)), refreshed the regression counts to
157 unit and 104 browser tests, and extended `scripts/verify-production.mjs` so
post-merge production verification opens the real conversion dialog, checks
warnings/diff and an unchanged source, applies the converted deck, reloads and
checks the recovery banner. That extension runs on PR #29's post-merge deploy.
The new scripts and unexecuted manual coverage are tracked in
[manual accessibility tests](accessibility-manual-tests.md).
No manual screen-reader review has been recorded yet; that remains the only
outstanding part of the Phase 2C manual review gate, not a claim of conformance.

## Limits and review notes

- The converter targets the old editor's documented/source syntax, not arbitrary
  custom plugins. Unknown constructs are still reported instead of silently
  dropped.
- Style fidelity is intentionally limited by the Marp Core renderer, the disabled
  raw HTML path and the sandbox. Warnings are the migration record; visual
  redesign after conversion remains author work.
- `accTitle`/`accDescr` make Mermaid's *image alternative* useful but do not
  make complex diagrams fully navigable. Review complex content and add a
  visible structured alternative where it matters.
- Manual keyboard/screen-reader checks of the new settings/migration dialogs,
  toolbar menu focus and announcement order are still outstanding alongside the
  Phase 2A manual checks; the detailed M-TOOLS-01 script and blank ledger are in
  [manual accessibility tests](accessibility-manual-tests.md). Automated
  axe/keyboard tests are evidence, not conformance.
