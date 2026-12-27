# Marp Live - Markdown Slide Editor

A lightweight MVP for creating presentations with Markdown, built with Svelte, Vite, and Marp Core.

## Features

- **Live Editor**: Edit Markdown in a split-screen editor
- **Real-time Preview**: See slide changes instantly in an iframe
- **Mermaid Support**: Render diagrams directly from code blocks
- **Theme Support**: System, light and dark editor themes (slide themes stay independent)
- **Presentation**: Fullscreen slide navigation with named controls, keyboard shortcuts and slide position
- **Export**: Download standalone HTML with the same presentation controls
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
│   ├── Editor.svelte    # Markdown editor component
│   └── Preview.svelte   # Slide preview (iframe)
├── lib/
│   └── marp.ts          # Marp rendering engine
├── main.ts              # Entry point
└── styles.css           # Global styles
scripts/                 # SBOM and load-measurement evidence scripts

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
pnpm sbom             # CycloneDX SBOM in artifacts/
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

### Presenting

Select **Present fullscreen** in the editor, or **Present slides** in the exported
HTML. The latter works without the editor and does not require the Fullscreen API.
The presentation controls sit below the slide canvas. Previous and Next are
available without relying on pointer gestures, and the slide position is announced
through a status region. Arrow keys, Space, Page Up/Down, Home and End work when
focus is on the slide canvas; focused links and buttons retain their normal
keyboard behavior. Escape or Exit presentation returns to the preview or exported
document. The editor theme changes the preview surround without reloading slides.

See [presentation accessibility testing](docs/presentation-accessibility.md)
for the scope of the automated and manual checks.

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
- The editor theme follows the system by default; changing it does not invert slide colors.
- This fork publishes only to [mgifford.github.io/marp-live/](https://mgifford.github.io/marp-live/). The separate upstream production hostname is not used.
- The checks workflow validates a full (production and development) dependency audit, lint, Svelte and TypeScript types, unit tests, production build, Chromium browser/axe tests, an SBOM and load budgets. Manual assistive-technology testing is still needed.

## Dependency and load evidence

See [dependency security](docs/dependency-security.md) for the before/after
audit, the tightly scoped overrides and their removal conditions, and the
weekly/Dependabot follow-up. See [load budget](docs/load-budget.md) for the
repeatable Playwright method, measured transfers and enforced budgets.

## GitHub Pages deployment (this fork)

In repository Settings > Pages, choose GitHub Actions as the publishing source.
The Checks workflow builds with the project's `/marp-live/` base path, runs
the security, lint, type, unit and browser checks, then publishes that exact
`dist/` build on successful runs on `main`. Pull requests do not deploy.
The workflow also validates the destination URL to avoid deploying to the
upstream custom domain. No `gh-pages` branch or custom domain is needed.

For a local test of the deployed path:

```bash
BASE_URL=/marp-live/ pnpm build
BASE_URL=/marp-live/ pnpm exec playwright test
```

Local development still defaults to the root (`/`) path.

## License

MIT
