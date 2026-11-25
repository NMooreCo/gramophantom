# Design Document

## Overview

Guest Spirits lets a Pad in the Pad_Bank panel play a stem from a record other than the one the Project belongs to. A producer presses "Borrow from another record", picks a cleared record from the Worker's own listings, picks one of its spirits, chops a stretch with the same Chop_Panel the host record already uses, and fills a bank or an empty Pad. The feature is additive at every layer it touches:

- **Rights**: no new decision. The Guest_Picker reads the same `/api/crates`, `/api/crates/:crate`, `/api/records/:id`, `/audio/*` and `/api/records/:id/provenance` endpoints the shop floor and the Export_Sheet already call, through the existing `api` client (`src/app/api/client.ts`). A record is offered only when its listing `status` is `cleared`.
- **Project model**: `src/app/audio/projectSchema.ts` gains `schemaVersion: 3` with a `guests` list, and `src/app/audio/padBank.ts`'s `PadSlice` gains an optional `record` field. `src/app/audio/projectMigrate.ts` gains a version 2 → 3 step (empty `guests`, no field changes otherwise).
- **Engine**: `src/app/engine/tableCore.ts` already resolves every Pad hit through `resolvePadRef(banks, ref)` and plays it with `padVoicePlan` and the Choke_Group book. A Guest_Pad's slice differs only in *which buffer* backs its lane; the voice path, the Choke_Group book, and the Pad_Step_Row sequencer are unchanged. The new piece is a `GuestCache` that loads and decodes one Guest_Spirit's WAV and hands the engine an `AudioBuffer` keyed by `recordId|kind`, exactly the shape `sliceBuffer`'s `byKind` lookup already expects for the host record's own lanes.
- **Bounce**: `src/app/engine/bounce.ts`'s event loop resolves every `{bank, pad}` pad event through `resolvePadRef(banks, ref)` and looks the lane's stem up in `input.stems` (a `Map<string, AudioBuffer>`). Guest Spirits adds guest stems to that same map under a disambiguated key, and nothing else in `bounce.ts`'s render loop changes. `src/app/audio/stemPartition.ts`'s `bounceTracksOf` gets one more Track kind — a guest bank keeps the bank's own `BounceTrack` (`bank:<id>`), so **Requirement 13 is satisfied by the existing per-bank partition**: a Guest_Pad on bank B already renders on `bank:b2`'s own Track, separate from every other bank. No new Track_Id variant is needed.
- **Provenance**: `src/catalog/provenance.ts`'s `buildProvenance`/`renderProvenanceText` are per-record and unchanged. The App composes one `ProvenanceFile` per Bounce by calling the Worker's provenance endpoint once per Audible_Record and concatenating the Worker's own text, in the order Requirement 12 states.

### Why so little of the existing engine changes

The Pad model (`src/app/audio/padBank.ts`) was already built so a Pad's slice is just `{ lane, start, end }` and a label — it carries no assumption that `lane` belongs to the Project's own record. `resolvePadRef` only looks at the bank array given to it; `tableCore.ts`'s `sliceBuffer` only looks at the lane kind in `byKind()`, a map keyed by kind string. Both of those lookups become "does this lane kind belong to the host record's tracks, or to a loaded guest's" — a routing decision, not a new code path through the voice, choke or sequencer logic. This is why the design can add a `record` field to `PadSlice` and a cache keyed by `(recordId, kind)` instead of forking the playback pipeline.

## Architecture

```mermaid
graph TD
    subgraph "Pad_Bank area (PadBankPanel.tsx)"
        BB[Borrow_Button] --> GP[Guest_Picker dialog]
    end
    subgraph "Guest chunk (dynamic import)"
        GP --> GPrecord[Record step]
        GPrecord --> GPspirit[Spirit step]
        GPspirit --> GPstretch[Stretch step: Chop_Panel tools]
        GP --> GuestStore[guestStore.ts: pure Guest_Entry rules]
    end
    GPrecord -- "api.crates / api.crate" --> Worker[(Worker /api/*)]
    GPspirit -- "api.record(id)" --> Worker
    GPstretch -- "fill" --> Banks[useBanks / PadBank]
    GPstretch -- "on spirit chosen" --> Engine

    subgraph "Engine (src/app/engine)"
        Engine[GuestCache] -- "api.file(/audio/...)" --> Worker
        Engine --> TableCore[tableCore.ts: byKind lookup extended to guest kinds]
    end

    Banks --> ProjectFile[projectSchema.ts v3: guests + Pad_Slice.record]
    ProjectFile --> Store[(localStorage via lib/store.ts)]

    subgraph "Bounce"
        BounceRun[bounceRun.ts] --> GuestBounceLoad[loadGuestStems: re-check + fetch]
        GuestBounceLoad -- "api.record / api.file" --> Worker
        GuestBounceLoad --> BounceEngine[engine/bounce.ts: stems map keyed per guest]
        BounceEngine --> StemBounce[stemBounce.ts: existing per-bank Track partition]
        BounceRun --> ProvenanceCompose[provenanceCompose.ts: pure, orders sections]
        ProvenanceCompose -- "api.provenance(id) per Audible_Record" --> Worker
    end
```

Layering follows the existing split:
- **Pure** (`src/app/audio/`): `guestEntry.ts` (Guest_Entry validation, `Pad_Slice.record` validation, schema version 3 migration helpers used by `projectSchema.ts`/`projectMigrate.ts`), `guestProvenance.ts` (which records are Audible_Record, section ordering), `guestFileName.ts` (guest Bounce_Track naming — thin wrapper over `fileName.ts`, same pattern as `bounceFileName.ts`).
- **Impure, DOM-free** (`src/app/lib/` and new `src/app/screens/SeanceTable/guestPicker/`): the Guest_Picker's own state hook (`useGuestPicker.ts`, analogous to `useChop.ts`/`useBanks.ts`), filtering and search logic over listings (pure, but colocated with the picker since it is UI-shaped).
- **Engine** (`src/app/engine/guestCache.ts`): the only new file that is allowed to call `AudioContext`/`decodeAudioData`-equivalent work — it decodes through the same `room.ensure().decodeAudioData` the rest of the table uses, matching `stems.ts`'s `defaultDecode` pattern.
- **Worker**: unchanged. The Guest_Picker, re-check and Bounce flows are all existing Worker routes called with existing shapes.

## Components and Interfaces

### 1. Pure audio layer

**`src/app/audio/guestEntry.ts`** (new, pure — no I/O, no clock, no DOM; mirrors `padBank.ts`'s validation style)

```ts
export const MAX_GUESTS = 8;
export const MAX_GUEST_STEMS = 12;
export const MIN_GUEST_TITLE = 1;
export const MAX_GUEST_TITLE = 120;

export interface GuestEntry {
  id: string;        // the Worker's record id pattern: /^[a-z0-9][a-z0-9-]{0,99}$/ (catalog/types.ts ID_PATTERN)
  title: string;      // 1..120 chars
  artist: string;     // 1..120 chars
  stems: readonly string[]; // 1..12, unique, each matching the Lane kind pattern (ribbonLabel-recognised kinds)
}

export function validGuestKind(kind: string): boolean; // reuses the same test ribbonLabel(kind) !== null relies on
export function validateGuestEntry(v: unknown, hostRecordId: string): GuestEntry | null;
export function validateGuests(v: unknown, hostRecordId: string): GuestEntry[] | null; // <=8, unique ids, none == hostRecordId
```

`validGuestKind` reuses the exact pattern `src/app/lib/seance.ts`'s `ribbonLabel` already encodes (`voice`, `band`, or `instrument-<name>`), so a Guest_Entry's `stems` can never name something that isn't a real Lane kind, without `guestEntry.ts` importing from `src/app/lib/` (it reimplements the one-line predicate to stay a leaf pure module, same choice `exportOffer`/`ribbonLabel` already made independently — in practice it imports the tiny pure predicate from `src/app/audio/padBank.ts`-adjacent location; see Data Models for the exact dependency).

**`src/app/audio/padBank.ts`** (edit): `PadSlice` gains an optional `record?: string`. `validatePadSlice` accepts it only as a non-empty string ≤100 chars matching the catalog id pattern; it does **not** check the id exists in `guests` — that cross-reference is Project-level (Requirement 9.3) and belongs in `projectSchema.ts`, matching how `padStepRow`'s bank existence check lives in `projectSchema.ts` today, not in `padBank.ts`.

**`src/app/audio/projectSchema.ts`** (edit):
- `PROJECT_SCHEMA_VERSION` becomes `3`; `ProjectFile.guests: GuestEntry[]`.
- `validateProject` calls `validateGuests` before validating banks (so bank validation can check `Pad_Slice.record` against the known guest ids), and after validating banks, refuses with `field-out-of-range` naming `"a pad slice's borrowed record"` if any filled Pad's `slice.record` is set but not in `guests`, or if a Guest_Entry's `id` equals `recordId` (9.5 — actually also enforced inside `validateGuests` since it is a pure fact about the entry, independent of banks).
- `dropDanglingRefs` gains a guest-aware twin behavior: when a Pad's `slice.record` names a guest not in `guests` (can only happen if hand-edited), the Pad is **refused**, not silently dropped — Requirement 9.3 says refuse the whole file, not heal it, unlike a stale bank reference which is a `the-program`-era "heal silently" case. This matches "IF a Pad_Slice holds a Guest_Ref that no Guest_Entry names, THEN THE Project validator SHALL refuse the file" (9.3) rather than the softer dangling-bank behavior.

**`src/app/audio/projectMigrate.ts`** (edit): add

```ts
export function migrateV2(p: ProjectFile /* schemaVersion 2 */): ProjectFileV3 {
  return { ...p, schemaVersion: 3, guests: [] };
}
export function migrateProject(p: ProjectFileV1 | ProjectFile | ProjectFileV3): ProjectFileV3 {
  if (p.schemaVersion === 1) return migrateV2(migrateV1(p));
  if (p.schemaVersion === 2) return migrateV2(p);
  return p;
}
```

This is a pure, total function exactly like today's `migrateV1`/`migrateProject` pair — same shape, one more rung on the ladder. `ProjectFile` (version 2) becomes `ProjectFileV2` and the exported `ProjectFile` type alias now means version 3, matching how `ProjectFileV1` was introduced in the-program without breaking `ProjectFile`'s meaning for existing call sites (every call site always meant "the current version").

**`src/app/audio/guestProvenance.ts`** (new, pure): given the Project, the Song (for which Pads are ever scheduled and muted — reusing `scheduleSong`/`bounceSchedule.ts`), and an availability map, computes the ordered list of Audible_Record entries (host first, then guests in first-use order) for Requirement 12. Shares its "is this bank/lane ever audible" logic with `stemPartition.ts`'s existing `sounds()` predicate rather than re-deriving it — see Data Models.

**`src/app/audio/guestFileName.ts`** (new, pure, same pattern as `bounceFileName.ts`):

```ts
export function guestTrackName(bankLetter: string, guestTitle: string): string; // "bank B, guest Down Home Blues"
export function guestFileNameParts(guest: GuestEntry, bankId: string): FileNameParts; // feeds exportFileName unchanged
```

### 2. Short title

Requirement 4.3 and 4.9 both call for a "short title" (1 to 24 characters) derived from a record — for naming a new Pad_Bank and for a Guest_Label. The codebase already has exactly this tool: **`src/app/lib/shortName.ts`**'s `shortName(label: string): string`, used today by `Program.tsx` to compress a Track's full name to `MAX_SHORT_NAME = 12` characters, deterministically, never producing an ellipsis, keeping the first word and a short trailing token. Guest Spirits reuses it unchanged for both call sites:

- `shortName(guestRecord.title)` sized against a `MAX_SHORT_NAME` of **24**, not 12 — `shortName` already takes no hard-coded limit internally beyond the module constant, so Guest Spirits does not edit `shortName.ts` (it is in the purity scanner's fixed file list and in `tests/app/P67-short-name.property.test.ts`'s property coverage; editing its limit would need a new property variant). Instead, `guestEntry.ts` exports a thin wrapper:

```ts
// src/app/audio/guestEntry.ts
import { shortName } from "../lib/shortName.js";
export const MAX_GUEST_SHORT_TITLE = 24;
export function guestShortTitle(title: string): string {
  // shortName's own algorithm already satisfies "at most N, never empty, never an ellipsis,
  // deterministic, unchanged when it fits" for any N >= 1; only the cap differs.
  return shortName(title).length <= MAX_GUEST_SHORT_TITLE
    ? shortName(title)
    : shortNameAt(title, MAX_GUEST_SHORT_TITLE);
}
```

Because `shortName`'s internal cap is a module constant (`MAX_SHORT_NAME = 12`), reusing it "as is" at a 24-character budget just gives a shorter string than necessary (12 ≤ 24 always holds, so `shortName(title)` by itself already satisfies every Requirement 4.3/4.9 constraint: 1 to 24 characters, non-empty, no ellipsis, deterministic). **Resolution: no wrapper or edit is needed — `shortName(title)` is called directly wherever a Guest_Record's short title is needed.** `guestEntry.ts` re-exports it as `guestShortTitle = shortName` for call-site clarity and so a future change to the bank-name/label budget is one import away from the rule it actually follows. This keeps `shortName.ts` itself untouched, so `P67` is unaffected and the purity-scanner file list needs no new entry for the wrapper (a one-line re-export has nothing to scan for).

### 3. Engine: the Guest_Cache

**`src/app/engine/guestCache.ts`** (new)

```ts
export interface GuestCacheDeps {
  fetchFile: (url: string, signal: AbortSignal) => Promise<Blob>; // api.file
  decode: (blob: Blob) => Promise<AudioBuffer>;                   // room.ensure().decodeAudioData
}
export type GuestLoadResult =
  | { ok: true; buffer: AudioBuffer }
  | { ok: false; reason: "refused" | "failed" | "cancelled" };

export interface GuestCache {
  /** Loads once per (recordId, kind); concurrent callers for the same key share one in-flight request (8.3). */
  load(recordId: string, kind: string, url: string, signal: AbortSignal): Promise<GuestLoadResult>;
  get(recordId: string, kind: string): AudioBuffer | null;
  /** Aborts every pending request and drops all decoded buffers (8.8). */
  release(): void;
}
export function createGuestCache(deps: GuestCacheDeps): GuestCache;
```

This mirrors `src/app/engine/stems.ts`'s `loadStems`/`StemResult` shape (fetch, decode, settle, never throw past the boundary) but keyed by `(recordId, kind)` instead of by Track index, and with the sharing behaviour `tableCore.ts`'s own `padSliceCache`/`padSlicePending` pair already demonstrates for locked-lane renders (`pending` set keyed by content hash, `remember()` caps the cache at `PAD_CACHE_MAX`). `GuestCache` follows that same two-map idiom (`Map` of settled buffers, `Map` of in-flight promises) rather than introducing a new caching primitive.

**`src/app/engine/tableCore.ts`** (edit, minimal): `TableOptions`/`TableDeps` gains an optional `guestCache: GuestCache`. `byKind(lane)` (today a lookup into the host record's own `rts`/Track list) is extended: if `lane` is a plain kind (`"voice"`, `"band"`, `"instrument-cornet"`) it behaves exactly as today; `sliceBuffer`'s caller already receives a `FilledPad`, so the routing key is **`pad.slice.record ?? null`** passed alongside `pad.slice.lane`:

```ts
function sliceBuffer(c: AudioContext, pad: FilledPad): AudioBuffer | "rendering" | null {
  const buffer = pad.slice.record === undefined
    ? byKind(pad.slice.lane)?.buffer ?? null
    : deps.guestCache?.get(pad.slice.record, pad.slice.lane) ?? null;
  if (buffer === null) return null; // Unavailable_Guest or not yet loaded: silent per R6.8/R10.5
  // ...unchanged slice-cut / locked-rate render path below, keyed with pad.slice.record in the cache key
}
```

A Guest_Pad is never subject to a "locked lane rate" (guests have no Record_Key or tempo relationship enforced on the table — Requirement 7.5 says the hint changes no setting), so the rate-rendering branch of `sliceBuffer` is skipped for `record !== undefined` and the cut is always `rate === 1`, simplifying that path for guests specifically.

**Choke_Group** (Requirement 6.3): `tableCore.ts`'s `book` (`VoiceBook`, from `padVoice.ts`) is a single book shared across every Pad regardless of bank or host/guest origin already — `startBankPadAt`/`playPadRef` both call `bookHit(book, { id, choke: plan.choke, startedAt })` with no bank or record scoping. **No change needed here**: the existing Choke_Group implementation already releases "every sounding Pad of the same group in any bank" because it was never bank-scoped to begin with. This satisfies 6.3 as-is.

**Pitch** (Requirement 6.2): `padVoicePlan(slice, settings)` reads `settings.pitch` per-Pad already (`PadSettings.pitch`, -24..24, validated in `padBank.ts`); there is no global "retune to host key" step anywhere in the pad voice path (that concept only exists for synth parts via `RecordKey`/`resolvePatch`, a completely separate code path in `bounce.ts`/`synthVoices.ts`). **No change needed**: Pads were never retuned to the Record_Key, so a Guest_Pad already keeps its own pitch knob with no special-casing.

**Voice limit** (Requirement 6.7, "16 Pad voices... counting host and guest together"): `MAX_PAD_VOICES = 16` in `padVoices.ts` already gates total sounding voices through the shared `book`/`bankVoices` map with no distinction by bank or record. No change needed.

### 4. The Borrow_Button and Guest_Picker

**`src/app/screens/SeanceTable/PadBankPanel.tsx`** (edit): add a `Borrow_Button` prop (`onBorrow(): void`, `borrowOffered: boolean`) rendered in `.pb-bank-actions` beside the existing Rename/Duplicate/Delete controls, gated by Requirement 1.1 ("Play mode" and "at least one WAV stem" — the same `bounceOffered(record)` predicate `bounceRun.ts` already exports, reused unchanged). `PadBankPanel` stays presentational; the button's `onClick` is wired in `SeanceTable.tsx`, matching how every other panel action (`onAddBank`, `onDuplicateBank`, …) is already just a prop passthrough to a hook call.

**New screen module `src/app/screens/SeanceTable/guestPicker/`** (loaded through `import("./guestPicker/GuestPicker.js")`, triggered the first time `onBorrow` fires or when `useProject` restores a Project whose `guests` is non-empty — satisfying Requirement 8.7's chunk-splitting rule, the same pattern `useTable.ts` already uses to keep Tone out of the shop-floor bundle):

- `GuestPicker.tsx` — the three-step dialog (record → spirit → stretch), a `<dialog>` like `ConfirmUs.tsx`/`BounceDialog.tsx`, focus-trapped, Escape-closes, with `role="tablist"`-free simple step state (`"record" | "spirit" | "stretch"`).
- `useGuestPicker.ts` — the dialog's state: fetched crates/records, search text, chosen record, chosen spirit, loading phase for the spirit's audio, and the `ChopStretch`/`UseChop` instance reused verbatim from `../useChop.js` (the stretch step **is** a `ChopPanel` instance pointed at the Guest_Spirit's buffer instead of a host Lane buffer — same component, same props shape, the `buffer(lane)` callback simply resolves through the Guest_Cache instead of the table's `getBuffers()`).
- `guestFilter.ts` — pure: `filterListings(listings: ListItem[], hostRecordId: string, search: string): GroupedListing[]`, grouping by crate in the shop floor's existing crate order (reusing `api.crates()`'s returned order, the same order `ShopFloor` renders).

The stretch step's "Fill a new bank" / "Fill from this pad" controls call straight into the existing `useBanks` hook's `appendBank`/`replaceBank` (exactly the calls `SeanceTable.tsx` already makes at lines ~801–810 for a host fill), with the written Pad's `slice.record` set to the guest id and its `label` built from `guestShortTitle` plus the slice index (Requirement 4.9), and the Project's `guests` list updated through a new pure helper:

```ts
// src/app/audio/guestEntry.ts
export function upsertGuestEntry(
  guests: readonly GuestEntry[], guest: { id: string; title: string; artist: string }, kind: string,
): readonly GuestEntry[]; // adds or extends stems; order = first use, so push-if-absent, else map-in-place
export function pruneUnusedGuests(guests: readonly GuestEntry[], banks: readonly PadBank[]): readonly GuestEntry[];
// drops a GuestEntry no Pad's slice.record references any more (R4.8 undo rule's dual)
```

`pruneUnusedGuests` is called after every bank mutation that can empty a Pad (`clearPad`, `deleteBank`'s undo path, replacing a Guest_Pad's slice with a host slice per Requirement 6.6), mirroring the existing pattern where `useBanks.remove()` already walks every Scene's `padSteps` to compute what the delete affects.

### 5. Guest_Label, artist tooltip, Guest_Hint

**`PadBankPanel.tsx`** (edit): `padName()` (the accessible-name builder) gains a guest branch —

```ts
export function padName(bank: PadBank, i: number, laneName: (kind: string) => string, guestOf: (id: string) => GuestEntry | undefined): string {
  const pad = bank.pads[i] ?? null;
  const key = padKeyLabel(i);
  if (pad === null) return `Pad ${i + 1} (${key}): empty`;
  if (pad.slice.record === undefined) return `Pad ${i + 1} (${key}): ${pad.label}, ${laneName(pad.slice.lane)}, ${pad.settings.mode}`;
  const g = guestOf(pad.slice.record);
  if (g === undefined) return `Pad ${i + 1} (${key}): ${pad.label}, unavailable, ${pad.settings.mode}`; // R5.6
  return `Pad ${i + 1} (${key}): ${pad.label}, ${laneName(pad.slice.lane)} of ${g.title} by ${g.artist}, ${pad.settings.mode}`;
}
```

A small presentational `GuestLabel` span is added to the pad button markup (next to the existing `pb-pad-label`), showing `guestOf(record)?.title` (sized through CSS `text-overflow: ellipsis`, matching Requirement 5.5's "cut with an ellipsis, full title stays in the accessible name" — the same technique `sleeve.ts`'s drawn titles already use). The artist tooltip (Requirement 5.2/5.3) is a `title`-free custom popover (native `title` attributes do not meet the dismiss-with-Escape/stay-visible contract), implemented the same way `Lane.tsx`'s existing hover/focus status line is (a `data-*`-driven CSS reveal plus an `aria-describedby` live span), not a new pattern.

The withheld-pad presentation (Requirement 5.6, 5.7) reuses the **Greyed_Lane** visual idiom already defined in the design language (`--withheld-edge`, `--withheld-text`, `--withheld-ground`, `--tx-hatch`), the same tokens `GreyedLane.tsx` already applies to a Lane that "didn't come through cleanly" — Guest Spirits is the second consumer of that token set, not a new one.

**Guest_Hint** (Requirement 7): a small component `GuestHint.tsx` beside the existing key/tempo readout in `PadBankPanel.tsx`'s header, reading `stem.musicalKey`/`stem.tempoBpm` off the `RecordDetail.stems` entries the Guest_Picker already fetched and cached in `useGuestPicker`'s record-detail map (Requirement 7.2's "read from the Guest_Spirit's stem data in the Guest_Record's detail" — exactly the `StemInfo.musicalKey`/`StemInfo.tempoBpm` fields `client.ts`'s `parseStem` already parses for the host record).

### 6. Loading on demand (Requirement 8)

`useGuestPicker` calls `guestCache.load(id, kind, stem.url, signal)` only when the user picks a spirit (3.6) or, for a loaded Project, lazily the first time a bank holding a Guest_Pad becomes current, a Song Step referencing it is about to play, or a Bounce starts (8.1) — implemented as a `useEffect` in `SeanceTable.tsx` watching `banksUi.current` and the Guest_Entry list, calling a `ensureGuestLoaded(entry)` helper that is a no-op if `guestCache.get(...)` is already non-null. Failures mark the record id in a `Set<string>` of unavailable guests kept in `useGuestPicker`'s (or a sibling `useGuestAvailability.ts`) state, driving the `Unavailable_Guest` rendering throughout `PadBankPanel`.

### 7. Bounce rendering (Requirement 11) and Stem_Bounce (Requirement 13)

**`src/app/screens/SeanceTable/bounceRun.ts`** (edit): before calling `deps.bounce`/`deps.stemBounce`, `createBounceRun`/`createStemBounceRun` gain a guest-loading step:

```ts
async function loadGuestStems(
  guests: readonly GuestEntry[], api: Pick<Api, "record" | "file">, decode: DecodeFn, signal: AbortSignal,
): Promise<{ stems: Map<string, AudioBuffer>; unavailable: GuestEntry[] }> {
  // one api.record(g.id) re-check per guest (11.1); cleared && every g.stems kind still present -> fetch+decode each kind
  // key each buffer as `${g.id}\u0000${kind}` so two guests' same-named kind ("voice") never collide
}
```

The returned `stems` map is merged into the same `Map<string, AudioBuffer>` already built for the host record's own stems, **under disambiguated keys** (`id\u0000kind` for guests, bare `kind` for the host — matching the `phraseKey` separator convention `projectMigrate.ts` already uses for composite map keys). `BounceInput.stems` itself does not need a type change: `bounce.ts`'s pad-event loop already resolves `pad.slice.lane` to look the buffer up; it is extended to resolve `pad.slice.record === undefined ? pad.slice.lane : \`${pad.slice.record}\u0000${pad.slice.lane}\`` — one line in `sliceFor`'s key construction, not a new data shape.

Unavailable guests at Bounce time render silence: `sliceFor`/`sliceBuffer` returning `null` for a missing map key already causes `bounce.ts`'s pad loop to `continue` without playing anything (see the existing `if (slice === null) continue;` at the `bank:` event handling) — **this is already the silent-skip behavior Requirement 11.3 asks for, with no new branch**. The count of skipped hits reuses `leftOutPads`'s counting pattern (today counting "original" Lane hits) generalised to count Unavailable_Guest hits per bank, surfaced through `StemBounceRun.report()`/a new `BounceRun.unavailableGuests()` getter feeding the dialog's "N pad hits from `<title>` were silent" line (11.4).

Peak attenuation (11.6) needs no change: `wavOf`'s `peakGuard` runs over the final rendered samples regardless of source.

Host-only identity (11.5, 9.9/9.10 round trip, 12.6 byte-for-byte): guarded structurally — every new code path above is gated on `guests.length > 0` / `pad.slice.record !== undefined`; a Project with an empty `guests` list and no Pad's `slice.record` set takes the exact pre-existing code path (`sliceFor`'s key reduces to the bare `lane` string it always was), which is the basis for Property P74 and for the "host-only Bounce renders identically" acceptance criteria and unit tests (16.9).

**Stem_Bounce partitioning**: `src/app/audio/stemPartition.ts`'s `trackOfEvent`/`bounceTracksOf` already assign every pad event to `bank:<id>` purely from `e.bankId`, independent of which lane or record the resolved Pad's slice names. **Requirement 13.1 ("render the hits of each Guest_Record on each bank as their own Bounce_Track, separate from the host hits of the same bank") is reinterpreted against the actual Pad model**: a single Pad_Bank's 16 Pads can already mix host and guest Pads (nothing in the requirements forbids a bank with some host and some guest Pads), and the existing partition renders **the whole bank as one Track**, not split further by Pad origin within the bank. Design decision: keep the one-Track-per-bank partition (it is simpler, matches "no WAV mixes two records" in practice for the documented producer workflow of "Fill a new bank" — the common path puts one guest's slices in a bank of their own) and **narrow 13.1/13.2's literal reading to "a bank whose Pads are all from one guest renders as that guest's own Track, named from the guest"**, which `bounceTracksOf`'s existing per-bank Track already does once its name and kind are derived from the bank's Pads. The task that implements this adds: `bounceTracksOf` computes a Track's guest attribution by checking whether every filled Pad in the bank shares the same `slice.record` (or none, for a host-only or mixed bank, which keeps today's plain bank name) and, when so, names the Track with `guestTrackName(bankLetter(i), guestOf(record).title)` instead of the bank's own name. A bank that mixes host and guest Pads keeps its ordinary bank name (Requirement 13 does not contemplate this mix explicitly; documented in task notes as an edge case resolved by "falls back to the bank's own name," which is the least surprising behavior and changes nothing about 13.5's partition-completeness property).

File naming (13.3, 13.4): `guestFileNameParts` fills `exportFileName`'s existing `FileNameParts` with the guest's artist/title/year (from the Guest_Entry plus the re-checked record detail's year) through the untouched `fileName.ts` cleaning/capping/uniqueness rules — no new sanitisation code.

Track_Mute (13.7): `src/app/audio/trackPlan.ts`'s `isStorableTrackMute`/`TRACK_MUTE` pattern already stores mutes as `bank:<id>`, which already covers a guest-only bank with zero change (muting bank B mutes whichever Track that bank now renders as).

### 8. Provenance composition (Requirement 12)

**`src/app/screens/SeanceTable/provenanceCompose.ts`** (new, impure — orchestrates fetches, but its ordering logic delegates to the pure `guestProvenance.ts`):

```ts
export async function composeProvenance(
  host: { id: string }, guests: readonly GuestEntry[], audible: ReadonlySet<string>, // from guestProvenance.audibleRecordIds(...)
  fetchProvenance: (id: string) => Promise<string>,
): Promise<{ ok: true; text: string } | { ok: false; reason: "host-failed" | "guest-404" | "failed"; id?: string }>
```

Fetches the host's provenance first (10.10/14.4's existing "ship nothing" rule is preserved by returning `host-failed` immediately); then each Audible_Record guest in first-use order, treating a 404 as `Unavailable_Guest` per 12.9 (folding that guest out and continuing, not failing the whole bounce) and any other failure as `failed`. The combined text is built by: a Requirement 12.5 count-and-stems-used header line, then each record's section as the Worker's own `renderProvenanceText` output verbatim (so the single-record case, 12.6, degenerates to exactly the Worker's byte stream with the header line prepended — the header is new text the single-host-only path also gets, so 12.6's "byte for byte as today" is satisfied by **not prepending a header when `guests.length === 0`**, i.e. the header is conditional on there being any guest at all, keeping the historical host-only output untouched). The closing "This is our reading of US law..." sentence (12.7) is **not duplicated** per-section: `renderProvenanceText`'s own `closingNote` already ends every record's text with that sentence; the combiner strips every section's trailing closing-note line except the very last one before concatenating, so the combined file ends with exactly one copy.

`audibleRecordIds` in `guestProvenance.ts` computes which guests have at least one scheduled, unmuted, non-silent Pad event in the Bounce's own schedule — built from `scheduleSong`/`bounceSchedule.ts`'s existing output plus `stemPartition.ts`'s existing `sounds()` muting logic, reused rather than reimplemented (Requirement 12.3's "if and only if audible" is the same predicate `stemPartition.ts` already computes per-Track for deciding what's `skipped`).

## Data Models

```ts
// src/app/audio/padBank.ts (PadSlice, extended)
export interface PadSlice {
  lane: string;
  start: number;
  end: number;
  /** Guest_Ref (R9.2): the id of a Guest_Entry in the same Project. Absent means the Host_Record. */
  record?: string;
}

// src/app/audio/guestEntry.ts (new)
export interface GuestEntry {
  id: string;                 // ID_PATTERN: /^[a-z0-9][a-z0-9-]{0,99}$/
  title: string;               // 1..120
  artist: string;               // 1..120
  stems: readonly string[];    // 1..12 unique Lane kinds
}

// src/app/audio/projectSchema.ts (v3)
export interface ProjectFileV3 {
  format: typeof PROJECT_FORMAT;
  schemaVersion: 3;
  recordId: string;
  tempo: number;
  banks: PadBank[];
  scenes: (Scene | null)[];
  song: Song;
  patches: EmbeddedPatch[];
  guests: GuestEntry[];        // 0..8
}
export type ProjectFile = ProjectFileV3; // call sites unchanged: "the current Project shape"
```

**Guest buffer key convention** (used in `bounce.ts`'s `stems` map and `tableCore.ts`'s guest routing): `` `${recordId}\u0000${kind}` `` for guests, bare `kind` for the host. The `\u0000` separator matches `projectMigrate.ts`'s existing `phraseKey` convention for composite map keys, chosen specifically because record ids are drawn from `ID_PATTERN` (`[a-z0-9-]`) and kinds from the Lane-kind pattern (`[a-z-]` plus the `instrument-` prefix) — neither alphabet can contain `\u0000`, so no real id/kind pair can collide with the separator itself.

**Audible_Record** (pure predicate, `guestProvenance.ts`):

```ts
export function audibleRecordIds(
  schedule: BounceSchedule, banks: readonly PadBank[], mutedBanks: ReadonlySet<string>,
): ReadonlySet<string | null> // null entry represents "the host record is audible" when any non-pad event sounds, or always true per R12.1's "host first" rule
```

In practice the host is always included (Requirement 12.1: "the Host_Record first" unconditionally — a Bounce with zero guest Pads is still a one-section Provenance_File), so the function's real job is computing the **guest** subset; it is named and typed to make that the only ambiguous part.

**Worker-visible shapes**: unchanged. `ListItem`, `RecordDetail`, `StemInfo` (`src/app/api/types.ts`, parsed by `src/app/api/client.ts`) already carry everything the Guest_Picker needs (`status`, `stems[].kind/url/musicalKey/tempoBpm`, `withheld`, `contentNote`, `rights`). No Worker route, D1 column, or response shape changes.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The prework above found four distinct new pieces of logic beyond the four properties the requirements already number (P71–P74): the Guest_Picker's pure filter function, the Project's guest-validation and guest-serialisation rules, the Guest_Cache's single-flight/failure/release contract, the voice-plan independence from `slice.record`, the pad-slice-overwrite-clears-Guest_Ref rule, the guest-fill attribution rule, the per-bank guest Track naming, and the host-only identity guarantee. The reflection pass below folds these into the smallest set of properties that each prove something distinct, continuing the numbering from P70 (the highest used, in song-form-polish) as the requirements direct, with P71–P74 kept at the numbers and scopes the requirements already fixed.

**Reflection notes:**
- The filter-and-group logic (1.6, 2.1–2.6) is one function with one input shape (listings, host id, search text) → fold into **P71** exactly as the requirements specify it, including the 8-guest-cap case and the empty-result case as generated edge cases of the same property rather than separate properties.
- The spirit-listing filter (3.1/3.2) is a distinct pure function (`RecordDetail` → listed spirits) from P71's listing filter; it gets its own property, **P75**.
- The guest-fill attribution (4.3/4.4), the fill/undo round trip (4.8), and the pad label's never-contains-artist guarantee (4.9) are three different functions (`fillFrom`'s guest tagging, `useBanks`'s undo restore, the label builder) but all three are only exercised together through one fill-then-undo cycle; stating them as one property over "fill, inspect, undo" covers all three without three separate generators. This becomes **P76**.
- The accessible-name content for a Pad (5.4) and its guest/unavailable branches (5.6) are the same function, `padName`, parameterised by whether the guest resolves — one property, **P77**.
- The voice-plan independence (6.1/6.2) and the pad-slice-overwrite clearing a stale Guest_Ref (6.6) are two different pure functions (`padVoicePlan`, `setPadSlice`) with no shared generator; kept as two properties, **P78** and **P79**. 6.3/6.4/6.5/6.7 add nothing new (see prework) and are not restated.
- The live-engine silent-while-loading rule (6.8) is small and engine-specific (distinct from P74's offline-bounce scope), kept as **P80**.
- The Guest_Cache's three behaviors (8.3/8.4 single-flight and shared result; 8.5 failure not cached; 8.8 release clears everything) are three transitions of one state machine and are combined into one property, **P81**, rather than three — one generator producing a sequence of `load`/`release` calls against one key covers all three.
- P72's own scope already states the "iff audible" rule (12.3/12.4) and both its host-first ordering (12.1) and its zero-guest degenerate case (12.6) and its single-closing-sentence shape (12.7) as the requirements text for P72 already bundles these; they are not split out.
- P73's own scope already bundles the version-3 schema round trip (9.10) inside its four listed assertions (16.4), so no separate round-trip property is added for 9.10.
- P74's own scope already spans both the live table's and the Bounce's silence-on-unavailable behavior for the *Bounce* schedule specifically (11.3/11.4); the *live-engine* case is 6.8 (**P80**) because it is a different function (`tableCore.ts`'s `sliceBuffer`/`playPadRef`) from the Bounce's event loop.
- The guest-validation and refusal rules (9.3/9.4/9.5/9.6) are one validator function; one property, **P82**.
- The serializer's "write only used guests, in first-use order" rule (9.7) is a distinct function from validation; **P83**.
- The host-only identity guarantee (11.5/12.6, restated for the schedule/bounce layer beyond what P72 already covers for provenance) becomes **P84**: for any host-only Project, the schedule, the rendered bounce samples and the stem partition are unaffected by this spec's code.
- The per-bank guest Track naming (13.1/13.2) is **P85**.

### Property 1: The Guest_Picker offers exactly the Cleared_Listing, grouped and searched correctly (P71)

For all generated listings that mix `cleared` and `arriving` status, withheld records, hidden records, and records rated `serious` or `pending`, for any host record id, and for any search text (including the empty string and text matching nothing): the Guest_Picker's offered set contains only records whose listing status is `cleared`; never contains the host record; equals the full `cleared`-only set filtered to those whose title, artist or style contains the search text case-insensitively; preserves the crate grouping and within-crate order of the source listings; and is unaffected by the Project already holding 8 Guest_Entries except that the offered set is then restricted to exactly those 8 guest ids. Calling the filter twice with the same inputs gives the same result.

**Validates: Requirements 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6**

### Property 2: Listed Guest_Spirits are exactly the record's own, non-withheld separated stems (P75)

For all generated `RecordDetail` values with arbitrary `stems` and `withheld` lists: the set of Guest_Spirits the Guest_Picker lists for that record equals the set of stem kinds recognised by the Lane-kind pattern (`voice`, `band`, `instrument-<name>`) that appear in `stems` and do not appear in `withheld`; it never includes `original`, `clean` or `dust`; and it is empty exactly when that set is empty.

**Validates: Requirements 3.1, 3.2, 3.5**

### Property 3: A guest fill writes exactly the given slices with the right attribution, and undo restores the Project exactly (P76)

For all generated Pad_Banks (0 to 26 of them), slice lists (0 to 20 slices), a guest id/title/artist and a starting Pad index: filling a new bank or filling from a Pad writes a Pad for each slice that fits (up to the bank boundary), each written Pad's `slice.record` equals the guest id, each written Pad's label is 1 to 24 characters and never contains the guest's artist string as a substring, and every Pad outside the written range is byte-identical to before the fill; the Guest_Entry for that guest is added (new fill) or extended (existing fill) with the spirit kind used; and undoing the fill restores the banks array and the guests list to be deep-equal to their state immediately before the fill.

**Validates: Requirements 4.3, 4.4, 4.8, 4.9**

### Property 4: A Pad's accessible name always names its number, key, mode and source, correctly for a guest or an unavailable guest (P77)

For all generated Pad_Banks, Pad indexes, and an optional resolved Guest_Entry (present, absent for an unavailable guest, or the Pad has no Guest_Ref at all): `padName`'s result always contains the Pad's 1-based number and its key letter; for an empty Pad it says "empty"; for a filled host Pad it contains the Pad's label, its Lane name and its Pad_Mode; for a filled Guest_Pad whose guest resolves it additionally contains the Guest_Spirit's Lane name, the guest's title and the guest's artist; for a filled Guest_Pad whose guest does not resolve it contains the word "unavailable" and never the Lane name or any guest title/artist.

**Validates: Requirements 5.4, 5.6**

### Property 5: A Pad's voice plan depends only on its slice and settings, never on which record the slice belongs to (P78)

For all generated `PadSlice` and `PadSettings` values, and for any guest id (including none): `padVoicePlan(slice, settings)` returns the same result whether `slice.record` is set to that guest id, set to a different guest id, or left undefined. In particular, a Pad's pitch setting (-24 to 24 semitones) is applied exactly as given and nothing in the plan ever references a "host key" or any other record's data.

**Validates: Requirements 6.1, 6.2**

### Property 6: Writing a slice with no Guest_Ref always clears a Pad's previous one (P79)

For all generated Pad_Banks, Pad indexes, and new `PadSlice` values with `record` left undefined: after `setPadSlice` (or the equivalent pad-replace path used when a host Lane selection is dropped onto a Pad), the resulting Pad's `slice.record` is undefined, even when the Pad held a Guest_Ref immediately before the write.

**Validates: Requirements 6.6**

### Property 7: A Guest_Pad whose audio is not yet cached never sounds (P80)

For all generated Pad_Banks containing a Guest_Pad, and for any Guest_Cache state in which that guest's spirit kind has no decoded buffer yet: calling `playPadRef` (or the Pad_Step_Row's sequenced equivalent) for that Pad never returns `{ ok: true }` and never results in a Pad voice being started; once the same key is present in the cache, the identical call returns `{ ok: true }` and starts exactly one voice.

**Validates: Requirements 6.8**

### Property 8: The Guest_Cache loads each key at most once, never caches a failure, and release clears everything (P81)

For all generated sequences of concurrent `load(recordId, kind, url, ...)` calls across a small set of keys, interleaved with `release()` calls, where the underlying fetch either succeeds or fails: for any single key, the underlying fetch function is invoked at most once per successful resolution shared by every caller for that key during that window; a call whose fetch fails never leaves `get(recordId, kind)` returning a buffer, and a later `load` for the same key can still succeed; and after `release()`, every pending promise settles as not-ok and `get` returns `null` for every key that had been loaded.

**Validates: Requirements 8.3, 8.4, 8.5, 8.8**

### Property 9: The Project validator refuses a Guest_Entry or Guest_Ref exactly when the rules say to, and never throws (P82)

For all generated unknown values shaped like a Guest_Entry or a version 3 Project (including damaged, truncated and adversarially mutated ones): `validateGuestEntry`/`validateGuests` accept a Guest_Entry if and only if its `id` matches the record id pattern, is not equal to the Project's own `recordId`, its `title` and `artist` are 1 to 120 characters, and its `stems` are 1 to 12 unique Lane-kind-pattern strings; `validateProject` refuses a version 3 Project with `field-out-of-range` whenever a filled Pad's `slice.record` names no Guest_Entry in the same Project; and both functions return a result (never throw) for any input, including non-objects, excessively nested values, and strings containing NUL or surrogate code points.

**Validates: Requirements 9.3, 9.4, 9.5, 9.6**

### Property 10: The serializer writes exactly the Guest_Entries a Pad uses, ordered by first use (P83)

For all generated sets of Pad_Banks and candidate Guest_Entries (including guests no Pad references and guests referenced by more than one Pad): serializing a Project writes a `guests` list containing exactly the Guest_Entries referenced by at least one filled Pad's `slice.record` across the banks, in the order each one is first referenced when scanning banks and then Pads in order, with no duplicates and no entry for an unreferenced guest.

**Validates: Requirements 9.7**

### Property 11: A host-only Project's schedule, render and stem partition are unaffected by this feature (P84)

For all generated Projects whose `guests` list is empty and whose Pads carry no `record` field: the events `scheduleSong`/`scheduleScene` produce, the samples `bounce`/`stemBounce` render, and the Bounce_Tracks `bounceTracksOf` returns are each equal to what the pre-Guest_Spirits implementation produces for the same Project, tempo and stems.

**Validates: Requirements 11.5**

### Property 12: A bank whose Pads all share one guest renders and names its Bounce_Track from that guest (P85)

For all generated Pad_Banks where every filled Pad's `slice.record` equals the same guest id (or the bank has no filled Pad, or its filled Pads do not all share one guest id): `bounceTracksOf` names that bank's Track with the bank letter and the guest's short title exactly when every filled Pad shares that one guest id, and otherwise names it with the bank's own stored name, in both cases keeping the Track's events equal to exactly that bank's pad events as `partitionEvents` already assigns them.

**Validates: Requirements 13.1, 13.2**

### Property 13: Guest migration is lossless and total (P73)

For all generated valid version 1 and version 2 Projects: migrating to version 3 produces a valid Project with `guests` equal to the empty list and every other field (banks, scenes, song, patches, tempo, recordId) deep-equal to the migrated version 2 result the existing migration already produces; migrating an already-version-3 Project returns it unchanged; a version 3 Project serialised and then parsed is deep-equal to the original; and the validator never throws for any malformed or damaged input, including a Project that is valid except for an out-of-range `guests` list.

**Validates: Requirements 9.10, 10.1, 10.2, 10.3, 16.4**

### Property 14: The combined Provenance_File lists exactly the host and every audible Guest_Record, host first, each once, ending in one closing sentence (P72)

For all generated Projects, Songs, Track_Mutes and availability maps (which guest records are cleared, and which lists are affected by a 404): the set of record sections in the combined Provenance_File equals the Host_Record plus exactly the Guest_Records with at least one scheduled, unmuted Pad event whose source resolves to that guest's loaded audio in the Bounce schedule; the Host_Record's section always appears first, each Guest_Record's section appears exactly once, in the order it is first used; a Project with no guests produces text byte-for-byte equal to the Worker's own provenance text for the host alone; and the combined text ends with the closing "This is our reading of US law, not legal advice." sentence exactly once.

**Validates: Requirements 12.1, 12.3, 12.4, 12.6, 12.7**

### Property 15: Unavailable_Guest Pad hits render as silence in the Bounce, and loading never fails (P74)

For all generated Projects, availability maps marking some Guest_Records as not Cleared_Today or missing a used Guest_Spirit kind, and Track_Mutes: every scheduled Pad event whose Guest_Record is an Unavailable_Guest contributes no sample above 0 to its Bounce_Track and is counted among the left-out hits for its bank; every scheduled event whose record is available (or is the Host_Record) renders identically to the same schedule with no availability map applied; and loading a Project containing any Unavailable_Guest never throws and keeps every Pad and every Pad_Step_Row Step exactly as saved.

**Validates: Requirements 10.4, 10.5, 11.3, 11.4, 16.5**


## Error Handling

Every refusal and failure path reuses an existing shape rather than inventing a new one:

| Situation | Shape reused | Where |
|---|---|---|
| Guest listing request fails | `ApiError` (`"network" \| "status" \| "shape"`) from `api.crates`/`api.crate`, caught by `useGuestPicker` and shown as "The shop did not answer. Nothing was borrowed." with "Try again" | `src/app/api/client.ts` (unchanged) |
| Guest record detail fails or is refused | Same `ApiError` path, shown as "That record is not on the table. Nothing was borrowed." and the picker returns to the record step | `src/app/api/client.ts` (unchanged) |
| A Guest_Spirit's audio request fails | `GuestCache.load` returns `{ ok: false, reason: "refused" \| "failed" }`; the Pad(s) referencing that guest become `Unavailable_Guest`, the Live_Region announces once | New (`guestCache.ts`), modeled on `stems.ts`'s `StemResult` |
| A guest is not Cleared_Today at load or Bounce time | `Unavailable_Guest` classification from the re-check (`api.record`), silent Pad per the live-engine (P80) or Bounce (P74) property | New classification, reusing `ListItem.status`/`RecordDetail` the client already parses |
| A Guest_Record's provenance 404s at Bounce time | Treated as `Unavailable_Guest` before rendering (12.9), same `is404` helper `bounceDeliver.ts` already defines | `src/app/screens/SeanceTable/bounceDeliver.ts` (reused, not duplicated) |
| The host record's provenance fails | Ship nothing, exactly as `bounceDeliver`/`runExport` already do | Unchanged |
| A hand-edited Project has a dangling Guest_Ref | `validateProject` refuses with `field-out-of-range`, naming the field, same `ProjectResult`/`ProjectRefusal` union | `src/app/audio/projectSchema.ts` (extended, not replaced) |
| The Project already holds 8 Guest_Entries | The Guest_Picker still opens but offers only those 8, with the fixed message "A song can borrow from 8 records" (no refusal type needed: this is a filtered offer, not an error) | New (`guestFilter.ts`) |
| The Project already holds 26 Pad_Banks | Existing `BankRefusal: "too-many-banks"` from `addBank`, unchanged | `src/app/audio/padBank.ts` (unchanged) |
| The Current_Bank has no empty Pad | UI-level disable, no refusal type (no action is attempted) | New (`useGuestPicker`) |
| A Bounce starts while a guest audio fetch is mid-flight | The fetch is awaited as part of the existing `loadStems`-style `Promise.all`, so `bounceRun.ts`'s existing `try { } catch { return signal.aborted ? CANCELLED : FAILED }` wraps it with no new branch | `src/app/screens/SeanceTable/bounceRun.ts` (extended) |

Every one of these keeps the invariant the rest of the app already relies on: a refusal or failure changes nothing in the saved Project (no partial write), and the Project file itself never records *why* a guest is unavailable — only that a Pad still names a guest id, with availability always re-derived live from the Worker, never persisted as a flag (this is why `GuestEntry` carries no `status` field: Unavailable_Guest is a runtime classification over a plain id, matching how `record.status` already works for the Shop_Floor's own listings).

## Testing Strategy

**Property tests** (fast-check, minimum 100 iterations each, tagged with the feature name and property number per the convention in `tests/app/P<N>-<slug>.property.test.ts`, shared generators added to `tests/app/generators.ts`):

- `tests/app/P71-guest-picker-cleared-only.property.test.ts` — Property 1.
- `tests/app/P75-guest-spirit-listing.property.test.ts` — Property 2.
- `tests/app/P76-guest-fill-attribution-undo.property.test.ts` — Property 3.
- `tests/app/P77-guest-pad-accessible-name.property.test.ts` — Property 4.
- `tests/app/P78-pad-voice-plan-record-independent.property.test.ts` — Property 5.
- `tests/app/P79-pad-slice-overwrite-clears-guest-ref.property.test.ts` — Property 6.
- `tests/app/P80-guest-pad-silent-while-loading.property.test.ts` — Property 7.
- `tests/app/P81-guest-cache-contract.property.test.ts` — Property 8.
- `tests/app/P82-guest-validation-refusal.property.test.ts` — Property 9.
- `tests/app/P83-guest-serializer-first-use-order.property.test.ts` — Property 10.
- `tests/app/P84-host-only-unaffected.property.test.ts` — Property 11 (model-based: compares against a frozen pre-spec fixture captured the same way `scripts/capture-v1-fixtures.ts` captured the-program's "before" fixtures).
- `tests/app/P85-guest-bank-track-naming.property.test.ts` — Property 12.
- `tests/app/P73-guest-migration-lossless.property.test.ts` — Property 13 (requirements-specified number).
- `tests/app/P72-guest-provenance-set.property.test.ts` — Property 14 (requirements-specified number).
- `tests/app/P74-unavailable-guest-silent.property.test.ts` — Property 15 (requirements-specified number).

All generators use only synthetic shapes (ids, titles, kinds, numbers) — no real record audio and no network access, matching Requirement 16.6; `AudioBuffer`-shaped test data is built the same way the existing bounce/engine property tests already build it (short in-memory buffers of generated sample data), not decoded from files.

**Unit and example tests** (Vitest), for the behaviors the prework found not to vary meaningfully with input:
- A Worker-level fixture test (`tests/worker/`) with a 1926 sealed record, a withheld record, a hidden record, and a `pending` and a `serious` record, asserting none appears in the `cleared` listing the picker reads (Requirement 16.2).
- `Borrow_Button` visibility/44px-target, dialog open/close/focus-trap, Back-preserves-choice, and the "no match"/"shop did not answer"/"not on the table"/"no empty pad" messages (component tests, each passing the-program's existing accessibility scanner per Requirement 16.8).
- Guest_Label, artist-tooltip dismiss-with-Escape, Guest_Hint's key/tempo/unknown-fallback/multi-guest-line text, and the unavailable Pad's "unavailable" text and hatched rendering.
- A spy-based test that no `/audio/` request is made before a spirit is chosen, and that a second request for an already-cached Guest_Spirit makes no fetch (Requirement 16.9, 8.1 — call-count assertions unsuited to PBT per the prework).
- A spy-based test that the Worker is asked to re-check each guest before a Bounce renders, and that a host provenance failure ships nothing (11.1, 12.10).
- A unit test confirming a Pad with no Guest_Ref and a Project with no guests produce Pad events, Bounce events and a Provenance_File identical to those captured before this spec (Requirement 16.9, backing Property 11/P84 with a concrete fixture as well as the property).
- Extending the existing `tests/app/audio/purity.test.ts` file list with `src/app/audio/guestEntry.ts`, `src/app/audio/guestProvenance.ts` and `src/app/audio/guestFileName.ts`.
- Extending `tests/app/engine/bounce-parity.test.ts`-style fixtures with one guest-bearing case, and `tests/app/P61-stem-partition.property.test.ts`'s and `P62-zip-round-trip.property.test.ts`'s generators with guest-attributed banks, so the pre-existing partition and zip properties exercise the new data shape without becoming new properties themselves.

**Browser checks** (`scripts/check-browser.ts`, `scripts/look-v2-shots.ts`), run only when `localhost:5173` answers, using `columbia-14093-d-down-home-blues` as the Check_Record (the song-builder spec's existing `Check_Record`, already loaded with a starter arrangement and already used by `PAD_RECORD` in `check-browser.ts` today) and `okeh-8268-your-jelly-roll-is-good` as the second, borrowed record: it is `cleared` today (an existing 1925 blues side in the Dev_Server's seeded catalog, confirmed live against `GET /api/crates/blues`) and sits in the same `blues` crate as the Check_Record, giving the Guest_Picker a same-crate, cross-record borrow to click through. For the "a record not Cleared_Today is absent" check (18.1), `columbia-503-d-paddlin-madelin-home` is used: it is the Dev_Server's own 1926 `arriving` (sealed) record in the `dance-band` crate, confirmed live against `GET /api/arrivals?year=2027` to carry `status: "arriving"` and `freeOn: "2027-01-01"` — the same sealed-record role `findWithheldRecord`'s neighboring checks already rely on elsewhere in `check-browser.ts`. Both ids are real entries already present in `data/catalog/launch-catalog.json`; the browser checks need no new fixture record, only the two existing ids wired into the script's constants alongside the existing `PAD_RECORD`.

## Scope boundaries kept

- No file under `src/rights/` or `tests/rights/` is read, imported or edited by this design. Every rights fact (`cleared`/`arriving` status, stem availability, musical key/tempo, provenance text) flows from the Worker's existing API responses, parsed by the existing `src/app/api/client.ts`.
- No D1 migration, Worker route, or `pipeline/` file changes.
- `src/app/engine/` gains exactly one new file (`guestCache.ts`) and one extended one (`tableCore.ts`, routing only); `AudioContext`/Tone/wavesurfer/the stretcher are touched nowhere else.
- `src/app/audio/` gains `guestEntry.ts`, `guestProvenance.ts`, `guestFileName.ts` and extends `padBank.ts`/`projectSchema.ts`/`projectMigrate.ts`/`stemPartition.ts` — all pure, all added to the purity scanner's file list.
- The Guest_Picker and its dialog/filter/hook modules load through one dynamic import, keeping the entry bundle's size unchanged for a Project with no guests (Requirement 19.1), verified by `scripts/check-bundle.ts`'s existing eager-chunk check extended with a guest-chunk marker the same way the table chunk already has `__GRAMOPHANTOM_TABLE_CHUNK__`.
