# Local drafts, files, undo and recovery (Phase 2B)

This page records the Phase 2B implementation of [#4](https://github.com/mgifford/marp-live/issues/4):
one local draft, autosave/reload recovery, validated file import/export,
confirmation and recovery before replacement, in-tab undo/redo and a visible
multi-tab conflict policy.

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
saving, saved, restored, conflict, unavailable and error. Changes in
`#save-status` are announced via a polite status region. The status and error
banner say "on this device"; they never claim a cloud or durable backup.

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
| Export Markdown (.md) | Exact current source string as UTF-8 (`slides.md`). |
| Export JSON (.json) | Versioned envelope (`slides.json`). |
| Export HTML (.html) | Existing standalone presentation export. |
| Reset to starter deck… | Advanced menu; confirmed replacement with the starter deck. |
| Clear all local data… | Advanced menu; confirmed removal of this app's data and reload. |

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
- Files over 1,000,000 bytes and Markdown over the 1 MB limit are rejected.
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
revision is saved. If the incoming revision differs from the tab's known
revision:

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
change underneath an open tab.

## Coverage

Unit tests cover UTF-8/file validation, JSON version/type/format rejection,
Markdown round-trips, storage revision conflicts, corrupt records, size limits,
backup round-trips, and namespace-scoped clearing. Browser tests cover autosave
and reload, byte-exact Markdown/JSON export and import, invalid imports,
new/reset confirmation and recovery across reload, keyboard and button
undo/redo, a simulated quota failure with retry, localStorage fallback, a
real two-tab conflict sequence, and Clear all local data with unrelated-key
isolation. Both the File menu and confirmation dialog are included in axe
runs.

## Known limits / next steps

- One draft only; no named-deck library, cloud sync, sharing or automatic
  backups of previous revisions. The versioned record leaves room for these.
- Undo history is per-tab and in-memory; a reload drops it.
- Browser textarea line endings normalise to LF on edit. No hidden content is
  rewritten during storage or export itself.
- Clearing site data for the origin removes the draft and recovery copy. Export
  is the durable backup path.
- Phase 2C will add legacy-source migration and richer notes/metadata; Phase 5A
  will extend export bundles (ZIP, notes, print/PDF).
