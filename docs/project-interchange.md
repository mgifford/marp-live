# Project interchange: editable authoring project export and import (#54)

Status: authoring-project interchange slices, 1 January 2027. **File → Save authoring project…** creates a separate editable project ZIP for VS Code and the official Marp CLI. **File → Open authoring project (.zip)…** previews and imports exact Markdown and local theme CSS. This is not the public audience bundle and does not replace exact Markdown/JSON export.

> **Privacy warning:** this archive contains the exact Markdown source, including speaker notes, resources, presentation scripts, labelled comments and unlabelled comments. The dialog requires an explicit acknowledgement before saving. Use the public audience bundle for sharing.

## Export boundaries

| Artifact | Exact source? | Private speaker material | Main use |
| --- | --- | --- | --- |
| Markdown `.md` / `marp-live-deck` JSON | Yes | May contain it | Exact single-file source and Marp Live round trip |
| **Authoring project `.zip`** | **Yes, byte-for-byte** | **Yes; explicit consent required** | Continue editing in VS Code or Marp CLI with local themes/assets |
| Public offline bundle `.zip` | Audience projection, not exact | Excluded unless explicitly opted into `speaker/` files | Public distribution and handout delivery |

The authoring-project builder is [`src/lib/project-archive.ts`](../src/lib/project-archive.ts). It is lazy-loaded only when the dialog action is used; no dependency was added.

## Archive contents

The filename is `<safe-deck-title>-<optional-date>-project.zip`. Entries are stored in deterministic path order with a manifest.

- `deck.md` — the exact current Markdown bytes, including BOM/CRLF, directives, notes and private comments. It is never rebased or rewritten.
- `themes/<name>.css` — the active registered local theme and its transitive local `@import` dependencies. Built-in Marp themes (`default`, `gaia`, `uncover`) are not copied. If the active theme is not registered locally, the manifest records a warning and no theme CSS is added.
- `themes/...` assets — **not yet supported**; the current theme validator still rejects local asset references. Use `fontPath`-free/local-only CSS or wait for the associated-assets slice.
- Explicitly selected local assets — images, fonts, audio and video only. Selected basenames are placed at their referenced project-relative path when the reference is unambiguous; an unreferenced file goes under `assets/`. Unmatched references are listed in `manifest.json` and the dialog status; nothing is fetched.
- `.marprc.yml` — safe non-executable Marp CLI config. It always sets `html: false` and adds `themeSet: ./themes` only when local theme CSS is included. It never enables local-file access, scripts or arbitrary plugins and is never executed by Marp Live.
- `.vscode/settings.json` — generated only when local theme CSS is present. It contains a single `markdown.marp.themes` array of `./themes/*.css` paths; it does not enable arbitrary HTML, local-file access or execution.
- `README.md` — confirms the exact/private-source boundary, gives pinned Marp CLI commands, VS Code notes and a GitHub Pages privacy warning. It contains no deck notes.
- `manifest.json` — `marp-live-project` v1 with `scope: "authoring"`, exact source size/SHA-256, theme name/path/hash/provenance, asset paths/sizes/hashes/MIME types, unbundled references and `generatedFiles`.

Asset limits are **100 files, 5 MB per file and 20 MB total**. Paths are normalized and bounded, reject absolute/drive paths, traversal, control characters and Windows-reserved names, and treat case-insensitive duplicate paths as conflicts. Scripts, HTML, CSS, Markdown, JSON and config files are not accepted as assets; those are generated separately.

## Import: exact Markdown, local themes and project assets

**File → Open authoring project (.zip)…** or **Open authoring project folder…** inspects source before changing the editor:

- Requires `deck.md` or exactly one other root Markdown file (excluding `README.md`). The selected source is shown in a scrollable preview with its private-note warning.
- Accepts stored and standard deflate ZIP entries, validates UTF-8 names/content and CRC32, and rejects invalid local headers, ZIP64, multi-volume archives, encryption, symlinks, unsupported compression, absolute/traversal paths, case-insensitive duplicate paths, missing/ambiguous decks and archives beyond **200 entries, 26 MiB compressed, 26 MiB expanded, 1,000,000 deck bytes, 128 KiB per theme and 5 MiB per asset**.
- Reads root/theme CSS candidates (root `.css` or `themes/*.css`) through the same local-theme scanner, so remote references, local theme-asset references and unsafe CSS are rejected before apply.
- Lists assets and ignored files and warns about missing relative image references. On Apply, explicitly selected archive assets are stored in browser IndexedDB (`marp-live-project-assets`, `asset-sets` store, keyed by a generated project asset-set id) and the current id is linked from `marp-live:current-project-assets:v1` in localStorage. The total asset limit remains 20 MiB.
- The renderer resolves relative Markdown image/media references to **data URLs only in the rendered HTML**, so the saved Markdown keeps its exact relative paths. This works in the editor preview, reloads, audience windows and presenter windows; the original archive remains untouched.
- Applies exact Markdown as one replacement with the existing recovery copy and Undo history; it never rewrites the source. Local themes are registered in dependency order, identical already-registered themes are reused, and a conflicting duplicate name fails with rollback of newly registered themes. Theme and asset storage failures keep the session usable and report warnings; missing storage leaves assets available for this session only.
- Audience/presenter session snapshots retain the optional project asset-set id so a clean window loads the matching assets. Starting a new/reset/imported deck clears the current asset association; saving a new asset set or clearing the association prunes stored sets that are neither current nor referenced by a saved session snapshot. Existing session sets remain available until their session is evicted or **Clear all local data** is used, which clears the whole asset database and pointer.
- Does not execute `.vscode/settings.json`, `README.md`, `manifest.json` or any imported config/script. Import is local-only, lazy-loaded and makes no network request.

Folder import uses the browser directory picker (`webkitdirectory` / File API) subject to browser support. It strips the selected folder's top-level name, reads only root Markdown/CSS, `themes/*.css`, `manifest.json`, `.vscode/settings.json` and allowlisted image/font/audio/video assets, and never reads unrelated trees such as `.git` or `node_modules`. The selected files are converted to a bounded stored ZIP in memory and passed through the same validation, preview, theme/asset persistence and apply pipeline. No files are written to disk by Marp Live.

Project assets are rendered by the existing image/media elements; theme CSS that references local assets/fonts is still rejected by the local-theme validator. The data-URL form is intentionally limited to the rendered iframe, because Markdown-it rejects `data:` image targets in authored Markdown. A future slice can widen asset handling to theme-local files and additional media, plus explicit eviction controls for retained session sets.

## Standard-tool handoff

The generated README uses the version pinned by the compatibility contract, **Marp CLI 4.5.1**, and relies on the included `.marprc.yml` being auto-loaded from the project directory:

```sh
# HTML (Marp CLI default output; arbitrary HTML stays disabled)
npx @marp-team/marp-cli@4.5.1 -- deck.md

# Browser-based PDF/PPTX conversion; --allow-local-files is only for trusted projects
npx @marp-team/marp-cli@4.5.1 --pdf --allow-local-files -- deck.md
npx @marp-team/marp-cli@4.5.1 --pptx --allow-local-files -- deck.md
```

If you pass `--no-config-file`, add `--theme-set ./themes` explicitly (only needed when local themes were included). `--allow-local-files` is an upstream security opt-in, not a default; use it only with source and assets you trust. `--pptx` is a picture-based conversion and `--pptx-editable` remains upstream experimental; neither is claimed as an accessible editable output here. See [print and PDF](print-and-pdf.md) and the official Marp CLI documentation for your installed version.

### Marp Core v5 and the CLI

Marp Live now renders with Marp Core **5.1.0**. Marp CLI 4.5.1, the version pinned by the compatibility contract and generated README, normally bundles Core 4.4.0. In this repository the CLI detects the locally installed Core 5.1.0 and resolves `@marp-team/marp-core/full` when available. That entrypoint registers a different plugin set from Marp Live's curated MathJax + Shiki setup and can attempt Pele-based Mermaid rendering; an extracted project archive has no `node_modules`, so running the generated commands outside this repository normally uses the CLI's bundled v4 engine instead.

The generated README includes this version caveat. To build with v5 and the same curated plugins as Marp Live, work in the extracted project:

1. Install the matching local Core and plugin peers. This was verified in an otherwise empty project folder and leaves no `package.json` behind:

   ```sh
   npm install --no-save --no-package-lock \
     @marp-team/marp-core@5.1.0 shiki@4.8.3 @mathjax/src@4.1.3 \
     @mathjax/mathjax-bbm-font-extension@4.1.3 \
     @mathjax/mathjax-bboldx-font-extension@4.1.3 \
     @mathjax/mathjax-dsfont-font-extension@4.1.3 \
     @mathjax/mathjax-mhchem-font-extension@4.1.3
   ```

2. Add `marp-live-engine.mjs` beside `deck.md`:

   ```js
   import { Marp } from '@marp-team/marp-core';
   import mathjax from '@marp-team/marp-core/plugins/mathjax';
   import shiki from '@marp-team/marp-core/plugins/shiki';

   export default (options = {}) => {
     const marp = new Marp({
       ...options,
       html: false,
       script: false,
       emoji: { shortcode: true, unicode: true },
     });
     marp.use(mathjax());
     marp.use(shiki());
     return marp;
   };
   ```

3. Run the CLI with that engine. The included `.marprc.yml` still auto-loads the local theme:

   ```sh
   npx --yes @marp-team/marp-cli@4.5.1 --engine ./marp-live-engine.mjs -- deck.md
   ```

4. Confirm the version banner reports `@marp-team/marp-core v5.1.0`. The v5 engine leaves Mermaid fences as source for the app's browser adapter, rather than enabling Pele. Without the engine, the CLI resolves Core's `full` entrypoint and may log a missing-Pele error when the deck contains Mermaid.

The same local-install requirement applies to PDF/PPTX commands: add `--engine ./marp-live-engine.mjs` before the conversion flags when v5 parity matters. Marp for VS Code has its own bundled engine; its v5 availability and output remain a manual check, not inferred from the CLI.

For VS Code, open the extracted folder as the workspace and use **Marp for VS Code**. The included `.vscode/settings.json` registers relative theme paths through `markdown.marp.themes`; the archive does not install the extension, change user/global settings or enable untrusted HTML.

For an optional GitHub Pages handoff, the README says to build HTML and publish only the generated public output with its referenced assets. Do not publish `deck.md` or this exact authoring archive when they contain speaker notes or private comments; a public repository can still expose committed source even if Pages publishes a subdirectory. The README does not create a workflow, repository, credentials or remote writes.

## Evidence and limits

- Unit coverage: [`src/lib/__tests__/project-archive.test.ts`](../src/lib/__tests__/project-archive.test.ts) checks byte-exact source with BOM/CRLF and private notes, theme closure/inheritance, asset inference, deterministic bytes and manifest, `.marprc.yml`/settings/README content, unsafe paths, unsupported types, ambiguous/duplicate paths and count/size limits.
- Browser coverage: [`tests/browser/project-archive.spec.ts`](../tests/browser/project-archive.spec.ts) downloads a real project ZIP, checks exact source/theme/asset/settings/README/manifest contents, verifies the explicit consent gate, missing-reference warning, unsupported-asset recovery, focus restoration and axe WCAG checks.
- Import unit coverage: [`src/lib/__tests__/project-archive-import.test.ts`](../src/lib/__tests__/project-archive-import.test.ts) covers stored and deflate entries, exact UTF-8/BOM source, root-Markdown selection, binary asset retention, warnings, traversal, duplicates, symlinks, encryption, CRC failures, expansion limits, unsupported compression, theme validation and folder filtering/relative paths. [`project-assets.test.ts`](../src/lib/__tests__/project-assets.test.ts) covers reference normalization and data-URL maps; `marp.test.ts` covers renderer-only asset resolution; `audience.test.ts` covers the optional asset-set id.
- Browser coverage in [`tests/browser/project-import.spec.ts`](../tests/browser/project-import.spec.ts) covers a real export → preview → apply cycle, theme re-registration, relative-image resolution in editor/audience/presenter, reload, Undo/Redo, exact asset-free import, unreadable archive errors, focus restoration, axe, folder import and Clear all local data removing asset sets.
- Real CLI checks at these slices: an archive generated from the shared #59 project fixture (with `compat-fixture` theme and its SVG) was extracted and converted with **Marp CLI 4.5.1**. The default check ran with no `--theme-set` or `--no-config-file`; the generated `.marprc.yml` auto-loaded `themeSet: ./themes`, the output used the included theme and referenced `assets/accessibility-mark.svg`. After the v5 migration, a fresh project folder with the same theme/config, local Core 5.1.0 + Shiki/MathJax peers and `marp-live-engine.mjs` converted cleanly with `npx --yes @marp-team/marp-cli@4.5.1 --engine ./marp-live-engine.mjs -- deck.md`: the version banner reported the user-installed Core 5.1.0, the theme auto-loaded, output contained Shiki markup and labelled MathJax, and the Mermaid fence stayed source. This is a fixture check, not a universal export or manual VS Code result.
- **Not yet implemented:** associated local theme assets/fonts; optional per-set asset management UI; and the optional Pages workflow/template. The VS Code preview and broader CLI/PDF/PPTX fidelity still need a real manual check. #54 remains open.
- **Current limitations:** Undo/Redo and the recovery banner restore Markdown history, but they do not rewind the current project asset-set association; starting a new/reset/imported deck clears the association. Unreferenced sets are pruned automatically, while sets referenced by saved audience/presenter snapshots are retained until those sessions are evicted or **Clear all local data** is used.
- No new dependency, network fetch, service, credentials requirement, CSP weakening or arbitrary runtime plugin was introduced. Load-budget and manual-test evidence are tracked alongside the slice.
