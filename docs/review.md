# Deterministic review engine and panel (Phase 3.4 / #11)

Snapshot: 28 December 2026, after merged #33 (`a66121f`). This covers the first #11 review slice: deterministic findings in the support pane before speculative language or AI assistance. It reads Marp's slide tokens plus metadata and source maps; it does not independently re-parse slide content and it never edits Markdown. The later [repair and editorial aid](repair-and-editorial.md) slice adds preview→accept/cancel fixes, broader heuristics and contrast uncertainty; reading order and broad spelling/quality judgment remain manual.

![Review panel showing grouped findings](screenshots/review-panel-findings.png)

## Using the panel

The header **Review** button keeps a visible summary of active counts without opening support. Choose it to open the support pane at **Review findings** (focus moves to that heading). **Show outline** opens the same support pane at its existing toggle; the pane heading is **Outline, review and presenter support**.

- Each finding has a text **severity** (Error or Warning) and an explicit **basis**: **Detected pattern** for a deterministic source fact, or **Heuristic — needs review** where author intent matters.
- Findings are grouped into **Deck-wide** and per **Slide N: title** groups, with a count for each group. The status line reports active totals, number of slides, errors, warnings, heuristics and ignored count.
- **Go to source** closes the loop with the editor: the same Marp zero-based source line becomes the caret line and the editor receives focus. It does not change the source. When the existing outline or editor is on a compact pane tab, the existing pane switch brings the editor forward.
- **Ignore** moves a finding to the local **Ignored on this device** list; **Restore** brings it back. Focus moves to that finding's Restore/ignore counterpart after either action instead of being lost. Ignored ids and order are stored in `localStorage` under `marp-live:review-ignored:v1`, normalized and capped at 500. They are not synced, exported or sent anywhere. A finding id combines its rule, slide/line and a hash of its source context, so an edit that changes that context makes it a new finding.
- While the preview has not provided a report the section says “Preparing review findings…” with `aria-busy`. If review analysis fails without breaking preview, it shows a role="alert" error and keeps preview/editing working. A clean report says “No active review findings for this render” and explicitly says that this does not mean the deck is accessible.

The visible review summary is intentionally **not** a live region, to avoid announcements on every edit/render while typing. Error/load messages use role=alert/status and do not interrupt primary focus. The compact header summary is also plain visible text, not a live region. The panel is inside the existing scrollable support pane, works in the compact **Support** tab, and wraps at 320px. Axe checks run with the panel open in desktop and narrow states; automated checks are not an AT pass.

## Rules in this slice

| Rule | Basis / severity | What is measured | Why it matters |
| --- | --- | --- | --- |
| Front matter is not valid YAML | Detected / Error | `yaml` document errors on the existing front-matter block, with the line from YAML diagnostics. Other language checks are skipped for that render because metadata is unreliable. | Marp and Marp Live cannot reliably read `lang`, theme and directives from malformed metadata. |
| Document language is missing | Detected / Warning | No `lang` key. | Assistive technologies and exports need a real language; the current export fallback to `en` is a guess, not evidence of the deck language. |
| Document language is invalid or non-text | Detected / Error | A scalar that fails `Intl.getCanonicalLocales`, or a YAML list/mapping. | An invalid BCP 47 tag cannot identify the language for pronunciation or text processing. |
| Heading order | Heuristic / Warning | Marp `heading_open` maps in deck order across slide boundaries: the deck’s first heading is not H1, or the next heading is at least two levels deeper than the previous heading. | A top-level H1 and avoiding deeper jumps make heading navigation and the document outline easier to follow. W3C says skipped ranks can be confusing but are allowed when closing subsections; this asks for review, not a compliance verdict. |
| Image has no text alternative | Detected / Warning | An image token's `alt` is empty. | Alt presence alone would not prove usefulness. The finding says so and gives the explicit decorative convention below. It does not mark arbitrary alt text as “accessible”. |
| Link has no text alternative | Detected / Error | A link token contains no readable text or image-alt name. | Screen-reader users need a link name to understand its action. |
| Generic link text | Heuristic / Warning | Normalized exact phrases such as “click here”, “here”, “read more”, “details”, “this link”, “website”, “download”. | Link-list navigation loses context; name the destination or action. Legitimate contextual exceptions are possible, so this is heuristic. |

**Explicitly decorative images:** write `![decorative](https://example.com/image.png)` or `![decorative: short reason](https://example.com/image.png)` to state the author's intent. The image-alt rule skips these. This is a documented author convention for this application, not a claim that adding a word makes the decision objectively correct; review it like any author assertion. An empty alt is not silently assumed to be decorative.

Why the line numbers are trustworthy:

- Slide boundaries, headings and inline blocks come from the **same `lastSlideTokens` array** used to build the outline. Heading source maps and inline token maps are preserved. Map `[start, end]` values are passed straight to the editor's zero-based line request.
- For example-front-matter and inline `image`/`link` children, the inline token's map is the location. When a test token has no map, the engine deliberately falls back to that slide's `startLine` rather than guessing from text search.
- Malformed YAML uses the parser's `linePos` when available. Missing language has no exact key line, so it points at the start of the front matter (or line 0 with no front matter) and is marked deck-wide.
- No regex source-search is used to discover slide content. The YAML document module parses only front matter for language validity; slide structure and inline content come from Marp's tokens.

## Heading-order policy

The review treats the whole deck as one heading outline in source order; it does **not** restart at each slide.

- The **first heading** in the deck should be H1. A first heading at H2–H6 produces a heuristic warning, with a preview-only proposal to change only its leading hashes to `#`. A later H1 is allowed and starts another top-level section.
- For every later heading, a jump **two or more levels deeper** than the previous heading (for example H1 → H4) is a heuristic warning, even when the two headings are on different slides. The proposed preview fix changes only the deeper marker to the intervening level. Upward jumps are allowed because they close subsections (W3C’s guidance: “It is ok to skip ranks when closing subsections”).
- These are authoring heuristics, not an automated WCAG failure. W3C’s [Headings tutorial](https://www.w3.org/WAI/tutorials/page-structure/headings/) says skipping ranks can be confusing and should be avoided where possible. “First heading is H1” is the usual top-level convention, not an absolute WCAG 2.2 AA rule. WCAG 1.3.1 is about programmatic structure; ATAG 2.0 B.3.1.1 is about authoring tools providing checking assistance. This scoped check supports that assistance without claiming conformance.
- A hash run without the CommonMark-required space is **not a heading**. For example, `#####asdfewf` renders as literal paragraph text, not an H5. Review does not promote, rewrite or flag it; write `##### asdfewf` only if an H5 is intended. Missing-space hashes also do not count in the heading sequence.
- The repair is never automatic. Findings keep the preview dialog, source-only hash change, Undo/Redo, ignore/restore and manual judgment described in [repair and editorial aid](repair-and-editorial.md).

## Limitations and non-claims

- This is useful deterministic review, not a conformance result or an accessibility guarantee. It cannot judge whether alt text is meaningful, whether a heading's content makes sense, whether a deck is readable, or whether links are appropriately written in context.
- The panel does not run a contrast calculation, reading-order analysis, spelling/plain-language suggestion, diagram-description quality check or font-size judgment. A clean report specifically does not mean those are acceptable.
- **Density/overflow** has a separate rendered-geometry heuristic at **Advanced → Check slide layout…** ([readability and examples](readability-and-examples.md)); the review panel does not silently merge those findings or claim geometry is a content-quality judgment.
- Contrast over gradients, images, custom CSS and diagrams requires manual review. Forced-colors, actual 200%/400% zoom, touch and screen-reader behavior remain manual ledger scenarios, not “met” based on axe alone.
- An alt attribute, colour formula or note presence is never treated as proof of accessibility.
- No automatic repair, rewrite, suppression by phrase or AI/network service is in this slice. That is 3.5.

## Evidence

- Unit (`src/lib/__tests__/review.test.ts`, `review-rules.test.ts`): decorative convention, counts, normalization, clean deck, missing/decorative alt, heading/link heuristic labels and line maps, deck-wide first-heading/skip rules, missing-space hashes kept as paragraph text, language missing/invalid/non-text, malformed YAML, literal raw-HTML text not misread, no-source-map fallback.
- Browser (`tests/browser/review-panel.spec.ts`): grouped per-slide counts and severity/basis labels, source navigation line/caret and source equality, ignore→Restore focus and reload persistence, clean and malformed states, desktop/narrow axe, compact Support-tab flow, and the exact heading-order/missing-space-hash fixture with preview-only repair.
- At the 3.5 snapshot: **98 unit / 79 browser**; after the 4A audience slice: **104 unit / 84 browser**. Current totals after the Phase 4B and heading-order follow-up are **158 unit / 104 browser**. The new screenshot is reproducible with `pnpm build && node scripts/capture-review-panel.mjs`.
- New manual scenario: **M-REVIEW-01 — Not executed** in the [manual ledger](accessibility-manual-tests.md). No ATAG/WCAG conformance claim follows from these automated checks.

## 3.5 extension and still deferred

The [repair and editorial aid](repair-and-editorial.md) slice adds preview→accept/cancel repairs with undo, alt-quality/Mermaid/notes-only/plain-language heuristics, computed contrast and uncertainty sampling, and the root [ACCESSIBILITY.md](../ACCESSIBILITY.md) checklist. Reading-order analysis, language-sensitive spelling, broader plain-language advice, criterion-level evidence completion and manual AT/zoom evidence remain open; #11 stays open until that manual acceptance exists.
