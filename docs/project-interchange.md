# Project interchange: editable authoring project export and import (#54)

Status: authoring-project interchange slices, 2 January 2027. **File → Save authoring project…** creates a separate editable project ZIP for VS Code and the official Marp CLI. **File → Open authoring project (.zip)…** previews and imports exact Markdown, local theme CSS and their relative project assets. This is not the public audience bundle and does not replace exact Markdown/JSON export.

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
- Theme CSS files — the active registered local theme and its transitive local `@import` dependencies, copied byte-for-byte. Imported project themes keep their original project-relative path (`themes/...` or root-level `.css`) so their relative `url()` references keep resolving; standalone local themes are written under `themes/`. Built-in Marp themes (`default`, `gaia`, `uncover`) are not copied. If the active theme is not registered locally, the manifest records a warning and no theme CSS is added.
- Theme CSS `url()` assets — images and fonts referenced relative to an included theme are included at their project-relative paths when present in the current stored project assets or selected files. Missing theme assets are listed in `manifest.json` `unbundledReferences` and the dialog status; nothing is fetched and the theme CSS is not rewritten.
- Project assets — stored project assets from the current browser project are included automatically. Additional explicitly selected images, fonts, audio or video are merged with them; selected basenames are placed at their referenced project-relative path when unambiguous, and an unreferenced file goes under `assets/`. Unmatched references are listed in `manifest.json` and the dialog status; nothing is fetched.
- `.marprc.yml` — safe non-executable Marp CLI config. It always sets `html: false`; it sets `themeSet: ./themes` when every included theme is under `themes/`, otherwise a safe explicit list of the included theme file paths. It never enables local-file access, scripts or arbitrary plugins and is never executed by Marp Live.
- `.vscode/settings.json` — generated only when local theme CSS is present. It contains a `markdown.marp.themes` array of the included theme CSS paths; it does not enable arbitrary HTML, local-file access or execution.
- `README.md` — confirms the exact/private-source boundary, gives pinned Marp CLI commands, VS Code notes and a GitHub Pages privacy warning. It contains no deck notes.
- `manifest.json` — `marp-live-project` v1 with `scope: "authoring"`, exact source size/SHA-256, theme name/path/hash/provenance, asset paths/sizes/hashes/MIME types, unbundled references and `generatedFiles`.

Asset limits are **100 files, 5 MB per file and 20 MB total**. Paths are normalized and bounded, reject absolute/drive paths, traversal, control characters and Windows-reserved names, and treat case-insensitive duplicate paths as conflicts. Scripts, HTML, CSS, Markdown, JSON and config files are not accepted as assets; those are generated separately.

## Import: exact Markdown, local themes and project assets

**File → Open authoring project (.zip)…** or **Open authoring project folder…** inspects source before changing the editor:

- Requires `deck.md` or exactly one other root Markdown file (excluding `README.md`). The selected source is shown in a scrollable preview with its private-note warning.
- Accepts stored and standard deflate ZIP entries, validates UTF-8 names/content and CRC32, and rejects invalid local headers, ZIP64, multi-volume archives, encryption, symlinks, unsupported compression, absolute/traversal paths, case-insensitive duplicate paths, missing/ambiguous decks and archives beyond **200 entries, 26 MiB compressed, 26 MiB expanded, 1,000,000 deck bytes, 128 KiB per theme and 5 MiB per asset**.
- Reads root/theme CSS candidates (root `.css` or `themes/*.css`) through the same local-theme scanner. Remote references, unsafe CSS and relative theme assets that do not resolve to an asset in the archive are rejected before apply; included assets are validated and stored with the other project assets.
- Lists assets and ignored files and warns about missing relative image references. On Apply, explicitly selected archive assets are stored in browser IndexedDB (`marp-live-project-assets`, `asset-sets` store, keyed by a generated project asset-set id) and the current id is linked from `marp-live:current-project-assets:v1` in localStorage. The total asset limit remains 20 MiB.
- The renderer resolves relative Markdown image/media references and theme CSS `url()` references against the current project asset set, substituting **data URLs only in rendered HTML**. Saved Markdown and registered theme CSS stay byte-exact; the original archive remains untouched. This works in the editor preview, reloads, audience windows, presenter windows, standalone audience HTML, handout images and public bundle HTML. Unresolved theme assets become inert instead of triggering a same-origin request.
- Applies exact Markdown as one replacement with the existing recovery copy and Undo history; it never rewrites the source. Local themes are registered in dependency order, identical already-registered themes are reused, and a conflicting duplicate name fails with rollback of newly registered themes. Theme and asset storage failures keep the session usable and report warnings; missing storage leaves assets available for this session only.
- Audience/presenter session snapshots retain the optional project asset-set id so a clean window loads the matching assets. Starting a new/reset/imported deck clears the current asset association; saving a new asset set or clearing the association prunes stored sets that are neither current nor referenced by a saved session snapshot. Existing session sets remain available until their session is evicted, the set is explicitly deleted through **Advanced → Manage project assets…**, or **Clear all local data** clears the whole asset database, pointer and saved sessions. Deleting a set also removes saved session references to it so future sessions do not point at a missing record.
- Does not execute `.vscode/settings.json`, `README.md`, `manifest.json` or any imported config/script. Import is local-only, lazy-loaded and makes no network request.

Folder import uses the browser directory picker (`webkitdirectory` / File API) subject to browser support. It strips the selected folder's top-level name, reads only root Markdown/CSS, `themes/*.css`, `manifest.json`, `.vscode/settings.json` and allowlisted image/font/audio/video assets, and never reads unrelated trees such as `.git` or `node_modules`. The selected files are converted to a bounded stored ZIP in memory and passed through the same validation, preview, theme/asset persistence and apply pipeline. No files are written to disk by Marp Live.

Project assets are rendered by the existing image/media elements and by project-imported theme CSS. Standalone **Deck design → Import theme CSS** still requires a self-contained theme and rejects relative asset references; use authoring-project import when a theme has associated images or fonts. The data-URL form is render-only because Markdown-it rejects `data:` image targets in authored Markdown. A standalone theme asset picker remains follow-up work; the optional Pages workflow/template is documented in [the GitHub Pages handoff](github-pages-handoff.md).

## Managing stored project asset sets

**Advanced → Manage project assets…** opens the explicit storage manager:

- lists each stored project asset set with creation time, asset count and size, asset paths, whether it is the current project set and how many saved audience/presenter sessions reference it;
- provides **Refresh list** and a per-set **Delete…** action; every row's delete button has a name that includes its set details;
- opens the shared confirmation dialog before deletion. The confirmation explains whether the set is current, how many saved sessions reference it, and that deleting removes stored media and clears those session references while leaving Markdown and local theme CSS unchanged;
- returns focus to the originating row on cancel, restores focus to **Advanced** when the manager closes, and moves focus to the manager heading after a successful deletion;
- clears the current-project pointer when deleting the current set and refreshes the editor's in-memory project asset map so preview/export rendering stops loading deleted assets. Already-open audience/presenter windows may need reopening to drop assets they already loaded; newly opened sessions no longer reference the deleted set;
- leaves automatic pruning in place: unreferenced sets are still removed when a project is saved or its association is cleared. The manager is for sets retained by the current pointer or saved sessions, or for reviewing/clearing storage.

The manager is lazy: `project-assets` is imported only when the dialog opens or a stored set is loaded. No new storage key or dependency was added.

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

Marp Live now renders with Marp Core **5.1.0**. Marp CLI 4.5.1, the version pinned by the compatibility contract and generated README, normally bundles a Core 4.x engine (a fresh resolution on 1 January 2027 reported 4.4.1). In this repository the CLI detects the locally installed Core 5.1.0 and resolves `@marp-team/marp-core/full` when available. That entrypoint registers a different plugin set from Marp Live's curated MathJax + Shiki setup and can attempt Pele-based Mermaid rendering; an extracted project archive has no `node_modules`, so running the generated commands outside this repository normally uses the CLI's bundled v4 engine instead.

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

For an optional GitHub Pages handoff, use [the public-only Pages guide](github-pages-handoff.md) and its copyable [workflow template](examples/github-pages.yml). Publish only the reviewed public audience HTML or public offline-bundle files under `public/`; do not publish the exact authoring archive or a CLI-built page from a private source. The README still carries the privacy warning, and Marp Live does not create a repository, workflow, credentials or remote writes.

## Evidence and limits

- Unit coverage: [`src/lib/__tests__/project-archive.test.ts`](../src/lib/__tests__/project-archive.test.ts) checks byte-exact source with BOM/CRLF and private notes, theme closure/inheritance and source-path preservation, theme asset references and explicit `themeSet` lists, asset inference, deterministic bytes and manifest, `.marprc.yml`/settings/README content, unsafe paths, unsupported types, ambiguous/duplicate paths and count/size limits. [`theme-css.test.ts`](../src/lib/__tests__/theme-css.test.ts) covers path resolution, traversal/remote/data rejection and render-only URL rewriting.
- Browser coverage: [`tests/browser/project-archive.spec.ts`](../tests/browser/project-archive.spec.ts) downloads a real project ZIP, checks exact source/theme/asset/settings/README/manifest contents, verifies the explicit consent gate, missing-reference warning, unsupported-asset recovery, focus restoration and axe WCAG checks.
- Import unit coverage: [`src/lib/__tests__/project-archive-import.test.ts`](../src/lib/__tests__/project-archive-import.test.ts) covers stored and deflate entries, exact UTF-8/BOM source, root-Markdown selection, binary asset retention, warnings, traversal, duplicates, symlinks, encryption, CRC failures, expansion limits, unsupported compression, theme validation including present/missing theme assets, and folder filtering/relative paths. [`project-assets.test.ts`](../src/lib/__tests__/project-assets.test.ts) covers reference normalization and data-URL maps; `marp.test.ts` covers renderer-only asset resolution; `audience.test.ts` covers the optional asset-set id.
- Browser coverage in [`tests/browser/project-import.spec.ts`](../tests/browser/project-import.spec.ts) covers a real export → preview → apply cycle, theme re-registration, relative-image resolution in editor/audience/presenter, reload, Undo/Redo, exact asset-free import, unreadable archive errors, focus restoration, axe, folder import, Clear all local data removing asset sets and a theme-asset project round-trip: the imported theme background resolves to a data URL, standalone audience HTML embeds it, and re-export auto-includes the stored asset without rewriting theme CSS. [`tests/browser/project-assets-manager.spec.ts`](../tests/browser/project-assets-manager.spec.ts) covers the storage manager: two retained sets after re-import and an audience session, current/session retention labels, axe while open, cancel focus return, deleting a session-referenced set with reference cleanup, deleting the current set with pointer/database/list clearing, the result status and focus restoration to **Advanced**.
- Real CLI checks at these slices: an archive generated from the shared #59 project fixture (with `compat-fixture` theme and its SVG) was extracted and converted with **Marp CLI 4.5.1**. The default check ran with no `--theme-set` or `--no-config-file`; the generated `.marprc.yml` auto-loaded `themeSet: ./themes`, the output used the included theme and referenced `assets/accessibility-mark.svg`. After the v5 migration, a fresh project folder with the same theme/config, local Core 5.1.0 + Shiki/MathJax peers and `marp-live-engine.mjs` converted cleanly with `npx --yes @marp-team/marp-cli@4.5.1 --engine ./marp-live-engine.mjs -- deck.md`: the version banner reported the user-installed Core 5.1.0, the theme auto-loaded, output contained Shiki markup and labelled MathJax, and the Mermaid fence stayed source. A separate root-theme check with a relative SVG and the generated explicit `themeSet` list also converted with CLI 4.5.1 (fresh resolution: bundled Core 4.4.1). These are fixture checks, not a universal export or manual VS Code result.
- **Not yet implemented:** a standalone theme asset picker in Deck design. The optional Pages workflow template and guide are documented; publication itself was not executed. The VS Code preview and broader CLI/PDF/PPTX fidelity still need a real manual check. #54 remains open.
- **Current limitations:** Undo/Redo and the recovery banner restore Markdown history, but they do not rewind the current project asset-set association or deleted stored sets; starting a new/reset/imported deck clears the association. Unreferenced sets are pruned automatically; sets referenced by saved audience/presenter snapshots are retained until their session is evicted, explicitly deleted in the manager, or **Clear all local data** is used. Theme asset references are only resolved for project-imported themes with a persisted source path; if that asset set is later unavailable the render uses an inert asset rather than fetching a missing file. The public offline bundle embeds the current project asset data URLs in its HTML/handout when available, but its editable public Markdown still uses relative paths and selected-asset inclusion remains explicit.
- No new dependency, network fetch, service, credentials requirement, CSP weakening or arbitrary runtime plugin was introduced. Load-budget and manual-test evidence are tracked alongside the slice.
