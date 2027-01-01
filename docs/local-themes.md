# Local Marp theme CSS, manager UI, persistence and export (`#54` slices 1–4)

Status: the validated in-memory registry and accessible Deck design dialog
controls are implemented, and validated themes persist across reload in the
browser. Registered CSS can be downloaded again through **Save CSS**.
Associated assets and editable project interchange are not wired yet.

## API and lifecycle

The single Marp Core adapter now exposes an explicit, in-memory local-theme
registry:

- `registerLocalTheme(css, { sourceName? })` validates CSS, parses it through
  Marp's supported `ThemeSet.add()` API, stores the byte-for-byte source and
  returns a `LocalThemeRecord`.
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
`marp-live:local-themes:v1` as a versioned envelope containing each CSS source
and optional source filename. The total saved envelope is bounded to 512 KiB.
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
  other non-data schemes) and CSS `url()` references to local files.

Self-contained `data:` URLs are allowed. Theme inheritance uses standard
`@import "built-in-or-local-theme"` and dependencies must already exist.
Local/relative asset references and bundled theme assets remain follow-up
work; this slice deliberately rejects them instead of producing broken or
silently fetched resources. No network fetch or external script execution is
performed by registration.

The rendered HTML keeps the existing sandbox and CSP. A theme's author and
license come only from its `@author`/`@license` metadata; missing metadata
produces an explicit provenance warning and is never inferred or invented.

## Current limitations and next #54 work

- No preview/undo history for theme-registry changes beyond the current
  immediate preview.
- No export of registered CSS, theme asset bundling, project archive or
  `.vscode/settings.json`/`.marprc` generation.
- No automatic reading of an external file or directory; callers must pass CSS
  explicitly. The compatibility harness therefore still records the default
  fallback for `theme.css` unless a test explicitly registers it.
- No community-theme download or license verification; remote resources are
  blocked rather than fetched.

## Evidence

- `src/lib/__tests__/local-themes.test.ts` covers registration, metadata,
  inherited sizes, rendered CSS, removal/fallback, duplicate names, unknown
  imports, provenance warnings, unsafe CSS, remote/local references and size
  limits.
- `tests/compat/local-themes.test.ts` registers the shared MIT-licensed
  `tests/fixtures/compatibility/project/theme.css` and renders the shared
  `theme-css.md` fixture. The existing pinned CLI semantic comparison remains
  in [Marp compatibility](marp-compatibility.md).
- `tests/browser/design-system.spec.ts` covers the accessible file input,
  provenance display, theme selection and rendered preview, session retention,
  removal/fallback/focus, axe checks, recoverable associated errors, reload
  persistence, audience-window loading, persisted removal and exact CSS
  export with an identifiable filename.
- `src/lib/__tests__/local-theme-storage.test.ts` covers save/reload round-trip,
  revalidation and cleanup, unavailable storage, quota failures and the total
  size limit without dropping session themes.
- Current route-byte cost and budgets are recorded in [load budget](load-budget.md);
  with the registry, manager UI and persistence the current cold routes are
  editor **1,295,513**, audience **1,246,226** and presenter **1,249,489** bytes,
  still under the unchanged 1.30 MB cap with **4,487 bytes** of editor headroom.
