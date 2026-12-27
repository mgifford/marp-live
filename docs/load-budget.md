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

- Before numbers are from `main` at `9fbd5f8`. To isolate the toolchain and
  bundling change, that worktree used the same plain starter deck as the after
  build (the default deck's Mermaid/Twemoji content was temporarily replaced).
  No other source changes were made in the before worktree.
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
| Plain deck, cold load | 8 → 7 | 1,351,186 → 1,198,485 | 1,081 → 1,059 |
| Warm reload (same context) | 1 → 1 | 0 → 0 | 931 → 922 |
| First Mermaid diagram, after load | 9 → 14 | 67,556 → 139,891 | 931 → 913 |
| Inline math, after load | 0 → 0 | 0 → 0 | 395 → 384 |
| 60-slide update | 0 → 0 | 0 → 0 | 954 → 476 |

The cold plain load saves **152,701 encoded bytes** and one request. The
baseline's `manualChunks` configuration emitted a `modulepreload` for the
Mermaid vendor chunk on every page (92,388 encoded bytes). After the Vite 8
upgrade, Mermaid is split into on-demand chunks: the diagram column therefore
looks larger by itself, while the total diagram page is still lower
(1,418,742 → 1,338,376 encoded bytes) and the plain page no longer pays for
Mermaid. The long-deck timing median was lower after the change, but it is
noticeably noisy (one later local run was close to the baseline value), which
is why timings are recorded rather than gated.

What the cold plain load consists of: the application entry is about 18.9 KB
(encoded body) plus about 1.2 KB CSS. The 1.17 MB Marp chunk (the dominant
cost) and the small Preview chunk are loaded only after the editor shell
mounts. Math adds no new requests after Marp has loaded; the Mermaid chunks are
the only heavy code loaded on demand by an authoring feature.

## Enforced budgets

`pnpm measure --check` fails if any of these regress:

| Scenario | Budget |
| --- | --- |
| Plain deck, cold load | ≤ 8 requests, ≤ 1,250,000 encoded body bytes |
| Warm reload | ≤ 1 request, ≤ 2,000 network bytes |
| Mermaid diagram, after load | ≤ 16 requests, ≤ 150,000 encoded body bytes |
| Inline math, after load | 0 requests, 0 encoded body bytes |
| 60-slide update | 0 requests, 0 encoded body bytes |

The cold-load budget allows about 4% headroom over the current 1,198,485
encoded bytes and still fails against the pre-change 1,351,186 bytes.
Request counts are deterministic for a fixed build. Timings are printed
for inspection but not gated. When a deliberate feature changes these numbers,
update both this table and the budget in `scripts/measure-load.mjs` in the same
PR with the reason.

## No third-party requests

The default deck and rendering path make no cross-origin requests. Remote
starter images/CSS were removed; emoji are rendered as text (`emoji` options in
`src/lib/marp.ts`) instead of Twemoji `<img>` URLs; the dead `/vite.svg` favicon
link was removed. Author-supplied HTTPS images and fonts can still be loaded
by Marp and remain the author's choice; the preview CSP does not add any new
permission. A browser regression test fails if the default deck requests a
third-party origin.
