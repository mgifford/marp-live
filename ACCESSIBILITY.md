# Accessibility guide for Marp Live authors and reviewers

Marp Live is a local-first, browser-based Marp Markdown authoring workspace. Our target is **WCAG 2.2 Level AA** for the authoring workspace and for content authors produce, with **ATAG 2.0** used to review authoring support. This is a target, not a claim that every criterion has been met. Scoped evidence, gaps and status live in [the ATAG/WCAG baseline](docs/ATAG.md); the live test matrix and results are in [the manual ledger](docs/accessibility-manual-tests.md).

Accessibility is not a single checklist result. Automated review catches some source and rendered-style patterns. People still have to judge whether alternatives are meaningful, whether reading order makes sense, and whether a slide works in the real presentation context.

## Author checklist

### Before writing

- [ ] Set the deck language in **File → Deck settings…** or front matter, using a real BCP 47 tag such as `lang: en-CA`. `lang` missing or invalid is shown in **Review findings**.
- [ ] Choose a theme and test its actual text/background contrast. The separate **Advanced → Check slide layout…** dialog measures rendered slide geometry; **Review findings** samples rendered text contrast where the background is solid.
- [ ] Remember that theme and author `style` CSS are rendered inside the sandbox. Use CSS you trust; review its contrast and reading order manually.

### Slide structure and wording

- [ ] Give each slide a clear heading. Use real Markdown heading levels (not bold text used as a heading). Start the deck’s first heading at H1 and avoid jumping more than one level deeper across the deck; upward jumps that close a subsection are fine. The review panel flags these as heuristics, not failures.
- [ ] Markdown needs a space after the hashes: `## Heading`, not `##Heading`. Without it the line is ordinary paragraph text, not a heading; the review panel does not promote or repair it.
- [ ] Use real Markdown lists and tables rather than typing bullet characters in paragraphs. Check table header semantics and keep one idea per slide.
- [ ] Keep essential information on the slide itself. Speaker notes are presenter support; a slide with notes but no visible content is flagged as a possible notes-only problem.
- [ ] Prefer plain, direct wording. The review panel includes a small optional local phrase list (for example “in order to” → “to”); it is not a grammar checker and makes no spelling or language-quality guarantee.
- [ ] Use heading text, labels and wording to convey meaning; never rely on colour, position, shape or an emoji alone.

### Images and diagrams

- [ ] Give every informative image alt text that explains **what the image contributes**, not just its type or filename. The review warns about empty alt and generic values such as “photo” or “diagram”.
- [ ] If an image is purely decorative, explicitly write `![decorative](https://example.com/image.png)` or `![decorative: short reason](https://example.com/image.png)`. Empty alt is not silently treated as decorative. A present alt value is not proof of a good alternative.
- [ ] For Mermaid diagrams add `accTitle: …` and `accDescr: …` plain lines inside the fence. The generated SVG can use these for its accessible name; missing them is flagged. Also explain complex diagrams in the slide text or speaker notes.
- [ ] MathJax gets an aria-label derived from the TeX source. That is not a curated spoken-math description; inspect complex notation and provide a plain-language explanation where needed.
- [ ] Check alt text, diagram descriptions and captions with a real person or screen-reader session when the content matters. Automated presence checks cannot judge adequacy.

### Links and references

- [ ] Name the destination or action in link text (“Read the workshop guide”, not “click here” or “here”).
- [ ] Check links in context; a review heuristic may flag wording that is acceptable in your specific context. Ignore a false positive locally if it is intentional, but do not hide a real problem.
- [ ] Provide visible references for a printed handout; link-URL disclosure and print pagination remain future #14 work.

### Before presenting or sharing

- [ ] Use **Review findings** in the support pane. Treat **Detected pattern** and **Heuristic — needs review** differently. Ignore only after judging intent; Restore is always available on this device.
- [ ] Use **Advanced → Check slide layout…** for the rendered-geometry overflow/near-edge heuristic. It never shrinks or clips content automatically.
- [ ] Read the contrast result carefully. A contrast warning is a sampled computed-style heuristic. Gradients, background images, transparency and custom CSS produce **uncertainty**, not a pass. The editor chrome is evaluated separately from authored slide text.
- [ ] Inspect the preview, presentation mode **and** exported HTML. The authoring workspace is not the same accessibility context as a projected slide. Check actual 200%/400% zoom, 320px layout, dark and forced-colors modes, reduced motion, touch and keyboard paths from the manual ledger.
- [ ] With a screen reader, listen to the workflow: outline/Review findings navigation, source jumps, dialog labels/status, repair previews, recovery messages, presentation controls and export. Automated axe scans are only an indicator.
- [ ] For important decks, get a human review of meaning, reading order, caption/diagram usefulness, visual contrast in the actual room, and plain-language clarity.

## In-app review and repair

Use the header **Review** summary (or **Show outline**) and read **Review findings** at the top of the support pane. It reports deck-wide and per-slide counts with written severity and basis labels (never colour alone), an explanation, a suggestion, and **Go to source**.

**Preview fix** appears only when a rule can point to a unique, safe source range:

| Finding | Proposed repair | Human judgment needed |
| --- | --- | --- |
| First heading isn’t H1 or a heading jumps to a deeper level | Change only the leading hashes to H1 or the intervening level | The heading may be intentional or part of a larger hierarchy; preview and judge it. |
| Generic link text | Replace only the words inside the link brackets with a URL-derived suggestion you can edit | The destination or page title may be clearer. |
| Image has no alt text | Fill the empty brackets with text you write | This cannot invent a meaningful alternative. |
| Optional plain-language phrase | Replace that phrase with a shorter form | Check the sentence still means the same thing. |

The preview dialog shows a before/after Markdown line diff, lets you edit text where author input is required, and leaves **Apply fix** disabled until the source actually changes. Cancel or Escape leaves the deck unchanged and returns focus. Apply makes one undoable source edit, focuses the edited text and is autosaved as normal; Undo restores the previous source. The dialog never silently rewrites content. When a source range is ambiguous, the panel gives the suggestion without a Preview fix button.

No repair is offered for malformed YAML, missing/invalid language, alt-quality heuristics, Mermaid labels, notes-only slides or contrast uncertainty: those need author judgment or broader changes. Details and limitations are in [repair and editorial aid](docs/repair-and-editorial.md).

## What is automated and what is not

- **Automated evidence:** lint/type checks, Marp-token review rules, repair-source unit tests, browser keyboard/focus/axe tests, rendered geometry and contrast sampling, exported-template checks and production verification.
- **Not proven by automation:** whether text is meaningful, whether alt text and diagram descriptions are adequate, reading order, full contrast over gradients/images/custom CSS, spoken math, real screen-reader announcements, actual zoom/reflow, touch, forced-colors and projector conditions.
- **No conformance claim.** A clean review means none of the implemented checks fired; it does not mean the deck meets WCAG. A warning does not automatically mean a WCAG failure either. Record results and uncertainty in the manual ledger.

## Reproduce the automated gate

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm type-check && pnpm exec vitest run
BASE_URL=/marp-live/ pnpm build
BASE_URL=/marp-live/ pnpm test:browser
BASE_URL=/marp-live/ pnpm measure --check
pnpm audit --audit-level high
pnpm sbom
```

The browser suite is headless and runs in the locked Playwright browser/version described in [dependency security](docs/dependency-security.md). Manual checks are tracked as **Not executed** until someone records browser, assistive technology, platform, result and date in [the manual ledger](docs/accessibility-manual-tests.md).

## Known limits and open work

- Manual NVDA/VoiceOver, 200%/400% zoom, touch, OS forced colors and projector/print sessions are still **Not executed** in the current ledger.
- The review rules are a deterministic subset, not a full WCAG auditor. Contrast sampling does not cover SVG text/math, gradients, images or pseudo-element effects conclusively.
- Template thumbnails/live preview, optional local QR and broader custom-theme import review remain deferred.
- Full print typography, link-URL disclosure and handout/PDF pagination remain #14. Audience view/presenter sync remain #9/#12. See [phase-3-readiness](docs/phase-3-readiness.md) for the sequence.

## Further reading

- [Review findings and source map](docs/review.md)
- [Repair preview and broader heuristics](docs/repair-and-editorial.md)
- [Readability, geometry checks and examples](docs/readability-and-examples.md)
- [ATAG/WCAG baseline and evidence](docs/ATAG.md)
- [Manual accessibility test ledger](docs/accessibility-manual-tests.md)
