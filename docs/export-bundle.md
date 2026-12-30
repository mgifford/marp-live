# Deterministic offline bundle, manifest and ODP/PPTX feasibility (Phase 5A.5)

**File → Handout and notes… → Save offline bundle (.zip)** creates a client-side ZIP for the current snapshot. It uses the same checkboxes and print layout as the handout. No service, telemetry, new dependency or network fetch is involved.

## Bundle contents

| Path | Visibility in manifest | When present |
| --- | --- | --- |
| `deck.md` | `public` | Always: the audience-projected Markdown (block/inline/unlabelled speaker comments removed; directives and code preserved). This is the editable source in the bundle, not the byte-exact original. Use Export Markdown for an exact copy. |
| `audience.html` | `public` | Always: the privacy-bounded standalone audience presentation. |
| `handout.html` | `public` | Always: the 1-up/four-up handout with no speaker material, using the selected print layout. |
| `speaker/handout.html` | `speaker` | Only when at least one optional speaker checkbox is selected; the handout contains only the selected notes/resources/script. |
| `speaker/speaker-notes.md` | `speaker` | Only on the same opt-in; only the selected speaker sections. |
| `assets/<name>` | `public` | Only files explicitly chosen in the local-assets file picker (allowlist). |
| `manifest.json` | not self-listed | Always. |

The manifest is deterministic JSON with:

```json
{
  "format": "marp-live-bundle",
  "version": 1,
  "scope": "public",
  "sourcePath": "deck.md",
  "sourceBytes": 1234,
  "sourceSha256": "…",
  "options": { "notes": false, "resources": false, "script": false, "layout": "one-up" },
  "artifacts": [
    { "path": "audience.html", "mimeType": "text/html;charset=utf-8", "bytes": 5678,
      "sha256": "…", "audience": "public", "kind": "audience-html" }
  ],
  "unbundledReferences": [
    { "url": "https://example.com/photo.png", "kind": "img", "status": "not-bundled" }
  ],
  "manifestPath": "manifest.json",
  "assetPolicy": "…"
}
```

`scope` is `speaker` when any speaker option is enabled; every artifact has its own `audience` value so a public reader can tell exactly which files are speaker-only. Without opt-in the archive contains no speaker entries or sentinel content. The manifest never includes artifact content. `manifest.json` is not self-checksummed (a file cannot contain its own final hash); all other artifacts have byte length, MIME type and SHA-256.

## Rendering reuse and privacy

The bundle renders the original deck once and the audience projection once. `audience.html` and both handout variants then reuse that single public render; the public and opted-in speaker handouts also reuse the original rendered deck/outline. This removes the extra renders done by the standalone handout builder (4→2 full `renderDeck` calls for a public-only bundle, 6→2 with speaker material). Public artifacts still use only HTML rendered from `rendered.audienceMarkdown`; speaker support content still appears only when opted in. Public audience HTML also omits the editor-only DOM diagnostics runtime, so exported `audience.html` does not carry geometry/contrast measurement code that only the authoring preview uses.

## Reproducible archive rules

- Files have a fixed order by path, UTF-8 names, stored (uncompressed) content, no platform extras and a fixed 1980-01-01 DOS timestamp. Repeated builds of the same source/options/assets yield identical bytes. The normally random CSP nonce is canonicalized from the document content hash for bundle HTML only; regular standalone exports keep random nonces.
- The implementation is a small local stored-ZIP writer, not a compression dependency. It uses CRC32, local/central directory records and the end record; no ZIP64. Files over 4 GiB or >65535 entries are rejected. Uncompressed bundles are larger than a deflate archive.
- `unzip -t` validates the archive; browser tests list with `unzip -Z1` and read `manifest.json`, HTML, source and speaker files with `unzip -p`. Unit tests parse the structure independently and verify CRC32, fixed timestamps, ordering and byte-identical rebuilds.

## Assets and missing URLs

- **Nothing is fetched at export time.** Remote media references are never silently downloaded or embedded. They appear in `manifest.unbundledReferences` with kind and `status: not-bundled`.
- Only files explicitly selected in the local-assets picker are bundled, under `assets/<sanitized name>`; duplicate names get a deterministic suffix. MIME type comes from the browser file type or a small extension fallback. Their sizes/SHA-256 are in the manifest and they are `audience: public` shared assets.
- Relative Markdown image references and common HTML media attributes (`img/src`, `source/src`, video/audio, poster, object/embed/iframe) matching a selected asset's basename are rewritten to `assets/…` in the public source, audience HTML and handouts. CSS `url()` and other unhandled reference types are not silently altered; they remain in the manifest's unbundled list for the author to act on. A relative reference without a selected matching asset is also reported, not treated as success.
- The list includes remote and unresolved references found in the generated audience HTML. It is a report, not a claim that every link in authored content has been enumerated. Inspect complex diagrams/custom CSS before treating a bundle as offline-complete.

## ODP and PPTX feasibility decision

**No ODP or PPTX implementation was added.** No dependency was added. This is a deliberate end of the feasibility study, not a claim of an export format.

- **ODP:** The old editor's "ODP" was HTML text plus image/diagram placeholders, not a faithful editable slide document. Upstream Marp CLI's documented converters are HTML, PDF, PPTX and images; it does not advertise ODP. Building valid ODP with styles, alt text, notes and geometry would be a new writer/converter project, not a small wrapper. Do not call a placeholder file an editable presentation. Recommend no in-app ODP route at present; if real ODP is needed, evaluate a dedicated upstream-capable converter separately against round-trip and accessibility tests.
- **PPTX:** [Marp CLI guidance](print-and-pdf.md) is the supported external path. Standard `--pptx` output uses pre-rendered slide backgrounds and supports presenter notes; it is not editable text/shape content. `--pptx-editable` is experimental, requires LibreOffice Impress as well as a browser, can fail or be incomplete with complex themes/styles, has lower reproducibility, and does not support presenter notes. An in-app browser reimplementation would add heavy dependencies and lose fidelity. Recommend an explicit documented CLI handoff only, never a button that implies a faithful editable PowerPoint from the browser.
- These are feasibility conclusions from the current upstream docs and the old-export inspection; **no CLI/ODP/PPTX conversion was executed in this repository**. Add an implementation only as a separately tested slice with clear editable/accessibility limits.

## Remaining limits and evidence

- Unit: `src/lib/__tests__/zip.test.ts` (CRC, stored structure, UTF-8 ordering/fixed time), `export-bundle.test.ts` (manifest, hashes/sizes, determinism, speaker sentinels, assets/rewrites, unbundled references) and `export-render-reuse.test.ts` (two renderer calls for both handout variants).
- Browser: `tests/browser/bundle.spec.ts` covers real download, system `unzip -t`/listing/read, public-only contents, opt-in speaker labels/contents, explicit local file picker and rewritten HTML/source.
- Manual review still needed: screen readers, OS archive tools other than `unzip`, very large assets, non-image local resources, custom CSS/theme URLs, fonts and real offline playback. No security claim beyond the stated CSP/sanitization and no claim that every referenced URL is discoverable.
