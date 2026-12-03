# Song Timing Bugfix Design

## Overview

Four defects make a song play and read differently on the Song_Page, the séance table and the Song Shelf than it was made. The fix is four parts, one commit each, done in this order:

1. **Song_Page tempo.** `SongPageTable` never gives the table the Project's tempo. Fix: pass `sessionTempo: clampTempo(project.tempo)` to `useTable`.
2. **Section and song timing.** Loop restarts and Bar lines share one scheduler, and a restart that is not on a Bar line is counted as a Bar. Fix: a "bar-locked" mode that `songPlayer` switches on for "Play song". In that mode every loop period is a whole number of Bars, restarts happen only on Bar lines, and a phrase change re-anchors the loop on the Bar grid. The song also stops at the Bar line, not up to 0.2 s before it.
3. **Section names on the Song_Page.** Sharing replaces every Scene name with its letter. Fix: a fixed list of form names (Intro, Verse, Chorus, Break) survives canonicalisation, and the strip shows it with the letter as secondary text.
4. **Song Shelf form label.** Add a `"starter"` value to `ShelfForm`, written by `formOfTake` and labelled "Starter".

Parts 1, 3 and 4 are small. Part 2 is the only change to the audio scheduler, and it leaves the non-song loop path as it is.

## Glossary

- **Bug_Condition (C)**: the input that triggers a defect. Each part has its own `isBugCondition`.
- **Property (P)**: the correct behaviour for inputs where C holds.
- **Preservation**: behaviour for inputs where C does not hold, which must not change (requirements 3.1 to 3.12).
- **Bar line**: an audio-clock time `barOrigin + n × 240 / tempo`. `barLast` in `tableCore` is the last one reported.
- **Loop restart**: the table restarts every voice and the Tone transport at the loop start (`voice.start(lb, g.start)`).
- **Bar-locked mode**: new table state (`barLocked`), default off. On during "Play song" only.
- **`loopGeometry()`**: `{ start, period }` of the current loop in `tableCore`. `start` is in source seconds and `period` in context seconds.
- **Section**: one entry of `Song`, `{ sceneIndex, bars, … }`. Its length is `bars × 240 / tempo` seconds.
- **Form name**: one of `Intro`, `Verse`, `Chorus`, `Break` (today `STARTER_SCENE_NAMES` in `starter.ts`).
- **ShelfForm**: the `form` of a Song Shelf row in `src/app/audio/shelf.ts`.

## Verified causes

Each cause in `bugfix.md` was checked against the code. Where the code adds something, it is listed under "Found".

| Part | Verdict | Evidence and additions |
|---|---|---|
| 1 | Confirmed | `SongPageTable` calls `useTable({ cleared: true, tracks: engineTracks })` with no `sessionTempo`. `createTableCore` then uses `clampSessionTempo(options.sessionTempo ?? DEFAULT_SESSION_TEMPO)` (90). Nothing on the page calls `setTempo`. |
| 1 | Found | The séance table does not pass `sessionTempo` either. It puts tempo on the table through `table.setTempo` (tempo control, import, song switch, starter, Undo). So "the same way the séance does" means the engine's own rule: `setLocked` computes `lockFor(track.tempoBpm, tempo)` with the engine's tempo at lock time, and `setTempo` re-folds locked tracks. Setting the tempo at engine build is enough for 2.2. |
| 2 | Confirmed | `tick` runs one loop for both: `lb = nextBoundary(lastBoundary, g.period, …)`, `bb = nextBoundary(barLast, 240 / tempo, …)`. When `bb >= lb` it restarts voices and transport, sets `barLast = lb`, and calls every listener. `songPlayer.onBar` runs `advance` once per listener call. `loopGeometry()` returns `(end - start) / rate` for a phrase with no rounding. |
| 2 | Found | `setPhrase` only replaces `phrase` and re-renders pads. It does not restart voices and does not touch `lastBoundary`. Voices keep playing the old window until the next restart on the old grid, so a Scene change takes effect at an unrelated time. |
| 2 | Found | `beginPass(at, offset)` with a phrase whose `start` is ahead of `offset` gives `rel < 0` and `lastBoundary = at - rel`. The first restart is then `|rel|` seconds after the start, which is not a multiple of a Bar. `play()` starts voices at `stopPosition` or 0, not at `g.start`. |
| 2 | Found | Inside one `tick` iteration the restart (using the old `g`) runs before the boundary callbacks. The callbacks apply the new Scene, so the first restart after a Scene change still uses the old phrase window. |
| 2 | Confirmed | `songPlayer.onBar` runs `table.stop(); table.seek(0)` for the `end` action. Callbacks fire when `b <= now + LOOK_AHEAD`, so `b` is up to 0.2 s in the future. `Voice.stop(at?)` already accepts a time. `table.stop()` does not. |
| 3 | Confirmed | `canonicalizeSharedProject` maps scenes to `SCENE_LETTERS[i] ?? s.name`. `sectionStripCells` then reads `scene.name`, which is a letter. |
| 3 | Found | The Worker (`src/worker/routes/songs.ts` `postSong`) imports the same function from `src/app/audio/sharedProject.ts`, re-canonicalises the client's text, serialises it, and computes `songId(text)` over that text. `ShareControl.shareProjectText` calls it with `() => null` before sending. The client never computes the Song_Id. So the change is made in one place and both sides agree. |
| 4 | Confirmed | `SeanceTable.formOfTake` returns `"blues"` for a blues crate and `"verse-chorus"` otherwise. `SongShelf.formLabel` maps `"blues"` to "12-bar blues". |
| 4 | Found | Nothing else writes a non-null `form`. The Form buttons (`FormBar`, `onApply`) do not call the shelf, and `createFromDraft` and `addSong` write `form: null`. Only `formOfTake` writes `form`, through `noteTake`/`TakeBuild`. So every stored row with a non-null form came from a starter. |

## Bug Details

### Bug Condition

The four conditions are independent. A part's fix must not depend on another part's fix.

**Formal Specification:**
```
FUNCTION isBugCondition_tempo(input)               // Part 1
  INPUT: input of type { page: SongPageTable, project: ProjectFile }
  OUTPUT: boolean
  RETURN clampTempo(input.project.tempo) != DEFAULT_SESSION_TEMPO
         AND engineTempoBeforeFirstPlay(input.page) != clampTempo(input.project.tempo)
END FUNCTION

FUNCTION isBugCondition_timing(input)              // Part 2
  INPUT: input of type { song: Song, scenes: SceneSlot[], tempo: number, clock: FakeClock, mode: "song" }
  OUTPUT: boolean
  LET B = 240 / input.tempo
  RETURN input.mode = "song"
         AND ( EXISTS scene s used by the song: period(s) / B is not a whole number
                  OR EXISTS a Scene change after which the loop grid is not on the Bar grid
                  OR the last Section's last Bar line b is reached )
END FUNCTION
// period(s) = (phrase.end - phrase.start) / rate, or the whole-Bar length of the longest stem when there is no phrase.
// The third clause is the stop-time defect: the song ends inside the callback that fires up to LOOK_AHEAD before b.

FUNCTION isBugCondition_names(input)               // Part 3
  INPUT: input of type { project: ProjectFile }
  OUTPUT: boolean
  RETURN EXISTS scene s in canonicalizeSharedProject(input.project).scenes
         WHERE originalName(s) IN FORM_SCENE_NAMES AND s.name = letterOf(slot(s))
END FUNCTION

FUNCTION isBugCondition_label(input)               // Part 4
  INPUT: input of type { row: ShelfRow, madeBy: "starter" | "form-button" | "other" }
  OUTPUT: boolean
  RETURN input.madeBy = "starter" AND formLabel(input.row.form) != "Starter"
END FUNCTION
```

### Examples

- **Part 1.** `#/song/EBQB3ZDtTzyEbhZe` (tempo 118). Play. A 4-bar Section lasts 10.66 s. Expected: 4 × 240 / 118 = 8.14 s. A `mustStretch` Lane (tempo-locked) is stretched to 90, not 118.
- **Part 2.** Séance Arrange, DHB Take 1. The 8-bar Section 2 lasts 15.20 s instead of 16.27 s. Take 2: the 4-bar Sections 4 and 5 last 6.80 s and 6.14 s instead of 8.14 s, and the song stops 3.3 s early.
- **Part 2 (stop).** A song whose last Bar line is at t = 20.00 stops at about 19.80 to 20.00, so the last Bar is cut short.
- **Part 2 (edge, no change).** One Scene with a 4-bar phrase, no Scene changes. Starts and callbacks are the same before and after (3.3).
- **Part 3.** A shared song made from a starter shows A, B, C, D. Expected: Intro / Verse / Chorus / Break with the letter as secondary text. A Scene named "my secret riff" still shows only its letter, and the text is never stored or sent.
- **Part 4.** A starter on a blues crate shows "12-bar blues · 32 bars". Expected: "Starter · 32 bars". A starter on a non-blues crate shows "Verse and chorus · 20 bars" today. Expected: "Starter · 20 bars".

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- A shared song at 90 BPM plays as today (3.1).
- The séance table's tempo handling: import, song switch, starter, Undo, tempo control, and the `setTempo` bar re-anchor (3.2).
- A song with no Scene change and whole-Bar loop periods keeps the same Section starts and the same callbacks (3.3).
- A single Scene looping outside "Play song" restarts at its own period. A loop with no phrase uses the whole-Bar length of the longest stem (3.4).
- A Bar line and a loop restart at the same time report one boundary (3.5).
- A song that ends without a loop stops the table and rewinds to 0. A looped Section repeats (3.6).
- Drops, risers, tape stops, fills, chords and Section overrides land at the same Bar times (3.7).
- Sharing still replaces Patch, Bank and Pad names and Guest titles with their Neutral_Default, and a refused identifier is still refused with the field kind only (3.8).
- Scene names on the séance table are not touched. Shared songs already stored open with their letters (3.9).
- A shelf row with `"blues"`, `"aaba"`, `"verse-chorus"` or `null` is still accepted and still labelled as today (3.10, 3.11).
- Nothing under `src/rights`, `tests/rights` or `tests/worker/config.test.ts` changes (3.12).

**Scope:**
Part 2 changes behaviour only while `barLocked` is on, which only `songPlayer` turns on. The non-locked `tick` code path stays as it is. Parts 3 and 4 add values and keep every existing one valid.

## Hypothesized Root Cause

The causes were verified (see the table above). Two points are still open until a failing test runs:

1. **Part 2: does a double `voice.start` at the same time restart cleanly?** The re-anchor in `setPhrase` can call `voice.start(at, …)` at a time the tick already used. `BufferVoice.start` halts the old source at `max(at, now)` and starts a new one, so a second call at the same `at` should be safe. The failing-test step uses a fake voice and counts starts, and a real-voice check is manual.
2. **Part 1: is the Song_Page remounted when the id changes?** `SongPage` renders `<SongPageTable project={project} record={host}>` with no `key`. `useTable` reads `sessionTempo` through `optionsRef` when the engine is built. If a changed id reuses the instance and does not rebuild the engine, the tempo would be stale. Check this when writing the test. If it is possible, add `key={record.id + songId}` at the call site or a `useEffect` that calls `table.setTempo(tempo)` when `ready` or `tempo` changes. Do neither if a remount already happens.

## Correctness Properties

Property 1: Bug Condition - Song_Page tempo

_For any_ shared Project whose tempo differs from 90, the fixed Song_Page SHALL put `clampTempo(project.tempo)` on the table before the first Play, so a Section of `n` bars lasts `n × 240 / tempo` seconds, and every tempo-locked Lane SHALL be folded and stretched to that tempo.

**Validates: Requirements 2.1, 2.2**

Property 2: Bug Condition - Section and song timing

_For any_ song (Sections with 1 to 8 bars, Scenes whose phrase lengths are whole Bars at the song's tempo, any Scene changes at Section starts) driven with a fake clock, the fixed table and song player SHALL call the boundary listeners once per Bar line at that line's time and at no other time, start every Section at the sum of the earlier Sections' `bars × 240 / tempo` from the song start, and stop at the end of the last Bar. Every loop restart SHALL fall on a Bar line. The Section starts and the end time SHALL be the same on the Song_Page and on the séance table.

**Validates: Requirements 2.3, 2.4, 2.5, 2.6, 2.7, 2.8**

Property 3: Bug Condition - Section names

_For any_ Project, `canonicalizeSharedProject` SHALL keep a Scene's name when it is one of the form names and SHALL replace every other name with the slot letter. The result SHALL depend only on non-text content and on names from the fixed list, and canonicalising twice SHALL give the same Project. The Section strip SHALL show a form name with the letter as secondary text and SHALL show only the letter for any other name.

**Validates: Requirements 2.9, 2.10, 2.11**

Property 4: Bug Condition - Shelf form label

_For any_ starter summoned on any crate, the Song Shelf row SHALL carry the form `"starter"` and read "Starter · N bars" with N the song's real bar count.

**Validates: Requirements 2.12**

Property 5: Preservation - tempo

_For any_ shared Project with tempo 90, or any séance flow that sets tempo, the fixed code SHALL give the same table tempo and the same Lane locks as the original code.

**Validates: Requirements 3.1, 3.2**

Property 6: Preservation - scheduler and loop

_For any_ run with `barLocked` off, the fixed table SHALL produce the same restart times, boundary callbacks, stop and rewind as the original. _For any_ song in which every loop period is a whole number of Bars and no Scene changes, the fixed code SHALL produce the same Section starts and the same callbacks. A Bar line and a restart at one time SHALL report one boundary.

**Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7**

Property 7: Preservation - sharing

_For any_ Project, every field other than Scene names SHALL be canonicalised exactly as before, a refused identifier SHALL give the same refusal, and a Project already stored with letters SHALL open with letters.

**Validates: Requirements 3.8, 3.9**

Property 8: Preservation - shelf

_For any_ Shelf_Index with rows whose form is `null`, `"blues"`, `"aaba"` or `"verse-chorus"`, the fixed code SHALL parse and serialise it unchanged and label each row as before.

**Validates: Requirements 3.10, 3.11, 3.12**

## Fix Implementation

### Part 1: the Song_Page tempo

**File**: `src/app/screens/SongPage/SongPageTable.tsx`

1. Import `clampTempo` from `../../lib/projectState.js` (the rule the séance uses).
2. Change the call to `useTable({ cleared: true, tracks: engineTracks, sessionTempo: clampTempo(project.tempo) })`.

That is the whole change. `useTable` passes `sessionTempo` to `createTable` when the engine is built, and uses it for the initial `state.tempo`, which the Lane tempo labels read. Lane locks go through `setLocked`, which uses the engine's tempo, so 2.2 follows with no `setTempo` call and no ordering problem with the first-Scene `applyNow`. See the open point about remounting above.

### Part 2: Section and song timing

**Files**: `src/app/engine/tableCore.ts`, `src/app/screens/SeanceTable/useTable.ts`, `src/app/engine/sceneApplier.ts`, `src/app/engine/songPlayer.ts`, `src/app/screens/SeanceTable/songPlayerOptions.ts`. `src/app/audio/loop.ts` is unchanged.

**Why a mode and not a global change.** 3.4 requires a single Scene looping outside "Play song" to restart at its own period, which need not be a whole number of Bars. So the Bar-grid rule applies only while a song plays.

**Changes in `tableCore.ts`:**

1. **`barLocked` and `setBarLocked(on)`.** New table state and a new method on `TableEngine`. `songPlayer` calls it with `true` in `playSong` and with `false` on `end`, `stopSong` and `dispose`.
2. **Whole-Bar period.** `loopGeometry()` takes the period as today. In bar-locked mode it returns `periodBars = max(1, round(period / B))` and `period = periodBars × B`, with `B = 240 / tempo`. Rounding to nearest keeps a phrase of 2 Bars ± float error at 2 Bars, where `ceil` would turn 2.0000001 into 3. A phrase that is not a whole number of Bars is cut or run on by less than half a Bar, and always on a Bar line.
3. **Pass start at the loop start.** In bar-locked mode with a phrase, `play()` starts voices at `g.start` and not at `stopPosition` or 0 when `stopPosition` is outside the loop. Bar 0 of the pass is then Bar 0 of the loop, and the `rel < 0` branch of `beginPass` cannot occur.
4. **Restarts are driven by Bar lines.** In bar-locked mode `tick` does not use `lastBoundary` at all. It keeps `barsInPass`, the number of Bar lines since the last restart or pass start:
   ```
   FUNCTION tickLocked(t)
     g := loop ? loopGeometry() : null            // period is a whole number of Bars
     LOOP bb := nextBoundary(barLast, B, t, LOOK_AHEAD) while bb != null
       barLast := bb
       IF pendingRestartAt != null AND bb >= pendingRestartAt - EPS THEN
         restart(bb, g); pendingRestartAt := null; barsInPass := 0
       ELSE
         barsInPass := barsInPass + 1
         IF g != null AND barsInPass >= g.periodBars THEN restart(bb, g); barsInPass := 0
       END IF
       FOR cb IN boundaryListeners: cb(bb)         // exactly once per Bar line
     END LOOP
     IF stopAt != null AND t >= stopAt THEN halt(0)   // see item 6
   END FUNCTION
   ```
   `restart(bb, g)` is the existing block: `voice.start(bb, g.start)` for ready runtimes, `transport.stop(bb); transport.start(bb)`, `passStart = bb`, `passOffset = g.start`. A restart can only happen on a Bar line, and the listeners run once per line, so 2.3 and 2.4 hold by construction, and 3.5 holds because a restart is not a second event. `beginPass` in this mode sets `barsInPass = 0`, or `floor(rel / B)` for a seek inside the loop, and leaves `lastBoundary` alone.
5. **Phrase change re-anchors on the Bar grid.** `setPhrase(next, at?)` gets an optional audio-clock time. When playing, looping and bar-locked it sets the new phrase (as today) and then:
   ```
   restartTime := (at != null AND at >= now + SWAP_LEAD) ? at : null
   IF restartTime != null AND restartTime <= barLast + EPS THEN     // that Bar line was already processed this tick
     restart(restartTime, loopGeometry()); barsInPass := 0
   ELSE
     pendingRestartAt := barLast + B                                // the next unprocessed Bar line
   END IF
   ```
   So the new Scene's window starts on the Section's first Bar line when `at` is still ahead, and otherwise on the next Bar line. It is never between Bar lines. `sceneApplier.applyNow` passes its existing `at` as the second argument of `setPhrase`, and `useTable` forwards it in both wrappers (`sceneTable` and `table`). `at` is optional, so the séance table's own phrase picker is unchanged (outside song mode `setPhrase` ignores it).
6. **Timed stop.** New `TableEngine.stopAt(at)`: when playing, call `voice.stop(at)` on every runtime, `transport.stop(at)`, set `stopAt = at`, and stop restarting. `tick` calls `halt(0)` (stop and rewind to 0, as `stop` + `seek(0)` do today) once `currentTime >= at`. If `at <= currentTime` it halts at once. `halt` clears `stopAt`.
7. **Tempo change.** `setTempo` already re-anchors `barLast`. In bar-locked mode it also leaves `barsInPass` as it is. A mid-song tempo change is the same event as today.

**Changes in `songPlayer.ts`:**

1. `SongTable` gets `setBarLocked` and `stopAt` as optional members, so existing fake tables in `songPlayer*.test.ts` keep compiling. When a member is absent the player falls back to today's behaviour (`stop()` plus `seek(0)`).
2. `playSong` calls `table.setBarLocked?.(true)` before `table.setLoop(true)` and `table.play()`.
3. The `end` branch of `onBar` calls `table.stopAt?.(atTime)` instead of `table.stop()` and unlocks the mode when the stop happens. Without `stopAt` it keeps `table.stop(); table.seek(0)`. It still calls `unhook()`, `clearOverrides()` and `applyChords(null)` first. `stopSong` and `dispose` call `setBarLocked?.(false)`.
4. `advance` is not changed. With restarts only on Bar lines, each listener call is one finished Bar, which is what `advance` assumes.

**Why Song_Page and séance agree (2.7).** Both build the player with `createSongPlayer(songPlayerOptionsOf(…))` over a `useTable` engine. The fix is inside those two modules, so there is no per-page code. The property test builds both through the same factory.

**Risk.** `setPhrase` is still awaited after `lockTrack`, so for a Scene that locks a Lane, `at` can pass before `setPhrase` runs. The result is that the new window starts one Bar late, never off the grid. The pad re-render gap noted in the engine stays as a known risk.

### Part 3: Section names on the Song_Page

**Files**: `src/app/audio/sceneModel.ts`, `src/app/audio/starter.ts`, `src/app/audio/sharedProject.ts`, `src/app/screens/SongPage/sectionStripText.ts`, `src/app/screens/SongPage/SectionStrip.tsx`, `src/app/screens/SongPage/songpage.css`.

1. **Fixed list.** Add `FORM_SCENE_NAMES = ["Intro", "Verse", "Chorus", "Break"] as const` and `isFormSceneName(name)` to `sceneModel.ts` (pure, already imported by `sharedProject.ts`). In `starter.ts`, `STARTER_SCENE_NAMES` becomes `FORM_SCENE_NAMES`, re-exported under the old name, so there is one list. `sharedProject.ts` must not import `starter.ts`, which pulls in much more code.
2. **Canonicalisation.** Change the scene line to `name: isFormSceneName(s.name) ? s.name : (SCENE_LETTERS[i] ?? s.name)`. The match is exact and case-sensitive. The result depends only on the fixed list, and a second pass changes nothing, so 2.11 holds. Free text never reaches the stored text (2.10).
3. **Worker and Song_Id.** No Worker edit. `postSong` imports the same function, re-canonicalises what the client sends (idempotent), serialises the result and hashes it, so client and Worker agree. Two effects:
   - A song with a form-named Scene gets a different Song_Id than the same song shared before this change, because the canonical text differs. Both ids stay valid. Already stored rows are never rewritten, so they open with letters (3.9).
   - An older client against the new Worker, or a newer client against an old Worker, both give a valid result. The client uses the id the Worker returns.
4. **Strip data.** `SectionCell` gets `sceneLetter`. `sectionStripCells` sets `sceneLetter = SCENE_LETTERS[section.sceneIndex]` and `sceneName = isFormSceneName(scene.name) ? scene.name : sceneLetter`. This also protects the page if a stored song ever holds other text.
5. **Strip view.** `SectionStrip` renders the name as now and, when `sceneName !== sceneLetter`, a secondary `<span className="sstrip-letter">` with `Scene {letter}`. The CSS uses `--parchment-3`, `--text-small` and spacing tokens only. `sectionAnnouncement` is unchanged and speaks the name.

### Part 4: the Song Shelf form label

**Files**: `src/app/audio/shelf.ts`, `src/app/screens/SeanceTable/SongShelf.tsx`, `src/app/screens/SeanceTable/SeanceTable.tsx`, `tests/app/generators.ts`.

1. `ShelfForm` becomes `"blues" | "aaba" | "verse-chorus" | "starter" | null`, and the `FORMS` list in `shelf.ts` gets `"starter"`. `SHELF_SCHEMA_VERSION` stays 1: the change only adds a value, and every old row is still valid (3.11).
2. `SongShelf.FORM_TEXT` gets `starter: "Starter"`. The row text `formLabel(form) · barsLabel(bars)` then reads "Starter · 32 bars", and the aria label reads "Take 2, Starter, 32 bars, edited …".
3. `SeanceTable.formOfTake` returns `"starter"` for every crate. It stops reading `input.recordStyle`.
4. `tests/app/generators.ts` (`shelfForm`) and `P97` add `"starter"` to their `constantFrom` lists.

Rows saved before this fix with `"blues"` or `"verse-chorus"` keep the old label. The code cannot tell them from a form-button song (none exist today, see the table). Rewriting them is outside this fix. The owner can decide whether to map old rows to `"starter"` on read.

## Testing Strategy

### Validation Approach

For each part, write the failing test first on the unfixed code, then fix, then add the preservation test. One commit per part. `npm test` and `npm run typecheck` pass at each commit. Where a finished spec's test encodes the old behaviour, update it and add one line to that spec's `notes.md`. Likely candidates are listed per part.

### Exploratory Bug Condition Checking

**Goal**: show each defect on the unfixed code and confirm the causes above.

**Test Plan**: use the existing fakes (`tests/app/engine/table.test.ts` and `boundary.test.ts` rigs with fake timers) for Part 2, and `SongPageTable.test.tsx` for Part 1.

**Test Cases**:
1. **Part 1, tempo.** Render `SongPageTable` with a Project at tempo 118. Assert `table.state.tempo` is 118 before Play (will fail: 90).
2. **Part 1, lock.** Same Project, a Lane with `tempoBpm`, a Scene with `locked: true`. Assert the Lane's `lock.rate` is computed against 118 (will fail).
3. **Part 2, restart in the middle of a Bar.** Phrase of 1.5 Bars, loop on. Assert no boundary listener call at a non-Bar-line time (will fail).
4. **Part 2, Scene change.** Two Scenes, phrases of 2 and 4 Bars, Section 1 of 2 Bars. Assert Section 2 starts at 2 × B (will fail).
5. **Part 2, first pass.** Phrase starting at source 3.1 s, play from 0. Assert the first restart is on a Bar line (will fail: `rel < 0`).
6. **Part 2, end.** One Section of 2 Bars. Assert the stop is at 2 × B and not before (will fail: stops up to 0.2 s early).
7. **Part 3.** Canonicalise a Project with Scenes named Intro, Verse and "x y z". Assert the first two keep their names (will fail).
8. **Part 4.** `formOfTake` on a blues crate gives `"starter"` and `formLabel("starter")` gives "Starter" (will fail).

**Expected Counterexamples**:
- Part 1: the table tempo is 90, a Section lasts 10.66 s.
- Part 2: listener calls at times that are not `t0 + n × B`, Sections that start early, and a `stop` call before the last Bar line.
- Possible causes if a test does not fail as expected: the Part 1 remount question, and the same-time `voice.start` question above.

### Fix Checking

**Goal**: for every input where the bug condition holds, the fixed code gives the expected behaviour.

**Pseudocode:**
```
FOR ALL input WHERE isBugCondition_X(input) DO
  result := fixed(input)
  ASSERT expectedBehavior_X(result)
END FOR
```

### Preservation Checking

**Goal**: for every input where the bug condition does not hold, the fixed code gives the same result as the original.

**Pseudocode:**
```
FOR ALL input WHERE NOT isBugCondition_X(input) DO
  ASSERT original(input) = fixed(input)
END FOR
```

**Testing Approach**: property-based tests with fast-check, because they cover many loop periods, tempos and Scene orders that example tests miss.

**Test Plan**: record the original behaviour first (restart and callback times with `barLocked` off, canonical text for Projects with no form names, shelf parse and label for old forms), then assert the fixed code matches.

**Test Cases**:
1. **Unlocked scheduler.** Random tempo, phrase and loop with `barLocked` off: restart times, callback times and stop identical to the original (3.4, 3.5, 3.6).
2. **Whole-Bar song, no Scene change.** Same Section starts and callbacks as the original (3.3).
3. **90 BPM.** `SongPageTable` at tempo 90 is unchanged (3.1).
4. **Canonicalisation.** For Projects whose Scene names are not form names, the output equals the original's, field by field (3.8).
5. **Shelf.** Parse and label of rows with `null`, `"blues"`, `"aaba"` and `"verse-chorus"` equal the original (3.10, 3.11).

### Unit Tests

- `loopGeometry` in bar-locked mode: periods of 1.0, 1.4, 1.5, 2.0000001 Bars; minimum 1 Bar.
- `setPhrase(next, at)`: `at` ahead, `at` past, `at` equal to `barLast`, and not playing.
- `stopAt`: future time, past time, and no restart at or after it.
- `songPlayer` with a fake table that has `setBarLocked` and `stopAt`, and with one that has neither.
- `canonicalizeSharedProject`: each form name kept, other names replaced, case variants replaced, a refused identifier still refused first.
- `sectionStripCells`: form name with letter, letter only, missing Scene.
- `formLabel("starter")`, `parseShelfText` with a `"starter"` row, and a pre-fix text with each old form.

### Property-Based Tests

- **Song timing (Property 2).** New file `tests/app/engine/P<next free N>-song-timing.property.test.ts`, with a fake clock, a fake voice, the real `createTableCore`, the real `createSongPlayer` and the real `createSceneApplier`. Generators: tempo 60 to 180, 1 to 6 Sections of 1 to 8 Bars, 1 to 4 Scenes with phrase lengths of 1 to 8 Bars (stretch rates 1 and a lock rate), Scene changes at every Section start. Assertions: each listener time is `t0 + n × B`, each Section start is `t0 + (sum of earlier bars) × B` within 1e-6 s, the stop time is `t0 + total × B`, and every `voice.start` time is on the Bar grid. A second run through the Song_Page wiring gives the same list (2.7).
- **Names.** Update `P120` (line 69 expects every name to be the letter) so that a name from the form list is kept, and its "texts do not matter" property draws free text from outside the list. `P122` and `P123` stay and cover idempotence and Song_Id stability. Add a property that the output name is always in `FORM_SCENE_NAMES ∪ SCENE_LETTERS`.
- **Shelf.** Add `"starter"` to the `shelfForm` generator. The existing round-trip properties then cover it.

### Integration Tests

- `SongPageTable.test.tsx`: tempo 118 on the table before Play, lock rate against 118, strip shows names and letters.
- `tests/worker/songs` post test (the one using `starterSongsPost.test.ts`'s harness): a starter song posts, the stored text keeps the form names, the same Project posted twice gives one id, and a Scene named with free text is stored as its letter.
- `starterSongsPost.test.ts` and `starterSongsShareable.test.ts` build the expected text with the same `canonicalizeSharedProject`, so they should pass unchanged. Check `withoutFreeText` in `tests/app/audio/starterSongs.ts`, which may strip Scene names and need the same rule.
- `SongShelf.test.tsx`: a starter row reads "Starter · 32 bars"; rows with old forms read as before.
- A manual check at the end of Part 2 on the dev server, with the two DHB songs (118 BPM): Section 2 of Take 1 lasts 16.27 s, Sections 4 and 5 of Take 2 last 8.14 s each, and the song ends at its last Bar line.

### Commit order and files likely to need a `notes.md` line

1. Part 1: `song-sharing` (8.4 page test, if it asserts 90 BPM).
2. Part 2: `song-builder` or `better-songs` (boundary and song player tests that assume a restart counts as a Bar), `the-program` if it tests `onNextBoundary` timing.
3. Part 3: `song-sharing` (R4: "Scene name is the Scene letter", P120).
4. Part 4: `better-songs` or `first-visit` (the shelf label for a starter).
