# Marp Live - Markdown Slide Editor

A local-first Marp Markdown authoring workspace, built with Svelte, Vite, and Marp Core.

## Features

- **Live Editor**: Edit Markdown in a split-screen editor
- **Real-time Preview**: See the active slide change as you edit
- **Workspace**: Resizable editor/preview split, collapsible Marp-derived outline, presenter support, Help and keyboard-friendly layout controls
- **Guided start**: language-tagged five-slide native Marp starter, an accessible workshop, an intentional editorial-review exercise and a native design showcase
- **Caret sync**: Moving the source caret follows the slide; Previous, Next and outline navigation move the caret
- **Mermaid Support**: Render diagrams directly from code blocks
- **Theme Support**: System, light and dark editor themes (slide themes stay independent)
- **Presentation**: Fullscreen slide navigation, runtime light/dark/enhanced appearance and keyboard shortcuts
- **Local drafts**: Autosave, reload recovery, file import, and confirmed new/reset/clear flows
- **Export**: exact Markdown and versioned JSON plus a privacy-bounded standalone audience HTML from the File menu; semantic handout and separate speaker-notes exports; title/date-safe filenames
- **Clean audience view**: separate `audience/` route with snapshot, deep links, TOC, keyboard/touch controls and runtime appearance
- **Presenter view**: `presenter/` workspace with native current/next previews, speaker support, outline, local timer, persisted layout controls and two-way session-scoped audience sync
- **Undo/recovery**: In-tab undo/redo plus a previous-draft recovery copy across reloads
- **Marp-native source tools**: Format, Insert and Templates menus, renderer-derived theme/size chooser and native diagram/math/template insertions
- **Review and repair**: Marp-token review findings with source links, local ignore/restore and previewed accessibility fixes
- **Readability checks**: rendered slide-geometry overflow heuristics and sampled contrast with explicit uncertainty
- **Metadata and spelling**: Optional deck metadata in Deck settings, a BCP 47 language field and persisted spellcheck control
- **Legacy migration**: Opt-in old-editor conversion with a warning list and line diff before applying
- **Responsive**: Adapts to different screen sizes
- **Private by default**: the default deck and rendering path make no third-party requests

## Quick Start

Requires Node.js 22.12 or newer and pnpm 10.28 (the version pinned by
`packageManager`).

```bash
# Install dependencies
pnpm install

# Start development server (port 5173)
pnpm dev

# Build for production
pnpm build

# Run tests
pnpm test
```

## Project Layout

```
src/
├── App.svelte           # Main app with layout & theme toggle
├── components/
│   ├── Editor.svelte    # Markdown editor with caret reporting
│   ├── Preview.svelte   # Active-slide preview, navigation and fullscreen
│   └── SupportPanel.svelte # Marp-derived outline and presenter support
├── lib/
│   ├── marp.ts          # Marp rendering engine and rendered deck result
│   ├── deck.ts          # Slide/heading source map from Marp tokens
│   ├── draft.ts         # UTF-8, JSON envelope and import validation
│   ├── draft-storage.ts # IndexedDB-first draft store with localStorage fallback
│   ├── metadata.ts      # Optional YAML front matter reader and targeted editor
│   ├── insertions.ts    # Selection-aware source-tool and template insertions
│   ├── legacy-migration.ts # Opt-in old-editor converter, warnings and diff
│   └── layout.ts        # Namespaced, validated layout preferences
├── main.ts              # Entry point
└── styles.css           # Design tokens and shared controls
scripts/                 # SBOM, load measurement and screenshot capture

index.html               # HTML template
vite.config.ts           # Vite config
tsconfig.json            # TypeScript config
package.json             # Dependencies
docs/                    # Accessibility, dependency and load evidence
AGENTS.md                # Coding guidelines for agents
```

## Development

For detailed coding guidelines, build commands, and best practices, see [AGENTS.md](./AGENTS.md).

### Common Commands

```bash
pnpm dev              # Start dev server
pnpm lint             # Lint code
pnpm type-check       # Check types
pnpm test             # Run tests
pnpm exec vitest run  # Run unit tests once
pnpm build
pnpm exec playwright install chromium
pnpm test:browser     # Browser and axe tests against production build
pnpm measure --check  # Production load requests/byte budgets (after pnpm build)
pnpm verify:production # Verify deployed revision/assets + production smoke (EXPECTED_REVISION required)
pnpm sbom             # CycloneDX SBOM in artifacts/
pnpm screenshots      # Re-capture the workspace design screenshots (after pnpm build)
```

### Writing Slides

Use standard Markdown with `---` for slide breaks:

```markdown
# Title Slide

---

## Slide 2

- Bullet point
- Another point

---

## Mermaid Diagram

\`\`\`mermaid
graph LR
    A[Start] --> B[End]
\`\`\`
```

### Authoring workspace

The desktop workspace has a resizable Markdown editor and active-slide preview.
The preview follows the source caret; Previous/Next and the slide outline move
the caret to the matching Marp source line. The outline is built from Marp's
slide tokens (not a second Markdown splitter), including real subheadings and
speaker notes written as non-directive HTML comments.

At narrow widths the Edit, Preview and Support panes become an accessible tab
set, keeping source and focus intact when switching. Outline/support state,
theme and split width are saved on this device under `marp-live:layout:v1`.
Help documents the keyboard model, and Advanced offers an editor-width range,
layout reset, starter-deck reset and Clear all local data.

Edits autosave as one local draft in IndexedDB (localStorage fallback) under
deployment/version namespaced keys, with truthful dirty/saving/saved states
and an explicit **Save now** action. A synchronous unload journal recovers text
after an immediate reload; initialization gates draft actions until loading
finishes and reconciles newer fallback data instead of preferring a stale copy.
The File menu provides New deck, Open Markdown or JSON, and exact Markdown /
versioned JSON / HTML exports. New/reset/import keep a recovery copy of the
previous draft; Undo/Redo covers typing and structure actions. A newer draft
from another tab pauses autosave and asks which copy to keep; cleared drafts
cannot be resurrected without an explicit choice. See
[local drafts, files and recovery](docs/local-drafts.md) for the formats,
limits, failure handling and conflict policy, and
[workspace design and accessibility](docs/workspace-design.md) for screenshots
and the manual checks that remain.

The editor's Format, Insert and Templates menus add heading, emphasis, lists,
links, images with alt text, code, math, Mermaid, labelled notes/resources/script,
a comparison table and explicit title/closing slides. Deck settings edits
optional front matter — title, subtitle, date, location, speakers, language,
timing and closing/contact details — without dropping unknown YAML. The
`lang` field and a saved checkbox drive browser spellcheck, and Help describes
the Marp-valid comment syntax. **File → Convert legacy deck…** previews old
`::` layouts, `Note:` sections and reveal markers with a line diff and a
warning list before any change; the old syntax is never active in normal
editing. See [Marp-native source tools and legacy migration](docs/source-tools.md)
for the code-derived parity matrix, authoring guide and fixture list.

### Presenting

Select **Present fullscreen** in the editor, or **Present slides** in the exported
HTML. The latter works without the editor and does not require the Fullscreen API.
The presentation controls sit below the slide canvas. Previous and Next are
available without relying on pointer gestures, and the slide position is announced
through a status region. Arrow keys, Space, Page Up/Down, Home and End work when
focus is on the slide canvas; focused links and buttons retain their normal
keyboard behavior. Escape or Exit presentation returns to the preview or exported
document. The editor theme changes the preview surround without reloading slides.

A temporary **Presentation appearance** selector offers Original, Light, Dark and
their Light/Dark enhanced-contrast levels (AAA target) while presenting. A default
sampled-AA contrast warning appears above the workspace when source text measures low
or cannot be verified. It never changes Markdown, authored themes,
exports or undo history and resets to Original on a page reload. See
[presentation appearance](docs/presentation-appearance.md) for palettes, limits,
screenshots and projector guidance, and
[presentation accessibility testing](docs/presentation-accessibility.md) for the
scope of the automated and manual checks.

## Tech Stack

- **Svelte 5**: Lightweight UI framework
- **Vite 8**: Lightning-fast build tool
- **TypeScript**: Type-safe development
- **Marp Core**: Markdown presentation engine
- **Mermaid**: Diagram rendering
- **highlight.js** (through Marp Core): Syntax highlighting
- **Vitest 5**: Unit testing
- **ESLint 10**: Code linting

## Notes

- Marp Core handles slide syntax, frontmatter, and themes. Raw HTML in author Markdown is disabled; standard Markdown links/images and Marp directives remain supported. Emoji stay as text instead of loading Twemoji from a CDN.
- Mermaid code fences are enhanced after Marp rendering and loaded only when a deck contains a diagram. Strict-mode diagrams become SVG images with accessible alternatives; invalid diagrams remain visible as code.
- Preview runs in an opaque-origin sandbox. Preview and HTML export use a content security policy that allows only the application's presentation script, inline styles, HTTPS image/font resources and data images. External images and fonts may still contact third-party servers.
- The editor theme follows the system by default; changing it does not invert slide colors. A valid frontmatter `lang` (BCP 47) sets the editor spellcheck language and the preview/export document language; an invalid tag falls back to English.
- The draft is stored only in this browser on this device (IndexedDB, or localStorage fallback), separately from layout preferences. It is not a cloud backup; clearing site data removes it. Export Markdown or JSON to keep a copy elsewhere. Undo history is in-tab only; the previous-draft recovery copy survives reload until dismissed or replaced.
- This fork publishes only to [mgifford.github.io/marp-live/](https://mgifford.github.io/marp-live/). The separate upstream production hostname is not used.
- The checks workflow validates a full (production and development) dependency audit, lint, Svelte and TypeScript types, unit tests, production build, Chromium browser/axe tests, an SBOM and load budgets. Manual assistive-technology testing is still needed; the [workspace design record](docs/workspace-design.md#manual-checks-still-outstanding) tracks its own gaps.

## Design, dependency and load evidence

See [workspace design and accessibility](docs/workspace-design.md) for the
workspace screenshots, interaction changes and manual-check gaps,
[local drafts, files and recovery](docs/local-drafts.md) for the Phase 2B
storage model, formats, limits and multi-tab policy,
[the ATAG/WCAG baseline](docs/ATAG.md) and
[manual accessibility test plan](docs/accessibility-manual-tests.md) for the
criterion-level status, evidence map and unexecuted manual scenarios,
[the Phase 3 readiness plan](docs/phase-3-readiness.md) for the accepted
Phase 3A/3B sequencing, and [the Phase 3 handoff](docs/phase-3-handoff.md) for the
delivered scope, parity decisions, omissions and remaining manual checks,
[presentation appearance](docs/presentation-appearance.md) for the first Phase 3
runtime appearance slice, and
[design system](docs/design-system.md) for the theme chooser, template
registry and custom-CSS boundaries,
[readability and examples](docs/readability-and-examples.md) for the rendered
 geometry heuristic, example decks and screenshots,
[review](docs/review.md) for deterministic hints, source links and ignore/restore,
[audience view](docs/audience-view.md) for the clean Phase 4A snapshot route, deep links and controls,
[presenter view](docs/presenter-view.md) for the Phase 4B presenter workspace, sync authority, timer, layout and limits,
[repair and editorial aid](docs/repair-and-editorial.md) for previewed fixes, broader heuristics and contrast uncertainty,
[the accessibility author guide](ACCESSIBILITY.md) for the practical checklist, and
[Marp-native source tools](docs/source-tools.md) for Phase 2C metadata,
toolbar/migration mappings and warnings. See
[dependency security](docs/dependency-security.md) for the before/after
audit, the tightly scoped overrides and their removal conditions, and the
weekly/Dependabot follow-up. See [module boundaries](docs/module-boundaries.md) for the route-entry split and remaining #51 boundaries,
[marp compatibility](docs/marp-compatibility.md) for shared golden fixtures and the pinned official CLI comparison,
[Marp Core v5 migration](docs/marp-v5-migration.md) for the adopted Core 5.1.0, MathJax/Shiki plugin policy, theme migration, CLI handoff, measured costs and rollback,
[Marp Core v5 plugin evaluation](docs/marp-v5-evaluation.md) for the historical isolated comparison and measured alternatives behind the migration decision,
[export inventory](docs/export-inventory.md) for current formats, filenames and the audience/speaker privacy boundary,
[handout and notes](docs/handout-and-notes.md) for the accessible text handout and opt-in speaker-material export,
[print and PDF](docs/print-and-pdf.md) for 1-up/4-up layouts, print constraints and Marp CLI guidance,
[project interchange](docs/project-interchange.md) for editable authoring-project ZIP export, local theme/asset handoff and VS Code/CLI guidance,
[GitHub Pages handoff](docs/github-pages-handoff.md) for the optional public-only Pages workflow template, privacy checks and subpath guidance,
[offline bundle](docs/export-bundle.md) for deterministic ZIP contents, manifest checksums, asset allowlists and ODP/PPTX feasibility,
[load budget](docs/load-budget.md) for the
repeatable Playwright method, measured transfers and enforced budgets, and
[module dependency map](docs/module-dependency-map.md) for the final #51
runtime dependency graph, before/after render and route timings, and acceptance
evidence, and
[portable diagnostics contract](docs/diagnostics-contract.md) for the
browser-independent source-diagnostics JSON/harness and rule semantics, and
[upstream diagnostics proposal](docs/upstream-diagnostics-proposal.md) for the
guideline review, ownership map and unpublished scoped proposal, and
[local themes](docs/local-themes.md) for validated Marp theme CSS registration,
inheritance, provenance warnings and current #54 limits.

## GitHub Pages deployment (this fork)

In repository Settings > Pages, choose GitHub Actions as the publishing source.
The Checks workflow builds with the project's `/marp-live/` base path, runs
the security, lint, type, unit and browser checks, then publishes that exact
`dist/` build on successful runs on `main`. Pull requests do not deploy.
The workflow also validates the destination URL to avoid deploying to the
upstream custom domain. No `gh-pages` branch or custom domain is needed.

Every production build writes `dist/revision.json` with the exact commit. After
the Pages deploy succeeds on `main`, the workflow runs
`pnpm verify:production` to require that deployed revision, verify hashed
assets under `/marp-live/`, and smoke-test the workspace, outline, File menu,
local draft save/reload, Phase 2C source tools/undo and presentation controls.
The verifier retries while Pages cache propagation settles; see
[deployment verification and diagnosis](docs/deployment.md) for the root-cause
record, cache behavior and runbook.

For a local test of the deployed path:

```bash
BASE_URL=/marp-live/ pnpm build
BASE_URL=/marp-live/ pnpm exec playwright test
```

Local development still defaults to the root (`/`) path.

## License

MIT
