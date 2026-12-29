# Repair preview and broader editorial heuristics (Phase 3.5 / #11)

Snapshot: 28 December 2026, on top of merged #34 (`c2f4aa4`). This slice adds explicit preview→accept/cancel repairs and broader editorial heuristics. A clean report or an accepted suggestion is never a WCAG/ATAG conformance claim.

![Preview suggested fix dialog with before/after diff](screenshots/review-repair-preview.png)

## Repair flow

A finding gets **Preview fix** only when the review engine can identify an unambiguous source range:

| Rule | Default proposal | Editable? | Source replaced |
| --- | --- | --- | --- |
| Heading order: non-H1 first heading or level jump | Change the heading marker to H1 (first heading) or the intervening level (e.g. H4 → H2) | No | Leading `#` characters only |
| Generic link text | A URL-derived phrase such as “Read the guide” | Yes | Link text inside `[]` only |
| Missing image alt | Empty — the author must write it | Yes | Empty alt between `![]` |
| Plain-language phrase (finite local list) | Case-preserving shorter phrase | No | Matched phrase only |

**Preview fix** opens a named native dialog. It repeats the finding title, why and suggestion; for editable rows it has a labelled text field (with accessible help and validation) and starts at the finding-specific proposal. It shows the changed Markdown lines as a before/after diff (`- old`, `+ new`) and says that surrounding source is unchanged. **Apply fix** is disabled until a real, non-empty source change exists. Cancel or Escape closes without editing and returns focus to the launch button. Opening focuses the dialog heading.

Applying is one atomic history entry: the previous snapshot is pushed, typing coalescing is reset, the new source is applied with the caret at the end of the replacement and the editor receives focus. Undo restores the exact prior source; Redo reapplies. Autosave then saves the new draft normally; a browser test waits for “Saved on this device”, reloads and confirms the repaired source. The repair uses the existing undo log as a dedicated transaction rather than sharing a typing group or introducing a parallel undo history. It never changes a source automatically.

### Safety boundaries

- If the raw source occurrence cannot be found **uniquely**, or the edit cannot be represented as a safe range, the review panel still gives its suggestion but does not offer Preview fix. We do not guess a range.
- Link/image label input is trimmed and bracket/backslash-escaped before insertion (`reviewRepairReplacement`). Invalid/empty input shows a role=alert validation message and disables Apply.
- Invalid ranges and empty replacements return null from `reviewRepairCandidate`; the dialog never applies them.
- Heading repair changes only the ATX marker on the mapped heading line; link repair changes only the label between brackets; plain-language replacement changes the matched phrase only. No renderer or second Markdown dialect is introduced.
- The preview is a proposed edit. If the heuristic is wrong, choose Cancel; if after applying it changes your mind, use Undo. Ignore only suppresses the finding locally and does not edit source.
- No AI, network, spelling service or new dependency is added. Existing browser spellcheck remains a separate preference. Plain-language suggestions are a small fixed local phrase list, not a general grammar or readability certification.

No repair is offered for malformed YAML, missing/invalid language, generic-alt, diagram-description, notes-only or contrast findings; these require specific author content, not a safe automatic replacement.

## Broader heuristics added

| Rule | Basis & severity | Detection | Limits |
| --- | --- | --- | --- |
| Image alt may be too generic | Heuristic / Warning | Non-empty alt is an exact generic term (e.g. image, photo, picture, diagram, chart, screenshot, logo) or repeats a filename/stem. | A present alt attribute is not proof of usefulness; legitimate short alternatives exist. Intentional cases can be ignored. |
| Mermaid diagram missing accessible title/description | Detected / Warning | A Marp Mermaid fence lacks plain `accTitle:` and/or `accDescr:` lines. | Detects presence only. The app falls back to raw code/generic image naming if missing, but cannot judge whether the description is meaningful. |
| Slide has notes but no visible content | Heuristic / Warning | A slide has speaker-note text but no visible Markdown content token. | A deliberate blank/pause slide is valid; check whether essential information is hidden from the audience. |
| Plain-language phrase | Heuristic / Warning | Fixed local phrase list (e.g. “in order to”, “due to the fact that”, “utilize”, “prior to”). | Optional style tip, not an accessibility error. Context matters and many words are not covered. |
| Rendered text contrast | Heuristic / Warning | Authored slide DOM only: computed foreground/background colour ratio for sampled visible text nodes; 4.5:1 normal, 3:1 large text (24px, or 18.66px bold) using the WCAG ratio formula. | A sampled computed-style signal, not a conformance result. It excludes SVG/MathJax text. Gradients, background images, opacity, pseudo-element backgrounds and unsupported colour syntax become explicit uncertainty warnings rather than a pass. |
| Contrast cannot be verified automatically | Heuristic / Warning (uncertainty) | A sampled text node inherits a gradient/image/translucent/no-solid background or unsupported computed colour. | This is uncertainty; it is never a pass. Manual review is required. |

**Contrast scope is deliberately separate.** The contrast sampling runs only on authored slide text in the iframe. Editor chrome contrast was evaluated separately in the workspace/appearance evidence. Report, presentation appearance and exported HTML are distinct contexts; a preview sample is not proof for all three. A gradient or image background must not be reported as a pass. `contrast.ts` holds the pure ratio/comparison helpers and the `contrastFindings` conversion; the iframe only sends measured samples, with no external request.

The new sampling surfaced a real starter-deck issue: the `_class: invert` slide had near-white text on the light global `backgroundColor` (about 1.0–1.8:1). I added a scoped `section.invert` dark background in the starter style; a browser regression now waits for slide 4 and checks no low-contrast or uncertainty finding. This is a content/style fix, not a change to Marp's renderer.

## Evidence

- `src/lib/__tests__/contrast.test.ts`: ratio formula values, low-contrast finding text/line/threshold, gradient uncertainty and payload validation.
- `src/lib/__tests__/review-rules.test.ts`: extra heuristics, source repair ranges for heading/link/image/plain-language, bracket escaping and invalid-target guards.
- `tests/browser/review-panel.spec.ts`: heading preview/cancel/apply/undo/redo + autosave/reload, editable link-text validation and apply, editable alt input, rendered low-contrast + heading source line, gradient uncertainty, native-starter clean-review regression.
- At the 3.5 snapshot: **98 unit / 79 browser tests**; after the 4A audience slice: **104 / 84**. Current totals after the Phase 4B and heading-order follow-up are **137 / 100**. Lint/type, base-path build, audit and the unchanged 1.30 MB budget pass.
- Manual ledger: **M-REPAIR-01** and **M-HEUR-01 — Not executed**. Actual screen-reader/zoom/forced-colors/print review remains outstanding. The review is not an accessibility guarantee.

## Still manual / deferred

Reading order and overlap remain manual (geometry only reports boxes/density). Contrast over images/gradients/custom CSS remains explicitly uncertain. Spoken-math quality, alt/diagram-description quality, language-sensitive spelling and broad plain-language advice are not solved by this finite rule set. Template thumbnails/live preview, optional local QR, custom-theme import review, print handout/PDF design and audience/presenter sync remain separate work (#9/#12/#14/#16). #11 stays open until manual acceptance evidence exists.
