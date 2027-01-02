# Print, browser PDF and Marp CLI guidance (Phase 5A.4)

The handout in **File → Handout and notes…** now has two print layouts and a dedicated print path. This is browser printing, not a PDF rendering service.

## Layout choices and page geometry

| Choice | Screen handout | `@media print` |
| --- | --- | --- |
| **One slide per page** (default) | Semantic articles stacked as before. | One slide group per page; 12 pt serif reading text; 20 mm page margins; browser-selected paper and portrait default. Hidden handout chrome. |
| **Four slides per page (2 × 2)** | Same readable stacked screen articles (for AT/reflow). | `size: landscape`, 20 mm margins, 2-column grid, four slide groups per sheet and a page break between sheets; slide text 8.5 pt, speaker cards 7.5–8 pt. |

We deliberately do **not** hardcode A4 or US Letter: one-up leaves `@page` size to the browser/user paper choice, and four-up requests only landscape orientation. Page dimensions therefore follow the print dialog; margins are explicit 20 mm and the code test asserts them. No PDF generator, Ghostscript, Paged.js or new dependency is bundled. Page-number margin boxes are not set (support varies); use browser print options if page numbers are needed.

## What the print styles do

- Hide print-irrelevant UI: handoff actions (print button), contents nav, handout footer and screen header. Sheet wrappers isolate pages (`break-after: page`, legacy `page-break-after: always`; the last sheet avoids a blank page).
- Use black text on white paper. Information in optional support cards is labeled by text heading and border, not colour alone. Colours are not required for meaning; links remain distinguishable by underlining and the URL suffix.
- Reveal external link destinations after the link (`(https://…)`) with wrapping. Fragment/internal links and `javascript:` URLs are suppressed. The printed URL matches the authored `href`.
- Print typography: serif body, base 12 pt for one-up, `orphans: 3`/`widows: 3`; headings stay with following content; images, SVG, tables, preformatted code and blockquotes avoid breaks; table headers repeat (`display: table-header-group`) and rows avoid breaking mid-row.
- Four-up is optimised for concise slides. Long notes or dense slides still print in full but may use more pages or feel cramped; use one-up for notes-heavy handouts. No slide content is truncated by the layout code.
- Missing external images keep their authored `alt`; generation does not fetch them. Embedded data images still work offline; remote images/fonts need network/availability at print time. Complex Mermaid/MathJax output keeps the semantic SVG/aria labels but should be checked by a person in print.
- `Print or save as PDF` calls the browser's own dialog. PDF tagging, reading order after pagination and actual screen-reader speech remain browser/printer dependent. No accessibility-tagged PDF or PDF/UA claim is made.

## Evidence

- Unit (`export-handout.test.ts`): browser-chosen page rules and 20 mm margins; four-slide sheet grouping and 2 × 2 grid classes; all visible text preserved for both 16:9 and 4:3 decks; tables, Mermaid SVG, MathJax aria-label, code and missing-image alt retained.
- Browser (`handout.spec.ts`): five-slide handout prints as **five portrait pages** in one-up and **two landscape pages** in four-up (Chromium PDF page count/MediaBox), and the print media stylesheet emits the external link URL. Prior tests cover notes inclusion/exclusion, focus, dialog and downloads.
- Manual review remains pending, including physical paper, grayscale/toner, browser print preview across browsers, 200%/400% zoom, large-text print settings and an AT PDF session. It is not listed as executed.

## Established Marp CLI workflow — when it is the better path

Upstream documentation reviewed: [@marp-team/marp-cli README](https://github.com/marp-team/marp-cli) (29 December 2026). It is not bundled or run by this repository; this is feasibility guidance, not an implemented export route.

```bash
# PDF via an installed browser, with optional outlines and presenter-note annotations
npx @marp-team/marp-cli@latest deck.md --pdf --pdf-outlines --pdf-notes

# Standard PPTX: rendered slide-picture backgrounds + presenter notes
npx @marp-team/marp-cli@latest deck.md --pptx

# Experimental editable PPTX; also needs LibreOffice Impress
npx @marp-team/marp-cli@latest deck.md --pptx --pptx-editable
```

- **CLI is the better path** when you need an actual `.pdf`/`.pptx` file, PDF outlines or note annotations, regular PowerPoint output with presenter notes, or a browser-independent pipeline with a pinned CLI version. Upstream requires Node.js 18+ and a compatible installed browser for PDF/PPTX/image conversion; the official container image is another option.
- **Standard `--pptx` is picture-based.** Upstream says the slide page is a pre-rendered background image, so text/shapes are not editable or reusable in PowerPoint. It supports presenter notes. **`--pptx-editable` is experimental**, requires LibreOffice Impress, can fail or be incomplete with complex themes/inline styles, has lower slide reproducibility, and upstream says presenter notes are not supported. Do not describe it as a faithful editable export or pick it when appearance matters.
- Upstream conversion reads the Markdown and its theme/assets; it is not our audience projection. Do not pass an original deck expecting speaker notes to be silently excluded. A local files option (`--allow-local-files`) exists but upstream warns it can be a security risk; prefer self-contained/public assets and explicitly trust only local input.
- **Browser handout/print is the better default** for a quick accessible text handout, opt-in speaker cards, private audience data boundaries and no install. Keep CLI as a documented upstream handoff for genuine PDF/PPTX needs. If integrated later it should be opt-in and report its browser/LibreOffice/font/theme requirements; no new browser dependency was added in this slice.

### Marp Core v5 note

Marp Live now renders with Marp Core **5.1.0**. The `@latest` CLI commands above
normally resolve the CLI's bundled Core 4.x. If the project also has a local
Core 5.1.0 install, the CLI selects Core's `full` entrypoint, whose plugin set
differs from Marp Live's curated MathJax + Shiki setup. Check the CLI version
banner and output; see [the v5 migration guide](marp-v5-migration.md#cli-and-vs-code-handoff)
and [project handoff](project-interchange.md#marp-core-v5-and-the-cli) for the
verified local-engine v5 setup. These CLI commands remain upstream feasibility
guidance, not an in-app PDF/PPTX export route.

## Remaining

ODP and integrated PPTX/PDF remain future/feasibility work. ZIP bundling and the full asset manifest are covered separately in [export inventory](export-inventory.md). CLI conversions executed in this repository are limited to the fixture checks recorded in the compatibility and project-handoff evidence; broader deck/PDF/PPTX fidelity remains unverified.
