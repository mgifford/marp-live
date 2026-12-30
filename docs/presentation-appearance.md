# Presentation appearance (#23)

This page records the temporary presentation-time appearance override from Phase 3.1, now also used by the synchronized audience and presenter windows from #12/#9 and the standalone HTML presentation. The design and sequence are in the [Phase 3 readiness plan](phase-3-readiness.md); the accessibility baseline is [ATAG and WCAG](ATAG.md).

The feature is intentionally a **runtime** choice. It does not change Markdown, authored Marp theme/directives, the HTML export default, the editor theme preference, layout preferences or undo history.

## Three independent layers

| Layer | Where it lives | How it is changed | Lifecycle |
| --- | --- | --- | --- |
| Editor UI preference | `marp-live:layout:v1` layout storage | **Editor theme** (System/Light/Dark) and other layout controls | Persists on this device; never written into the deck. |
| Authored presentation design | Markdown front matter and `style` CSS (`theme`, `class`, `backgroundColor`, custom CSS, etc.) | Source editing, Deck settings, templates and undo | Canonical source; exports use it. |
| Presentation appearance | In-memory state for this page; `data-presentation-appearance` on the presentation iframe body | **Presentation appearance** selector in the presentation controls | Default **Original**. Tab-session only: retained while moving between slides and across exit/re-entry or iframe re-render; a full page reload resets to Original. Not saved to layout or Markdown. |

`Original` is always the default. No system-preference auto-switch is made: the presenter must explicitly select a runtime appearance. **Light/Dark** choose the base brightness; **enhanced contrast** is an independent extra level on either base. It is not a synonym for dark mode.

The selector offers: **Original**, **Light**, **Light — enhanced contrast (AAA target)**, **Dark**, **Dark — enhanced contrast (AAA target)**.

The standalone exported HTML starts Original and has its own independent selector when it is opened; a selection there does not alter the export file. Since #12/#9, the permanent audience window and cross-window presenter/audience sync share this runtime appearance state per session; navigate and change appearance from either window and verify focus, fullscreen and reconnect behavior.

## Using it

1. Choose **Present fullscreen**. The presentation controls are outside the fixed-aspect slide canvas.
2. Tab or tap to the labelled **Presentation appearance** native select near Previous/Next/Exit. Choose a base and an optional enhanced-contrast level.
3. Changing the value applies immediately and leaves the current slide position and focus intact. Choose Original again to restore the authored design. In all non-Original modes the surrounding letterbox canvas follows that palette, including 4:3 slides; authored content and geometry are not changed. The mode is shared across synchronized presenter/audience windows.
4. Leaving presentation does not erase the explicit tab-session choice; re-entering uses it. Reloading the page returns to Original. An editor theme change does not alter it. Source edits that re-render the preview also keep it in this tab.
5. Export audience HTML remains authored/Original by default even if the current tab has another runtime appearance selected. See `presentation-appearance.spec.ts` for the source-byte, layout-storage, export and lifecycle assertions.

The selector is a native labelled `<select>` with a 44 px minimum height. Keyboard users can Tab to it and use the browser's select type-ahead/popup (for example type `l` for Light), then Tab away; Escape inside the presentation still exits back to the editor. The document-level slide shortcuts ignore focused `select` controls so arrow keys do not change both the slide and appearance accidentally.

## Default WCAG 2.2 AA warning

The preview's existing computed-style contrast sampler now surfaces a visible warning after the header, without opening the Support pane. When any sampled text is below the WCAG 2.2 AA thresholds (4.5:1 normal, 3:1 large), the banner says how many samples on how many slides measured low. When text sits on gradients/images/transparency/custom CSS, a second warning says those samples are **not verified**, not a pass. A clean sampler emits no banner.

The banner links to **Open Review findings** (which still has the detailed source-linked findings and per-slide counts) and is referenced by `aria-describedby` on **Present fullscreen**. It is a `role="note"` region, not a live region, to avoid announcing every typing change. It does not block presenting and does not claim that the deck as a whole conforms or fails: it is a sampled computed-style heuristic. It measures the authored/Original preview rendering; selecting a runtime enhanced level does not erase the warning, and the banner says to confirm the actual palette visually, especially media/advanced backgrounds.

The high-contrast palettes are an offered remedy as well as a warning. `contrastFindings()` uses the clearer title “Text contrast below the WCAG 2.2 AA sampled threshold” and suggests Light or Dark — enhanced contrast (AAA target) as well as source/theme changes. No automatic restyling of authored Markdown occurs.

## Palettes and limits

| Token | Light | Light enhanced | Dark | Dark enhanced |
| --- | --- | --- | --- | --- |
| Slide background | `#ffffff` | `#ffffff` | `#0b1220` | `#000000` |
| Main text | `#17212b` | `#000000` | `#f8fafc` | `#ffffff` |
| Heading | `#0b3b6f` | `#000000` | `#ffffff` | `#ffffff` |
| Link (also underlined) | `#0b4fa8` | `#0645ad` | `#7dd3fc` | `#ffff00` |
| Muted text | `#374151` | `#1f2937` | `#cbd5e1` | `#f2f2f2` |
| Code background | `#eef2f6` | `#f2f2f2` | `#1e293b` | `#111111` |
| Table header background | `#e8eef5` | `#ececec` | `#172033` | `#111111` |
| Border / focus | `#64748b` / `#0a4a9e` | `#000000` / `#003a75` | `#94a3b8` / `#9ed4ff` | `#ffffff` / `#00ffff` |

The automated palette test measures computed foreground/background contrast for a heading, paragraph, inline link, blockquote, table header/cell and fenced code block on the default, gaia and uncover built-in themes and the gradient fixture. The lowest sampled ratios were:

| Mode | Lowest sampled text contrast |
| --- | ---: |
| Light | 7.78:1 |
| Light enhanced | 8.53:1 |
| Dark | 11.23:1 |
| Dark enhanced | 18.76:1 |

These are measured samples of presentation content, not a claim about every slide or author-provided colour. The enhanced-contrast target is at least 7:1 for normally sized sampled text (4.5:1 for large text) and is intended to go beyond the AA 4.5:1/3:1 targets. It is a target, not a blanket WCAG AAA guarantee for a whole deck.

### Canvas and browser title behaviour

Non-Original presentation modes paint the surrounding letterbox area (for example beside a 4:3 slide in a 16:9 presentation surface) with the same palette background as the slide. This only changes the canvas outside authored slide geometry; Original keeps the original white slide canvas. Browser tests cover both 16:9 and 4:3 viewBoxes, all five modes, sampled text contrast, color-scheme, and forced-colors presentation content.

Audience and presenter browser titles use `role — deck — slide`, omitting the slide token when it equals the deck title. The route HTML titles are `Audience — Marp Live` and `Presenter — Marp Live`; a matching first-slide title is not duplicated.

### What is deliberately preserved or overridden

- In non-Original modes, ordinary slide sections get a flat background palette, text/heading/link colours, table/code/quote backgrounds and explicit focus-friendly link styling. The existing layout, text content, images and Marp geometry are not changed.
- The override does **not** apply a CSS filter or invert images, Mermaid diagrams, logos or artwork. A browser test confirms the `img` filter is `none`, and the palette has no blanket image-inversion rule. MathJax glyphs follow the chosen text colour.
- Sections using Marp advanced background images (`![bg]`) are intentionally excluded from the palette so the meaningful media colour is preserved rather than covered or inverted. Those slides keep the authored design; their contrast is the author's responsibility and must be reviewed separately.
- `background-image: none !important` is set on ordinary sections in non-Original modes, so CSS gradient/background decorations do not make text unreadable. Content images remain `img`/`figure` elements and are not suppressed.
- The custom CSS in the #23 example is a documented edge case. Marp writes `backgroundColor` as an inline `background-image: none`, which already masks the example's `style` gradient in Original mode. The appearance modes still give the section a safe flat palette; authors cannot assume their `style` gradient wins over a `backgroundColor` directive. A gradient-only custom style does render in Original and is replaced by the selected palette at runtime.
- Syntax-highlight colours are flattened to the selected text colour in these modes (readability over colour ornament); font weight/style and content are preserved. Complex custom CSS, `!important` overrides, transparency, external images/fonts, unusual layouts, MathJax/Mermaid internals and print/PDF output need separate review.
- Forced-colors mode and the user's OS contrast settings still take precedence; the palettes do not use `forced-color-adjust: none`. Reduced-motion preferences are unaffected because appearance changes are not animated.

## Manual projector / bright-room guidance

Before a session, test the actual projector, surface and room light, not just a desktop preview. The fullscreen control gives immediate feedback without changing the source or OS/browser settings.

- **Original** — use when authored theme/color is important to the deck. Review its contrast separately; do not assume it passes.
- **Light** or **Dark** — choose the base that suits the room; use the tested AA-target palette as a starting point, not proof for every slide.
- **Light enhanced** — keeps the white base and raises text/link contrast toward the AAA target when ordinary projector contrast is lost without needing dark mode.
- **Dark enhanced** — keeps the black base and raises contrast for dim rooms or low-brightness displays. It uses white/yellow where practical.
- A forced-colors emulation mode is **not** implemented by this selector; the browser/OS forced-colors mode still takes precedence. That remains a possible future accessibility enhancement, not a current claim.

Check at least one heading/body/link/table/code slide, an image-rich slide and a Mermaid/MathJax slide. Slides with `![bg]` remain authored (not palette-adapted): switch to Original or adjust the source if needed. If a chosen mode makes a diagram/image unreadable, choose another mode; never rely on colour alone to carry meaning. After the session reload the page to return to Original automatically. Add the observed result to the #24 ledger (`M-APPEAR-01`); no real-projector pass is claimed by the automated tests.

## Evidence and reproduction

- `tests/browser/presentation-appearance.spec.ts`: keyboard/reversibility/source/export/lifecycle, calibrated contrast across three themes and the gradient example, the four non-original palettes at AA/AAA-target thresholds and independent light/dark enhanced backgrounds, gradient-only override, preservation of advanced background images, standalone HTML control, 16:9/4:3 canvas letterbox with Original restore, and forced-colors presentation content. Audience/presenter synchronization and forced-colors workspace coverage live in their own browser specs.
- `tests/browser/review-panel.spec.ts`: default AA banner for a solid low-contrast slide, its Present-fullscreen description, no banner for a clean deck, and Review-needed warning for a gradient.
- `src/lib/__tests__/presentation-title.test.ts`: role–deck–slide title composition omits a duplicate slide/deck name and falls back safely.
- `src/lib/__tests__/marp.test.ts`: runtime controls/options/body attribute and MathJax text-alternative checks.
- `src/lib/__tests__/presentation-appearance.test.ts`, `audience.test.ts` and `presentation-sync.test.ts`: new five-value validation, shared option labels, legacy `enhanced` link/storage migration to dark enhanced, and safe invalid values.
- `docs/screenshots/presentation-appearance-{original,light,light-enhanced,dark,dark-enhanced}.png`: current captures, reproducible with:

```bash
pnpm build
node scripts/capture-presentation-appearance.mjs
```

![Original presentation appearance](screenshots/presentation-appearance-original.png)

![Light enhanced presentation appearance](screenshots/presentation-appearance-light-enhanced.png)

- The [manual accessibility test plan](accessibility-manual-tests.md) has the blank `M-APPEAR-01` execution row and the `M-PRES-01` keyboard/AT sequence. Automated contrast calculations and screenshots are evidence of the tested states, not a manual accessibility pass or conformance claim.

## Known limitations / follow-ups

- No auto-selection from system preference; explicit selection is required. Runtime appearance persists across slides and synchronization, not across reload (the default is Original).
- Since #12/#9, separate audience/presenter windows share slide and runtime appearance state. The temporary override never changes author source, export output or editor theme.
- No slide-reveal state is implemented yet (#12), so only slide position can be preserved here. When reveal steps exist, the appearance switch must preserve them too.
- `![bg]` advanced-background slides and arbitrary custom CSS remain authored and need manual review; gradient backgrounds in ordinary sections are intentionally replaced. See the notes above.
- The enhanced levels are tested only on sampled elements. Print/PDF, handouts and future custom templates are separate evaluation work (#14/#10). A real OS forced-colors or forced-colors emulation mode is not added to the runtime selector.
