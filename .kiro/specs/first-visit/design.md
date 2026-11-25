# Design Document

## Overview

This spec adds the first minute for a judge who lands on the shop cold: a "Hear it built" button on the
Shop_Floor that opens the Seance_Table already playing a starter, a starter with real chord movement instead
of a drone on "1", a dismissible first-visit guide on the Seance_Table, a fix for cut-off Program labels and
headers, and the missing real-pointer drag from a Lane onto a Pad that the-program's own browser checks left
undriven.

Everything here is additive to the song-builder and the-program code. No rights code is touched. No new
runtime dependency is added. The whole spec is sized at about a day: five small, mostly independent changes
that share one browser-check run.

### Corrections to the requirements' factual claims

The requirements document states several facts "read from the earlier specs, their screenshots and the code".
I checked each against the current source:

- **"The hero in `ShopFloor.tsx` has a brass link `Summon tonight's spirits`..."** — confirmed. `ShopFloorView`
  renders `<a className="btn btn-brass" href={spiritsKnown ? seanceHash(featured.id) : recordHash(featured.id)}>`
  in the `hero-actions` row, immediately followed by the ghost button "Browse the crates". Hear_It_Built's
  acceptance criteria 1.1 and 1.14 ("next to Summon tonight's spirits", "leave Browse the crates as the ghost
  button") are achievable exactly as written.
- **"The featured record is the first of `FEATURED_SIDE_IDS`..."** — confirmed in `src/app/lib/featured.ts`;
  `pickFeatured` returns `{ kind: "chosen", id, source }` only once a record is both present and cleared, or a
  voice-stem fallback. `useFeatured` in `ShopFloor.tsx` turns a `chosen` id into a `FeaturedInfo` once its
  `RecordDetail` has loaded, exposing `kinds` (`spiritKinds(detail.stems)`, so **published stem kinds are
  already on `FeaturedInfo`**, contrary to a literal reading that the requirements leave open). This design
  reuses `featured.kinds` directly for Requirement 1.3's "published stems include at least one stem" test,
  rather than adding a second lookup.
- **"`buildStarter`... none with Chords, so every Bar reads `Cm i`..."** — confirmed:  `starter.ts` builds
  `Section`s via `addSection`, which never sets `chords`, so `chordsOf` (in `chords.ts`) falls back to `"1"` on
  every Bar. `forms.ts` already holds `FORMS["twelve-bar-blues" | "aaba-32" | "verse-chorus"]` and `chords.ts`
  holds the `Chord` type and `CHORDS`. The Upright bass part already sets `followChords: true` in `bassPart`
  (only for the `PRESET_BASS_UPRIGHT` id; the Sampler branch does not). This matches the requirements exactly.
- **"Real crate keys"** — the requirements never enumerate them, but the design and respect rules do. The
  actual values, from `src/catalog/types.ts`'s `CRATES` and `src/app/lib/sleeve.ts`'s `CRATE_KEYS` (which must
  and do agree): `"blues"`, `"hot-jazz"`, `"dance-band"`, `"old-time"`, `"stage-and-parlor"`. Requirement 2.1's
  "blues", "dance-band", "stage-and-parlor" are real keys; "hot-jazz" and "old-time" fall into the
  `verse-chorus` default, which is a design choice this document records explicitly (see Components).
- **"The Mode lives in page state only and defaults to Play"** — confirmed: `SeanceTable.tsx`'s `Table`
  component holds `const [mode, setModeRaw] = useState<Mode>("play")` with a comment citing the-program R11.
- **"Summon a starter already asks for confirmation when the Project has content, and keeps the earlier
  Project in the Scene Undo"** — confirmed: `askProgramStarter` in `SeanceTable.tsx` checks `hasContent` and
  shows `StarterConfirm` before calling `onSummonStarter`, which calls `scenes.applyStarter`, which (in
  `useScenes.ts`) sets the one Undo to `{ kind: "project", scenes, song, banks }` before replacing them.
- **"A real pointer drag between a Lane and a Pad was not driven"** — confirmed by reading
  `scripts/the-program-checks.ts`: its `drag-or-place-selection-on-a-pad` step clicks the `.st-drag-slice`
  button (`"selection placed on the edited pad"`) and explicitly falls back to **not** dragging when no
  selection is visible ("not-run as a drag"). `check-browser.ts`'s only real `page.mouse` drag
  (`drag-replaces-selection`) drags across a Lane to make a *selection*, never onto a Pad. `PadBankPanel.tsx`'s
  pad `onDrop`/`onDragOver` handlers only answer the HTML5 drag-and-drop API (`DragEvent`, `dataTransfer`),
  which Playwright's `page.mouse` API cannot drive — a real-mouse drag needs pointer events on the pad, which
  the pads do not currently listen for during a cross-element drag (they use `onPointerDown`/`onPointerUp` only
  for their own press-and-hold-to-play gesture). This is the root cause Requirement 5.5 asks the task to find
  and fix; see Components and Error Handling below.
- **"There is no axe dependency and none is added"** — confirmed; `tests/app/a11y/scan.ts` is a hand-rolled,
  dependency-free regex/string scanner over `renderToStaticMarkup` output. The Seance_Guide is checked the same
  way the existing Seance_Table markup is: with this scanner plus a couple of targeted assertions, not a new
  dependency.

No other corrections were needed; the glossary and "out of scope" list match the code as found.

## Architecture

Five independent slices, each touching a narrow seam:

```mermaid
flowchart LR
    subgraph ShopFloor
        A[Hero: Hear_It_Built button]
    end
    subgraph Routing
        B[route.ts: Hear_Intent carrier]
    end
    subgraph Engine
        C[engine/audioUnlock.ts: unlock in the click]
    end
    subgraph SeanceTable
        D[Table: consumes Hear_Intent]
        E[Seance_Guide]
        F[Program: label/header fit]
        G[PadBankPanel: pointer-driven pad drop]
    end
    subgraph Pure
        H[audio/starterChords.ts]
        I[lib/shortName.ts]
        J[lib/guideFlag.ts]
    end

    A -- click: unlock + set intent --> C
    A -- navigate --> B
    B -- seanceHash(id) --> D
    D -- reads once --> B
    D -- calls --> H
    D -- renders --> E
    E -- reads/writes --> J
    D -- renders --> F
    D -- renders --> G
```

- **Hear_It_Built** lives beside the existing "Summon tonight's spirits" link in `ShopFloor.tsx`'s hero. It is
  a `<button>` (not an `<a>`), because it must run code (unlock the audio context) in the same gesture before
  navigating — an anchor's default navigation cannot be sequenced after an async unlock attempt, and we must
  not block navigation on that attempt either. It calls the Engine's new `unlockAudio()` synchronously, sets
  the one-shot Hear_Intent, then sets `window.location.hash` itself (same navigation `App.tsx` already does
  for every other link).
- **Hear_Intent** is a plain module-level variable in a new tiny module, `src/app/lib/hearIntent.ts` (not
  `route.ts`, which is pure navigation parsing with its own purity test; the intent is a mutable carrier and
  does not belong there). It holds at most one `{ id: string }` and is consumed (read-and-cleared) exactly
  once. It is **not** part of the URL hash, so a reload, Back, or any direct link to a Seance_Table never
  carries it — Requirement 1.11's "used once" and 1.12's "any other route" fall out of this for free, with no
  flag to forget to check.
- **The audio unlock** is Engine code (per the `tech`/`structure` rules: only `src/app/engine/` touches
  `AudioContext`). It is a two-line wrapper, `src/app/engine/audioUnlock.ts`, around the existing
  `room.ensure()` (which already creates-or-resumes the one page `AudioContext` synchronously and is designed
  to be called inside a gesture — see `room.ts`'s own comment). `ShopFloor.tsx` imports only this wrapper, never
  `room.ts` directly, keeping the existing shop-floor/turntable bundle split intact (today only `engine/preview.ts`
  and `engine/needle.ts` reach into `room.ts` from outside the séance code-splitting boundary; this adds one more
  same-shaped caller, not a new seam).
- **The Seance_Table** already owns Mode, the Project, `useScenes`, and `say()`. This spec adds: (a) a one-time
  effect that drains the Hear_Intent for this record id and drives Mode, `applyStarter`/keep-as-is, and
  playback; (b) the Seance_Guide region and its `Guide_Button`; (c) label/header fit fixes in `Program.tsx`;
  (d) pointer-driven pad drop handling in `PadBankPanel.tsx`.
- **Pure helpers** — `starterChords.ts` (Chord_Plan), `shortName.ts` (Short_Name), and `guideFlag.ts` (reads
  and writes the Guide_Flag through an injected storage, mirroring `store.ts`'s `StorageLike` pattern) — live
  under `src/app/audio/` and `src/app/lib/` respectively, covered by the existing purity test by file-list
  addition (`audio/*.ts` is already scanned by folder; `lib/` files are individually listed and need adding).

## Components and Interfaces

### 1. Hear_It_Built (Requirement 1)

**`src/app/lib/hearIntent.ts`** (new, pure-ish module-level state, listed in the purity test's explicit `lib/`
files only if it stays free of DOM/clock — it is: a plain variable and two functions):

```ts
export interface HearIntent {
  readonly id: string;
}

let pending: HearIntent | null = null;

/** Hear_It_Built calls this once, synchronously, before it navigates. */
export function setHearIntent(id: string): void {
  pending = { id };
}

/** The Seance_Table calls this once on mount. Returns the intent for `id` and clears it; any other id,
 *  or a second call, returns null. A reload or Back always returns null (the variable does not survive it). */
export function takeHearIntent(id: string): HearIntent | null {
  const found = pending !== null && pending.id === id ? pending : null;
  pending = null;
  return found;
}
```

Taking unconditionally (even a mismatched id) clears any stale intent so a later navigation to a *different*
record's Seance_Table by Back/Forward can never replay an old intent (defensive, matches 1.11's "used once").

**`src/app/engine/audioUnlock.ts`** (new):

```ts
import { ensure } from "./room.js";

/** Hear_It_Built calls this synchronously inside the click, before navigating (R1.4). Never throws:
 *  room.ensure() only throws if the browser refuses to construct an AudioContext at all, which the
 *  caller cannot do anything about either way, so failure is swallowed and the Seance_Table's own
 *  prime()/play() failure path (R1.9) reports it instead. */
export function unlockAudio(): void {
  try {
    ensure();
  } catch {
    /* the Seance_Table's own prime()/play() reports audioError if this didn't take */
  }
}
```

**`ShopFloor.tsx`** changes: a new button beside the existing anchor, shown under the same `featured !== null`
guard (R1.1, R1.2 — no separate guard needed since both already share that condition), using the same
`btn btn-brass` class and `--amber`/`--amber-ink` tokens (R1.14):

```tsx
{featured !== null ? (
  <>
    <button
      type="button"
      className="btn btn-brass"
      onClick={() => onHearItBuilt(featured)}
    >
      Hear it built
    </button>
    <a className="btn btn-brass" href={spiritsKnown ? seanceHash(featured.id) : recordHash(featured.id)}>
      Summon tonight&rsquo;s spirits
    </a>
  </>
) : null}
```

`onHearItBuilt` (a pure-enough handler passed down, easy to unit-test with a fake `navigate`):

```ts
function onHearItBuilt(featured: FeaturedInfo, deps = { unlockAudio, setHearIntent, navigate }): void {
  deps.unlockAudio(); // synchronous, inside the click (R1.4)
  if (featured.kinds.length === 0) {
    deps.navigate(recordHash(featured.id)); // R1.10: no stems, open the turntable instead
    return;
  }
  deps.setHearIntent(featured.id);
  deps.navigate(seanceHash(featured.id)); // R1.3
}
```

R1.10's message ("This record has no spirits yet, but you can still hear the record.") is shown by the
Turntable, not by `ShopFloor`: it needs a way to know *why* it was opened. Rather than inventing a second
intent channel, this reuses the same `hearIntent` module with a second, distinct shape:

```ts
export type HearIntent = { readonly id: string; readonly kind: "play" } | { readonly id: string; readonly kind: "no-stems" };
```

`Turntable.tsx` calls `takeHearIntent(id)` once on mount; when it gets `{ kind: "no-stems" }` it renders the
message above the player (a plain `<p role="status">`, styled like the Seance_Table's existing `st-quiet`/
`shop-note` notices — no new token needed). This keeps "use each Hear_Intent once" (R1.11) true for both
branches with one mechanism.

**`SeanceTable.tsx` / `Table` changes** — a new effect, gated on `status === "ready"` so it runs once the
engine exists and stems are at least loading:

```ts
const heard = useRef<HearIntent | null>(null);
if (heard.current === null && recordId !== undefined) heard.current = takeHearIntent(recordId) ?? { id: recordId, kind: "none" };
// kind "none": no Hear_Intent for this record — Mode stays "play", nothing special happens (R1.12).

useEffect(() => {
  const intent = heard.current;
  if (intent === null || intent.kind !== "play" || status !== "ready") return;
  setMode("arrange"); // R1.3
  if (hasContent) {
    say("Playing your song"); // R1.6
  } else if (project.song.length === 0 && project.scenes.every((s) => s === null || isEmptyScene(s))) {
    // falls through to onSummonStarter below; song.length is 0 before a starter, so this branch
    // only matters if a starter is somehow summoned to an empty result, which buildStarter never does
  } else {
    onSummonStarter(); // R1.5: no confirmation (hasContent is false), keeps Scene Undo as applyStarter already does
    say("Starter summoned and playing"); // folded into applyStarter's existing announce plus this one
  }
  // Start playback once decode is ready (R1.7), tracked by a second effect below keyed on `ready`.
}, [status]);
```

Playback start (R1.7, R1.8, R1.9) is a second small effect watching `ready` (the table's existing
`status === "ready"` boolean) and `project.song.length`:

```ts
useEffect(() => {
  const intent = heard.current;
  if (intent === null || intent.kind !== "play" || !ready || !heardReadyToPlay.current) return;
  heardReadyToPlay.current = false; // fire once
  if (project.song.length === 0) {
    say("Nothing to play yet. Press Summon a starter.");
    return;
  }
  startSong(); // existing helper; its prime()/play() chain already sets audioError and leaves the
               // table stopped on failure (R1.9) — Play song is always rendered when song.length > 0,
               // so "the next click" already works with no extra code
}, [ready]);
```

R1.9's exact message ("Press Play song to hear it.") is shown by checking `table.state.audioError !== null`
right after the attempted `startSong()` and setting a local `hearMessage` state read by a `<p role="status">`
beside the existing `Play song` button — reusing the existing `audioError` plumbing in `tableCore.ts` rather
than adding a new error channel.

R1.13 (20 s end-to-end on the Dev_Server) and R1.4/R1.15 (unlock inside the gesture; no cross-origin request)
are verified by the Check_Script (Requirement 6), not by unit tests — they are properties of the whole stack
(network, decode, Tone) that no pure function can stand in for.

### 2. Starter chords (Requirement 2)

**`src/app/audio/starterChords.ts`** (new, pure):

```ts
import { FORMS } from "./forms.js";
import type { Chord } from "./chords.js";
import type { Song } from "./songTimeline.js";

export type StarterForm = "blues" | "aaba" | "verse-chorus";

/** R2.1: the real crate keys that map off the default. Every other or missing Record_Style is verse-chorus. */
export function starterFormOf(recordStyle: string | undefined): StarterForm {
  if (recordStyle === "blues") return "blues";
  if (recordStyle === "dance-band" || recordStyle === "stage-and-parlor") return "aaba";
  return "verse-chorus"; // includes "hot-jazz", "old-time", any future or missing crate key
}

/** Which Scene the Starter's `STARTER_SECTIONS` assigns to each Song index: Intro(0), Verse(1), Chorus(2),
 *  Break(3), Verse(1), Chorus(2) — read from `STARTER_SECTIONS` so there is one source of truth. */
function roleOf(sceneIndex: number): "intro-break" | "verse" | "chorus" {
  if (sceneIndex === 0 || sceneIndex === 3) return "intro-break";
  if (sceneIndex === 1) return "verse";
  return "chorus"; // sceneIndex === 2
}

/** Runs through `source`, repeating from the start, for exactly `n` Bars. */
function take(source: readonly Chord[], n: number): Chord[] {
  return Array.from({ length: n }, (_, i) => source[i % source.length] as Chord);
}

/**
 * R2.2 to R2.7: one Chord per Bar for every Section of `song`, as a single run across the Verse and
 * Chorus Sections together (R2.4, R2.5) so a 4+4-Bar Verse/Chorus pair continues a 12-Bar blues or an
 * 8-Bar AABA "A" run across the Section boundary, and per-Section lists for verse-chorus (R2.6).
 * Pure: a function of `song`'s Section shapes and `form` only (R2.8, R2.9). Record_Key never appears here.
 */
export function starterChords(song: Song, form: StarterForm): readonly (readonly Chord[])[] {
  if (form === "verse-chorus") {
    const verse = FORMS["verse-chorus"][0]!.chords;
    const chorus = FORMS["verse-chorus"][1]!.chords;
    return song.map((s) => (roleOf(s.sceneIndex) === "verse" ? take(verse, s.bars) : roleOf(s.sceneIndex) === "chorus" ? take(chorus, s.bars) : take(["1"], s.bars)));
  }
  const run = form === "blues" ? FORMS["twelve-bar-blues"][0]!.chords : FORMS["aaba-32"][0]!.chords; // the "A" section
  const runLength = song.reduce((n, s) => n + (roleOf(s.sceneIndex) === "intro-break" ? 0 : s.bars), 0);
  const whole = take(run, runLength);
  let cursor = 0;
  return song.map((s) => {
    if (roleOf(s.sceneIndex) === "intro-break") return take(["1"], s.bars);
    const slice = whole.slice(cursor, cursor + s.bars);
    cursor += s.bars;
    return slice;
  });
}
```

`starter.ts`'s `buildStarter` calls this once, after building `song`, and assigns each Section's `chords`:

```ts
const form = starterFormOf(input.recordStyle);
const chordPlan = starterChords(song, form);
song = song.map((s, i) => ({ ...s, chords: chordPlan[i] }));
```

`StarterInput` gains an optional `recordStyle?: string` field (R2.14); `SeanceTable.tsx` passes
`record's crate` (read from the `Entry`/`RecordDetail`'s own `sleeve.crate`, already on `record` as
`record.sleeve?.personnel`'s sibling field — see `RecordDetail`'s `sleeve: RecordSleeve` which carries
`crate: string`). The Seance_Table reads it from the loaded `RecordDetail`, not from `ShopFloor`'s `Entry`,
since `Table` does not currently receive the crate; a two-line addition passes `record.sleeve?.crate` down
through the existing `record` prop (already optionally present via the `sleeve` field on `TableRecord`,
widened by one field).

This keeps the Sampler-vs-Upright bass behaviour exactly as it is today (R2.12, scoped down per the task's
guidance — see Open Questions): `bassPart` already sets `followChords: true` only when `patchId ===
PRESET_BASS_UPRIGHT`. No code change there; a new unit test (`tests/app/audio/starter.test.ts`) asserts
`st.scenes[1]!.parts[0]!.followChords === true` for the Upright case and records the Sampler case's current
(off) behaviour as a passing assertion too, so a future change to it is a deliberate, visible diff.

### 3. The Seance_Guide (Requirement 3)

**`src/app/lib/guideFlag.ts`** (new, pure given its storage argument, mirrors `store.ts`):

```ts
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const GUIDE_FLAG_KEY = "gramophantom.guide.seen";

/** Never throws (R3.10). Missing, full or blocked storage reads as not-set. */
export function guideFlagSet(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(GUIDE_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

/** Never throws. A failed write is silently ignored; the caller keeps the guide hidden for the
 *  rest of the page session regardless (component-level state), satisfying R3.10's second half. */
export function setGuideFlag(storage: StorageLike | null): void {
  if (storage === null) return;
  try {
    storage.setItem(GUIDE_FLAG_KEY, "1");
  } catch {
    /* storage full or blocked: nothing more to do */
  }
}
```

**`SeanceGuide.tsx`** (new component, in `src/app/screens/SeanceTable/`), a `role="region"` with
`aria-label="Séance guide"` (R3.2), rendered by `Table` alongside the existing overlays:

```tsx
<aside role="region" aria-label="Séance guide" className="sg" ref={headingRef}>
  <h2 className="sg-heading" tabIndex={-1}>What to try first</h2>
  <ol className="sg-steps">
    {STEPS.map((step) => (
      <li key={step.id}>
        <button type="button" className="sg-step" onClick={() => onStep(step)} disabled={step.disabledReason(ctx) !== null}
          aria-describedby={step.disabledReason(ctx) !== null ? `${step.id}-why` : undefined}>
          {step.label}
        </button>
        <p className="sg-note">{step.note}</p>
        {step.disabledReason(ctx) !== null ? <p id={`${step.id}-why`} className="sg-note">{step.disabledReason(ctx)}</p> : null}
      </li>
    ))}
  </ol>
  <button type="button" className="btn btn-brass sg-got-it" onClick={onGotIt}>Got it</button>
</aside>
```

The four steps (R3.3, R3.4, R3.5) are table-driven, each knowing the Mode it needs and a `find()` selector for
its real control, so "switch Mode first if needed" (R3.4) is one shared piece of code:

```ts
const STEPS: readonly {
  id: string;
  label: string;
  note: string;
  mode: Mode;
  selector: string;
  disabledReason(ctx: GuideContext): string | null;
}[] = [
  { id: "summon", label: "Summon a starter", note: "Build a song from this record.", mode: "arrange", selector: "[data-dc-starter]", disabledReason: () => null },
  { id: "play", label: "Play song", note: "Hear the song you just built.", mode: "arrange", selector: ".pb-btn.cp-primary",
    disabledReason: (ctx) => (ctx.songLength === 0 ? "Play song is available after you summon a starter." : null) },
  { id: "light", label: "Light a cell in the Program", note: "Turn a track on or off for a section.", mode: "arrange", selector: ".pg-cell",
    disabledReason: (ctx) => (ctx.songLength === 0 ? "The Program fills in after you summon a starter." : null) },
  { id: "bounce", label: "Bounce song", note: "Export your song as stems.", mode: "arrange", selector: "[class*='-btn']:not([disabled])",
    disabledReason: (ctx) => (ctx.canBounce ? (ctx.songLength === 0 ? "Bounce song needs a section first." : null) : "This record has no stems to bounce.") },
];
```

Pressing an enabled step's button (R3.4): switches Mode if the step's `mode` differs from the current one,
waits one paint (`requestAnimationFrame`, matching the existing `scrollToId` pattern in `ShopFloor.tsx`), then
`document.querySelector(step.selector)?.focus()` and `.scrollIntoView({ block: "nearest" })`. The
"Bounce song" selector is deliberately the generic "first enabled button whose class ends `-btn`" rather than
a literal label match, because `bounceButtons()` in `SeanceTable.tsx` renders "Bounce song" inside multiple
header slots (`pb-btn`, `dc-btn`) depending on Mode; a `data-*` attribute is added to the real "Bounce song"
button (`data-bounce-song`) instead, keeping the selector exact and stable — the design above is corrected to
use `[data-bounce-song]:not([disabled])`.

"Got it" (R3.6) and Escape (R3.7) both call one `close()`: hide, `setGuideFlag(storage)`, `say("Guide closed")`,
focus the `Guide_Button`. The `Guide_Button` (R3.8, R3.9) is a small header button with
`aria-expanded={guideShown}`; pressing it while shown hides without setting the flag (R3.9); pressing it while
hidden shows the guide and focuses its heading (not the page's `h1`, so repeat opens don't re-announce the
whole screen).

Mount logic (R3.1, R3.11, R3.10's "keep working" half):

```ts
const storage = useMemo(() => defaultStorage(), []); // same lazy localStorage resolution as store.ts
const [guideShown, setGuideShown] = useState(() => !guideFlagSet(storage));
```

No focus is moved when the guide first appears (R3.2's "shall not move focus"): it mounts inert, visible,
unfocused, exactly like `StarterConfirm` and the bounce dialogs that already render inline without stealing
focus on mount. It never covers the Program, Transport_Bar or Mini_Player (R3.11): it is laid out as a normal
flow child above the `st-arrange`/`st-lanes-area` block, not an overlay — no new positioning rule needed beyond
a `position: static` default (so no new token class is required here; it participates in the existing page
flow like `StarterConfirm` does today).

Styling (R3.12 to R3.15) uses only existing tokens: `--surface-1`/`--surface-2`, `--line-brass`, `--parchment`,
`--font-display` (heading), `--font-label` (step numbers, via a `::before` counter or explicit `<span
className="sg-num">`), `--amber`/`--amber-ink` for "Got it", `--dur-fade`/`--dur-sheet` for its mount/unmount
transition (a CSS `@media (prefers-reduced-motion: reduce)` override collapses it to opacity-only, matching
every other reduced-motion rule in the codebase, e.g. the hero's `glow-pulse`).

### 4. Program label and header fit (Requirement 4)

**`src/app/lib/shortName.ts`** (new, pure):

```ts
const MAX_SHORT = 12;

/** R4.4, R4.5: a non-empty text of at most 12 characters, deterministic, unchanged when already short.
 *  Keeps a trailing distinguishing token (a bank letter like "A" or an instrument name) when the label
 *  carries one in parentheses or after the last space, so "Voice phrases" (bank A) differs from
 *  "Voice licks" (bank D) once each gets its own distinguishing suffix appended by the caller — see below. */
export function shortName(label: string): string {
  const trimmed = label.trim();
  if (trimmed.length === 0) return "\u2026"; // defensive: callers never pass "", kept non-empty regardless
  if (trimmed.length <= MAX_SHORT) return trimmed;
  const firstWord = trimmed.split(/\s+/)[0] ?? trimmed;
  if (firstWord.length >= MAX_SHORT) return firstWord.slice(0, MAX_SHORT - 1) + "\u2026";
  // Room for "<firstWord> " plus one more letter and an ellipsis, e.g. "Voice p\u2026".
  const room = MAX_SHORT - firstWord.length - 1;
  if (room <= 0) return firstWord;
  const rest = trimmed.slice(firstWord.length).trim();
  const extra = rest.length > 0 ? rest[0] : "";
  return `${firstWord} ${extra}\u2026`.trimEnd();
}
```

This alone collides ("Voice phrases" and "Voice licks" both start "Voice p/l…" only differ by one extra
letter, which *does* satisfy R4.5's literal "keeps them distinct" today — "Voice p…" vs "Voice l…" already
differ). But the design's own worked example ("Voice phrases" (bank A) and "Voice licks" (bank D) must not
*both* read "Voice p…") describes a case where the extra letter is **the same** (e.g. "Voice phrases" bank A
vs. "Voice pads" bank D would both start "Voice p"). So the Program, not `shortName` itself, appends the
distinguishing suffix it already has to hand — the bank letter or lane/instrument kind that `TrackRow` already
carries (`track.kindText`, e.g. "pad bank A"):

```ts
// In Program.tsx, building each TrackRow's displayed label:
const distinctLabel = track.kind === "bank" ? `${track.name} (${bankLetterOf(track)})` : track.name;
const short = shortName(distinctLabel);
```

This keeps `shortName` itself a pure, general-purpose, label-agnostic function (matching P67's universal
property below) while satisfying R4.5 through the caller supplying an already-distinguishing string — the same
division of labour `sleeveSpec` uses for crate tokens vs. drawing. `MAX_PART_SLOTS`/`bankLetter` already exist
in `padBank.ts`/`trackPlan.ts`, so no new lookup is added.

**`Program.tsx`** changes:

- The `.pg-name` span keeps its full label as `title` (R4.2) and switches to `shortName(distinctLabel)` only
  when a `ResizeObserver`-free CSS check says it doesn't fit — in practice, simplest and robust: always render
  the full label with CSS `line-clamp: 2` (two lines, word-wrapped, R4.1) and let `shortName` be a *fallback*
  rendered only via a `<span className="pg-name-short" aria-hidden>` hidden by default and shown through a CSS
  container-query-free trick is unnecessary complexity for a day-sized spec. Instead: measure once per row with
  the already-available `ResizeObserver` pattern `SeanceTable.tsx` uses for the transport plate height, setting
  a `data-overflow="true"` attribute on `.pg-label` when `scrollHeight > clientHeight` after two-line clamping;
  CSS shows `.pg-name` (clamped) normally and swaps to `.pg-name-short` (via `[data-overflow="true"] .pg-name {
  display: none }` / `.pg-name-short { display: inline }`) only then. The row's `aria-label`
  (`cellName`/`tracksOf` already compose it) always uses the *full* label text regardless (R4.2's "keep the
  full name in the row's accessible name").
- `sceneTitle`'s rendering in the column header gains the three-line/one-line split (R4.6, R4.7): a new
  `.pg-colmeta` layout that is `"<bars> bars"` then `"Scene <letter>"` on its own line by default (three parts:
  name, bars, letter — R4.6 counts the Scene name as the first part, already its own `.pg-colname` line), and
  collapses the bars+letter line into one (`"4 bars · Scene B"`) only `WHEN bars >= 4` and a CSS check
  (`overflow: hidden` + a zero-width "does it fit" probe, same `ResizeObserver`-attribute approach as the label
  column) says the one-line form fits; otherwise it stays three-line. `aria-label` on `.pg-colhead` already
  states `Section ${i+1}: ${name}, ${bars} bars, ${label}` in full regardless of the visible split (R4.10).
- Column width floor (`--program-col-min`, `48px`-per-Bar via `--space-6`) is unchanged (R4.8); only the header
  *content* layout changes, never the column width math.
- The label column's sticky width (`--program-label-w`, `200px`) already satisfies "no wider than 40% of the
  card at 360×780" today (200px of a 360px viewport's card, which is narrower than the viewport anyway after
  insets, is comfortably under 40% of its own card width in the phone layout rule already in `program.css`
  (`flex-basis: calc(var(--program-label-w) * 0.6)` at the phone breakpoint, i.e. 120px) — R4.9 needs no new
  token, just confirmation via the Check_Script.

### 5. Real pointer drag from a Lane onto a Pad (Requirement 5)

The root cause (documented above): `PadBankPanel.tsx`'s pads only answer HTML5 `DragEvent`s (`onDragOver`/
`onDrop`), which fire only for `draggable` elements dragged with the browser's native D&D gesture — and
Playwright's `page.mouse.down()`/`move()`/`up()` sequence does **not** trigger native HTML5 drag-and-drop at
all (that requires OS-level drag synthesis most automation tools do not attempt, by design, since real D&D
involves browser chrome). The Lane's own selection drag (`LaneSurface.tsx`) already works with `page.mouse`
today (per `check-browser.ts`'s passing `drag-replaces-selection`) because it uses **pointer events**
(`onPointerDown`, `setPointerCapture`, `onPointerMove`), not HTML5 D&D.

The fix: add a parallel pointer-event-based drag path alongside the existing HTML5 D&D path (which stays, for
the real mouse/trackpad users who do use native D&D and whose UX should not regress). `LaneSurface.tsx`
already captures the pointer on press and tracks move/up; this spec adds a small cross-component drag
coordinator, `src/app/screens/SeanceTable/padPointerDrag.ts` (pure state machine, no DOM):

```ts
export type DragState =
  | { phase: "idle" }
  | { phase: "dragging"; lane: string; start: number; end: number; overPad: number | null };

export function onPointerMoveDuringDrag(state: DragState, overPad: number | null): DragState {
  return state.phase === "dragging" ? { ...state, overPad } : state;
}
```

`Table` wires this: when a Lane-surface drag ends with a non-empty selection (R5's drag re-uses the *existing*
Phrase_Selection drag already implemented in `LaneSurface.tsx`/`usePhrase.ts` — no new Lane-side gesture is
added), and a `pointerup` event's target (read via `document.elementFromPoint` at pointer-up time, since pointer
capture keeps `pointerup`'s own `target` pinned to the Lane) lands on a `.pb-pad[data-pad-index]`, `Table` calls
the existing `fillPad(index, selection)` — the exact function the `.st-drag-slice` button already calls. This
makes the fix additive and small: `LaneSurface.tsx` gains an `onPointerUp` callback prop that reports the
client coordinates at release; `Table` resolves those coordinates to a pad index with `elementFromPoint` and,
if one is found, calls `fillPad` instead of leaving the selection as a dangling drag.

During the drag, `PadBankPanel.tsx`'s existing `data-dragging="true"` outline rule (already written for the
HTML5 path, driven today by `onDragEnter`/`onDragLeave`) is reused: `Table` sets the same boolean state while a
Lane pointer-drag is active (not just during an HTML5 drag), so the CSS and the `--glow-voice` outline
(R5.2) need no new rule, only a second state source feeding the same class.

The Live_Region announcement (R5.3) is the one `fillPad` already produces today
(`"Pad ${i+1} ${was === null ? "filled" : "replaced"} from ${name} ${start} to ${end} seconds"`) — matching
R5.3's wording exactly once `fillPad` is reached via this path too.

A release outside every pad (R5.4) simply finds no `.pb-pad` at `elementFromPoint` and calls nothing, leaving
the Lane's own selection exactly as the existing drag-to-select behaviour leaves it today — no Pad changes.

The Check_Script drives this with `page.mouse` only (R5.6): press on the Lane surface, several moves across it
to make a selection, continue moving onto a Pad's bounding box, release. No `dataTransfer` or synthetic
`DragEvent` is dispatched anywhere in the check.

### Check_Script additions (Requirement 6)

`scripts/first-visit-checks.ts` (new, same shape as `scripts/the-program-checks.ts`): exports
`runFirstVisitChecks()` and `runFirstVisitShots()`, wired into `check-browser.ts` and `look-v2-shots.ts`'s
existing `--only` dispatch (`--only first-visit`), writing exclusively to
`.kiro/specs/first-visit/checks/results.json` / `summary.md` and screenshots, following the existing
`PROGRAM_DIR`-equivalent constant and the same origin-guard (`guardOrigins`/the inline `context.route` block),
reachability probe, and `Check` record shape. It reuses `openArranged`-style helpers from
`the-program-checks.ts` where the flow matches (opening a record's Seance_Table, waiting for pads), and adds:

- A Shop_Floor screenshot at 1280×800 showing Hear_It_Built (R6.2).
- Three-viewport click-through of Hear_It_Built with timing, Mode, "no confirmation", and playing-state
  assertions (R6.3, R6.4), each run in a **fresh browser context** (R1.13's "20 seconds... with the
  Check_Record's stems served locally" needs a clean cache per attempt, matching the existing per-size fresh
  `newContext` pattern).
- Guide screenshots and behaviour checks at two sizes, including a storage-blocked context
  (`context.addInitScript` throwing from `localStorage` accessors, the same technique already used to fake
  blocked storage in other owner-reviewed checks) (R6.5, R6.6, R6.8).
- A blues Chord_Row screenshot (R6.7) on a `blues`-crate record (`columbia-14093-d-down-home-blues` is itself
  crate `blues` per `launch-catalog.json`, so the existing Check_Record already demonstrates this with no new
  fixture record needed).
- The label/header clipping check (R4.12) and the pointer-drag check (Requirement 5), read into the same run
  (R6.11).
- `results.json`/`summary.md` (R6.10), reusing the `the-program-checks.ts` output shape.

No new npm script is required: `--only first-visit` is a new branch in the existing `check:browser` and
`look-v2-shots` scripts' dispatch, consistent with how `--only the-program` already works.

## Data Models

Three small, additive type changes, none touching persisted Project files (R3.17 — the Guide_Flag is a
page-level localStorage key, `gramophantom.guide.seen`, entirely separate from `gramophantom.project.<id>`):

```ts
// starter.ts — StarterInput gains one optional field
export interface StarterInput {
  // ...existing fields unchanged...
  recordStyle?: string; // R2.14: the record's crate key, or absent when unknown
}

// songTimeline.ts — Section already has `chords?: readonly Chord[]`; no change needed, the Starter now
// always sets it instead of leaving it undefined.

// hearIntent.ts — new, in-memory only, never serialized
export type HearIntent = { readonly id: string; readonly kind: "play" } | { readonly id: string; readonly kind: "no-stems" };
```

No migration is needed anywhere: `chords` was already optional on `Section` (the-program R16), so a Starter
that now always fills it is backward compatible with every existing `Section` consumer (`chordsOf` already
handles both the present and absent cases).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a
system — essentially, a formal statement about what the system should do. Properties serve as the bridge
between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection on redundancy: the prework identified five PBT-worthy clauses (the per-form chord layout rules 2.3–2.6,
the Record_Style-independence-via-form clause 2.9, the general chord-list shape rule 2.2, the
Scenes/Song/Patches/banks invariance clause 2.11, the Guide_Flag storage behaviour 3.10/3.18, and the two
Short_Name clauses 4.4/4.5). The per-form layout rules (2.3–2.6) and the general shape rule (2.2) and the
Record_Style-independence rule (2.9) and the Scenes/banks invariance rule (2.11) all reduce to one oracle-based
property: *for any Song shape and any Starter_Form, `starterChords` produces exactly the Bar-shaped,
form-correct Chord lists, and nothing else about the Starter depends on Record_Style*. Writing five separate
properties for these would just re-partition the same input space five ways with no added detection power, so
they are combined into one property, below (Property 1). The two Short_Name clauses are genuinely different
claims (a size/shape invariant vs. an injectivity claim over a specific input family) and are kept as two
clauses of the same property (Property 3) rather than split into two property numbers, since they share one
generator and one subject function. The Guide_Flag storage behaviour stands alone (Property 2) since it has
its own input domain (storage behaviours, not labels or Record_Styles).

### Property 1: Starter chord plan (P65)

For any Song shape producible by `STARTER_SECTIONS` (the Starter's fixed six Sections) and any Starter_Form,
`starterChords(song, form)` gives every Section a Chord list whose length equals the Section's Bar count,
drawn only from the eight `Chord` values; for `blues` the concatenation of the Verse and Chorus Sections'
Chords equals the `twelve-bar-blues` run repeated to length, with every Intro and Break Bar `"1"`; for `aaba`
the same holds against the `aaba-32` Form's "A" section; for `verse-chorus` each Verse Section's Chords equal
the `verse-chorus` Form's verse list repeated or cut to its Bar count and each Chorus Section's Chords equal
its chorus list the same way, with Intro and Break Bars `"1"`; calling `starterChords` twice with the same
Song and Starter_Form gives list-equal results (determinism); and for two calls to `buildStarter` that differ
only in `recordStyle` (held to Record_Styles mapping to the same Starter_Form, or any two Record_Styles at all
when checking the Scenes/Song-bars/Patches/banks fields specifically), every field but each Section's `chords`
is identical.

**Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.15**

### Property 2: Guide_Flag storage never throws (P66)

For any storage behaviour drawn from { a working in-memory store, a store whose `getItem` throws, a store
whose `setItem` throws, a store whose `getItem` and `setItem` both throw, and `null` (no storage) }, calling
`guideFlagSet(storage)` returns a boolean and never throws, calling `setGuideFlag(storage)` never throws, and
for the working store, a `guideFlagSet` call made after a `setGuideFlag` call returns `true`.

**Validates: Requirements 3.10, 3.18**

### Property 3: Short_Name shape and distinctness (P67)

For any Track_Label of 1 to 40 characters (including bank labels like "Voice phrases", instrument names, and
spirit names), `shortName(label)` is non-empty, is at most 12 characters, equals `label` exactly when `label`
is 12 characters or fewer, contains no ellipsis character when the label did not need shortening, and is
deterministic (two calls with the same label give the same result); and for any two bank labels that are
identical except for their bank letter, the distinguishing strings the Program builds from them (label plus
bank-letter suffix, before calling `shortName`) produce different `shortName` results.

**Validates: Requirements 4.4, 4.5, 4.13**

## Error Handling

- **Hear_It_Built with no audio context available**: `unlockAudio()` swallows any construction failure;
  the Seance_Table's existing `prime()`/`play()` failure path (already present in `tableCore.ts`, setting
  `audioError = "could-not-start"`) is the single place that surfaces this, via R1.9's message. No duplicate
  error state is introduced.
- **Hear_Intent race with a slow record fetch**: the intent is taken once `Table` mounts, not once the record
  detail resolves, so Mode switches to Arrange immediately even while stems are still loading; the second
  effect (playback) is gated on `ready`, so no action fires before decode completes. If the fetch fails
  entirely, the existing `SeanceFrame` error view renders and the intent is simply dropped (never retried) —
  consistent with R1.11, "used once."
- **`starterChords` given a Song shape it doesn't recognise** (defensive: the function is only ever called
  internally with `STARTER_SECTIONS`'s fixed shape, but it is written against `Song`, not against the literal
  constant, so a future caller passing an unexpected shape degrades gracefully): any Section whose `sceneIndex`
  is not 0–3 falls through `roleOf`'s final `return "chorus"`, which is a safe, always-defined default rather
  than a thrown error, keeping the pure function total.
- **Guide_Flag storage blocked or full**: `guideFlagSet`/`setGuideFlag` catch and degrade to "not set"/"no-op"
  (R3.10); the Seance_Guide additionally keeps its own `guideShown` component state as the source of truth for
  the current page view, so even if every write silently fails, closing the guide still hides it until the
  component unmounts (R3.10's "keep the Seance_Guide hidden for the rest of the page session once it is
  closed").
- **Pointer-drag onto a Pad that fails `fillPad`'s own refusal rules** (a Greyed_Lane source, or a selection
  under the 10 ms minimum): `fillPad` already handles both by announcing a refusal and changing nothing; the
  new pointer path calls the same function, so no new refusal branch is written.
- **Program header one-line collapse racing a resize**: the `ResizeObserver`-driven `data-overflow` attribute
  is recomputed on every resize (the same observer already used for one measurement is reused, not duplicated),
  so a header that stops fitting after a width change falls back to the three-line form automatically.

## Testing Strategy

**Property tests** (P65 to P67 above): one `fast-check` test file each, named
`tests/app/audio/P65-starter-chords.property.test.ts`, `tests/app/lib/P66-guide-flag.property.test.ts`, and
`tests/app/lib/P67-short-name.property.test.ts`, each run at a minimum of 100 iterations and tagged in its
`it()` title and a leading comment with `Feature: first-visit, Property <n>: <text>`, following the exact
convention `tests/app/P60-roll-window.property.test.ts` already uses. Shared generators (a `Song`-shape
generator honouring `STARTER_SECTIONS`, a `StarterForm` generator, a storage-behaviour `fc.oneof`, a
Track_Label string generator) are added to `tests/app/generators.ts`, matching how P60–P64 reuse that file's
existing generators rather than inventing per-file ones.

**Unit and example tests** (per the prework's EXAMPLE/EDGE_CASE/INTEGRATION classifications):

- `tests/app/screens/shopfloor.test.ts` gains cases for: Hear_It_Built renders only when `featured !== null`;
  its `onClick` calls `unlockAudio` before `navigate` (ordering asserted via a mock call-order check); the
  no-stems branch navigates to `recordHash`, not `seanceHash`.
- `tests/app/lib/hearIntent.test.ts` (new): set-then-take returns the intent once; a second take (same id)
  returns null; take with a different id returns null and still clears the pending intent; no module-level
  state survives a fresh import in a different test file (each test file gets its own module instance under
  Vitest's isolation, confirmed rather than assumed).
- `tests/app/audio/starter.test.ts` gains cases for: each Starter_Form's chord assignment end to end through
  `buildStarter` (the concrete 12-bar blues example from R2.13, read via `chordLabel`); the Upright-bass
  `followChords` fact and the Sampler-bass current-off fact (both from R2.12, scoped per Open Questions below);
  the "missing crate key falls back to verse-chorus" case (R2.1's residual branch, "hot-jazz" and "old-time").
- `tests/app/screens/seance-guide.test.tsx` (new, a `renderToStaticMarkup`-based test following
  `tests/app/screens/seance.test.tsx`'s pattern): region role and name; four steps present as `<li>` text;
  disabled-step `aria-describedby` wiring; "Got it" and Guide_Button markup; scanned by
  `tests/app/a11y/scan.ts`'s existing scanner (no new rule needed — the existing `nameless-control` and
  `toggle-state` rules already cover a region's interactive children and the Guide_Button's `aria-expanded`).
- `tests/app/screens/program.test.tsx` (existing file, extended): the label-overflow `data-overflow` attribute
  toggling via a mocked `ResizeObserver` (the same mocking approach the transport-plate effect's own tests
  already use, if any exist, or a minimal fake matching `useTable.ts`'s style); the three-line vs. one-line
  Section_Header branch at `bars >= 4`.
- `tests/app/screens/padbankpanel.test.tsx` (existing file, extended): the pointer-drag-to-pad path calls
  `fillPad` on a pointer-up over a pad; a pointer-up outside every pad calls nothing; the `data-dragging`
  class is set during a pointer-driven drag the same as during an HTML5 drag.
- `tests/app/audio/purity.test.ts` gains `src/app/audio/starterChords.ts`, `src/app/lib/shortName.ts`,
  `src/app/lib/guideFlag.ts`, `src/app/lib/hearIntent.ts`, and
  `src/app/screens/SeanceTable/padPointerDrag.ts` (pure, no DOM) to its explicit file list (the last one is
  outside `audio/`/`lib/`, so it must be added individually, matching how `trackGlow.ts` was added for
  the-program).
- The **Check_Script** (`scripts/first-visit-checks.ts`, Requirement 6) is the integration layer for
  everything classified INTEGRATION in the prework: the full Hear_It_Built flow and its timing (R1.13), the
  Seance_Guide's real-browser appearance and storage-blocked behaviour (R6.5, R6.6, R6.8), the label/header
  clipping measurement (R4.12), and the real-pointer drag (Requirement 5). This mirrors exactly how
  the-program's own Requirement 27 assigned browser-only concerns to `the-program-checks.ts` rather than
  simulating a DOM in Vitest.

**Not property-tested, and why** (per the prework): the Hear_It_Built end-to-end branches (empty-song fallback,
failed-audio-context fallback, one-shot consumption across routes) are UI-sequencing with a small, enumerable
branch set rather than a rich input domain — covered by the unit tests above plus the Check_Script's timing
assertions, not by generation. The Seance_Guide's focus-moving, Escape, and Guide_Button toggle behaviours are
discrete event-handling, covered the same way. The Program's CSS wrapping/clipping and the pointer-drag's
pixel-level drop geometry are real-browser layout facts that only the Check_Script can verify against actual
rendering.

## Open questions for the reviewer

1. **Requirement 2.12 (Sampler bass Follow_Chords) is descoped from "make" to "verify".** The user's own
   framing was that the bass "already follows chords by default" — true only for the Upright preset
   (`PRESET_BASS_UPRIGHT`); the Sampler preset (`PRESET_BASS_SAMPLER`, chosen whenever `useSampler` is true in
   `buildStarter`'s seeded choice) does **not** set `followChords`, so on that seeded branch the bass stays
   static even with real chords now in the Section. This design keeps that behaviour exactly as it is and adds
   a unit test asserting the current (off) fact, per your guidance, rather than turning it on. **Is leaving the
   Sampler-bass branch chordless acceptable for this spec**, given that roughly half of seeded Starters (`seed
   % 2 === 1` when a phrase exists) will pick the Sampler bass and therefore show a static bass line even in
   Arrange mode with visible chord movement in the Program? If not, the smallest fix is one line in
   `bassPart`: `followChords: true` unconditionally (dropping the `patchId === PRESET_BASS_UPRIGHT` guard),
   which is a one-line, easily time-boxed addition if you'd rather do it now than file it separately.
2. **Hear_It_Built's no-stems branch (R1.10) opens the Turntable with a message "above the player."** The
   Turntable's layout (`DeckView`) does not currently have a slot above the player for an arbitrary status
   message outside the existing `tt-no-spirits` note (which only shows beside the "Summon the spirits" button,
   not above the deck). This design adds a new `<p role="status">` above `tt-panel` specifically for this
   case. Confirm that's an acceptable small addition to `Turntable.tsx`'s markup, since the-program and
   song-builder specs never touched the Turntable screen at all.
3. **The "Scene undo" announcement wording on R1.5.** The requirement asks the Seance_Table to "announce the
   starter and 'Undo' in the Live_Region" when a Hear_Intent triggers an un-confirmed starter build.
   `applyStarter` already announces `"Starter summoned: N scenes, M bars..."` but says nothing about "Undo"
   specifically (there is no separate "(press Undo to go back)" phrase anywhere in the existing Scene-Undo
   code; the undo affordance is a button, not spoken). I've designed this as appending a short second clause,
   e.g. `"Starter summoned: ... Press Undo to restore your song."`, only when `applyStarter` was invoked via a
   Hear_Intent and `hasContent` was true before the swap (i.e. there was something to restore). Please confirm
   this wording, or supply the exact phrase you want spoken.
4. **Pointer-drag fix changes shared drag code (`LaneSurface.tsx`), not just the Pad side.** Requirement 5.5
   says "fix the cause... keep the 'Fill from selection' button working... record the cause in the notes," which
   I've read as permission to touch `LaneSurface.tsx` and `PadBankPanel.tsx` together. Confirm that's in scope
   for this spec rather than Pad-side-only, since `LaneSurface.tsx` is shared with every other selection
   gesture (Chop, the audition phrase) and any change there, however small, touches more surface than the Pad
   files alone.
