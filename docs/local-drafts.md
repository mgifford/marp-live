# Local drafts, files, undo and recovery (Phase 2B)

This page records the Phase 2B implementation of [#4](https://github.com/mgifford/marp-live/issues/4):
one local draft, autosave/reload recovery, validated file import/export,
confirmation and recovery before replacement, in-tab undo/redo and a visible
multi-tab conflict policy. The 28 December 2026 stabilization pass below
confirms and fixes the reliability cases called out in that issue.

The editor remains static and local-first. There is no account, sync,
telemetry or required server. "Saved on this device" means browser storage on
this origin; it is not a cloud backup and browser/site-data clearing removes it.

## Draft model and storage

There is currently **one active draft**. The record is designed to extend to
named decks and history later, but this phase deliberately does not add a deck
library UI.

```ts
interface StoredDraft {
  schemaVersion: 1;
  markdown: string;   // canonical, never rewritten by storage
  createdAt: string;  // ISO timestamp
  updatedAt: string;  // ISO timestamp
  revision: number;   // optimistic concurrency token, starts at 1
  clientId: string;   // tab that wrote this revision
}
```

- Storage is scoped by deployment path and schema version:
  `marp-live:<deployment-segment>:v1`. Local development at `/` uses
  `marp-live:root:v1`; `/marp-live/` uses `marp-live:marp-live:v1`.
- IndexedDB is tried first (object store `records` in the namespaced
  database). If opening IndexedDB fails, the same namespaced record is stored
  in `localStorage` keys `<namespace>:draft` and `<namespace>:backup`.
- A synchronous unload journal may be written to
  `<namespace>:journal:<clientId>` while text is unsaved. It is a per-tab,
  same-size (1 MB) last-resort copy, not a second primary draft. It is bounded
  and omitted from `localStorage` when storage is blocked or the source is over
  the limit.
- At startup the primary draft, a localStorage fallback record and per-tab
  journals are compared by their ISO timestamps. The newest valid copy wins:
  a newer fallback is written into IndexedDB and then removed, and any older
  journal/fallback copy is cleared. This prevents an older IndexedDB record
  from silently replacing newer fallback edits. Equal newer copies prefer the
  journal; copies with the same Markdown are discarded.
- While this asynchronous load is unresolved, the editor and draft-related
  File/Advanced actions are disabled, the app shell has `aria-busy="true"`, and
  the live status says `Loading saved draft…`. User input cannot be overwritten
  by the result, and no history reset can race with an early edit.
- The layout key remains `marp-live:layout:v1`. "Clear all local data" removes
  only keys with the `marp-live:` prefix (and the namespaced records); it leaves
  unrelated origin data alone.
- On first visit there is no draft and the starter deck is shown. Writing starts
  an autosave; after reload the stored Markdown is restored and the status says
  "Draft restored from this device".
- A draft is capped at **1,000,000 UTF-8 bytes**. An edit that exceeds the cap
  keeps the text in the tab but moves the save status to an error with an
  export/retry path; the previously saved draft is not overwritten.

Autosave is debounced by 600 ms. Visible statuses are: loading, starter copy,
**dirty** (`Unsaved changes — saving soon`), saving, saved, restored, conflict,
unavailable and error. Changes in `#save-status` are announced via a polite
status region. The status and error banner say "on this device"; they never
claim a cloud or durable backup. The saving state may be too brief to perceive
when a write completes immediately; it is still represented by the state
machine and the tests accept either the dirty or saving step before saved.

**Save now** is an explicit header action enabled while text is dirty, saving or
in error. It bypasses the 600 ms debounce, awaits any in-flight save, and writes
the current source immediately without performing a duplicate write when that
source is already persisted.

The 600 ms window is intentionally recoverable. While text is dirty or a write
is in flight, a `beforeunload` prompt asks before leaving (only for genuine
unsaved work), and a synchronous best-effort journal is written on
`beforeunload`, `pagehide`, and `visibilitychange` to hidden. After an
immediate reload before autosave, the next load finds that journal newer than
the saved draft, restores the text, shows a `Recovered unsaved text from this
tab` status banner and saves it, then removes the journal. A normal saved
reload does not warn.

The journal cannot defeat a hard process kill, an unavailable/full
`localStorage`, a source over 1 MB, or a browser that suppresses unload events.
It is not a replacement for **Save now** or Export. There is no server-side
copy and browser/site-data clearing remains destructive.

Failures are explicit:

- `QuotaExceededError` → "Browser storage is full…", Retry save and Export
  Markdown actions.
- A blocked timeout / unavailable IndexedDB → fallback to `localStorage`; if both
  are unavailable the editor keeps working in memory with an unavailable
  status and export action.
- Corrupt stored data is reported without overwriting it. The editor does not
  autosave over unreadable records.

## Import and export

The **File** menu in the workspace header provides:

| Action | Format / behaviour |
| --- | --- |
| New deck… | Confirmed replacement with a minimal front-matter deck. |
| Open Markdown or JSON… | Native file picker; `.md`/text or a Marp Live JSON envelope. |
| Export Markdown (.md) | Exact current source string as UTF-8; title/date-safe filename; may contain speaker notes. |
| Export JSON (.json) | Versioned envelope; title/date-safe filename; may contain speaker notes. |
| Export audience HTML (.html) | Audience-only standalone presentation; speaker comments removed before rendering; no source payload. |
| Handout and notes… | Opens the handout dialog: opt-in speaker notes/resources/script; semantic handout preview/save HTML; separate speaker-notes Markdown export. |
| Reset to starter deck… | Advanced menu; confirmed replacement with the starter deck. |
| Clear all local data… | Advanced menu; confirmed removal of this app's data and reload. |

The File menu also states that Markdown/JSON are exact source copies which can include speaker notes, while audience HTML excludes speaker-only comments. Download names use the deck title and optional metadata date (for example `workshop-2026-03-22.html`), sanitized and bounded; the previous fixed `slides.*` names are retired.

The JSON envelope is:

```json
{
  "format": "marp-live-deck",
  "version": 1,
  "exportedAt": "ISO date",
  "title": "Deck title from the Marp structure",
  "markdown": "canonical source, unchanged"
}
```

Import validation happens before any editor state changes:

- UTF-8 is decoded with `TextDecoder({ fatal: true })`, so malformed bytes are
  rejected rather than replaced. A UTF-8 BOM is preserved in Markdown.
- JSON must be valid JSON, have the `marp-live-deck` format marker, version
  `1`, and a string `markdown` field. Unknown versions and wrong types get
  specific errors. Extra envelope fields are ignored.
- A plain Markdown file is limited to **1,000,000 bytes**, and the decoded
  `markdown` string must be at most **1,000,000 UTF-8 bytes**.
- JSON has a separate **16,000,000-byte envelope limit** before parsing. This
  permits legitimate JSON escaping of a near-limit source (quotes, newlines,
  control characters) while the decoded Markdown limit stays at 1 MB. The JSON
  parser also rejects a `markdown` value over 1 MB. The two bounds are exported
  as `MAX_IMPORT_BYTES`/`MAX_DECK_BYTES` and `MAX_JSON_IMPORT_BYTES`.
- Any failure leaves the current editor content and saved draft untouched and
  shows an alert. The autosave status is known to be saved before these tests
  start, so no pending change is lost.
- Imported source is explained in the File menu and Help as becoming the local
  browser draft. The original file stays untouched.

The test suite round-trips YAML front matter, Unicode, a BOM, fenced delimiter
text, Marp directive comments and speaker comments byte-for-byte before any
edit. Browser textareas normalise CRLF to LF when the user edits; an untouched
import/export keeps the original line endings.

## Confirmation, recovery and undo

- **New deck, Reset to starter deck and Clear all local data** use an accessible
  native `<dialog>` with Cancel, an **Export Markdown first** action, and a
  clearly named destructive action. Nothing is replaced until confirmation.
- Before a replacement, the previous source is copied to a namespaced
  `backup` record (`markdown`, `savedAt`, `reason`). After reload or after the
  replacement it is offered in a recovery banner as **Restore previous deck**
  or **Dismiss previous draft**. The backup is replaced by the next destructive
  action and removed after restore/dismiss. The opt-in legacy conversion applies
  through this same path; its recovery copy says it was saved before the legacy
  deck was converted. See [source tools](source-tools.md).
- **Restore previous deck** first saves the restored source as the draft. Only
  after that write succeeds does it replace the editor, clear the recovery copy
  and clear the backup record. If the write fails, the current draft remains
  visible, the recovery banner remains and an alert says the backup is still
  available to retry. `Dismiss previous draft` also clears its state only after
  the backup record was actually removed.
- If the backup cannot be written before a replacement, the tab keeps an
  in-memory recovery copy and shows `This undo copy is only kept until this tab
  closes` instead of silently proceeding. Reloading then has no backup, as the
  warning says.
- The editor keeps up to **50 in-memory history snapshots** for this tab. Typing
  is grouped for 700 ms, while structural actions create their own boundary.
  Toolbar **Undo/Redo** buttons and `Ctrl`/`Cmd`+Z (redo: `Shift`+`Ctrl`/`Cmd`+Z
  or `Ctrl`+Y) route to the history, so Insert slide break and
  import/new/reset actions are undoable too. History does not survive reload;
  the recovery backup is the cross-reload mechanism.
- Undo/redo use explicit snapshots rather than the textarea's inconsistent
  native stack, which cannot include programmatic structure operations. The
  selection/caret offsets are stored with each snapshot and restored when
  possible.
- `Clear all local data` removes the draft, backup and layout preferences the
  app owns, then reloads. It does not remove unrelated keys from the same
  origin.

## Multi-tab conflict policy

Writes carry the last-seen `revision`. An IndexedDB readwrite transaction
compares the stored revision with the expected one before writing and bumps it;
a mismatch returns a conflict result instead of overwriting. `localStorage`
fallback performs the same synchronous compare, with the usual lack of a
cross-process lock noted as a limitation.

A `BroadcastChannel` named from the storage namespace tells other tabs when a
revision is saved. It is complemented by `storage` events for the
`localStorage` fallback and by `window.focus`/visibility rechecks, so a missed
message or an unavailable BroadcastChannel still reveals a revision change on
focus without waiting for the next save attempt. If the incoming revision
differs from the tab's known revision:

1. the tab keeps its current text in the editor;
2. autosave pauses and `#save-status` says "Changed in another tab — autosave
   paused";
3. an alert banner offers **Load latest draft**, **Keep this tab's copy** and
   **Export this tab's Markdown**;
4. Load latest reads the newer record and replaces the editor (the replaced
   local state remains in that tab's undo history); Keep this copy explicitly
   overwrites with a new revision and broadcasts it; Export is the safe
   non-destructive exit.

No automatic merge or silent last-writer-wins happens. Tabs that opened after a
save simply load the stored draft, so the conflict only applies when revisions
change underneath an open tab. If the other tab wrote identical content, focus
reconciliation aligns the revision rather than showing a spurious conflict.
`localStorage` fallback still has no atomic cross-tab transaction; the
synchronous compare narrows the race but cannot promise mutual exclusion the
way an IndexedDB transaction can.

**Clear all local data** broadcasts `draft-cleared` before reloading. Other tabs
pause autosave with a banner saying the draft was cleared in another tab. They
are not offered Load latest (there is no draft), and **Load latest** itself no
longer re-saves old text when the record is gone. The only way back is an
explicit **Keep this tab's copy** (a new draft), **Export this tab's Markdown**
or **Discard this tab's copy**. This prevents a previously open tab from
resurrecting a cleared draft. New/reset/import use the same revision conflict
path; an open tab must resolve the newest draft before it can overwrite it.

## Coverage

Unit tests cover UTF-8/file validation, JSON version/type/format rejection,
near-limit escaped JSON round-trips, separate envelope/source limits,
Markdown round-trips, storage revision conflicts, corrupt records, size limits,
per-tab journals, fallback candidates, backup round-trips, and namespace-scoped
clearing. Browser tests cover autosave and reload, byte-exact Markdown/JSON
export and import, invalid imports, a >1 MB valid JSON import, new/reset
confirmation and recovery across reload, keyboard and button undo/redo, a
simulated quota failure with retry, localStorage fallback, two-tab conflicts,
Clear all local data with unrelated-key isolation, and the 28 December
reliability pass: paused-clock Save now, immediate-reload journal recovery,
initialization gating, newer fallback reconciliation, cleared-tab conflicts,
storage/focus rechecks without BroadcastChannel, restore-failure backup
retention and failed recovery-write visibility. Both the File menu and
confirmation dialog are included in axe runs.

### Pre-fix reproductions and negative results (28 December 2026)

On pre-fix `main` `c95ca60`, the new `draft-reliability.spec.ts` produced 10
failures and 2 passes. Direct probes captured the actual silent-loss paths:

- type text, then reload before the 600 ms debounce: the editor returned to
  the starter deck and the typed source was gone;
- type during the delayed IndexedDB attempt: the stored fallback draft replaced
  the early input when initialization resolved;
- after an IndexedDB-unavailable fallback edit, returning to IndexedDB showed
  the older IndexedDB draft instead of the newer fallback;
- a valid JSON export with decoded Markdown under 1 MB but an escaped envelope
  over 1 MB was rejected; and
- clear/conflict/focus/restore protections above were absent.

The two pre-existing negative results were preserved, not “fixed”: a normal
BroadcastChannel tab conflict already prevented a silent new-deck overwrite,
and a failed previous-draft backup write already showed the in-memory-only
warning. They remain in the regression suite.

## Known limits / next steps

- One draft only; no named-deck library, cloud sync, sharing or automatic
  backups of previous revisions. The versioned record leaves room for these.
- Undo history is per-tab and in-memory; a reload drops it.
- Browser textarea line endings normalise to LF on edit. No hidden content is
  rewritten during storage or export itself.
- Clearing site data for the origin removes the draft and recovery copy. Export
  is the durable backup path.
- Phase 2C adds legacy-source migration and richer notes/metadata; Phase 5A
  will extend export bundles (ZIP, notes, print/PDF).
- The unload journal is best-effort parity protection, not a guarantee: hard
  process kills, unavailable/full localStorage, >1 MB sources and browsers that
  suppress unload events can bypass it. Save now/Export are the intentional
  safeguards. `localStorage` fallback has no atomic cross-tab lock.
