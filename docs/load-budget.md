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
  3.5 repair/editorial slice. The opt-in legacy converter is a separate lazy chunk and is not in the cold plain load.
- Values below are the median of three consecutive local runs on the same
  machine (macOS arm64, Node 22.23.5). This is a regression signal, not a
  cross-device performance claim. CI enforces bytes/requests, not timings,
  because runner timing is noisy.
- A cold plain load is the default deck with no diagrams or math. The diagram,
  math and 60-slide rows measure the **incremental** requests and time after
  loading that plain page, clearing the preview debounce only as part of the
  measured action.

## Before and after

| Scenario | Requests before → after | Encoded body before → after | Median ms before → after |
| --- | ---: | ---: | ---: |
| Plain deck, cold load | 8 → 8 | 1,351,186 → 1,276,491 | 1,081 → 1,100 |
| Warm reload (same context) | 1 → 1 | 0 → 0 | 931 → 950 |
| First Mermaid diagram, after load | 9 → 14 | 67,556 → 139,919 | 931 → 909 |
| Inline math, after load | 0 → 0 | 0 → 0 | 395 → 395 |
| 60-slide update | 0 → 0 | 0 → 0 | 954 → 527 |

The cold plain load saves **74,695 encoded bytes** with the same request count.
The toolchain-only Phase 1D state used 7 requests and 1,198,485 bytes; the
workspace, Phase 2B draft UI and Phase 2C metadata/source tools add their shared
runtime chunk, component code, file controls and YAML metadata editor
(8 requests, 1,276,491 bytes), still below baseline. The legacy migration
converter is a separate lazy chunk (about 13 KB) and is not requested by a
plain cold load. The baseline's `manualChunks` configuration emitted a `modulepreload` for the
Mermaid vendor chunk on every page (92,388 encoded bytes). After the Vite 8
upgrade, Mermaid is split into on-demand chunks: the diagram column therefore
looks larger by itself, while the total diagram page is still lower
(1,418,742 → 1,416,410 encoded bytes) and the plain page no longer pays for
Mermaid. The long-deck timing median was lower after the change, but it is
noticeably noisy (one later local run was close to the baseline value), which
is why timings are recorded rather than gated.

What the cold plain load consists of: the application entry is about 73.5 KB
(encoded body), a 0.8 KB shared runtime chunk and about 5.1 KB of CSS. The
1.17 MB Marp chunk (the dominant cost) and the small Preview chunks are loaded
only after the editor shell mounts. The optional legacy-migration chunk is
paid for only when File → Convert legacy deck… is used. Math adds no new requests after Marp has loaded; the Mermaid chunks are
the only heavy code loaded on demand by an authoring feature.

## Enforced budgets

`pnpm measure --check` fails if any of these regress:

| Scenario | Budget |
| --- | --- |
| Plain deck, cold load | ≤ 8 requests, ≤ 1,300,000 encoded body bytes |
| Warm reload | ≤ 1 request, ≤ 2,000 network bytes |
| Mermaid diagram, after load | ≤ 16 requests, ≤ 150,000 encoded body bytes |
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
adds 5,287; and the Phase 3.5 repair/editorial slice adds 5,984. All remain
within the unchanged cap, so no second budget increase is needed. The cap
leaves about 1.8% headroom over 1,276,491 and is still 51,186 bytes below the
original 1,351,186 baseline. Request counts are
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
