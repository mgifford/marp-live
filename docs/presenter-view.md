# Presenter view and synchronized audience (Phase 4B / #9)

This slice adds a presenter workspace for the same immutable local snapshot used by the [audience view](audience-view.md). It keeps native Marp Core rendering in every slide preview and adds same-browser, session-scoped slide/appearance synchronization, speaker support and a local timer.

![Presenter workspace: current and next native previews, speaker support, outline, timer and layout controls](screenshots/presenter-view.png)

## Entry, route and previews

**Open presenter view** in the header presentation group creates a fresh immutable snapshot and opens `/marp-live/presenter/?session=<uuid>#slide=N` (plus `?appearance=` when not Original). This is like the audience launcher: later source edits do not change either snapshot; reopen the presenter for a fresh copy. Missing sessions and missing session ids show a clear error and **Return to the editor**. The presenter's **Open audience window** opens `/marp-live/audience/` for the same session and current slide/appearance. A blocked pop-up produces an alert and keeps the presenter usable. Each snapshot is local to this browser profile; nothing is uploaded.

- **Current slide** and **Next slide** are two sandboxed iframes rendering the same shared `renderDeck` HTML (all Marp Core). The current frame is the live preview and can receive slide/appearance messages and keyboard/tap navigation. The next frame is non-interactive (`tabindex=-1`, pointer events off, `aria-labelledby` title) and is hidden with an **End of deck** note on the final slide.
- **Speaker notes and support** shows the active slide's labelled `notes`/`resources`/`script` support from the existing Marp-derived outline, with an empty-state sentence. This panel is presenter-only. The audience route renders none of it; no note text is sent in shared state or messages.
- **Deck outline** is an ordered list of slide-title buttons with `aria-current`; choosing one navigates locally and updates the shared state.
- **Timer and progress** is described below.
- Header controls: Previous slide, Next slide, Open audience window, Presentation appearance, Lock slide controls, Reset layout. The persistent `role=status` line reports `Slide N of M — title`.

The presenter page is HTML-first too: its no-JavaScript fallback has a `main` and an `h1` and is replaced before mount. The current and next frames use `sandbox="allow-scripts"` and the same runtime policy as the audience preview. No new dependency or remote service is introduced.

## Synchronization model

A session id is the local capability: only same-origin windows using that id share presentation state. The id is not a server authorization token, and there is no remote sync or cross-device sharing.

`src/lib/presentation-sync.ts` defines a versioned state record:

- `localStorage` record `marp-live:presentation-state:v1:<sessionId>` contains `{ version: 1, sessionId, revision, slideIndex, appearance, updatedBy, updatedAt }`. It holds position and runtime appearance only — never Markdown, notes, timer or pacing.
- A `BroadcastChannel` named `marp-live:presentation-sync:v1:<sessionId>` gives immediate delivery. When BroadcastChannel is unavailable or a delivery is missed, the same-origin `storage` event is the fallback; focus and visibility also refresh from the stored record. That reconnection path is unit-tested with a simulated storage event.
- **Authority:** both presenter and audience may propose slide/appearance changes; there is no exclusive navigation owner. A monotonic `revision` chooses the newer record (ties use `updatedAt`, then `updatedBy`). A receiver applies only a validated, same-session, newer record. Applying a remote record never rebroadcasts it, so two windows do not loop. A stale or foreign-session record is ignored.
- **Invalid state:** out-of-range slide records are rejected and corrected by publishing a newer valid record; invalid deep-link hashes explain the problem, stay on a valid slide and rewrite the URL. A deep link with an explicit valid slide has navigation intent and can publish it.
- **Reconnection:** startup reads URL intent and the stored record. Reload, reopen and focus refresh the current state; the presenter's Open audience window uses its current slide/appearance. Reopened audience windows reconnect to the same session state.
- **Lifecycle:** the existing snapshot store keeps the eight most recent sessions. When a session is evicted, its presentation-state record is removed; **Clear all local data** removes all `marp-live:` records. The timer is deliberately presenter-local and never enters shared state, so a reload resets the timer to its configured duration while slide/appearance state reconnects.
- **One-time restore safety:** the slide runtime does not post its initial slide-0 report before the parent's first selection. This prevents an early iframe message from overwriting a restored deep-link slide on reload (the follow-up to #37). The parent also ignores iframe messages until the frame is ready.

The shared state is last-writer-wins across peers, not an offline consensus protocol. Two simultaneous writers at exactly the same revision settle by the documented tie-breaker; no user data is merged or lost because the snapshot itself is immutable. The timer has a separate, presenter-local authority and is never controlled by the audience.

## Timer and pacing

Duration starts from valid deck `durationMinutes` metadata when present; otherwise the saved local duration preference or a 20-minute default is used. `±1 minute` changes the current duration (minimum one minute); without metadata it is also saved as the local preference. The reset button restores the full configured duration, elapsed 0 and stops the clock.

- **Start/Pause** and **Reset** use a state machine with an accumulated elapsed base plus a running start time. No timer operation triggers a deck render: the browser test checks the preview iframe element survives a tick, and timer markup is unchanged above the text node boundary.
- **Auto-start after slide 1** is an opt-in checkbox. It starts only on the first transition from slide 1 to slide 2 while pending, whether that navigation came from a button, keyboard, iframe or synchronized audience. It does not restart after pause/reset boundaries unless reset re-arms it while enabled.
- The timer shows remaining time, elapsed of total, a labelled time-used progress bar and slide progress (`Slide N of M (percent)`). Pacing compares elapsed time with slide progress and allows a one-minute tolerance; labels are textual **On track**, **Ahead of pace**, **Behind pace** or **Time is up**, and status is never conveyed by colour alone. Overdue text shows the amount over.
- The live time element has `role="timer"` and `aria-live="off"`; there is no per-tick live announcement. Only the short pacing-band label is `aria-live="polite"`, so it can change without forcing a seconds stream. No timers use announcer clearing, fixed-delay hacks, animation or sound. `prefers-reduced-motion` changes nothing because there is no decorative motion.
- Default-duration and invalid-duration fallbacks, pause/resume, reset, ± minute floor, overdue, progress and the slide-1 → slide-2 boundary are covered by fake-clock unit tests in `src/lib/__tests__/presenter-timer.test.ts`.

The timer is a planning aid, not an accessibility time limit: the author can pause, reset or extend it, and it stops at slide boundary changes only for opt-in auto-start. There is no auto-advance.

## Layout, preferences and text zoom

The five panels are in a two-column CSS grid. Each panel has native buttons to move **Move up/Move down** (real DOM order changes, so reading/tab order follows the visual order; focus stays on the moved control), **Minimize/Restore** (`aria-expanded` reflects the body state) and **Wider/Narrower** (`aria-pressed`, spanning both columns). **Reset layout** restores default order and clears minimized, wide and lock flags. This is a keyboard-operable alternative to drag reordering; free pointer dragging and a pixel-level splitter are not implemented. There is no dedicated panel-fullscreen mode; the audience window has its own fullscreen control and the browser can fullscreen the presenter tab.

Preferences persist in `marp-live:presenter-preferences:v1`: order, minimized/wide panels, locked controls, auto-start and duration. Malformed values are normalized on load. **Lock slide controls** disables presenter navigation buttons/outline, ignores local parent keyboard navigation and makes the current preview inert; it does not lock the audience window and remote audience navigation can still move the shared position. It is a local accident guard, not a security boundary.

The fixed-aspect slide remains the native Marp iframe at `aspect-ratio: 16 / 9`; no CSS zoom/transform or style override is applied to authored slide content. Narrow panels stack at 60rem and wrap their controls; a 390×844 overflow check and an emulated forced-colors check run in the browser suite. **Text-only zoom inside a slide is intentionally not added** because it would fight Marp's fixed geometry; browser zoom scales chrome and slide together while keeping geometry. 200%/400% zoom, physical display/projector contrast and forced-colors with real AT remain manual (M-PRESENTER-01).

## Privacy, accessibility and portability

- The audience page and its iframe contain no presenter notes/resources/script; browser tests inspect both. Shared state contains only slide index + temporary appearance. Both previews in the presenter are the same native renderer, not a second Markdown implementation.
- The presenter chrome has native buttons, checkboxes, selects, labelled progress bars, explicit status text and a focus-visible design token outline. Automated axe passes on the initial presenter page; forced-colors emulation keeps controls, notes, timer and Enter navigation usable. Manual screen-reader, speech, zoom, touch and physical forced-colors checks are **M-PRESENTER-01 — Not executed** in the [manual ledger](accessibility-manual-tests.md); no conformance claim is made for arbitrary slide content.
- Presenter chrome contrast is separate from the slide palette: the runtime appearance selector controls slide content only and does not change editor preferences or authored Markdown (browser-tested). Original/Light/Dark plus their enhanced-contrast levels remains a temporary runtime choice shared with the audience session.
- Exports and source metadata are unchanged. This is not a remote presenter service and has no offline cache/service worker. **Offline handoff plan:** a future portable presenter/audience bundle would need an explicit opt-in export that carries the immutable snapshot and notes under the author's control; notes must never become part of the public audience payload. That remains later work (#13). No caption region is rendered because Phase 6 caption capability does not exist yet; reveal/progressive disclosure is still the documented 4A gap.

## Test evidence and acceptance map

| Area | Evidence |
| --- | --- |
| Presenter launcher, clean base path, current/next native previews, notes/resources/script, outline, progress, timer, axe | `tests/browser/presenter-view.spec.ts` test 1 |
| Two-window sync both directions, appearance propagation, note privacy, reopen/reconnect, session/deck isolation, source unchanged | presenter test 2 |
| Auto-start after slide 1→2, pause/reset/± minute, progress, no preview reload on timer ticks, timer not live-announced | presenter test 3 + `presenter-timer.test.ts` |
| Reorder/minimize/wider/lock persistence, focus retention, reset and 390px reflow | presenter test 4 |
| Missing session, invalid hash fallback, invalid shared-state correction and blocked pop-up alert | presenter test 5 |
| Forced colors + reduced motion keyboard/controls | presenter test 6 |
| Sync revision ordering, validation, storage-event fallback, session eviction cleanup and disconnect cleanup | `presentation-sync.test.ts`, `audience.test.ts` |
| Layout normalization/order helpers, URL builder | `presenter-preferences.test.ts`, `audience.test.ts` |

Totals at this branch: **163 unit / 104 browser tests**. The presenter screenshot is reproducible with `pnpm build && node scripts/capture-presenter-view.mjs`. Manual AT/touch/zoom/forced-colors/projector verification remains unexecuted; automated results are indicators, not a conformance claim.
