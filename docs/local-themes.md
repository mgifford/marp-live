# Local Marp theme CSS, manager UI, persistence and export (`#54` slices 1–4)

Status: the validated in-memory registry and accessible Deck design dialog
controls are implemented, and validated themes persist across reload in the
browser. Registered CSS can be downloaded again through **Save CSS**.
Project-imported themes may carry relative image/font assets that are resolved
against the saved project asset set. Standalone theme import still requires a
self-contained CSS file; a standalone theme asset picker remains follow-up work.

## API and lifecycle

The single Marp Core adapter now exposes an explicit, in-memory local-theme
registry:

- `registerLocalTheme(css, { sourceName?, sourcePath? })` validates CSS, parses it
  through Marp's supported `ThemeSet.add()` API, stores the byte-for-byte source
  and returns a `LocalThemeRecord`. `sourcePath` is an optional safe
  project-relative CSS path used only to resolve the theme's relative `url()`
  assets; it is not an executable path or a fetch target.
- `listLocalThemes()` returns session records with name, bytes, source filename,
  `@author`, `@license`, imported themes, resolved width/height/sizes and
  provenance warnings.
- `removeLocalTheme(name)` removes one theme and invalidates the catalog;
  `clearLocalThemes()` resets the session registry. Removal is rejected with
  `theme-in-use` while another local theme imports it, so inheritance cannot be
  left dangling.
- `getMarpThemeCatalog()` includes registered themes with
  `origin: 'local'`. A theme's own `@size` metadata is used first; otherwise
  sizes and dimensions are inherited from its built-in or local parent themes.
- Unregistered theme names continue to fall back through Marp's normal default
  behavior. Removing a local theme does not rewrite Markdown.

`renderNativeMarp()` applies registered themes to each fresh Marp instance
before rendering, so renderer state is not globally mutated.

## Persistence

Validated themes are saved in `localStorage` under
`marp-live:local-themes:v1` as a versioned envelope containing each CSS source,
optional source filename and optional project source path. The total saved
envelope is bounded to 512 KiB. Theme asset bytes live in the project asset set
(IndexedDB), not in this CSS envelope.
Editor import/remove actions rewrite the envelope; a failed write keeps the
theme available for the current session and shows a warning that it may be
lost or return after reload.

On startup the editor, audience window and presenter window load and revalidate
saved themes before rendering. Invalid, duplicate or unsafe entries are skipped
and removed from the stored envelope, with the count surfaced in the editor's
Deck design dialog. Storage that is unavailable, corrupt or over quota is
reported without blocking editing. `Clear all local data` removes the envelope
because its key uses the shared `marp-live:` prefix.

## Editor workflow

**Deck design → Local themes** now provides:

- a labelled `Import theme CSS (.css)` file input with accepted-file and size
  instructions;
- a `Registered local themes` list showing dimensions, size presets, imported
  themes, declared author/license and provenance warnings;
- local theme names marked `(local)` in the Theme picker;
- a `Remove` action per local theme, with dependency protection and focus moving
  to the next remove button or the import input;
- a `Save CSS` action per local theme that downloads the exact registered CSS
  with a safe, theme-name-based `.css` filename;
- polite status updates and specific errors associated with the file input;
- immediate preview refresh when the registry changes, even if the Markdown
  text has not changed.

Removing a selected theme does not rewrite front matter. The deck keeps its
source value and uses the fallback theme until that theme is registered again.
Theme registrations and removals are saved immediately when browser storage is
available.

## Validation and security

`scanThemeCss()` and `registerLocalTheme()` reject:

- empty files and files over **128 KiB**;
- missing/invalid `@theme` metadata or CSS that Marp Core cannot parse;
- duplicate built-in or local theme names;
- unknown theme imports, local CSS-file imports and self-imports;
- `</style>`, `<script>`, `javascript:`, CSS `expression()`, `behavior:` and
  `-moz-binding`;
- remote imports, remote URLs/fonts (`http:`, `https:`, protocol-relative and
  other non-data schemes) and CSS `url()` references to local files when a
  standalone theme has no project source path or matching project assets.

Self-contained `data:` URLs are allowed. Theme inheritance uses standard
`@import "built-in-or-local-theme"` and dependencies must already exist.
For project-imported themes with a source path, relative `url()` images/fonts
resolve against the current project asset set and are substituted as data URLs
only in rendered HTML; the registered CSS and `Save CSS` download stay exact.
Paths that escape the project root, remote references and missing archive assets
are rejected on import. If an asset set later becomes unavailable, rendering
uses an inert data URL instead of making a request. No network fetch or external
script execution is performed by registration.

### Code themes after the Marp Core v5 migration

Marp Core **5.1.0** highlights labelled code with Shiki. Highlighted blocks are
`pre.shiki.marp-shiki` with `span.line` children and
`--marp-shiki-*` CSS variables instead of highlight.js `.hljs-*` classes. A
registered local theme that only styles `.hljs-*` will no longer colour code
tokens. Update it to set the Shiki variables or target the new markup; the
mapping and example are in [the v5 migration guide](marp-v5-migration.md#shiki-code-and-themes).
The live theme's `style`/CSS can set those variables on `section` or the code
block. The existing Mermaid 10 adapter still wraps its diagram in an `<img>`
with an alternative label. The default light/dark code palette, custom local
themes and enhanced-contrast modes still need manual visual and AT review.

The rendered HTML keeps the existing sandbox and CSP. A theme's author and
license come only from its `@author`/`@license` metadata; missing metadata
produces an explicit provenance warning and is never inferred or invented.

## Current limitations and next #54 work

- No preview/undo history for theme-registry changes beyond the current
  immediate preview.
- A standalone Deck-design theme asset picker remains follow-up work. Project
  archives already bundle matching theme assets; registered CSS export,
  authoring-project archives and `.vscode/settings.json`/`.marprc.yml`
  generation are covered by [project interchange](project-interchange.md).
  `Save CSS` downloads CSS only, not its associated project assets.
- The local-theme API does not read external files or directories; callers
  (including authoring-project import) pass CSS explicitly. The compatibility
  harness therefore still records the default fallback for `theme.css` unless a
  test explicitly registers it.
- No community-theme download or license verification; remote resources are
  blocked rather than fetched.

## Evidence

- `src/lib/__tests__/local-themes.test.ts` covers registration, metadata,
  inherited sizes, rendered CSS, removal/fallback, duplicate names, unknown
  imports, provenance warnings, unsafe CSS, remote/local references and size
  limits. `src/lib/__tests__/theme-css.test.ts` covers project theme path
  normalization, asset resolution, traversal/remote/data rejection and
  render-only CSS rewriting.
- `tests/compat/local-themes.test.ts` registers the shared MIT-licensed
  `tests/fixtures/compatibility/project/theme.css`, renders the shared
  `theme-css.md` fixture, and verifies the shared `theme-assets` fixture's
  relative SVG becomes a render-only data URL in editor and standalone audience
  renders. The pinned CLI semantic comparison remains in
  [Marp compatibility](marp-compatibility.md).
- `tests/browser/design-system.spec.ts` covers the accessible file input,
  provenance display, theme selection and rendered preview, session retention,
  removal/fallback/focus, axe checks, recoverable associated errors, reload
  persistence, audience-window loading, persisted removal and exact CSS
  export with an identifiable filename.
- `tests/browser/project-import.spec.ts` imports the shared theme-assets folder,
  confirms the theme background resolves to a data URL, exports standalone
  audience HTML with that asset embedded, and re-exports an authoring project
  that auto-includes the stored asset while keeping the theme CSS exact.
- `src/lib/__tests__/local-theme-storage.test.ts` covers save/reload round-trip,
  revalidation and cleanup, unavailable storage, quota failures and the total
  size limit without dropping session themes.
- Current route-byte cost and budgets are recorded in [load budget](load-budget.md);
  after the Marp Core v5 migration, the project-theme-assets slice and the
  project-asset manager upgrade, the current cold routes are editor **969,420**,
  audience **915,264** and presenter **918,546** bytes at **8 requests each**,
  still under the unchanged 1.30 MB cap with **330,580 bytes** of editor
  headroom.
