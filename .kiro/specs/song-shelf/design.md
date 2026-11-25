# Design Document

## Overview

A record gets a Song_Shelf: a short list of Shelf_Songs, each one a whole Project_File. The change is built in four layers, each in the place where that kind of code already lives.

- **Pure model** under `src/app/audio/`: the Shelf_Index type, its validator and serializer, the shelf operations, the "Hear it built" decision, the Song_Tag, and the Take planner.
- **Store** under `src/app/lib/`: a shelf store that reads and writes the new key layout, migrates the old key, and sets damaged entries aside.
- **Hooks and screen** under `src/app/screens/SeanceTable/`: `useShelf`, a small change to `useProject`, the `SongShelf` panel, and wiring in `SeanceTable.tsx`.
- **Starter**: `buildStarter` takes an optional `take`. Take 1 runs the existing code path unchanged. Takes above 1 run a separate planner and a separate PRNG.

Nothing here touches `src/rights/`, the Worker, the Project_File schema or the bounce audio. All new code is imported only from the Seance_Chunk.

## Architecture

```mermaid
flowchart LR
  A[shelf.ts: Shelf_Index, ops, hearPlan] --> B[useShelf.ts]
  C[shelfStore.ts: keys, migrate, set aside] --> B
  B --> D[SongShelf.tsx panel]
  B --> E[SeanceTable.tsx]
  F[starterTake.ts: Variant_Table, takePlan] --> G[starter.ts buildStarter]
  G --> E
  H[songTag.ts] --> I[bounceRun.ts, bounceDeliver.ts]
  E --> J[useProject.ts: songId, replaceProject]
  J --> C
```

## What is per song and what stays per record

| Data | Where | Why |
|---|---|---|
| Scenes, Song (Sections), Pad_Banks, Guest_Entries, tempo, embedded Patches | The Shelf_Song's Project_File | They are one unit today: Pad_Step_Row cells point at bank ids, Sections point at Scenes, Guest_Entries are pruned by bank use, embedded Patches are chosen by the parts. Splitting them would break references. Keeping them whole also leaves the Project_File schema, import, export and the bounce unchanged. |
| Tempo | Per song | A Project already stores it and the bounce reads it from there. Two songs from one record can sit at different tempos. The record's tempo map itself stays the record's. |
| Patch_Library (user Patches) | Per browser, as today | A Patch is a tool, not part of one arrangement. A Patch made in one song should be there in the next. Each Project embeds the copies it uses, so a song still plays if the library changes. |
| Record_Key, tempo map, stems, Lanes | The record (catalog) | They come from the Catalog_API. Copying them into a song would let a stale copy disagree with the record. |
| Shelf order, Active_Song id, Take_Counter, id counter, per-song summary | Shelf_Index, per record | The list must load without parsing every Project. The summary (name, take, form, bars, edited time) is what the list shows. |
| Mode, selected Scene, selected Section, octave windows, Undo_Stack | Page state, not stored | As today: none of these is stored. The Undo_Stack lasts one Visit by requirement. |

The Take_Counter is per record and never goes down, so a deleted Take is not rewritten under the same number by the next press. A stored Song_Name stays with its Shelf_Song; the Song_Form is a label set when a Take is written and does not follow later edits.

## Components and Interfaces

### 1. Shelf model (`src/app/audio/shelf.ts`, pure)

```ts
export const SHELF_CAP = 12;
export const SONG_NAME_MAX = 40;
export const SHELF_FORMAT = "gramophantom-shelf";
export const SHELF_SCHEMA_VERSION = 1;
export type ShelfForm = "blues" | "aaba" | "verse-chorus" | null;

export interface ShelfRow { id: string; name: string; take: number | null; form: ShelfForm; bars: number; editedAt: number }
export interface ShelfIndex { format: typeof SHELF_FORMAT; schemaVersion: 1; recordId: string; active: string | null; nextTake: number; nextSeq: number; songs: readonly ShelfRow[] }

export function emptyShelf(recordId: string): ShelfIndex;
export function parseShelfText(text: string, recordId: string): { ok: true; shelf: ShelfIndex } | { ok: false; reason: string };
export function serializeShelf(s: ShelfIndex): string;           // fixed key order, so parse then serialize is stable
export function barsOf(song: Song): number;
export function cleanSongName(raw: string): { ok: true; name: string } | { ok: false; reason: "empty" | "too-long" };

export function addSong(s: ShelfIndex, row: Omit<ShelfRow, "id">): { ok: true; shelf: ShelfIndex; id: string } | { ok: false; reason: "full" };
export function addTake(s: ShelfIndex, form: ShelfForm, bars: number, at: number): ... // name "Take <nextTake>", raises nextTake
export function duplicateSong(s: ShelfIndex, id: string, at: number): ...
export function renameSong(s: ShelfIndex, id: string, raw: string): ...
export function switchSong(s: ShelfIndex, id: string): ShelfIndex;
export function deleteSong(s: ShelfIndex, id: string): { shelf: ShelfIndex; removed: ShelfRow; index: number } | null;
export function restoreSong(s: ShelfIndex, removed: ShelfRow, index: number): { ok: true; shelf: ShelfIndex } | { ok: false; reason: "full" | "id-taken" };
export function touchSong(s: ShelfIndex, id: string, bars: number, at: number): ShelfIndex; // an edit: bars and editedAt

export type HearPlan =
  | { kind: "write-take-1" }                       // no stored Shelf_Song: Take 1 into the Draft
  | { kind: "add-take"; take: number }             // the Take_Counter value
  | { kind: "play-active"; reason: "shelf-full" };
export function hearPlan(s: ShelfIndex): HearPlan;
```

Rules: ids are `s<nextSeq>`, and `nextSeq` only goes up. `nextTake` is clamped to 9999. `deleteSong` picks the next row as the new Active_Song, else the previous, else `null`. `restoreSong` puts the row back at its former index (clamped) and makes it active. The module has no clock: callers pass `at` (a millisecond timestamp). It is added to the purity test's explicit list.

### 2. Shelf store (`src/app/lib/shelfStore.ts`)

```ts
export interface StorageLike { getItem; setItem; removeItem; readonly length?: number; key?(i: number): string | null }
export interface LoadedShelf { shelf: ShelfIndex; notice: "none" | "set-aside-song" | "set-aside-shelf" | "recovered"; migrated: boolean }
export interface ShelfStore {
  loadShelf(recordId: string): LoadedShelf;
  loadSong(recordId: string, songId: string): { project: ProjectFile | null; setAside: boolean };
  saveSong(recordId: string, songId: string, file: ProjectFile): "ok" | "failed";
  commitShelf(shelf: ShelfIndex): "ok" | "failed";
  createSong(shelf: ShelfIndex, songId: string, file: ProjectFile): "ok" | "failed";  // Song_Entry first, index second, undo on failure
  removeSongEntry(recordId: string, songId: string): void;                             // best effort, after a delete is committed
}
```

`StorageLike` in `store.ts` gains the two optional enumeration members; the existing fakes still satisfy it. `store.ts` keeps `loadProject`, `saveProject`, the Patch_Library functions and its keys. `createLocalStore` returns both, so `SeanceTable` gets one store object.

Keys: `gramophantom.shelf.<recordId>`, `gramophantom.song.<recordId>.<songId>`, `gramophantom.setaside.song.<recordId>.<songId>`, `gramophantom.setaside.shelf.<recordId>`.

**Write order.** A Song_Entry is written before the Shelf_Index that lists it, so the index is the commit point. A failed `setItem` leaves the previous value in place, so the last good state survives. Creating a song removes its new Song_Entry if the index write fails (best effort). A deleted song's Song_Entry is removed only after the index without it is committed, and the in-memory Undo_Stack holds the Project text, so Undo can write it back. If the page closes with a deleted song only on the Undo_Stack, the Song_Entry is already gone, which is the meaning of "Undo for the rest of the visit".

**Migration (R4).** `loadShelf` finds no index and finds `gramophantom.project.<id>`:

1. Parse the old text with `parseProjectText`. If it fails, copy it to the existing set-aside key, return an empty shelf with `notice: "set-aside-song"`, and leave nothing else.
2. Write `gramophantom.song.<id>.s1` (the same text `serializeProject` gives).
3. Write the index (`active: "s1"`, `nextSeq: 2`, `nextTake: 1`, one row "Song 1", take null, form null, `bars` from `barsOf`, `editedAt` from the clock the store is given).
4. Read both back and parse them; compare the Project to the original.
5. Only then remove the old key.

Any step that fails stops the migration, removes the entries it wrote if it can, leaves the old key, and returns the in-memory migrated shelf for this visit so the user sees their song. The next load runs the migration again. `nextTake` starts at 1, so "Hear it built" on a migrated record writes Take 1 as a second song (R9.5). A migrated song might itself be an unedited Take 1; the app cannot tell, and one duplicate is cheaper than a wrong guess.

**Damage (R5).** `loadShelf` parses the index. A row whose Song_Entry is missing is dropped silently. `loadSong` parses a Song_Entry; on failure it copies the text to the song set-aside key, removes the entry, and `useShelf` removes the row and commits. An unreadable index is copied to the shelf set-aside key; if `length` and `key(i)` exist, the store scans keys with the prefix `gramophantom.song.<recordId>.` whose rest matches `^s\d+$`, parses each, and rebuilds the index with "Recovered song <n>" names, the lowest id active, and counters above the highest id found.

### 3. `useShelf` and `useProject`

`useShelf({ recordId, store, now })` owns the Shelf_Index state and the Undo_Stack. `now` is `Date.now` and is injected for tests. It returns the rows, the active id, the status text, `canUndo`, and these actions: `newSong`, `writeTake(build)`, `duplicate`, `rename`, `remove`, `undo`, `switchTo`, and `noteEdited(bars)` (called after an autosave).

`useProject` gains a `songId` option and a `shelf` hook of two callbacks. It saves with `store.saveSong(recordId, songId, file)` and reports the saved Bar count and time. `replaceProject(result, { save: false })` skips the autosave that a replacement would otherwise trigger, so a switch does not change the edited time (R3.13). The component calls `flush()` first, then swaps the Project. When there is no stored Shelf_Song, the Draft has `songId` null and `useProject` saves nothing until the first change; the first change calls `useShelf.createFromDraft()`, which writes the Song_Entry and the Shelf_Index in the commit order above.

A switch reuses the import path in `SeanceTable.tsx` (`songPlayer.stopSong()`, `replaceProject`, `importTick`), so the first Scene and the tempo reach the table the same way an import does. No stem is decoded again, because the table's buffers belong to the record and are untouched.

### 4. Takes (`src/app/audio/starterTake.ts`, `starter.ts`)

`StarterInput` gains `take?: number`. `buildStarter` reads it through `normalizeTake` (a finite whole number from 1 to 9999, else 1).

**Take 1 is the existing code path.** `buildStarter` keeps its body. After the existing seed and its three draws, it asks `takePlan(input, take)`. For take 1 `takePlan` returns `null` and every later line behaves exactly as today. The existing PRNG (`mulberry32(seed)`) and its draw order are not touched. This is what makes R6 true by construction, and the Legacy_Starter test checks it.

**Takes above 1** use a plan, drawn from a second PRNG: `mulberry32(hashSeed("take", seed, take))`. The plan holds:

```ts
interface TakePlan {
  form: StarterForm;
  sections: readonly (readonly [sceneIndex: number, bars: number])[];
  lead: string | null;               // the live spirit that holds the phrase and plays the intro
  bassId: string; melodyId: string;  // Factory_Preset ids
  melodyNotes: "seeded";             // melodyPart/bassPart run on the take PRNG
  padPicks: readonly number[];
  drumVariant: readonly [intro: number, verse: number, chorus: number];
  fills: ReadonlySet<number>;        // Section indexes that end with a Drum_Fill (overrides.fill seeds)
}
```

**The Variant_Table.** One table per family. The first entry of each form is the Take 1 layout and is never used by a later Take, so a later Take never repeats Take 1's layout.

- Blues family: Pairs are a 4-Bar Verse and an 8-Bar Chorus, always whole 12-bar cycles. Layouts vary the intro (2 or 4 Bars), the break (none, 2 or 4 Bars), the number of Pairs (2 or 3), the order (Verse, Chorus, Break placement) and an optional 2-Bar outro on the tonic. At least 12 distinct layouts besides Take 1's.
- Other family: layouts for `aaba` (Pairs of 8 or 16 Bars from the A phrase) and for `verse-chorus` (verse and chorus lengths 4 or 8; optional pre-chorus-free bridge as a second Break length), with at least 12 each besides Take 1's.
- Every layout is at most 64 Bars and 24 Sections, a Section is at least 1 Bar, and every layout uses the four existing Scenes.
- `starterChords(song, form)` is reused as it is. It already resets its cursor at each Verse and keeps Intro and Break on the tonic, so any layout built from Verses followed by Choruses of the form's lengths follows the form.

**Distinct by construction.** The family has N non-Take-1 entries (N is at least 12 for blues and at least 24 for the other family, counting each form and layout pair). Take t (2 to 8) uses entry `(start + (t - 2) * step) mod N`, where `start` comes from the take PRNG's seed part that does not depend on t, and `step` is the smallest number from 5 that is coprime with N. Because `step` is coprime with N and at most 7 takes are drawn, the 7 entries are distinct. So Takes 1 to 8 give 8 distinct Arrangements, and the requirement's "at least 6" has two spare. A unit test asserts 8 on a set of fixed inputs; P91 asserts the required 6 on random inputs.

**Other dimensions** vary per Take from the take PRNG, and they are the reason two inputs can differ even in the same layout:

| Dimension | Choice |
|---|---|
| Form | blues crate: blues. Other crates: `aaba` or `verse-chorus` from the table entry |
| Lead spirit | one of the live kinds in `voice`, `band`, `original`, then `instrument-*`, picked by the PRNG; `null` when none is live |
| Melody Patch | one of `music-box-nursery-dust`, `music-box-attic-lullaby`, `theremin-gramophone-moan`, `theremin-candle-flicker`, `parlour-organ-sunday-parlour`, and, with a usable phrase, `sampler-dust-on-the-needle` |
| Bass Patch | `upright-bass-cellar-floor`, `upright-bass-creaking-stair`, and, with a usable phrase, `sampler-candle-stub` |
| Pad picks | four picks from 1 to 8, as today |
| Drum pattern | 4 patterns per Scene for Intro, Verse and Chorus, each a drum table in `starterTake.ts`; index 0 is today's |
| Fills | each Verse or Chorus that ends a Pair may carry `overrides.fill` with a uint32 seed from the PRNG |

Every preset id is checked against `FACTORY_PRESETS` by a test, because a missing preset throws in `presetPatch`.

**Key and tempo.** Bass and melody use `scaleRows(scaleKey)` with the same filters (`BASS_RANGE`, `MELODY_RANGE`), so every note is in the Record_Key's set, or in the fixed C major set with no key. `tempo` is never read by the plan, so a Take is at the tempo it was given, and no Section carries a tempo. The record's tempo map is what the table already uses.

**Provenance.** A Take reads only the input's stems and lanes, the same as Take 1, so it adds no Lane, no Guest_Entry and no new record. The Provenance_File is made by the bounce from the record and its guests, and is unchanged.

**Size.** The longest take is 64 Bars. At 60 BPM a Bar is 4 seconds, so 256 seconds, under the 600-second Track limit.

### 5. Bounce names (`src/app/audio/songTag.ts`, `bounceRun.ts`, `bounceDeliver.ts`)

```ts
export function songTag(name: string, take: number | null, max: number): string;
export function bounceKind(base: string, tag: string): string; // `${base}-${tag}`, whole string at most 48 characters
```

`songTag` lower-cases, turns every run of characters outside a to z and 0 to 9 into one hyphen, trims hyphens, uses `song` for an empty result, appends `-take-<n>` for a Take (unless the name already ends in that Take's own `take-<n>`, which is then kept once; a takeless song whose name ends in `take-<n>` gets `-song` so it stays distinct), and cuts the name part (never the take part) to fit `max`. `bounceKind` cuts the tag so the base kind and the stem track name survive. The three bounce paths build their `kind` through `bounceKind`: "song" becomes `song-<tag>`, "song-stems" becomes `song-stems-<tag>`, "song-<track>" becomes `song-<track>-<tag>`, and "provenance" becomes `provenance-<tag>`. `exportFileName` still does all cleaning and capping, and `fileName.ts` is not edited. The Provenance_File text path is not touched.

### 6. The panel (`SongShelf.tsx`, `songshelf.css`)

The panel sits above the Program grid in Arrange mode, inside the Program card's visual language (`--surface-1`, `--line-brass`, `--parchment`). It is one `section` with a heading "Songs on this record" and a count "3 of 12 songs".

- **List.** `role="list"` with one `role="listitem"` per row. Each row holds one button (the row's switch control) with a roving tabindex, so the list is one Tab stop. Up and Down move focus, Home and End go to the ends, Enter and Space switch. The row shows the name in `--font-display` italic, the form label and bars in `--font-mono`, and a `<time datetime>` for the edit time. The active row has `aria-current="true"`, an `--amber` edge and the word "Open" in text. The row's accessible name is "<name>, <form>, <n> bars, edited <time>".
- **Actions.** A row of buttons under the list: New song, Write another take, Duplicate, Rename, Delete. They act on the Active_Song, and their `aria-label` includes its name. Primary action is Write another take (`--amber`, `--amber-ink`); the rest use `--surface-2` and `--line-control`. At 360 px they wrap to two rows of 44 px buttons.
- **Rename.** Replaces the active row's name with a text field of the same height, with Save and Cancel; Enter commits, Escape cancels, focus returns to the row.
- **Shelf_Status line.** One line of reserved height (two lines at 360 px) under the actions. It holds Quiet_Messages and the Undo button ("Undo delete of <name>"). Messages are announced once through the existing `say()`.
- **Full shelf.** The three adding buttons are `disabled` and `aria-describedby` the full message.
- **Layout shift.** The list region has a fixed `max-height` of six rows with its own scroll (`overflow-y: auto`, `overscroll-behavior: contain`), and the status line has a reserved `min-height`. The shelf loads synchronously from `localStorage`, so no content arrives late. Each row has a fixed height; a long name is cut with an ellipsis and stays complete in the accessible name.
- **Tokens.** The panel needs only existing tokens (`--surface-*`, `--line-*`, `--amber*`, `--parchment*`, `--oxblood-text`, `--space-*`, `--radius-*`, `--font-*`, `--text-*`). If a row height or a list height is needed, tokens `--shelf-row-h` and `--shelf-list-h` are added to `tokens.css` first (multiples of 8, row at least 48).
- **Motion.** None except a fade of the row's edge, `--dur-fade`, under reduced motion too.

### 7. "Hear it built" and "Summon a starter"

In `SeanceTable.tsx`, the effect that runs when the stems are decoded calls `hearPlan(shelf)`. `write-take-1` builds Take 1 into the Draft and stores it; `add-take` builds the Take with the Take_Counter value, adds it as a new Shelf_Song and switches to it; `play-active` plays the Active_Song and sets the full-shelf message. The existing `hasContent` branch ("Playing your song") is replaced by this decision. `onSummonStarter` passes the Take_Counter value as `take`, raises the counter, and records the take and form on the Active_Song's row. `Write another take` calls the same function as `add-take`.

If the Take cannot be stored, `createSong` returns `failed`; for "Hear it built" the Take is still loaded into the Draft and played from memory (R9.9). For the buttons, nothing is added (R5.7).

## Data Models

**Shelf_Index** (`gramophantom.shelf.<recordId>`):

```json
{
  "format": "gramophantom-shelf",
  "schemaVersion": 1,
  "recordId": "columbia-14093-d-down-home-blues",
  "active": "s3",
  "nextTake": 4,
  "nextSeq": 4,
  "songs": [
    { "id": "s1", "name": "Take 1", "take": 1, "form": "blues", "bars": 28, "editedAt": 1767225600000 }
  ]
}
```

**Song_Entry** (`gramophantom.song.<recordId>.<songId>`): the Project_File text exactly as `serializeProject` writes it today (schema version 3). The Project_File schema is not changed, so P50, P52 and the import tests stay as they are.

**Size and the cap of 12.** The cap has two reasons. First, the list must be usable at a glance: 12 rows is two screens of the six-row list, and a producer who has written 8 takes still has 4 places for their own songs. Second, storage: `localStorage` gives about 5 MB to the whole origin, shared by every record and the Patch_Library. The schema's own test holds the largest valid Project_File to 1 MB, but a Starter-sized Project_File is far smaller. Task 1.2 measures the serialized size of Take 1 and of a longest Take for the Check_Record and writes it to `notes.md`. With a measured size S, 12 songs cost about 12 S for one record. If S is above 100 KB the cap is lowered in `shelf.ts` (one constant) and the change is recorded. The cap is one exported constant, so the UI text, the tests and the store read the same number.

## Correctness Properties

### Property 1: Take 1 equals today's starter (P89)

*For any* valid starter input (any key or none, any phrase or none, any stems including greyed or none, any crate, tempo 60 to 180), `buildStarter({ ...input, take: 1 })` and `buildStarter(input)` both serialize byte for byte like the Legacy_Starter's output for `input`.

**Validates: Requirements 6.1, 6.3, 6.4, 6.5**

### Property 2: Takes are deterministic and pure (P90)

*For any* starter input and Take_Number from 1 to 9999, building twice gives equal Starters, and the input (deep-cloned before) is equal after.

**Validates: Requirements 6.7, 8.1**

### Property 3: Takes 1 to 8 are mostly distinct (P91)

*For any* starter input, the serialized Arrangements of Takes 1 to 8 hold at least 6 distinct values.

**Validates: Requirements 7.3, 7.4, 8.2, 8.3**

### Property 4: Every take keeps the song invariants (P92)

*For any* starter input and Take_Number, the Starter has chords equal in number to each Section's Bars and equal to the chord plan of the Take's form; bass notes in `BASS_RANGE`; melody notes in `MELODY_RANGE`; every note in the key's pitch set (C major with no key); whole-Bar Sections of at least 1 Bar; at most `MAX_SECTIONS` Sections, `MAX_TOTAL_BARS` Bars and 64 Bars; every Section on a non-empty Scene; every pad slice, step cell and phrase naming a Lane of the input, never a greyed one; no Guest_Entry; a blues crate uses blues for every Take; and the Starter passes `validateProject` when put in a Project_File.

**Validates: Requirements 7.1, 7.2, 7.9, 7.10, 7.11, 7.12, 7.13, 8.4, 8.5, 8.6, 8.7**

### Property 5: Shelf operations keep their invariants (P93)

*For any* sequence of add, take, duplicate, rename, switch, delete and restore on a Shelf_Index, the count stays from 0 to 12, ids are unique, `active` names a listed row unless the shelf is empty, names are 1 to 40 characters, `nextTake` and `nextSeq` never go down, and `deleteSong` followed by `restoreSong` returns an equal index.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.8, 3.14, 5.8**

### Property 6: Shelf_Index round-trip and a validator that never throws (P94)

*For any* valid Shelf_Index, `parseShelfText(serializeShelf(x))` returns an index equal to x and serializing it again gives the same text. *For any* string or JSON value, `parseShelfText` returns without throwing.

**Validates: Requirements 4.2, 4.13**

### Property 7: Migration loses nothing (P95)

*For any* valid Project_File stored under the old key, `loadShelf` returns one Shelf_Song whose Project_File, loaded back, equals the original, with `bars` equal to its Song's Bars; loading again after the old key is removed gives the same shelf; and a second migration of an already migrated record changes nothing.

**Validates: Requirements 4.4, 4.5, 4.8, 4.12**

### Property 8: A failed write leaves the last good state (P96)

*For any* sequence of shelf operations on a fake storage that fails the k-th write, for every k, loading the record afterwards gives the shelf and Song_Entries of the last operation that fully succeeded; and a failed migration leaves the old key readable.

**Validates: Requirements 4.6, 4.9, 4.10, 5.6, 5.7, 5.11**

### Property 9: "Hear it built" never overwrites (P97)

*For any* Shelf_Index, `hearPlan` returns `write-take-1` only when `songs` is empty, `add-take` with the `nextTake` value only when `songs` has fewer than 12 rows, and `play-active` only when it has 12; and applying an `add-take` leaves every listed row and Song_Entry text unchanged.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**

### Property 10: Song_Tags are safe, short and distinct by take (P98)

*For any* Song_Name (including empty, long, non-Latin and control characters) and take, `bounceKind(base, songTag(...))` is at most 48 characters, uses only a to z, 0 to 9 and hyphens after the base, keeps the base and the track name, passes through `exportFileName` unchanged in its `kind`, and two takes on one name give different tags.

**Validates: Requirements 10.1, 10.2, 10.3, 10.6**

## Error Handling

| Situation | Behaviour |
|---|---|
| Storage unavailable (`null`) | The record works from memory with one Draft; `saveFailed` shows the existing quiet text |
| Write fails on autosave | Last good entry stays; existing save-failed text; the work stays in memory |
| Write fails on add, take or duplicate | Nothing added; "There is no room in this browser to keep another song." |
| Song_Entry unreadable | Set aside on its own key; the row leaves the list; notice in the Shelf_Status line |
| Row without an entry | Row dropped silently |
| Shelf_Index unreadable | Set aside; list rebuilt from keys if the storage can list them; else empty shelf and the entries stay |
| Undo with a full shelf | Entry stays on the Undo_Stack; message |
| Take number out of range or fractional | Treated as 1 |
| Take picks a preset that is missing | Cannot happen: a test checks every id against `FACTORY_PRESETS` |

Messages are plain text. No stack, key name or storage detail reaches the screen.

## Testing Strategy

- **Property tests** (Vitest and fast-check, at least 100 cases each, in `tests/app/P<N>-<slug>.property.test.ts`, with generators added to `tests/app/generators.ts`): P89 to P98 as above. P89 compares against `tests/app/audio/starterLegacy.ts`, a copy of the pre-spec `starter.ts` taken before any edit. P96 uses a fake storage that fails the k-th write.
- **Golden fixture:** before editing `starter.ts`, a one-off script writes `tests/app/fixtures/starter-take1-golden.json` (serialized Starters for 12 fixed inputs). A plain test compares Take 1 against it, so the check does not rely on the Legacy_Starter copy alone.
- **Unit tests:** the Variant_Table (distinct entries, whole Bars, within limits, every preset id exists), `hearPlan` cases, `songTag` examples, the Store's key layout and each migration step, set-aside paths, key enumeration absent, and the `useProject` rule that a switch leaves the edited time unchanged.
- **Component tests** with the scanner at `tests/app/a11y/scan.ts`: roles, names, `aria-current`, roving focus keys, rename, delete and Undo focus, the full shelf, the status line.
- **Existing tests that change:** `store.test` fakes gain nothing required. Tests that mount `SeanceTable` with a fake Store need the new store functions, and the first-visit test of "playing your song on a record with content" changes to the new decision. Each is listed in `notes.md` before the edit.
- **Purity:** `shelf.ts`, `starterTake.ts` and `songTag.ts` go into the explicit list of `tests/app/audio/purity.test.ts`.
- **Browser:** a scenario script writes three Takes, renames one, deletes one and undoes, reloads and finds all three, and bounces one, with screenshots at the three sizes and a check that the downloaded names hold the Song_Tag. A layout-shift observer runs through the scenario and must report 0 for the shelf.
- **Bundle:** `npm run check:bundle` runs without a budget change. No file under the entry's import graph imports the new modules.

No part of this design is tested by property for the browser and layout items; those are example checks in the browser scenario.
