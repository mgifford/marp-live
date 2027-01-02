# Manual accessibility test plan and execution ledger

Snapshot: 2 January 2027, project-assets-manager branch based on merged main through #104.
This plan supports [the ATAG/WCAG baseline](ATAG.md). It is **not** evidence that a manual test has passed: **no manual assistive-technology, actual-zoom, physical-touch or OS high-contrast session has been executed for this snapshot.** The automated Chromium evidence is recorded separately and must not be used to fill these rows.

Run against the production URL after deployment where possible and against a local production preview (`BASE_URL=/marp-live/ pnpm build && pnpm preview`) before that. Do not use development mode for the final record. Record the exact URL, commit and built `revision.json` for each session.

## Execution matrix and ledger

Record versions at execution; the version cells are deliberately blank until a real session is completed.

| ID | Target environment | Browser / AT versions to record | Status |
| --- | --- | --- | --- |
| M-AT-01 | Windows desktop | Firefox [version] + NVDA [version] | **Not executed** |
| M-AT-02 | Windows desktop | Chrome [version] + NVDA [version] | **Not executed** |
| M-AT-03 | macOS desktop | Safari [version] + VoiceOver [version] | **Not executed** |
| M-KB-01 | macOS or Windows keyboard-only | Chromium or Firefox [version], no mouse/touch | **Not executed** (automation only; see below) |
| M-ZOOM-01 | Desktop 1280 × 1024 baseline | Chrome or Firefox [version], actual browser zoom at 200% and 400% | **Not executed** |
| M-REFLOW-01 | Desktop and 320 CSS px | Browser [version] + OS text-spacing/zoom where available | **Not executed** |
| M-FC-01 | Windows 11 | Chrome/Edge or Firefox [version], Windows Contrast Theme [name] | **Not executed** (Playwright emulation only) |
| M-PREF-01 | macOS/Windows | System settings Reduced motion, Increase contrast, light/dark [versions] | **Not executed** (Playwright emulation only) |
| M-TOUCH-01 | Physical phone/tablet | iOS Safari or Android Chrome [version] | **Not executed** |
| M-PRES-01 | Desktop keyboard + screen reader | Chrome + NVDA or Safari + VoiceOver [versions] | **Not executed** |
| M-EXPORT-01 | Desktop and phone | Chrome, Firefox, Safari [versions]; optionally the same AT as M-AT-01/03 | **Not executed** |
| M-DRAFT-01 | Desktop with and without AT | Chrome + NVDA or Safari + VoiceOver [versions] | **Not executed** |
| M-TOOLS-01 | Desktop with and without AT | Chrome + NVDA or Safari + VoiceOver [versions] | **Not executed** |
| M-AUDIENCE-01 | Audience snapshot window | Chrome + NVDA or Safari + VoiceOver [versions]; optional physical touch | **Not executed** |
| M-PRESENTER-01 | Presenter sync, timer and layout | Chrome + NVDA or Safari + VoiceOver [versions]; two windows | **Not executed** |
| M-THEME-01 | Local theme import, persistence and CSS export | Chrome/Firefox [version] + NVDA or Safari + VoiceOver [versions] | **Not executed** |
| M-PROJECT-01 | Authoring project export and VS Code/CLI handoff | Chrome/Firefox [version] + NVDA or Safari + VoiceOver [versions]; VS Code where available | **Not executed** |
| M-PROJECT-02 | Authoring project import preview and apply | Chrome/Firefox [version] + NVDA or Safari + VoiceOver [versions] | **Not executed** |
| M-MARPV5-01 | Marp Core v5 math labels, Shiki code and CLI handoff | Chrome/Firefox [version] + NVDA or Safari + VoiceOver [versions]; CLI 4.5.1 + Core 5.1.0 | **Not executed** |

Automated evidence on this revision: 216 Vitest tests and 119 Playwright Chromium tests on macOS 27.3 arm64, Chrome for Testing 161.0.8219.4 (Playwright 1.66.1), Node 22.23.5, pnpm 10.28.0. These include keyboard traces, axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`), emulated forced colors, reduced motion and prefers-contrast. They do not replace the table above.

## Shared setup

1. Open the deployed Marp Live page in a fresh context with no previous draft.
2. Confirm the starter deck is visible and `#slide-position` says `Slide 1 of 5`; announce/observe the save status.
3. Open **File → Open Markdown or JSON…** and load a deck containing a heading, a meaningful link, an image with alt text, a table, inline/block math, Mermaid with `accTitle:`/`accDescr:`, labelled `notes:`, `resources:` and `script:` comments, and two slides. The `accessibility-acceptance.spec.ts` rich fixture and the source-tools fixtures are valid starting points.
4. Use **File → Deck settings…** to set a `lang` such as `fr-CA` and a closing title; save. This exercises the metadata and document-language path.
5. For each scenario record: ID, date/time, commit + revision URL, OS version, browser version, AT name/version and mode, viewport/zoom, exact steps, expected, actual, pass/fail, screenshot or screen-recording path. A failure is filed with the component, expected/actual, reproducible steps and severity; do not mark a scenario passed from an automated result.

## M-KB-01 — Keyboard-only header, editor and reading order

1. Start in the browser address bar and press Tab. The first page stop must be the visible **Skip to Markdown source** link; press Enter and confirm focus moves to the Markdown textarea. Reload and continue without activating the skip link.
2. Tab forward through the header, File disclosure, Editor theme, Present fullscreen, Help, Advanced, Undo/Redo as enabled, Insert slide break, Format/Insert/Templates, textarea, splitter, preview navigation, outline toggle and preview iframe. Confirm visible focus on every stop and a logical order; Shift+Tab must reverse it.
3. Open File with Enter. Tab through New deck, Open Markdown or JSON, Convert legacy deck, Deck settings, exports; Escape must close the disclosure and return focus to its summary.
4. With focus in the textarea, type text and use Undo/Redo shortcuts. Confirm no shortcut is stolen from ordinary text entry.
5. Focus the divider; ArrowLeft/Right, Shift+Arrow, Home and End must change `aria-valuenow` and the layout. The Advanced **Editor width** range must offer a second keyboard control.
6. Activate Outline, select a slide/subheading with keyboard, and confirm focus moves to the editor and the caret goes to the matching source line. Re-check untitled slides, front matter and fenced `---` separators.
7. Press Present fullscreen, use Previous/Next, Home/End, Arrow/Page/Space keys, then Escape. Confirm focus returns to Present fullscreen.
8. Check Help dialog: focus enters it, Tab stays inside, Escape and Close close it, and focus returns to Help. Check Deck settings, confirmation and legacy dialogs the same way.
9. Record any focus loss, invisible focus ring, trap, duplicate tab stop or order that contradicts the visual/DOM reading order.

## M-KB-02 — Source tools, dialogs and status announcements

1. In Format/Insert/Templates, move with the documented arrow/Home/End keys; open a menu with Enter, dismiss with Escape and confirm focus returns to its summary and only one menu is open.
2. Insert heading, emphasis, list, link, image with alt placeholder, code, inline math, Mermaid, notes, resources, script, a title slide and a closing slide. Confirm placeholders are selected, output is native Marp Markdown and Undo restores the previous source in one step.
3. Open Deck settings. Enter an invalid BCP 47 tag and a non-scalar/unknown YAML value for a field; confirm a specific error, `aria-invalid`, and focus on the invalid field; correct it and save. Confirm unknown YAML is retained.
4. Open Convert legacy deck with a mixed fixture. Confirm warning list/diff before any apply, Export converted Markdown still available, Cancel changes nothing, and apply preserves a recovery copy.
5. Trigger save states with timeout/injection or the documented browser failure simulation, and observe status/alert announcements with the screen reader. Confirm the save status is not announced on every keystroke and that error/status wording does not claim cloud storage.

## M-KB-03 — Splitter, outline, tabs and layout preferences

1. Use the splitter (arrows, Shift+arrows, Home/End) and compare with the Editor width slider; reload and confirm layout persists separately from Markdown.
2. Collapse and expand the outline by keyboard; confirm `aria-expanded`, `aria-controls`, focus and content retention.
3. At a narrow viewport, use Edit/Preview/Support tabs with Left/Right/Home/End; confirm active tab, panel visibility, retained textarea content and focus move to the editor after an outline selection.
4. Repeat with Help open, forced colors, reduced motion and 200%/400% actual zoom (also run M-ZOOM-01). Confirm no source loss, no scroll jump that hides the focused element, and no horizontal page scroll for the authoring chrome.

## M-AT-01/02/03 — Screen-reader reviews

These are three separate sessions, not alternatives. Use both browse and focus modes where available.

1. Navigate by headings: one `h1` (`Marp Live`) and logical section headings (Markdown source, Preview, Outline and presenter support, etc.). Check no skipped headings from editor chrome.
2. Navigate by landmarks: banner/header, main, preview/main content and dialogs; names must distinguish navigation regions. Check the reading order of the header controls, editor, preview and support rail.
3. Inspect the textarea name `Markdown source`, spelling language (`lang` from Deck settings), hints (`aria-describedby`), and the save-status live region. Trigger dirty → saving → saved and confirm reasonable, non-spammy announcements. Trigger an error, quota failure and recovery banner; confirm the alert is announced and recoverable.
4. Open File, Advanced, Format, Insert, Templates and Help. Confirm name, role, expanded/selected state, Escape behavior and focus return. Check **Deck settings** and **Convert legacy deck…** dialogs: title/description, field labels/hints/errors, focus containment and restoration.
5. Set a deck with `lang: fr-CA`; confirm the preview document language is exposed as French while the application's English controls remain usable. Check a simple inline formula and its `Math: …` alternative; report whether the TeX wording is understandable and whether a described alternative is needed.
6. Enter Present fullscreen: check announced slide position on navigation (first/last included), that focused buttons/links do not lose their expected key behavior, and Esc restores focus. Exercise the rejected-fullscreen error path if possible (block fullscreen permission); confirm the alert and retry.
7. Trigger the multi-tab conflict, cleared-draft conflict and unload-journal recovery banner in separate tabs. Confirm alert/status roles and that text explains what happened without silently overwriting.
8. Repeat with the exported standalone HTML after M-EXPORT-01. Record exact NVDA/VoiceOver version, browser, OS, mode and any screen-reader speech anomalies; automated axe is not a substitute.

## M-ZOOM-01 — Actual browser zoom at 200% and 400%

1. Start at a 1280 × 1024 viewport with browser zoom 100%. Navigate to the editor with the starter deck.
2. Use browser zoom (Ctrl/Cmd + plus) to 200%, not only a narrow viewport. At 200% confirm all authoring chrome text/controls are readable and operable; no loss of content/functionality; no horizontal page scroll required for authoring chrome.
3. Continue to 400% (the CSS viewport is about 320 px wide). Check the pane switcher/tabs, header wrapping, menus, dialogs, toolbar and bottom controls. Report horizontal scroll for the fixed-aspect slide canvas separately: slide content may require two-dimensional layout under the WCAG 1.4.10 presentation exception; the surrounding header, pane controls and dialogs must still reflow.
4. Repeat in Chrome and Firefox and include one screen-reader/keyboard pass. Record whether focusing a control lets it remain visible.
5. This is distinct from the 320 CSS px automation and from browser/text-only zoom; do not mark it passed from those.

## M-REFLOW-01 — 320 CSS px and text spacing

1. Set a 320 × 720 CSS px viewport with default text size. Check the header, pane tabs, editor, preview, support panel, Help dialog and errors: no page-level horizontal scrolling for editor chrome and no clipped/lost content.
2. Apply the WCAG text-spacing override (line height 1.5×, paragraph spacing 2×, letter spacing 0.12em, word spacing 0.16em) using a local testing stylesheet. Check controls, labels and dialogs remain usable and not clipped.
3. Record the fixed-aspect slide canvas separately; its need for two-dimensional layout is an exception candidate, not a blanket exemption for the rest of the page.
4. Check touch only on a physical device (M-TOUCH-01) and record native pinch zoom, not just viewport resizing.

## M-FC-01 — Real Windows high contrast / forced colors

1. On Windows, enable Settings → Accessibility → Contrast themes (record the theme) and use Chrome/Edge and Firefox.
2. Check text/backgrounds, button boundaries, input borders, disabled controls, links, focus outline, selected outline row, active tab, error banners, status regions, dialog backdrop and the resize handle. The primary button must remain readable and differentiated from its surroundings.
3. Check hover/focus visibility while scrolling and Tab through all header controls, dialogs and preview/presentation controls. Confirm SVG/Mermaid alternatives are not the only representation of meaningful content.
4. Compare with Playwright `forcedColors: active` evidence, but record this as the real OS setting. Note authored slide colours are separate (author responsibility).

## M-PREF-01 — System preference and reduced motion

1. Toggle OS dark/light and confirm the editor theme follows `System`, while authored slide theme/colours do not invert. Switch explicit Light/Dark and reload; preferences persist separately from Markdown.
2. Enable OS Reduce motion and check transitions/animation are removed; page flow and focus remain. Check the same with Playwright `prefers-reduced-motion` only as supporting evidence.
3. Enable Windows/macOS increase contrast or use `prefers-contrast: more`; check text, borders and focus remain legible. Record the OS setting. `forced-colors` (M-FC-01) is a different mode.
4. Record OS/browser versions and actual outcomes; emulation passes are not a substitute for the OS setting.

## M-TOUCH-01 — Physical touch

1. On a phone/tablet, verify native pinch zoom works and the viewport does not disable it. Check the pane tabs, header/menu controls, editor toolbar, dialogs and presentation controls have sufficiently large touch targets (aim 44 × 44 CSS px; WCAG minimum 24 × 24).
2. Try tapping near, not exactly on, controls such as the splitter handle, Previous/Next, Show outline and Help. Confirm no hover-only function is required and no horizontal page scroll occurs at 320 CSS px.
3. Use a Bluetooth keyboard if available for the splitter/tab/sort alternatives. Record device, OS/browser and touch outcome.

## M-PRES-01 — Presentation controls, boundaries and focus

1. From the editor invoke Present fullscreen. Confirm named Previous/Next/Exit controls, position `Slide 1 of N`, `aria-disabled` at boundaries and actual navigation with Enter/Space/Arrow/Home/End/Page keys. Confirm focused links/buttons inside the preview retain their own key behavior and the space bar does not both activate and navigate.
2. Navigate to first/last boundaries and try one past each; slide count and active slide must stay consistent. Toggle the editor theme: slide markup must not be replaced. Exit with Escape and the Exit button; confirm focus returns to Present fullscreen.
3. Deny fullscreen permission or use a browser without the API: confirm the `Fullscreen is unavailable in this browser.` alert is announced and the control can retry (ACC automates the injected rejection; record the real-browser path).
4. Repeat with NVDA/VoiceOver: slide position announcements should occur on real slide changes but not spam on every key up. Check the live region and that inactive slides are not exposed in presentation mode.
5. Open standalone exported HTML directly (M-EXPORT-01) and repeat: Present slides button is keyboard reachable, Next/Previous/Exit work, exit returns focus, and it works without the editor or a server.

## M-REPAIR-01 — Preview/apply/cancel repair and undo

1. Open **Show outline** on a deck with a heading jump, a generic link, an empty image alt and a plain-language phrase. Use **Preview fix** on each. Confirm the named dialog, heading focus, changed-lines before/after diff, Tab order and that Cancel/Escape leaves the source unchanged and returns focus.
2. Heading: confirm the only change is H3 → H2. Apply, confirm editor focus/caret and Undo/Redo. Generic link and image alt: edit the proposal; try empty input and bracket characters to check validation/escaping. Confirm Apply is disabled until a real change, only the intended span changes, and no silent replacement occurs.
3. Apply a fix, wait for “Saved on this device”, reload and confirm it persisted. Then Undo and confirm the exact original source; check Redo. Exercise a finding with no Preview fix (e.g. invalid language) and confirm it gives a suggestion only. Check ignored/restored state and no autosave conflict. Repeat in compact Support tab and at 320px/200% zoom with screen reader.
4. Confirm heuristic text says Preview fix is optional/judgment-based and that an accepted repair is not a conformance claim. Record false positives, ambiguous-range fallbacks, unexpected caret or focus behavior, and observed announcements.

## M-HEUR-01 — Extended heuristics and contrast uncertainty

1. Use the review panel with a generic alt (“photo”), a filename-like alt, a Mermaid fence missing `accTitle`/`accDescr`, a notes-only slide and plain-language phrases. Confirm each shows severity + “Heuristic — needs review” vs “Detected pattern”, explanatory why, suggestion and proper source line. Confirm explicit `![decorative]` is not flagged as missing alt.
2. Create a slide with solid low-contrast colours (e.g. `#222` on `#111`), then one with a gradient background. Confirm the first appears as a sampled contrast warning (ratio and thresholds) and Go to source lands on the slide content. Confirm the gradient produces “Contrast cannot be verified automatically” (uncertainty), never a pass. Check the known starter-deck invert slide is readable after the scoped dark-background fix.
3. Inspect the same content in preview, presentation mode and exported HTML separately; check editor chrome separately. Try gradients, background images, transparency, images behind text and custom CSS: verify uncertainty is visible and no automated “pass” is stated. Use forced colors, dark/enhanced appearance, 320px/200% zoom, keyboard and NVDA/VoiceOver. Record any missed low contrast, false warning or misleading result; no automated result is a WCAG/ATAG guarantee.

## M-AUDIENCE-01 — Audience snapshot window

1. Open a 3-slide deck, set the editor focus to slide 2, then choose the header **Open audience view** action. Confirm a new window uses the base-path `/audience/?session=…#slide=2` URL, shows the appropriate slide/status, has no editor, review, outline or notes text, and still works after reload. Confirm the browser-blocked-pop-up alert separately.
2. With keyboard only: from the initial focused stage use arrow/Page/Home/End; Tab to Show controls and inspect first/last disabled states. Open Slide contents: confirm current item focus/`aria-current`, Escape returns to the trigger, selecting a slide returns focus to the slide iframe. Check Space/Enter don't activate a hidden control accidentally and no keyboard trap exists.
3. Check pointer/touch: tap left/right slide areas and all revealed buttons; verify targets and no accidental text selection. Open Fullscreen and exit via browser/UI/Escape; force a denial if possible and confirm the fallback alert. Check the controls remain reachable/dismissible in fullscreen and on 320px/200% zoom.
4. Change Presentation appearance Original/Light/Dark/enhanced levels, reload and copy the URL into a new same-origin tab. Confirm slide and appearance restore without moving source or exposing editor; confirm invalid hash/slide/appearance falls back visually with a status notice and no console error. Check notes privacy in DOM and in the iframe.
5. Read a slide with NVDA/VoiceOver in the audience window; check status announcements after next/previous from both parent and iframe, TOC dialog reading/focus, fullscreen label, appearance select, and invalid-session error. Check forced colors, reduced motion, high contrast and actual projector rendering. Record browser/AT/version, result and evidence; do not mark pass from axe alone.

## M-REVIEW-01 — Review findings panel

1. Load a deck with a missing `lang`, a generic link, an empty image alt, a non-H1 first heading, a heading jump and an invalid language tag (or construct a representative fixture). Confirm the header **Review** summary is visible without opening support, then open **Review**; verify the Review findings heading, counts, per-slide groups, severity and basis text, and the clean-state disclaimer.
2. Tab through each finding's **Go to source** and **Ignore** button. Confirm focus order, visible focus, status announcements and source navigation (caret line, active slide, editor focus, source unchanged). Check both desktop and the compact **Support** tab at 390px/320px and 200%/400% zoom; check no horizontal page overflow.
3. Ignore a finding: confirm it moves to the local ignored list, focus reaches Restore, the summary/counts update, and reload retains the suppression. Restore it: confirm it returns, focus reaches Ignore, and the source is unchanged. Simulate unavailable localStorage if possible and verify review still works without persistence.
4. Exercise a malformed `title: [broken` front matter. Confirm the error finding says Error/Detected pattern, explains the consequence, links to source, and the disclosure remains usable. Trigger a loading state (slow preview) and inspect its role=status; check the error fallback if review analysis fails.
5. With NVDA/VoiceOver, confirm the review section heading, counts/status, list structure, labels, source-jump focus and ignore/restore announcements. Check forced colors, dark/enhanced contrast and reduced motion. Record false positives (e.g. intentional heading jumps/generic link context) and whether wording is actionable. This is not a pass based on axe.

## M-LAYOUT-01 — Slide layout check, examples and print

1. Load each deck in `docs/examples/`. With `accessible-workshop.md`, open **Advanced → Check slide layout…** and confirm the reading/loading status, labels, dialog name, and that a clean report says no warnings without implying a conformance result.
2. Load `overflow-warning.md`, rerun the check and confirm the overflow finding names the slide, shows measured pixel sizes and a heuristic limit note. Use **Show slide N**: dialog closes, focus/caret moves to the slide, and source text is unchanged. Repeat at 320px, 200%/400% zoom and with actual projector/brightness; check dialog scrolling and focus.
3. Open `custom-theme.md`; verify the scoped style colours/backgrounds in preview, presentation and exported HTML. Use the appearance modes (Light/Dark/Enhanced) and forced colors; record contrast/uncertainty and whether any authored CSS makes geometry reports misleading. Check the three built-in-theme screenshots against actual rendering.
4. Print the exported custom-theme HTML (or use browser print preview) in Chrome/Firefox. Confirm **Present slides** and the presentation control bar are absent, slide content is not clipped, and page breaks/pagination are sensible; this is a print-media check, not a PDF/handout conformance claim (#14 remains).
5. With NVDA/VoiceOver, check dialog heading/status/finding/navigate button and focus restoration. Check the six screenshot states in `readability-and-examples.md` for forced colors, narrow/reduced motion and built-in/custom themes. Record platform/browser/AT/version, result and any geometry false positive/negative; never treat no warnings as accessibility success.

## M-DESIGN-01 — Deck design dialog and template menu

1. Open **File → Deck design…**. Confirm the dialog is named, focus moves to the Theme select, all fields have labels/hints, and the native selects expose theme names from the Marp renderer plus the selected theme's size presets and theme-default/on/off slide numbering.
2. Change theme, size and slide numbers one at a time. Confirm the changed-lines preview updates, Apply is disabled with no change, and Cancel/Escape restores focus to the File summary without editing source. Inspect the preview at 320px and 200%/400% zoom; check scrollable dialog content and escaped labels.
3. Apply: confirm source changes only in front-matter fields, unknown YAML/comments/body are preserved, deck preview updates, Undo restores the exact prior source and Redo reapplies. Reload and check the setting persists. Try malformed YAML: an alert must explain the refusal and the dialog must not open or change source.
4. Open the Templates menu with keyboard. Confirm arrow/Home/End navigation, Escape returning to summary, visible scrolling if needed, and all names including Title, Section heading, Standard content, Text + image, Two-column layout, Comparison table, Quote, Callout, Chart or diagram, Code example, Math example, References and Closing. Insert Quote/Chart, confirm selection/caret and one-step undo.
5. With NVDA/VoiceOver, confirm dialog label/description, field changes, template buttons and status. Inspect disabled/enabled Apply announcements, preview diff text and no focus lost to background. Record unknown custom CSS/theme behavior and any wording gaps.

## M-THEME-01 — Local theme import, persistence and CSS export

Use the shared MIT-licensed [theme fixture](../tests/fixtures/compatibility/project/theme.css) or your own self-contained Marp theme CSS with `@theme`, `@author`, `@license`, `@size` and `@import "default"`.

1. Open **File → Deck design…** and inspect the **Local themes** fieldset. Confirm the file input has a visible label and format/limit hints, the empty state is explicit, and no local themes are listed in a fresh context.
2. Import a valid CSS theme. Confirm the polite status, the listed name/dimensions/size presets/imports, declared author and license, and any missing-provenance warnings. Confirm the Theme picker marks it `(local)`. With NVDA/VoiceOver, verify the fieldset/list names, labels, status and button names.
3. Import a blocked theme containing remote CSS/font URLs or unsafe CSS. Confirm the specific error is announced, associated with the file input, and cleared after a valid file is imported. Confirm no local theme is added.
4. Select the local theme and apply the design. Confirm preview content and size presets use it, only front matter changes, Undo/Redo work, and authored source is not silently rewritten. Reload: confirm the theme is still available, preview renders it, and any stored-theme warning is understandable.
5. Open an audience window (and a presenter window if testing that path) and confirm the persisted theme applies without console/network errors. Remove the theme: confirm focus moves to the next remove button or import input, status is announced, front matter keeps its theme name, and the preview uses the fallback. Reload and confirm removal persisted and the fallback remains.
6. Choose **Save CSS** on the registered theme. Confirm the filename is safe and identifiable, the downloaded file is byte-for-byte the imported CSS, and re-importing it succeeds. Use the theme's author/license metadata to verify provenance is visible.
7. Check keyboard-only operation, 320 CSS px reflow, 200%/400% browser zoom, dark and forced-colors modes, and reduced motion. Confirm blocked CSS makes no network request and local asset references are clearly rejected by this slice. Record commit + revision, OS/browser/AT versions, exact steps and screenshots.

## M-PROJECT-01 — Authoring project export and standard-tool handoff

Use a deck containing a local theme with a relative image/font asset, a referenced relative Markdown image, labelled notes/resources/script and an unlabelled comment sentinel. The [theme-assets fixture](../tests/fixtures/compatibility/theme-assets/deck.md) supplies the theme asset; the shared project fixture plus the MIT theme and SVG is another starting point after adding a private sentinel.

1. Open **File → Save authoring project…**. Confirm the dialog is named, focus moves to its heading, the privacy warning identifies exact source/private notes, the consent checkbox starts unchecked and the Save button is disabled. Inspect keyboard order, 320 CSS px reflow, 200%/400% browser zoom, dark and forced-colors modes.
2. Import a self-contained local theme in **Deck design** (a standalone theme with a relative asset should show an understandable rejection), or use a project imported through the next scenario. Return to the authoring-project dialog and select a referenced Markdown image by basename; when a current project asset set exists, confirm the dialog reports that its stored assets will be included automatically. Without consent, confirm Save stays disabled.
3. Open the ZIP with an OS archive tool. Confirm `deck.md` is byte-for-byte the editor source (including BOM/CRLF, notes and comments), the theme CSS is exact and still contains its original relative `url()`, the theme and Markdown assets are at their referenced relative paths, and `.marprc.yml`, `README.md`, `manifest.json` and `.vscode/settings.json` contain the expected safe config, commands, hashes, theme paths and privacy warning. For a preserved root-level theme, confirm `.marprc.yml` lists explicit `themeSet` paths rather than `./themes`. Confirm no Markdown or theme CSS was rewritten and the editor source/undo history did not change.
4. Select an unsupported file (for example `.js`) and an oversized asset if practical. Confirm the alert is announced, the source is unchanged, and a valid selection can recover. Omit a referenced Markdown or theme asset and confirm the status and manifest report it as not included; confirm the missing theme asset does not trigger a network request.
5. Extract the archive to a trusted local folder. Check `npx @marp-team/marp-cli@4.5.1 --version`: without a local install it normally reports the CLI's bundled Core 4.x engine (a fresh resolution may report 4.4.1). Follow the generated README's v5 note and the [v5 migration CLI steps](marp-v5-migration.md#cli-and-vs-code-handoff) to install the pinned local Core 5.1.0 + Shiki/MathJax peers, add `marp-live-engine.mjs`, and run `npx --yes @marp-team/marp-cli@4.5.1 --engine ./marp-live-engine.mjs -- deck.md`. Confirm the banner reports user-installed Core 5.1.0, `.marprc.yml` auto-loaded the theme without `--theme-set`, the local theme, Markdown image and theme `url()` asset resolve relative to the theme CSS, and the output has Shiki `.marp-shiki` markup, labelled `.MathJax` containers and preserved Mermaid source. For a root-level theme, confirm the explicit `themeSet` list is accepted. Then compare with the default pinned command (bundled v4) and test the `--no-config-file --theme-set ./themes` fallback (or pass the explicit theme paths when not under `themes/`). Run the PDF command with `--allow-local-files` (and `--engine` for v5) if using browser conversion; confirm slide count/order and image/theme asset resolution, and watch for network requests. Record exact CLI/Core versions and any fidelity difference; do not infer a VS Code pass.
6. If available, open the extracted folder in VS Code with Marp for VS Code and confirm it reads `.vscode/settings.json` and shows the local theme, its relative asset and the Markdown image. **Do not infer a VS Code pass from CLI results**; record it separately or mark it untested.
7. Review the optional [GitHub Pages handoff](github-pages-handoff.md) and copyable [workflow template](examples/github-pages.yml). If you actually publish, use only a reviewed public `public/` folder from the audience HTML or public offline bundle; never publish the authoring archive or a CLI build from the private deck. Enable **Settings → Pages → GitHub Actions**, run the workflow, and confirm its validation refuses an authoring-project manifest, authoring config or `public/speaker/` if tested. Open the repository-subpath URL and confirm the slides, presentation controls and assets work and no private notes/scripts appear. Record commit + revision, workflow run URL, versions, steps, artifacts and screenshots; do not treat a publication check as an assistive-technology pass.

## M-PROJECT-02 — Authoring project import preview, assets and apply

Use a project ZIP exported from the previous scenario (local theme + relative theme asset + referenced relative Markdown image), plus an asset-free project with a local theme.

1. Start with a different deck. Choose **File → Open authoring project (.zip)…** and select the asset-bearing archive. Confirm the dialog is named, focus moves to its heading, the archive summary/source preview is readable, local themes and both Markdown/theme assets are listed (with no missing-theme-asset warning), warnings are listed and Apply is available. Nothing changes before Apply.
2. With NVDA/VoiceOver, inspect the heading, source preview group and asset/theme/warning lists. Check keyboard-only operation, 320 CSS px reflow, 200%/400% browser zoom, dark and forced-colors modes. Confirm the archive on disk and editor source are unchanged while previewing.
3. Apply. Confirm the source is inserted **byte-for-byte** with relative image paths intact, the local theme registers, the previous draft has a recovery copy, and Undo/Redo work. Confirm the Markdown image and theme background both render in the preview while the editor/source and registered CSS still contain relative paths (the data URLs are render-only).
4. Reload and confirm the source, theme, Markdown image and theme asset still render. Open an audience window and a presenter window; confirm the image, theme background and other theme asset load there too. Export standalone audience HTML and a handout/bundle if desired; confirm the theme background and Markdown image remain embedded and no relative missing-file request occurs. Then open **File → Save authoring project…**, confirm the stored-project-asset count note, save without reselecting files, and confirm the exported archive keeps the exact theme CSS and relative theme asset plus the Markdown image.
5. Open **Advanced → Manage project assets…** and inspect the dialog with keyboard and a screen reader: headings/status/error announcements, each row's creation time, asset count/size, paths, current/session retention labels and accessible Delete names. Run an axe scan, then test 320 CSS px reflow, 200%/400% zoom, dark and forced-colors modes. Use **Refresh list**. Open **Delete…** for a session-referenced set: verify the confirmation explains current/session effects, that Cancel returns focus to the Delete button, then delete and verify the stored count, status and saved-session reference are cleared. Delete the current set: verify the pointer is cleared, the list updates to an empty state, the preview stops loading its project assets, and Markdown/theme CSS are unchanged. Close the manager and confirm focus returns to **Advanced**. Then use **Advanced → Clear all local data…** and confirm the current pointer, IndexedDB asset sets and saved sessions are removed with no unrelated origin data deleted.
6. Open an asset-free project archive. Confirm exact source is inserted and a local theme registers. Re-import a project with identical theme CSS and confirm reuse; if a different theme of the same name exists, confirm the error is understandable and no unrelated theme/source changes occur.
7. Use **File → Open authoring project folder…** and select a folder containing `deck.md`, theme CSS with a relative theme asset, a Markdown image and `assets/`. Confirm the preview/apply path works, the theme background and Markdown image render without rewriting Markdown or theme CSS; if the folder also contains `.git`, `node_modules`, `.js` or `.html` files, confirm they are not read/imported. Check browser support/failure behavior for the directory picker.
8. If practical, try a standard deflated ZIP, a non-ZIP file, a missing/ambiguous deck, duplicate/traversal paths, a remote CSS theme and a theme whose relative asset is missing from the archive. Confirm missing theme assets are rejected with a specific announcement, other errors leave the dialog/editor usable, and the source is unchanged. If browser storage is unavailable, confirm the session-only warning is understandable; also check a theme asset after clearing its asset set (it should render inert, not fetch). Record commit + revision, versions, exact steps and artifacts.

## M-APPEAR-01 — Presentation appearance with assistive technology and a projector

1. Enter Present fullscreen and Tab to **Presentation appearance**. Confirm the accessible name, role, the five options (Original; Light; Light — enhanced contrast (AAA target); Dark; Dark — enhanced contrast (AAA target)), and that the value starts Original. Change it using native keyboard controls and again with touch; confirm the slide position and focus are preserved and the change is immediate.
2. Create a solid low-contrast slide and check the visible default warning above the workspace before opening Review; confirm Present fullscreen gets the warning as its accessible description and **Open Review findings** lands on the detailed finding. Use a clean deck to confirm no warning, then a gradient to confirm the uncertainty warning. Run through the Light, Light enhanced, Dark and Dark enhanced modes on a heading/body/link/slide, table, code block, blockquote, image, Mermaid and math slide. Check with actual room light/projector for legibility, clipping and colour-only meaning. Also check `prefers-contrast`/forced colors and reduced-motion settings; forced colors should remain authoritative.
3. Compare **Editor theme** changes: they affect the workspace chrome, not the runtime slide palette. Switch editor theme and confirm runtime selection remains; change authored `theme`/`style` in a fresh source and confirm appearance remains separate. Check the exact #23 gradient example: Marp's `backgroundColor` directive can mask the `style` gradient in Original (see `presentation-appearance.md`).
4. Use a slide with `![bg]` background image. Confirm the media keeps its colour and is not inverted. Record whether its authored colours remain readable in the chosen mode; the override deliberately excludes these slides.
5. Exit and re-enter presentation: the explicit choice stays for this page. Reload the page: it resets to Original. Export audience HTML while a mode is selected and open it: it starts Original and its own selector works without the editor. Source text and undo state must be unchanged by all of this.
6. Record the actual projector/brightness, OS/browser/AT versions, chosen mode, slide samples and any contrast or media limitation. Read [presentation appearance](presentation-appearance.md) for guidance. No pass is claimed from the computed contrast samples alone.

## M-DRAFT-01 — Drafts, errors, recovery and multi-tab with AT

1. Type and check the polite save-status announcements (`dirty` → `saving` → `saved`) and that a saved reload does not warn. Trigger an error/quota path and confirm text/alert, Retry save/Export, and that the text remains.
2. Reload immediately after typing; confirm the recovery banner/status is announced, source is restored, and Save now works. Try Save now while dirty.
3. Open two tabs with the same draft; save in tab one and observe the conflict in tab two. Check the alert, Load latest/Keep copy/Export options and focus. In another run clear local data in tab one; confirm the cleared-tab choices do not resurrect text without choosing Keep.
4. Create a replacement (new/reset/import), then deny/fail the restore write if your test harness permits; confirm the current draft and recovery banner remain. Dismiss and restore with keyboard/screen reader; confirm focus restoration and no lost source.
5. Confirm no status is announced redundantly on every keystroke and no dialog opens/moves focus unexpectedly.

## M-TOOLS-01 — Deck settings, toolbar, migration and support

1. Open Deck settings; inspect field labels, hint, language list, error focus and validation. Save via keyboard; inspect undo and persistence. Check description of the spellcheck toggle vs deck language.
2. Traverse toolbar menus with arrow keys. Insert every Format/Insert/Templates type; confirm selection/caret behavior, live support sections and one-step Undo.
3. With a legacy deck, inspect warning list, counts, line diff and button order; Cancel/escape returns focus without changing draft; Export converted Markdown works; Apply is explicitly chosen and leaves a recovery copy.
4. Check Support panel headings (Speaker notes, Resources, Script), empty states and announcements after selection. Toggle Show/Hide outline and narrow Support tab with keyboard and screen reader.
5. Repeat with 200%/400% zoom (M-ZOOM-01), forced colors (M-FC-01) and voice input if available. Report dialog/menu focus traps, clipped text or ambiguous labels.

## M-EXPORT-01 — Standalone exported HTML and authored content

1. Export audience HTML from a representative deck (headings, link, image alt, labelled code, table, math, Mermaid with accTitle/accDescr, title/closing template). Open the `.html` file directly, with network unavailable; confirm slide navigation, Present slides, Escape/Exit and focus restoration work without the editor. Confirm speaker-note/resource/script sentinels are absent from the downloaded HTML, navigation and page payload. Inspect a code block and a math expression in the exported file: v5 Shiki markup (`pre.shiki.marp-shiki`) and one labelled `.MathJax` container per expression should survive the export.
2. Configure `lang: fr-CA`; verify the exported document `lang` is `fr-CA` (automated `ACC`/unit asserts). Open **Handout and notes…**, confirm all speaker material is unchecked, then preview/save the handout and read its semantic headings, contents links, links/images and print button with a screen reader. Opt in to notes/resources/script one at a time and confirm only selected content is exported; test both One slide per page and Four slides per page in Print or save as PDF on paper/with actual AT, including 16:9/4:3 slides, a long note, a table, code/math/diagram, missing image and grayscale output, and record limits. Check Markdown export is exact while audience HTML/handout without opt-in excludes private sentinels. Open the downloaded ZIP with an OS archive tool, verify its public/speaker manifest entries, checksum/size sanity and unbundled remote URLs; test selected local image rewriting and no-network behavior. Recommend no ODP/PPTX claim unless actual conversion and accessibility review were performed. Read the slides with NVDA/VoiceOver and confirm heading order, alt labels, table headers, math alternative, Mermaid description and logical order. Check keyboard focus and zoom at 200%/400%.
3. Do not treat axe on a synthetic fixture as proof for author-content colors, complex diagrams, external images or font choice. Record authored content concerns separately; author guidance is in [presentation accessibility](presentation-accessibility.md).



## Gaps that remain after the automated suite

- Actual screen-reader speech/quality on NVDA (Firefox and Chrome) and VoiceOver/Safari is **not verified**.
- Actual 200%/400% browser zoom, OS zoom/magnification and text-spacing overrides are **not verified**.
- Real Windows Contrast Themes, physical touch and user font/contrast preferences are **not verified**.
- Authored-slide contrast and semantics, complex Mermaid explanations, authored external media and exported-file accessibility are author/content review topics, not established by the editor axe run.
- ATAG Part B diagnostics/checking, template accessibility identification, repair assistance and tutorial/index are future work in #11 and #24.

When a session is completed, replace the relevant `Not executed` row with the date/commit/platform/browser/AT versions and result, and link the evidence artifact. Until then the baseline must not report these as passed.

## Gaps that remain after the automated suite

- Actual screen-reader speech/quality on NVDA (Firefox and Chrome) and VoiceOver/Safari is **not verified**.
- Actual 200%/400% browser zoom, OS zoom/magnification and text-spacing overrides are **not verified**.
- Real Windows Contrast Themes, physical touch and user font/contrast preferences are **not verified**.
- Authored-slide contrast and semantics, complex Mermaid explanations, authored external media and exported-file accessibility are author/content review topics, not established by the editor axe run.
- ATAG Part B diagnostics/checking, template accessibility identification, repair assistance and tutorial/index are future work in #11 and #24.

When a session is completed, replace the relevant `Not executed` row with the date/commit/platform/browser/AT versions and result, and link the evidence artifact. Until then the baseline must not report these as passed.

## M-PRESENTER-01 — Presenter synchronization, timer and layout

1. Open a deck with labelled notes/resources/script, several slide headings and a `durationMinutes` value. Choose the header **Open presenter view** action in Chrome/Firefox, confirm a new `/presenter/` window opens under the base path with the titled current/next native previews, support text, outline and timer. Verify the audience window from its **Open audience window** button never exposes notes/resources/script in its DOM, URL or messages.
2. With both windows open, add a second session by using the header **Open presenter view** action again. Navigate in each pair and confirm only the same session moves; check no screen steals focus. Close/reopen an audience window and confirm it reconnects to the current slide/appearance. Block pop-ups and confirm the presenter's alert names the blocked audience window.
3. Keyboard: Tab through header actions, appearance select, lock, panel Move up/Move down, Minimize/Restore, Wider/Narrower, outline, timer actions and checkbox; confirm logical order, visible focus, no trap in the preview iframe and focus stays on the moved/minimized panel control. Test repeated reordering, reset layout and the lock toggle. At 390 px and 200%/400% zoom confirm no lost controls; browser zoom must not distort slide geometry.
4. Timer: test manual start/pause/reset, ±1 minute, slide-1 → slide-2 auto-start (only when enabled), resuming after pause, a time-up boundary and the pacing labels. Confirm remaining/elapsed/progress are readable and only the short pacing band (not every tick) is a live update; check with reduced motion and forced colors. Do not mark this from the automated clock/emulation tests.
5. With NVDA/VoiceOver, inspect `Slide N of M — title` status, timer progress bar names/values, outline `aria-current`, panel disclosure/pressed state, notes heading order and timer announcement. Repeat in forced colors with a physical display/projector, keyboard-only and pointer/touch. Record browser/AT versions, exact viewport/zoom, commit and evidence; note any arbitrary authored slide contrast limits separately.

## M-MARPV5-01 — Marp Core v5 math labels, Shiki code and CLI handoff

Use a deck with a language-labelled code fence (for example `js`), inline and display math, and a labelled Mermaid diagram (`accTitle:`/`accDescr:`), plus a slide with only Mermaid, unlabelled code or indented code. Start from the deployed revision or `BASE_URL=/marp-live/ pnpm preview` after `pnpm build`.

1. On a fresh profile with the starter (no labelled code), open DevTools Network. Confirm the `shiki-*.js` chunk is not requested for the starter, Mermaid-only, math-only, unlabelled or indented-code states. Add a labelled `js` fence: confirm one additional lazy Shiki request loads the chunk and the preview shows `pre.shiki.marp-shiki` token markup. Reload the code deck and record whether the chunk is requested only when the deck renders. The automated Chromium test covers this request contract; record the exact chunk names, sizes and timings you observe.
2. With NVDA/VoiceOver, read the math slide. Each authored expression should be exposed once through its `.MathJax` container with the source expression in its accessible name. Confirm internal SVG fragments are not announced separately. Check reading order, copying and 200%/400% zoom; report any awkward speech or missing context. Automated tests prove only the `role="img"`, `aria-label="Math: <source>"` and `aria-hidden` markup.
3. Inspect a labelled code fence in light, dark, enhanced-contrast and real forced-colors modes. Check a custom/local theme that sets `--marp-shiki-*` variables. Confirm token contrast, line wrapping/copying, readable fallback if a theme still uses only `.hljs-*` selectors, and no clipped code. Check the code deck at 200%/400% zoom and with reduced motion.
4. On a mixed code + Mermaid slide, confirm the diagram is an `<img>` with an accessible name from `accTitle`/`accDescr` (or its source fallback), that selecting/copying the code still gives the authored text, and that a Mermaid-only deck does not load Shiki. Check multiple diagrams, forced colors and zoom.
5. Export audience HTML and a handout from the same deck. Open them offline and confirm Shiki token markup, one MathJax container label per expression and the Mermaid alternative survive; confirm no remote request is made and no speaker/private notes appear. Print/save as PDF and inspect code, math and diagram pages separately.
6. For CLI handoff, use an authoring-project export on a machine where CLI 4.5.1 normally uses a Core 4.x engine. Confirm the README's version note; follow the [v5 migration CLI steps](marp-v5-migration.md#cli-and-vs-code-handoff) or [project handoff](project-interchange.md#marp-core-v5-and-the-cli) to install the pinned local peers and functional engine. Confirm `npx --yes @marp-team/marp-cli@4.5.1 --version` reports user-installed Core 5.1.0, `.marprc.yml` auto-loads, Shiki/MathJax markup appears and Mermaid remains source. Compare with the default bundled-v4 command and with the local Core installed without `--engine` (Core `full` / possible Pele error). Check VS Code separately; do not infer it from CLI.
7. Record commit + revision, OS, browser, AT, Node, pnpm, CLI and Core versions, exact network entries, sample tokens, any failure and the evidence artifact path. Keep this row **Not executed** until a real session is run.
