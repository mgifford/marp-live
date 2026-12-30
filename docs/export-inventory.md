# Export architecture, capability inventory and privacy boundaries (Phase 5A.1)

Snapshot: 29 December 2026, after the Phase 4 refinement and Phase 5A foundation slices. This is the source of truth for what the File menu and export helpers currently do. It replaces claims in the reference project's old `FEATURES.md`/`AUTHORING.md` where they disagree with its actual export code; a planned format is never described as current.

## Current formats

| Format | Current status | Editable source? | Speaker material | Offline behavior | External assets | Native Marp compatibility |
| --- | --- | --- | --- | --- | --- | --- |
| **Markdown `.md`** | Supported. Exact current UTF-8 source with BOM, CRLF, Unicode, comments and unknown Marp directives unchanged. | Yes — canonical source. | **May contain** notes/resources/script and ordinary comments. | Fully offline; a plain file. | Whatever the Markdown references; not bundled. | Yes — native Marp Markdown. |
| **Versioned JSON `.json`** | Supported: `marp-live-deck` v1 `{format, version, exportedAt, title, markdown}`. Import round-trips exact Markdown. | Yes — source in `markdown`; import back to edit. | **May contain** because `markdown` is exact. | Fully offline. | Same as source; not fetched by export/import. | Not renderable by Marp directly; import into Marp Live then render. |
| **Standalone audience HTML `.html`** | Supported: one self-contained Marp Core HTML document with accessible slide controls, slide status, fullscreen fallback and an independent presentation-appearance selector. Starts in Original. | No — rendered slides, no embedded source or editor. | **Excluded** before rendering: notes, resources, scripts and unlabelled HTML comments are stripped from a public projection. | Single file with inline CSS/JS. External images/fonts remain network-dependent. | HTTPS/data/blob media may load after opening according to CSP; not bundled. Opening uploads nothing and local assets are not required to open it. | Yes — rendered by the same Marp Core path; no second Markdown dialect. |
| **Standalone presenter HTML** | Not implemented. Same-browser `/presenter/` is implemented. | n/a | Would be speaker material by design; needs a deliberate private-artifact contract first. | Not yet evaluated. | Not yet evaluated. | Future study only; do not imply parity. |
| **Speaker notes export** | Supported via **Handout and notes → Export speaker notes (.md)**; opts in notes/resources/script only. | Plain text/Markdown is editable. | Included only when its checkbox is selected; choices reset on dialog open. | Local file; no service needed. | Links in notes remain references, not fetched. | Derived from Marp source comments, not a Marp render artifact. |
| **Accessible handout** | Supported: **Handout and notes → Open handout preview / Save handout HTML**. Semantic text articles, contents, heading levels shifted under the handout h1, print button. | Not a source round-trip; readable text/HTML. | Opt-in only (`notes`, `resources`, `script`); unchecked by default. | Self-contained local document (inline CSS/nonce script). | External slide images/fonts links remain; not bundled. | Uses the same audience-projected Marp Core slide content, not screenshots. |
| **Browser print / PDF** | Audience HTML print hides controls; semantic handout has a Print/save as PDF button, 1-up and 2×2 four-up layouts, browser-chosen paper with 20 mm margins. No PDF generator. | No. | Depends on selected handout options; public audience HTML excludes it. | Print/PDF can work offline for embedded content. | Remote images/fonts must be available when printing unless embedded. | Printed Marp content/handout; not a tagged-PDF guarantee. |
| **ZIP bundle** | Supported: deterministic offline ZIP from **Handout and notes → Save offline bundle (.zip)** with public source, audience HTML, public handout, manifest and optional speaker files. | Contains editable audience-projected Markdown, not exact source. | Public files plus `speaker/` files only on explicit speaker opt-in; manifest audience labels. | Local fixed-time stored archive; no network. | Explicit local file assets only; remote/unresolved references reported in `unbundledReferences`. | Public source/Marp Core HTML; deterministic hashes/MIME/sizes. |
| **ODP** | No browser exporter; feasibility recommendation is **no in-app route now** ([bundle/feasibility](export-bundle.md)). Old placeholder ODP was not faithful. | Undetermined; do not promise editable. | Needs explicit design. | n/a | n/a | Not a Marp-native format; would require a separately evaluated converter. |
| **PPTX** | No browser exporter. [Marp CLI guidance](print-and-pdf.md) records the upstream workflow; not run here. | Undetermined; standard output is picture-based, experimental editable option has limits. | Needs explicit design/audit. | CLI can be used offline after setup. | Requires Node/browser; editable also LibreOffice and may alter appearance. | CLI is the likely upstream-preserving path, not a browser reimplementation. |

## Privacy boundary

- **Exact editable exports** (Markdown and JSON) are byte-faithful source copies and therefore include whoever authored comments, notes, resources and script that the source contains.
- **Audience-only HTML** is built from `projectAudienceMarkdown()`, which removes speaker-only HTML comments from the source before a second Marp render. It also has no embedded Markdown/source payload or editor/localStorage references. This is a data boundary, not just visual hiding.
- This is separate from the optional same-browser audience snapshot. That localStorage snapshot keeps the complete deck so the presenter can use speaker support; it is local to the origin and not a portable export. The privacy promise for a downloaded audience file is verified on the actual generated bytes.
- The projection preserves Marp directives (`_class`, `_backgroundColor`, etc.) and Marp's `fit` comment, and leaves comments inside fenced code untouched because they are content. Unlabelled HTML comments are treated as speaker notes, matching the existing support parser.
- `tests/fixtures/export-privacy.md` contains distinct sentinels in notes, inline comments, resources, script, unlabelled comments and end notes. Unit tests assert their absence from `audienceMarkdown` and generated HTML (and presence in exact source/normal support); the browser test downloads Markdown/JSON/HTML and asserts the same boundary from real downloads.
- Presenter exports, if added later, must be an explicit speaker-authorized artifact. They must not reuse the public audience file or mix private notes into a handout/ZIP/public HTML entry.

## Filenames and metadata

`src/lib/export-names.ts` builds a filename from the current deck title and optional metadata date. It normalizes Unicode, strips path separators/control characters/other punctuation, lowercases, collapses runs, removes leading/trailing punctuation, limits to 80 code points, neutralizes Windows reserved names (`CON`, `NUL`, `COM1`, etc.) and falls back to `untitled-deck`. Downloads now use `<stem>.md`, `<stem>.json` and `<stem>.html` (for example `private-export-test-2026-03-22.html`); the old fixed `slides.*` names are retired from the UI.

The JSON `format`, `version`, `exportedAt`, `title`, and exact `markdown` contract is unchanged. The standalone HTML document uses a nonce CSP, `default-src 'none'`, no embedded source payload and the existing generator. Exporting never mutates the source, undo history, layout or appearance preferences.

## Reference-project discrepancy and decisions

Reviewed `markdown-slides-editor` `src/modules/export.js` at `75fa1a4` and its `FEATURES.md`/`AUTHORING.md` documentation. Its actual `buildExportBundle()` lists five entries (deck.md, deck.json, title-prefixed HTML, ODP, one-page HTML); documentation claims a sixth `presentation-offline.html`, and README mentions MHTML while `buildMhtmlDocument()` is unused. Its ODP is HTML text plus image/diagram placeholders, not faithful editable slides. Its standalone snapshot embeds complete source (including notes) in an inline `deck-source` script and lacks the current CSP/nonce model.

Decisions for this fork:

- Do not port the old source-embedding script, CDN import, unpinned inline script or documented-but-nonexistent offline artifact. Do not describe an ODP/PPTX output as faithful until a real interoperability test exists.
- D adds the accessible handout and separate speaker-notes exports and this document records them as supported with their limits. E added tuned 1-up/4-up print and browser print/PDF controls; F adds the deterministic ZIP bundle and records the ODP/PPTX feasibility conclusion and asset-reporting limits.
- Keep exact exports exact; make every audience artifact use the public projection. Add any presenter/notes artifact only with explicit opt-in and labels.

## Evidence

- `src/lib/export-names.ts`, `src/lib/__tests__/export-names.test.ts`: slug safety, reserved names, dates, bounds and extension cleanup.
- `src/lib/export-source.ts`, `src/lib/__tests__/export-source.test.ts` and `tests/fixtures/export-privacy.md`: directive/fit/code preservation and speaker sentinel exclusion from source projection and generated HTML.
- `src/lib/marp.ts` `renderAudienceMarp()` and `renderDeck().audienceMarkdown`; `src/App.svelte` export handlers/UI label; `tests/browser/export-privacy.spec.ts`: downloaded-file sentinel and filename checks.
- `tests/browser/presentation-appearance.spec.ts` and existing export tests cover standalone HTML control/appearance/keyboard behavior and source integrity.
- No new dependency; exports stay client-side. Load is tracked in [load-budget.md](load-budget.md).
