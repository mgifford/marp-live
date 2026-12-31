# Local Marp theme CSS registration (`#54` first slice)

Status: foundational service and contract tests are implemented. The editor
file picker, persistence across reload, CSS export and associated local assets
are not wired yet; this slice does not claim a complete #54 workflow.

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
before rendering, so renderer state is not globally mutated. Registration is
currently session-only and is not stored in local storage or a draft.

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

- No editor file picker, accessible import/remove UI, preview/undo flow or
  persistence across reload yet.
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
- Current route-byte cost and budgets are recorded in [load budget](load-budget.md);
  the shared registry adds about 290 encoded bytes per cold route while staying
  under the unchanged 1.30 MB cap.
