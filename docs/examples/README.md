# Example decks

These are ordinary Marp Markdown files: load one with **File → Open Markdown or JSON…** in Marp Live. They contain no script, tracking or required remote assets.

- [accessible-workshop.md](accessible-workshop.md) — a small accessible, native Marp deck with heading structure, a native table, an accessible Mermaid diagram (`accTitle`/`accDescr`), math and presenter notes.
- [design-showcase.md](design-showcase.md) — a native `gaia` theme plus a small scoped style block, solid palette, table, link, code and closing slide; no remote assets. The built-in starter is now a separate five-slide accessible example.
- [editorial-review.md](editorial-review.md) — a **learning example** with intentional findings: one H2→H4 heading jump, generic “click here” link text, and an image with no text alternative. Open Review, inspect the three findings, and try Go to source, Preview fix, Ignore/Restore. Do not reuse it as a template.
- [custom-theme.md](custom-theme.md) — a local, scoped `style` customisation; see [theme and template foundation](../design-system.md) for the sandbox/CSP and uncertainty limits.
- [overflow-warning.md](overflow-warning.md) — intentionally overfull: **Advanced → Check slide layout…** should report rendered overflow. Use it to review the heuristic, not as a template to ship.
- [github-pages.yml](github-pages.yml) — a copyable public-only GitHub Pages workflow, not a Marp deck. See [GitHub Pages handoff](../github-pages-handoff.md) for the privacy boundary and setup steps.

The geometry check is a heuristic from actual rendered slide boxes. It never rewrites, shrinks or clips source, and it cannot judge contrast, meaning, overlap or whether a diagram is understandable. See [readability and examples](../readability-and-examples.md) for the screenshots and review guidance.
