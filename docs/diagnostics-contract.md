# Portable source diagnostics contract (`#52` first slice)

The source/token diagnostics are available as a browser-independent module under
`src/lib/diagnostics/`. The editor keeps using its existing review service and
Preview flow; this boundary does not change editor UI, review IDs or repairs.

## Headless usage

Run the small Node JSON harness against a Markdown file:

```bash
node scripts/diagnostics.mjs tests/fixtures/diagnostics-golden.md > diagnostics.json
```

The harness uses the existing Marp Core adapter to obtain real slide tokens,
then runs the same deterministic `reviewDeck()` rules used by the browser. It
does not create a browser, DOM, Svelte component or second Markdown parser. The
script uses the already-installed Vite dev transformer as a TypeScript loader;
it is a local proof harness, not a published package or export CLI. Invoke the
script directly (or use `pnpm --silent diagnostics …`) when redirecting JSON.

## Report shape

`SourceDiagnosticReport` contains:

- `schemaVersion` and `rulesetVersion`: currently `1`.
- `tool`: `"marp-live-source-diagnostics"`.
- `deck`: title, language and slide count; source content and speaker notes are
  not copied into the report.
- `summary`: total, error/warning and detected/heuristic counts.
- `findings[]`: stable `id`, `rule`, `ruleVersion`, `severity`, `basis`,
  `slideIndex`, `source` span, `title`, `rationale`, `suggestion`, `evidence`,
  `uncertainty`, criterion references and an optional proposal-only `repair`.
- `unavailableChecks[]`: rendered-only checks that the headless core cannot
  perform.
- `ignore`: `{ key: "id", appliedByCore: false, storage: "consumer-owned" }`.

Source spans use zero-based lines and character offsets; `endOffset` is
exclusive. A finding's `source` span covers its source line. A repair proposal
has its own precise replacement range, `requiresConfirmation: true` and
`requiresInput` when the consumer must ask the author for replacement text.
The core never writes source or applies a repair.

## Rules and criterion references

The rule catalog is exported as `SOURCE_DIAGNOSTIC_RULES`. Every entry has a
version, evidence kind/summary, uncertainty statement and optional WCAG 2.2 or
editorial criterion references. `basis` distinguishes `detected` conditions
(for example an absent language tag or missing alt attribute) from `heuristic`
patterns (for example heading-level skips, generic link text or plain-language
phrases). `manual` is reserved for consumer-added human review; the headless
engine does not fabricate manual findings.

| Rule | Basis | Evidence | Criterion references | Repair |
| --- | --- | --- | --- | --- |
| `front-matter` | detected | YAML parser error | — | none |
| `document-language` | detected | missing/invalid BCP 47 value | WCAG 2.2 SC 3.1.1 | none |
| `image-alt` | detected | missing/decorative alt distinction | WCAG 2.2 SC 1.1.1 | proposal/input |
| `image-alt-quality` | heuristic | generic or filename-like alt | WCAG 2.2 SC 1.1.1 | none |
| `heading-level` | heuristic | first heading or skipped level | WCAG 2.2 SC 1.3.1, 2.4.6 | proposal |
| `link-text` | heuristic | missing/generic link label | WCAG 2.2 SC 2.4.4 | proposal/input |
| `diagram-description` | detected | missing Mermaid `accTitle`/`accDescr` | WCAG 2.2 SC 1.1.1 | none |
| `notes-only` | heuristic | notes on a slide with no visible content | — | none |
| `plain-language` | heuristic | local phrase-list match | WCAG 2.2 SC 3.1.5 (AAA, optional) | proposal |

Criteria are references for review, not a claim that a heuristic is an absolute
WCAG failure. Findings retain their rule id and version when wording or
evidence changes; a contract change must bump the affected rule version or the
schema/ruleset version.

## Ignore, configuration and privacy semantics

- `finding.id` is the stable ignore key. It is derived deterministically from
  rule, slide, line and the rule's source context; consumers store and apply
  their own ignore lists. The portable core never suppresses findings.
- Rule configuration is consumer-owned in schema v1. The core emits every
  implemented source rule; consumers may filter by rule, basis or severity,
  but filtered entries are not silently redefined as absent checks.
- Source findings do not include speaker notes, resources, scripts, Markdown
  body, comments or local-storage data. The shared compatibility fixtures'
  private sentinels are checked against the JSON output.
- Contrast and `layout-geometry` require the browser's rendered DOM and
  computed styles. The headless report lists both under `unavailableChecks`
  instead of guessing findings. They remain optional rendered-adapter work.

## Verification

- `src/lib/__tests__/diagnostics-contract.test.ts` checks golden-fixture parity
  between browser review and headless diagnostics, determinism, rule metadata,
  spans, repair consent/input flags, privacy and source boundaries.
- `tests/compat/diagnostics-harness.test.ts` compares browser and headless
  findings across the shared `#59` compatibility fixtures and checks that the
  Node CLI JSON equals both the in-process and synchronous source results.
- `tests/fixtures/diagnostics-golden.md` covers heading, image, link,
  plain-language and Mermaid findings while holding a private speaker note.
- The contract tests import only the Marp adapter, metadata/deck helpers and
  pure review rules; no Svelte, DOM, editor service or export builder is in
  the portable core.

## Remaining `#52` work

This first slice establishes the reusable source contract and Node proof. It
does not add the optional rendered-contrast/geometry adapter, a published
package, upstream posts, or a claim of upstream adoption. Reviewing upstream
contribution guidelines and preparing a scoped proposal under `#16` is a
separate follow-up; no external comment or package publication has been made.
