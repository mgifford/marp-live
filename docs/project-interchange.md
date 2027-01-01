# Project interchange: editable authoring project export (#54)

Status: first authoring-project interchange slice, 1 January 2027. **File → Save authoring project…** now creates a separate editable project ZIP for VS Code and the official Marp CLI. This is not the public audience bundle and does not replace exact Markdown/JSON export.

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
- `.vscode/settings.json` — generated only when local theme CSS is present. It contains a single `markdown.marp.themes` array of `./themes/*.css` paths; it does not enable arbitrary HTML, local-file access or execution.
- `README.md` — confirms the exact/private-source boundary, gives pinned Marp CLI commands, VS Code notes and a GitHub Pages privacy warning. It contains no deck notes.
- `manifest.json` — `marp-live-project` v1 with `scope: "authoring"`, exact source size/SHA-256, theme name/path/hash/provenance, asset paths/sizes/hashes/MIME types, unbundled references and `generatedFiles`.

Asset limits are **100 files, 5 MB per file and 20 MB total**. Paths are normalized and bounded, reject absolute/drive paths, traversal, control characters and Windows-reserved names, and treat case-insensitive duplicate paths as conflicts. Scripts, HTML, CSS, Markdown, JSON and config files are not accepted as assets; those are generated separately.

## Standard-tool handoff

The generated README uses the version pinned by the compatibility contract, **Marp CLI 4.5.1**, and keeps the commands explicit:

```sh
# HTML (Marp CLI default output; arbitrary HTML stays disabled)
npx @marp-team/marp-cli@4.5.1 --theme-set ./themes -- deck.md

# Browser-based PDF/PPTX conversion; --allow-local-files is only for trusted projects
npx @marp-team/marp-cli@4.5.1 --theme-set ./themes --pdf --allow-local-files -- deck.md
npx @marp-team/marp-cli@4.5.1 --theme-set ./themes --pptx --allow-local-files -- deck.md
```

Omit `--theme-set ./themes` when no local themes were included. `--allow-local-files` is an upstream security opt-in, not a default; use it only with source and assets you trust. `--pptx` is a picture-based conversion and `--pptx-editable` remains upstream experimental; neither is claimed as an accessible editable output here. See [print and PDF](print-and-pdf.md) and the official Marp CLI documentation for your installed version.

For VS Code, open the extracted folder as the workspace and use **Marp for VS Code**. The included `.vscode/settings.json` registers relative theme paths through `markdown.marp.themes`; the archive does not install the extension, change user/global settings or enable untrusted HTML.

For an optional GitHub Pages handoff, the README says to build HTML and publish only the generated public output with its referenced assets. Do not publish `deck.md` or this exact authoring archive when they contain speaker notes or private comments; a public repository can still expose committed source even if Pages publishes a subdirectory. The README does not create a workflow, repository, credentials or remote writes.

## Evidence and limits

- Unit coverage: [`src/lib/__tests__/project-archive.test.ts`](../src/lib/__tests__/project-archive.test.ts) checks byte-exact source with BOM/CRLF and private notes, theme closure/inheritance, asset inference, deterministic bytes and manifest, settings/README content, unsafe paths, unsupported types, ambiguous/duplicate paths and count/size limits.
- Browser coverage: [`tests/browser/project-archive.spec.ts`](../tests/browser/project-archive.spec.ts) downloads a real project ZIP, checks exact source/theme/asset/settings/README/manifest contents, verifies the explicit consent gate, missing-reference warning, unsupported-asset recovery, focus restoration and axe WCAG checks.
- Real CLI check at this slice: an archive generated from the shared #59 project fixture (with `compat-fixture` theme and its SVG) was extracted and converted with **Marp CLI 4.5.1** using `--no-config-file --theme-set ./themes -- deck.md`. The output used the included theme and referenced `assets/accessibility-mark.svg`; no remote request was needed. This is a fixture check, not a universal export or manual VS Code result.
- **Not yet implemented:** project import/ZIP reading, preview and reversible apply; project-folder picker; `.marprc` generation; live preview/persistence of imported relative images; associated local theme assets/fonts; and the optional Pages workflow/template. The VS Code preview and broader CLI/PDF/PPTX fidelity still need a real manual check. #54 remains open.
- No new dependency, network fetch, service, credentials requirement, CSP weakening or arbitrary runtime plugin was introduced. Load-budget and manual-test evidence are tracked alongside the slice.
