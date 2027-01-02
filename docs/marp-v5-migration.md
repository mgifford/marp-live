# Marp Core v5 migration

Status: implemented on the v5 migration branch, 1 January 2027. Production now uses
`@marp-team/marp-core` **5.1.0** and migrates the existing Marp Live features rather
than rebuilding the editor. This decision supersedes the historical “keep v4.4.0”
recommendation in [the v5 evaluation](marp-v5-evaluation.md); that document remains
the measured decision-support record for the alternatives that were considered.

## Decision and scope

- **Core:** pin `@marp-team/marp-core` **5.1.0** exactly. Marp Live imports the base
  `Marp` class and registers only the plugins it needs.
- **Math:** register the official **MathJax** plugin for every render. The pinned
  dependencies are `@mathjax/src` 4.1.3 and the four MathJax font extensions at
  4.1.3. KaTeX is not adopted, so there is no remote font dependency and no second
  math engine.
- **Code:** register the official **Shiki** plugin only when Markdown contains a
  language-labelled, non-Mermaid code fence. Shiki 4.8.3 is pinned. Code detection
  uses the real Markdown-it tokens, so fences nested in lists or block quotes count
  while unlabelled fences, indented code and Mermaid-only decks do not.
- **Mermaid:** keep the existing **Mermaid 10.9.8 browser adapter**. The official
  Mermaid/Pele plugin is not registered. Its duplicate `pele-title`/`pele-desc` ids
  and missing fallback names remain accessibility blockers; the current adapter
  wraps rendered SVG in an `<img>` with an `alt` fallback.
- **Not used:** `@marp-team/marp-core/full`, Pele, KaTeX or any runtime plugin loaded
  from user content. The sandboxed preview, CSP and no-default-third-party-request
  policy are unchanged.

## Renderer changes

### MathJax v4 labels

MathJax v4 can split one inline expression across several `svg[role="img"]`
fragments. Labelling each SVG by document order would give fragments the wrong
source and leave later expressions on the generic fallback.

[`labelMathJax()`](../src/lib/presentation-math.ts) now treats each `.MathJax`
container as the single accessible image:

- the container gets `role="img"` and `aria-label="Math: <source>"`;
- its internal SVG image fragments get `aria-hidden="true"` and
  `focusable="false"`;
- the source is still collected from the matching slide token, one container per
  authored expression.

The previous unit test expected one labelled SVG per expression and was updated
for the v4 DOM. This is an automated markup contract, not evidence that a screen
reader reads the expression usefully; see [manual verification](#manual-verification-still-required).

### Shiki code and themes

Marp Core v5 replaces the old highlight.js markup with Shiki:

- highlighted blocks are `pre.shiki.marp-shiki` with `span.line` children;
- token colours use inline `style="color:var(--marp-shiki-token-*)"`;
- `.hljs-*` classes no longer exist, so custom and local themes that only target
  those classes will lose their code colours.

Theme authors should set the Marp Shiki variables instead of recreating token
classes. Approximate intent mapping from common highlight.js selectors:

| Old selector or intent | v5 variable |
| --- | --- |
| `.hljs-keyword` | `--marp-shiki-token-keyword` |
| `.hljs-string`, `.hljs-regexp` | `--marp-shiki-token-string`; template/interpolated text can use `--marp-shiki-token-string-expression` |
| `.hljs-comment`, `.hljs-quote` | `--marp-shiki-token-comment` |
| `.hljs-number`, `.hljs-literal`, `.hljs-variable` | `--marp-shiki-token-constant` |
| `.hljs-title.function_`, function-name intent | `--marp-shiki-token-function` |
| parameter/property intent | `--marp-shiki-token-parameter` |
| punctuation/operator intent | `--marp-shiki-token-punctuation` |
| insertion/deletion/change intent | `--marp-shiki-token-inserted`, `--marp-shiki-token-deleted`, `--marp-shiki-token-changed` |
| code background, text, current line | `--marp-shiki-background`, `--marp-shiki-foreground`, `--marp-shiki-line-highlight` |
| link token | `--marp-shiki-token-link` |

The mapping is a starting point, not a claim that every language grammar maps
one-to-one to highlight.js scopes. For example:

```css
/* Before: .hljs-keyword { color: #7c3aed; } */
section {
  --marp-shiki-token-keyword: #7c3aed;
  --marp-shiki-token-string: #0f766e;
  --marp-shiki-token-comment: #6b7280;
}
```

The v5 migration itself does not change local theme validation or persistence;
project-imported theme assets are covered separately in
[project interchange](project-interchange.md). An existing page-wide
`.hljs` rule is harmless but no longer styles highlighted code; review the
rendered result in light, dark, forced-colors and projector modes. The editor's
presentation-appearance rules can still override descendant colours for contrast
modes, so those modes need the same review as any custom theme.

Shiki highlights a Mermaid fence too when a deck contains both Shiki-highlighted
code and Mermaid. The existing browser adapter still finds
`pre > code.language-mermaid`, reads its line text and replaces the block with an
`<img>` diagram. Mermaid-only, unlabelled and indented code do not load Shiki.

## Dependencies and bundle

The migration adds exact direct dependencies:

| Package | Version |
| --- | ---: |
| `@marp-team/marp-core` | 5.1.0 |
| `shiki` | 4.8.3 |
| `@mathjax/src` | 4.1.3 |
| `@mathjax/mathjax-bbm-font-extension` | 4.1.3 |
| `@mathjax/mathjax-bboldx-font-extension` | 4.1.3 |
| `@mathjax/mathjax-dsfont-font-extension` | 4.1.3 |
| `@mathjax/mathjax-mhchem-font-extension` | 4.1.3 |

`mermaid` remains at `^10.9.8`. The existing `katex` 0.18.2 and
`@xmldom/xmldom` 0.9.12 overrides remain in `pnpm.overrides`; they are still used
by Core/Mermaid and MathJax's speech-rule-engine respectively.

`vite.config.ts` groups Marp Core, Marpit, Markdown-it and MathJax into one lazy
`marp-core` chunk. Without that grouping the v5 package split raised the cold
route from 7 to 11 requests; the unchanged 8-request budget now passes with
**8 requests on all three cold routes**. Shiki remains its own lazy chunk of about
**8.6 MB raw / 1.44 MB encoded body** and is not part of the editor or audience
cold load unless the rendered deck needs highlighted code.

Measured in Chromium against `vite preview` on 1 January 2027, using the script's
three-run medians:

| Scenario | Requests before → after | Encoded body before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Editor, cold | 7 → 8 | 1,298,348 → 967,727 | 1,080 → 1,041 |
| Audience, cold | 7 → 8 | 1,246,664 → 915,209 | 687 → 644 |
| Presenter, cold | 7 → 8 | 1,250,012 → 918,491 | 695 → 648 |
| First Mermaid diagram, after load | 15 → 15 | 140,642 → 140,687 | 903 → 882 |
| First highlighted code block, after load | 0 → 1 | 0 → 1,437,935 | — → 869 |
| Inline math, after load | 0 → 0 | 0 → 0 | 392 → 404 |
| 60-slide update | 0 → 0 | 0 → 0 | 546 → 545 |

Timings are recorded for context and are noisy; bytes and requests are
deterministic and gated. The current full gate passes **213 Vitest tests and
118 Playwright Chromium tests**, lint, type-check, production build, load
budget, audit and SBOM.

The cold editor route is about **331,000 bytes smaller** and leaves **332,273
bytes** under the unchanged 1.30 MB cap. Audience and presenter leave 384,791
and 381,509 bytes respectively. The trade-off is the code road: a cold code deck pays the
967,727-byte editor route plus the 1,437,935-byte Shiki chunk (about 2.41 MB and
9 requests in total). That incremental code budget is now enforced at **1 request
and 1,500,000 encoded body bytes**. MathJax is in the always-loaded `marp-core`
chunk, so math after load adds no request; a math-only or Mermaid-only deck does
not load Shiki. See [the load budget](load-budget.md) for the complete table and
the new `code` scenario.

## CLI and VS Code handoff

Marp Live's exported HTML, handout and other in-app exports use the v5 renderer.
Marp CLI is a separate tool and is still pinned to **4.5.1** in the compatibility
contract and generated project README. That CLI normally bundles a Marp Core 4.x engine;
when Core 5.1.0 is installed locally it resolves the `full` entrypoint, which is
not the curated MathJax + Shiki set used by the app.

Generated project archives include a version note rather than implying that the
pinned CLI automatically produces v5 output. The verified local CLI path is:

1. install the pinned Core 5.1.0 and its Shiki/MathJax peers in the extracted
   project;
2. add the small functional engine shown in
   [project interchange](project-interchange.md#marp-core-v5-and-the-cli);
3. run `npx --yes @marp-team/marp-cli@4.5.1 --engine ./marp-live-engine.mjs -- deck.md`.

That route auto-loads the generated `.marprc.yml` theme config and leaves Mermaid
fences as source for Marp Live's adapter instead of enabling Pele. Without it, a
project-local Core 5 install can produce a missing-Pele error for Mermaid decks.
The CLI version banner should show `user-installed @marp-team/marp-core v5.1.0`.
VS Code's bundled engine is independent and remains a manual check; no VS Code or
CLI parity is inferred from the automated suite.

## Rollback

Revert the migration commit (or the PR squash merge) and run `pnpm install` to
restore `@marp-team/marp-core` 4.4.0 and the previous lockfile. Remove the v5-only
`shiki` and `@mathjax/*` direct dependencies. Restore the v4 index-based MathJax
SVG labelling and its test, the CLI compatibility engine removal, the manifest
Core version back to 4.4.0, and the pre-v5 README/load figures. The v5 migration
does not change localStorage, IndexedDB, draft formats, CSP, the preview sandbox
or operator storage, so there is no data migration to reverse. Already-exported
standalone HTML/handout files keep their v5 markup and CSS and remain valid;
regenerate them if an exact v4 rendering is required. A rollback also removes the
lazy Shiki chunk and restores the earlier approximate 7-request route count.

## Manual verification still required

Automated Chromium and jsdom checks prove markup, request behaviour and budgets,
not assistive-technology or visual quality. The following remain **Not executed**
in the [manual test plan](accessibility-manual-tests.md):

- [M-MARPV5-01](accessibility-manual-tests.md) — NVDA/VoiceOver reading of the
  MathJax container labels, Shiki code in light/dark/forced-colors/custom themes,
  mixed code + Mermaid output, the lazy Shiki network cost and the CLI v5 handoff.
- Printed/PDF output of Shiki tokens and MathJax labels.
- Real VS Code preview parity with Core v5.

## Reproduce

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm type-check
pnpm exec vitest run
pnpm build && pnpm test:browser
pnpm measure --check
pnpm audit --audit-level high
pnpm sbom
```

The migration also adds an exact expected request-count check through the browser
suite: a deck with a `js` fence requests the Shiki chunk; a Mermaid-only deck with
math and unlabelled code does not. The compatibility contract runs the pinned CLI
with [`tests/compat/marp-live-engine.mjs`](../tests/compat/marp-live-engine.mjs)
so the curated v5 plugins are compared rather than the CLI's `full` entrypoint.
