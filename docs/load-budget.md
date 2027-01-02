# Production load and render budget

`scripts/measure-load.mjs` measures the built application through Playwright
Chromium against `vite preview` on `127.0.0.1`. Each cold scenario gets a fresh
browser context; the warm scenario reloads the context used by the plain
scenario. Byte counts come from Playwright `request.sizes()`: `encodedBodyBytes`
is the wire-compressed response body (with `networkBytes` also including
response headers) and `decodedBodyBytes` is the browser-decoded body. Timings
are wall-clock from the edit action (or navigation) until the target slide DOM
is visible, so they include the existing 300 ms preview debounce.

Run it after a production build:

```bash
pnpm build
pnpm measure --check --json artifacts/load-measurements.json
```

## Method notes

- Before numbers are from `main` at `9fbd5f8`. To isolate the toolchain,
  bundling and workspace changes, that worktree used the same plain starter
  deck as the after build (the default deck's Mermaid/Twemoji content was
  temporarily replaced). No other source changes were made in the before
  worktree. After numbers include the Phase 1D toolchain upgrade, Phase 2A
  workspace, Phase 2B draft UI + reliability, Phase 2C source tools/metadata and
  the Phase 2 accessibility acceptance changes and the Phase 3.1 presentation
  appearance, the Phase 3.2 theme/template foundation, the Phase 3.3
  readability/geometry slice, the Phase 3.4 deterministic review and the Phase
  3.5 repair/editorial slice, the Phase 4A shared-entry audience route, the #38 reload-race hotfix, the Phase 4B presenter workspace, the deck-wide heading-order review and the discoverability/starter/example refinement. The opt-in legacy converter is a separate lazy chunk and is not in the cold plain load.
- Values below are the median of three consecutive local runs on the same
  machine (macOS arm64, Node 22.23.5). This is a regression signal, not a
  cross-device performance claim. CI enforces bytes/requests, not timings,
  because runner timing is noisy.
- A cold plain load is the default deck with no diagrams or math. The diagram,
  math and 60-slide rows measure the **incremental** requests and time after
  loading that plain page, clearing the preview debounce only as part of the
  measured action.
- The `code` row measures the first highlighted code block after the plain
  editor page. It was added with the Marp Core v5 migration; v4 shipped code
  highlighting inside its Core chunk, so there was no comparable lazy request.

## Current snapshot — Marp Core v5.1.0 and project asset management (2 January 2027)

Three-run medians from `pnpm build && pnpm measure`, on the same machine and
configuration described above:

| Scenario | Requests | Encoded body bytes | Median ms |
| --- | ---: | ---: | ---: |
| Editor, cold | 8 | 969,420 | 1,018 |
| Warm reload (same context) | 1 | 0 (127 network bytes) | 918 |
| Audience, cold | 8 | 915,264 | 674 |
| Presenter, cold | 8 | 918,546 | 649 |
| First Mermaid diagram, after load | 15 | 140,687 | 884 |
| First highlighted code block, after load | 1 | 1,437,935 | 849 |
| Inline math, after load | 0 | 0 | 400 |
| 60-slide update | 0 | 0 | 542 |

These are the current enforced values. The historical tables below record the
measurements at each earlier slice and are not current route counts.

## Earlier before/after baseline (historical)

| Scenario | Requests before → after | Encoded body before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Plain deck, cold load | 8 → 7 | 1,351,186 → 1,298,348 | 1,081 → 1,080 |
| Warm reload (same context) | 1 → 1 | 0 → 0 | 931 → 917 |
| First Mermaid diagram, after load | 9 → 15 | 67,556 → 140,642 | 931 → 903 |
| Inline math, after load | 0 → 0 | 0 → 0 | 395 → 392 |
| 60-slide update | 0 → 0 | 0 → 0 | 954 → 546 |

The cold plain load saves **52,838 encoded bytes** and one request.
The toolchain-only Phase 1D state used 7 requests and 1,198,485 bytes; the
workspace, Phase 2B draft UI and Phase 2C metadata/source tools add their shared
runtime chunk, component code, file controls and YAML metadata editor
(then 7 requests, 1,298,348 bytes), still below baseline. The legacy migration
converter is a separate lazy chunk (about 13 KB) and is not requested by a
plain cold load. The baseline's `manualChunks` configuration emitted a `modulepreload` for the
Mermaid vendor chunk on every page (92,388 encoded bytes). After the Vite 8
upgrade, Mermaid is split into on-demand chunks: the diagram column therefore
looks larger by itself, while the total diagram page is still lower
(1,418,742 → 1,435,863 encoded bytes) and the plain page no longer pays for
Mermaid. The long-deck timing median was lower after the change, but it is
noticeably noisy (one later local run was close to the baseline value), which
is why timings are recorded rather than gated.

### #51 route-entry split (historical, 30 December 2026)

The first #51 slice replaces the single all-app `src/main.ts` with separate
`src/main.ts`, `src/audience.ts` and `src/presenter.ts` entries; each HTML page
uses its own entry. A shared CSS bundle (`build.cssCodeSplit: false`) avoids
extra stylesheet requests. Baseline is an untouched `origin/main` worktree
(`6061419`) measured with the same route-aware script; both columns are median
of three runs.

| Scenario | Requests before → after | Encoded body before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Editor, cold | 6 → 7 | 1,295,983 → 1,298,348 | 1,138 → 1,066 |
| Audience, cold | 4 → 7 | 1,293,598 → 1,246,664 | 710 → 687 |
| Presenter, cold | 4 → 7 | 1,293,620 → 1,250,012 | 691 → 695 |

The audience route is 46,934 body bytes below the older #51 baseline and the presenter is 43,608 below it; the editor is now 2,365 bytes above that earlier baseline (still within the unchanged 1.30 MB byte cap). Request count rises
by one for the editor and three for the other routes because the split adds
shared runtime/style chunks. A split with per-route CSS produced 9/8/8 requests,
so I chose the single shared CSS: all three routes were at 7 requests at that
slice, inside the existing 8-request budget. Timings are recorded and noisy; they are not gated. A later sample moved math from ~379 to ~828ms with identical bytes/requests and no math code path change, which illustrates the noise. The #51 render-option slice added about 50 bytes per cold route; the explicit review-service split then removed ~5.3 KB from both non-editor routes and added 126 bytes to the editor; the export-render-reuse slice reduced the editor by 4 bytes (1,289,070→1,289,066) with audience and presenter unchanged; the editor-only diagnostics boundary then removed 1,980 bytes from audience and 1,982 from presenter, while adding 372 bytes to the editor (diagnostics now live in its lazy Preview chunk); the optional-enhancement split then removed another 302 bytes from editor and audience and 300 from presenter; the local-theme registry adds 293 bytes to editor, 289 to audience and 290 to presenter; the local-theme manager UI adds another 3,403 bytes to the editor and 1,573 to audience/presenter because the single shared CSS bundle carries its dialog styles; the local-theme persistence layer adds 997 to editor, 687 to audience and 602 to presenter; the local-theme CSS export action adds 118 to editor and 6 each to audience/presenter; the authoring-project export UI adds 1,566 to editor and 30 each to audience/presenter; the authoring-project import UI moves editor to 1,297,780 and presenter to 1,249,562 while audience is 1,246,224 (both 9 KB project builder/importer chunks remain lazy); the project-asset preview/store wiring moves editor to 1,298,257, audience to 1,246,663 and presenter to 1,250,014, with the 1.9 KB asset-store chunk loaded only when a stored project-asset pointer exists; the project-folder picker then adds 45 bytes to the editor and leaves audience/presenter unchanged; the safe `.marprc.yml` archive addition shifts the editor to 1,298,300 through the lazy-chunk name/gzip hash, with no new initial request; the automatic asset-set pruning logic moves the final route values to editor 1,298,348, audience 1,246,664 and presenter 1,250,012.
Warm reload stays 1 request / 0 body; the Mermaid diagram now loads its 1.2 KB
lazy enhancement wrapper (15 requests, 140,642 body bytes, still inside the
16-request/150 KB budget); math and 60-slide increments stay at zero
requests/bytes. Optional chunks remain lazy; the route-entry slice itself did
not move Marp (later diagnostics, enhancement and theme-registry boundaries do).

#51's architecture slices are complete and the issue was closed after its
acceptance map. Later #52/#54 work adds optional diagnostics and local theme
registration without changing the route-split evidence above.

What the cold plain load now consists of: a smaller editor entry plus shared
runtime/preview/route chunks, a single CSS bundle, and the Marp Core v5 +
MathJax `marp-core` chunk (2,455,147 raw bytes / 839,223 encoded body bytes at
this build), which is the dominant cost. The optional legacy-migration chunk is
paid for only when File → Convert legacy deck… is used. MathJax is already in
the always-loaded renderer chunk, so math adds no new request after that chunk
loads. Mermaid and Shiki are the heavy code loaded on demand.

## Shiki lazy-load cost (v5)

Marp Core v5 splits code highlighting into an optional Shiki bundle. The new
`code` scenario loads the plain editor first, then fills one `js` fence and
waits for `pre.shiki.marp-shiki`. It adds **1 request and 1,437,935 encoded body
bytes** (8,999,227 decoded bytes; the chunk is 8,999,227 raw bytes, or about
1.44 MB encoded). The same chunk is not requested for Mermaid-only, math-only,
unlabelled or indented code.

A cold code deck pays the base editor route plus this increment: 969,420 +
1,437,935 = about 2.41 MB and 9 requests at this build. The enforced code
budget is **1 request and 1,500,000 encoded body bytes**; it was added with the
migration so future grammar growth is visible. The browser suite also verifies
the lazy split: a `js` fence requests the Shiki chunk, while a Mermaid-only deck
with math and unlabelled code does not.

## Enforced budgets

`pnpm measure --check` fails if any of these regress:

| Scenario | Budget |
| --- | --- |
| Plain deck, cold load | ≤ 8 requests, ≤ 1,300,000 encoded body bytes |
| Audience cold (valid local session) | ≤ 8 requests, ≤ 1,300,000 encoded body bytes |
| Presenter cold (valid local session) | ≤ 8 requests, ≤ 1,300,000 encoded body bytes |
| Warm reload | ≤ 1 request, ≤ 2,000 network bytes |
| Mermaid diagram, after load | ≤ 16 requests, ≤ 150,000 encoded body bytes |
| First highlighted code block, after load | ≤ 1 request, ≤ 1,500,000 encoded body bytes |
| Inline math, after load | 0 requests, 0 encoded body bytes |
| 60-slide update | 0 requests, 0 encoded body bytes |

The cold-load budget was raised from 1,250,000 to **1,300,000 encoded bytes**
with Phase 2C: source tools, Deck settings metadata and the YAML editor added
37,797 measured bytes to the Phase 2B cold load (after moving the opt-in
migration converter to a lazy chunk). The Phase 2B reliability pass adds a
further 1,966 bytes; the Phase 2 accessibility acceptance changes add 257
more; the Phase 3.1 presentation appearance adds another 1,425; and the
Phase 3.2 theme/template foundation adds 3,867; and the Phase 3.3
readability/geometry slice adds 2,396; and the Phase 3.4 deterministic review
adds 5,287; the Phase 3.5 repair/editorial slice adds 5,984; and the Phase 4A
audience route adds 3,648 while consolidating startup chunks from 8 requests to
6; the #38 reload-race hotfix adds 27; and the Phase 4B presenter workspace adds
7,261; the deck-wide heading-order review adds 213; the workspace discoverability, starter and example refinement adds 3,856;
the presentation appearance canvas and route-title refinement adds 126; the export filename/public-projection foundation adds 689; the handout and speaker-notes exports add 1,237; the 1-up/four-up print layout adds 463; the offline ZIP bundle adds 717; the independent contrast-level and default AA-warning follow-up adds 901; the subtle audience chrome adds 350. Those historical additions all stayed within the then-current cap.

The Marp Core v5 migration moved those routes to editor **966,528**, audience
**914,365** and presenter **917,702** encoded body bytes at **8 requests each**.
The subsequent project-theme-assets slice adds 1,199 editor bytes, 844 audience
bytes and 789 presenter bytes, moving those routes to editor **967,727**,
audience **915,209** and presenter **918,491** at **8 requests each**. The
project-asset manager slice then adds 1,693 editor bytes and 55 bytes to each
session route, moving the current values to editor **969,420**, audience
**915,264** and presenter **918,546** at **8 requests each**. The unchanged
1.30 MB cap leaves **330,580 bytes** of editor headroom (384,736 audience,
381,454 presenter). The editor is 328,928 bytes below its previous 1,298,348
route; audience and presenter are 331,400 and 331,466 bytes below their previous
routes. All are well below the original 1,351,186 baseline. No route budget
increase was needed; the only new enforced budget is the
incremental code scenario above. Request counts are
deterministic for a fixed build. Timings are printed for inspection but not
gated. When a deliberate feature changes these numbers, update both this table
and the budget in `scripts/measure-load.mjs` in the same PR with the reason.

## No third-party requests

The default deck and rendering path make no cross-origin requests. Remote
starter images/CSS were removed; emoji are rendered as text (`emoji` options in
`src/lib/marp.ts`) instead of Twemoji `<img>` URLs; the dead `/vite.svg` favicon
link was removed. Author-supplied HTTPS images and fonts can still be loaded
by Marp and remain the author's choice; the preview CSP does not add any new
permission. A browser regression test fails if the default deck requests a
third-party origin.
