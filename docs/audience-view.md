# Audience view (Phase 4A / #12)

Snapshot: 30 December 2026, after the Phase 5A export slices and independent contrast-level refinement. A clean, read-only audience snapshot opened from the authoring workspace. It shares the Marp Core rendering and presentation runtime; it is not a second renderer or Markdown dialect.

![Audience view with the slide-only canvas, a thin bottom progress line and a small corner controls button](screenshots/audience-view.png)

## Opening it

For the related presenter workspace, native current/next previews and two-way session-scoped synchronization, see [presenter view](presenter-view.md).

Use **Open audience view** in the header presentation group. This stores a snapshot of the current Markdown and opens `/marp-live/audience/?session=<id>#slide=N` in a new window. The URL uses the deployment base path, so it works under GitHub Pages and on reload. The current active slide is included; the current presentation appearance is included when it is not Original.

The snapshot is independent of later source edits: editing the deck does not mutate an open audience window or its saved link. Choose **Open audience view** again for a new snapshot. Presenter notes are not rendered in the audience document and the editor, outline and review controls do not exist there.

If the browser blocks the new window, the editor shows an alert and tells the author to allow pop-ups and try again. The snapshot was saved locally before the window was requested.

## State, deep links and reload

- **Session:** a random UUID identifies one immutable snapshot in `localStorage` under `marp-live:audience-sessions:v1`. This same-browser presenter/audience snapshot intentionally keeps the complete Markdown because the presenter window needs speaker support; it is not a portable export. Its visual audience view never renders notes, but only a downloaded audience HTML artifact is projected to remove speaker-only comments (see [export inventory](export-inventory.md)). When the current deck has imported project assets, the snapshot also carries an optional asset-set id; the audience window loads that set from the browser project-asset database for render-only data URLs, without rewriting Markdown. Up to the eight most recent snapshots are kept on this origin. Clearing all local app data removes them and the project-asset database. They are not uploaded, synced or exported.
- **Slide:** the canonical hash is `#slide=3` (one-based for people). It is kept in place on navigation with `history.replaceState`, so Back does not walk through every slide and reload restores the same slide. The parser also accepts `?slide=3` and a bare `#3` index for copied links.
- **Appearance:** a non-Original runtime choice is carried as `?appearance=dark` (or `light`, `light-enhanced`, `dark-enhanced`; legacy `enhanced` normalizes to `dark-enhanced`). It applies only to the rendered audience runtime; it does not change the source or exported HTML. Reload and copied links retain it.
- **Invalid state:** a malformed slide link, a slide outside the deck, or an unknown appearance falls back to a valid state and shows a polite status notice. Missing session storage or a session from another browser produces a clear error page and a **Return to the editor** link. After reload, the runtime does not announce its initial slide until the parent has selected the restored index, so a deep link cannot be overwritten by an early slide-1 message.
- **Same-origin only:** the session is a local capability URL for same-origin windows on this browser profile. A copied link does not carry the deck; no server or portable deck payload is introduced. Future presenter-window sync (#9/#12 Phase 4B) can use the same session id and channel model; no presenter sync is implemented here.

The route is a separate Vite entry (`audience/index.html`), not an editor query parameter. It loads the shared Marp runtime but no editor state or source-editing interface.

## Controls, keyboard, fullscreen and focus

The default view is just the slide canvas, a **4 px bottom progress line** with a small `3 / 6`-style label, and a small **Show controls** button in the bottom-right corner. The progress bar is a labelled native `progressbar` (`Presentation progress`, value/min/max and an accessible `Slide N of M` value text). The descriptive **Slide N of M — title** announcement stays in the DOM as a visually hidden live status so screen readers still receive it without putting a headline over the audience. The shortcut hint is visually hidden until controls open. That button is a native disclosure (`aria-expanded` / `aria-controls`); revealing controls opens a compact popover above it with named Previous/Next, Slide contents, Presentation appearance, Fullscreen and Editor actions. Previous/Next disable at the first/last slide. No autoplay or decorative transition is added.

The slide surface has a focus outline and the runtime's tap zones: clicking/tapping the left 20% goes back and the rest goes forward (links and controls inside the slide are guarded). The keyboard handler ignores modifiers and interactive elements: Arrow Right/Down, Page Down and Space go next; Left/Up/Page Up go back; Home/End go first/last. When focus is inside the sandboxed slide iframe, the same shared runtime handles the keys and posts `audience-slide` so the parent status, hash and TOC stay in sync. Escape with controls open hides them and returns focus to **Show controls**; Escape inside the iframe requests exit (fullscreen is exited if active, otherwise controls are dismissed).

**Slide contents** opens a native modal dialog with an ordered list of slide titles and `aria-current` on the current slide. Opening focuses the current entry; Escape/Close returns focus to the trigger; choosing a slide closes the dialog and focuses the slide iframe. No unrevealed content is used, so no reveal step exists to lose.

**Fullscreen** uses the browser Fullscreen API on the audience document. If the API is unavailable or denied, an alert says to continue with the in-page controls. Browser fullscreen failure never loads a second renderer or changes source.

**Presentation appearance** is the same runtime choice as the workspace presentation: Original, Light, Dark and their independent light/dark enhanced-contrast levels (AAA target). It is keyboard-operable in the controls and survives reload through the URL. It does not alter the authored theme, Markdown, export output, editor chrome or notes. Gradients/background images remain as authored and are not blanket-inverted; the #23 limits still apply.

## Screens and evidence

| State | Screenshot |
| --- | --- |
| Audience slide-only view | [audience-view.png](screenshots/audience-view.png) |
| Controls revealed | [audience-view-controls.png](screenshots/audience-view-controls.png) |
| Slide contents dialog | [audience-view-toc.png](screenshots/audience-view-toc.png) |

- Unit: `src/lib/__tests__/audience.test.ts` (snapshot validation, base-path URL builder, hash/query parsing, appearance and invalid-state fallback, local bounded storage); `src/lib/__tests__/marp.test.ts` (audience-only runtime chrome and slide messages).
- Browser: `tests/browser/audience-view.spec.ts` — launcher/popup route, base path, clean canvas/no editor/notes, source-edit independence, keyboard navigation from parent and iframe, hash deep link + reload, appearance link persistence, TOC focus restoration, invalid-state recovery, compact reflow/axe, missing-session error and popup-blocked alert.
- The production verifier checks the `/audience/` entry/assets and runs the launcher → audience → keyboard → TOC smoke path after deployment.
- Totals at this branch: **198 unit / 114 browser tests**. No new dependency, network service, or CSP/sandbox weakening. The screenshot script is `scripts/capture-audience-view.mjs`.

## Limitations and deferred work

- **Progressive disclosure/reveal is not implemented.** Standard Marp renders the complete substantive slide; there is no legacy reveal parser or opt-in extension yet. This is the permitted documented gap in #12.
- **Presenter view and synchronized windows (#9, Phase 4B) are implemented separately** in [presenter view](presenter-view.md). This route remains a read-only audience view and does not include presenter controls, timing or notes.
- **Caption area is not implemented** (#17); reserved for a later phase and not claimed as a pass.
- Audience view is same-browser/same-origin only. It is not a portable exported handout/PDF or a substitute for #14. Offline caching (#13), printing handouts, and URL shortening are out of scope.
- The header `Open audience view` action intentionally opens a new window; the live app and automated tooling do not do so otherwise. Tests use one browser context per test for isolation.
- Manual screen-reader, physical touch, 200%/400% zoom, OS forced-colors/projector and multi-window presenter review are tracked as **M-AUDIENCE-01 — Not executed** in the [manual ledger](accessibility-manual-tests.md). Automated axe is not a conformance claim.
