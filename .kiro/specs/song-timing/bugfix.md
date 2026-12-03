# Bugfix Requirements Document

## Introduction

Five defects make a song play and read differently on the Song_Page, the séance table and the Song Shelf than the song was made. They were measured on the local dev server with headless Edge on Down Home Blues (session tempo 118, one Bar = 2.034 s). The five parts are ordered requirement groups, one per commit, and each is done in order. Part 5 is the fifth ordered part and has its own commit.

Causes found by reading the code (the design confirms each with a failing test before the fix):

- Part 1: `SongPageTable` calls `useTable({ cleared, tracks })` and never passes `sessionTempo`, so the engine starts at `DEFAULT_SESSION_TEMPO` (90 BPM). `project.tempo` is not applied anywhere on the page, and `setTempo` is never called. The séance table gets the Project's tempo from `useProject` and puts it on the table. 4 bars at 90 BPM is 10.67 s, which matches the measured 10.66 s.
- Part 2: in `tableCore.tick`, a loop restart and a Bar boundary share one scheduler. A restart at `lb` also sets `barLast = lb` and calls every boundary listener, and `songPlayer.onBar` counts each call as one finished Bar. This is correct only when the loop period is a whole number of Bars and `lastBoundary` sits on the Bar grid. Two things break that. First, `loopGeometry()` with a phrase returns `(phrase.end - phrase.start) / rate`, which is not rounded to whole Bars. Second, `setPhrase` (called by the scene applier at a Scene change) replaces the phrase without re-anchoring `lastBoundary`, so the new loop grid keeps the old origin and period, and `beginPass` (play, seek, `setLoop`) derives `lastBoundary` from the voice position, not from the Bar grid. A restart in the middle of a Bar is then reported as a Bar, the Section is cut short, and the audio jumps back mid-phrase. The song also ends early because those extra "Bars" use up the Sections' bar counts. Separately, the `end` action runs `table.stop()` immediately inside a callback that fires up to `LOOK_AHEAD` (0.2 s) before the Bar line, so even a correct song stops up to 0.2 s before its last Bar ends.
- Part 3: `canonicalizeSharedProject` sets every Scene name to its slot letter (song-sharing R4), so the shared Project holds A, B, C, D and `sectionStripCells` has no form name to show. The séance shows Scene names such as Intro, Verse, Chorus and Break, which come from `STARTER_SCENE_NAMES` or from free text the user typed.
- Part 4: `SeanceTable.formOfTake` returns the `ShelfForm` `"blues"` for any starter made on a blues crate. `SongShelf.formLabel` turns `"blues"` into "12-bar blues", and the row adds the bar count. A starter is Intro 4, Verse 8, Chorus 4, Break 4, Verse 8, Chorus 4 (32 bars), not a 12-bar blues. The `ShelfForm` value cannot tell a starter from a song made with the 12-bar blues form button.

- Part 5: in `src/app/screens/SeanceTable/SeanceTable.tsx` the Share_Control is given `shareProjectText(project.currentProject())`, and `project.currentProject()` does not carry the table's live tempo. A song shared while the session is at 118 is stored with tempo 90 (`GET /api/songs/EBQB3ZDtTzyEbhZe` on the local server returns `"tempo": 90`), and Part 1's page fix then plays it at 90. `projectForFile`, a few lines above, adds `tempo: clampTempo(state.tempo)` for exactly that reason.

Constraints for all five parts: nothing under `src/rights` or `tests/rights` changes; `tests/worker/config.test.ts` stays as it is; no new runtime dependency; styles use tokens only; `npm test` and `npm run typecheck` pass at every checkpoint; where a finished spec's test encodes the old behaviour, update it and add one line to that spec's `notes.md`; one commit per part, not pushed.

## Bug Analysis

### Current Behavior (Defect)

Part 1: the Song_Page tempo

1.1 WHEN a shared song with a tempo other than 90 BPM (for example #/song/EBQB3ZDtTzyEbhZe or #/song/Wtq-RfgbAHXqleeP, both at 118) is opened and Play is pressed THEN the system plays it at the default 90 BPM, so a 4-bar Section lasts 10.66 s instead of 8.14 s.
1.2 WHEN the shared Project's Lanes need a tempo lock (a mustStretch starter Role) THEN the system locks them to the default 90 BPM, not to the song's tempo, so the stretched stems are also at the wrong speed.

Part 2: Section and song timing in "Play song"

1.3 WHEN a Scene change happens during "Play song" and the new Scene's loop period is not a whole number of Bars, or the loop grid no longer sits on the Bar grid THEN the system restarts the loop in the middle of a Bar and reports that restart to the boundary listeners as a Bar.
1.4 WHEN a loop restart is reported as a Bar THEN the song player counts it, so a Section ends early (Séance Arrange, DHB Take 1: the 8-bar Section 2 lasted 15.20 s instead of 16.27 s; Take 2: the 4-bar Sections 4 and 5 lasted 6.80 s and 6.14 s instead of 8.14 s) and the audio jumps back mid-phrase.
1.5 WHEN the last Section's last Bar is counted early THEN the system ends the song before that Bar has finished (Take 2 stopped 3.3 s early).
1.6 WHEN the song ends on the last Bar line THEN the system stops the table inside the boundary callback, which fires up to 0.2 s before the Bar line, so the last Bar is cut short.
1.7 WHEN the same song is played on the Song_Page THEN the system shows the same early Sections and early stop, because the page uses the same table and song player.

Part 3: Section names on the Song_Page

1.8 WHEN a shared song is opened THEN the system shows the Scene letters (A, B, C, D) on the Section strip, because sharing replaced every Scene name with its slot letter, where the séance shows Intro, Verse, Chorus and Break.

Part 4: the Song Shelf form label

1.9 WHEN a starter is summoned on a blues crate THEN the Song Shelf labels the song "12-bar blues · 32 bars", although its form is Intro 4, Verse 8, Chorus 4, Break 4, Verse 8, Chorus 4.

Part 5: the tempo stored by Share

1.10 WHEN a song is shared while the table's tempo differs from the stored Project tempo (for example after a starter at 118) THEN the system stores the Project's tempo (90), not the table's.

### Expected Behavior (Correct)

Part 1: the Song_Page tempo

2.1 WHEN a shared song is opened THEN the system SHALL put `project.tempo` (clamped by the same rule the séance uses) on the table before the first Play, so a 4-bar Section lasts 4 × 240 / tempo seconds (8.14 s at 118).
2.2 WHEN the shared Project's Lanes need a tempo lock THEN the system SHALL lock them to the song's tempo, in the same way the séance does when it loads a Project.

Part 2: Section and song timing in "Play song"

2.3 WHEN a loop restarts during "Play song", with or without a Scene change, THEN the system SHALL restart it only on a Bar line, so every loop period is a whole number of Bars and the loop grid stays on the Bar grid.
2.4 WHEN boundary listeners are called THEN the system SHALL call them once per Bar line, at that Bar line's time, and never for a restart that is not on a Bar line.
2.5 WHEN a Section plays THEN the system SHALL make it last exactly its bars × 240 / tempo seconds, from its start to the next Section's start, whatever Scene changes came before it.
2.6 WHEN the last Section's last Bar finishes THEN the system SHALL stop at the end of that Bar, not before.
2.7 WHEN the song is played on the Song_Page or on the séance table THEN the system SHALL give the same Section start times and the same end time.
2.8 WHEN the scheduler is driven with a fake clock over random songs (Sections, bars, phrase lengths that are whole Bars, Scene changes) THEN a property test SHALL show that every Section start time and the end time fall on the Bar grid and equal the sum of the preceding Sections' bars × 240 / tempo.

Part 3: Section names on the Song_Page

2.9 WHEN a shared song is opened and a Section's Scene name is one of the app's fixed form names (Intro, Verse, Chorus, Break) THEN the system SHALL show that name on the Section strip with the Scene letter as secondary text.
2.10 WHEN a Scene name is not one of the fixed form names THEN the system SHALL show only the Scene letter, and sharing SHALL never store or send that free text.
2.11 WHEN a Project is canonicalized for sharing twice THEN the system SHALL return the same Project both times, and the result SHALL depend only on non-text content and on names from the fixed list.

Part 4: the Song Shelf form label

2.12 WHEN a starter is on the Song Shelf THEN the system SHALL label it "Starter · 32 bars" (its real bar count), not "12-bar blues".

Part 5: the tempo stored by Share

2.13 WHEN a song is shared THEN the system SHALL send the same Project as the file export, with tempo = clampTempo(the table's live tempo), so a share made after a starter at 118 stores tempo 118. One shared helper SHALL build that Project for both the file export and Share.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN a shared song has the default tempo of 90 BPM THEN the system SHALL CONTINUE TO play it as it does today.
3.2 WHEN the séance table loads, imports or switches a Project, or the user changes tempo THEN the system SHALL CONTINUE TO apply the tempo and re-anchor the Bar grid as today.
3.3 WHEN a song plays with no Scene change and every loop period is a whole number of Bars THEN the system SHALL CONTINUE TO produce the same Section start times and the same boundary callbacks.
3.4 WHEN a single Scene loops outside "Play song" (loop on, no song) THEN the system SHALL CONTINUE TO restart the loop at the loop's own period, and a loop with no phrase SHALL CONTINUE TO use the whole-Bar length of the longest stem.
3.5 WHEN a Bar line and a loop restart fall together THEN the system SHALL CONTINUE TO report one boundary, not two.
3.6 WHEN a song ends without a loop THEN the system SHALL CONTINUE TO stop the table and rewind to 0, and a looped Section SHALL CONTINUE TO repeat.
3.7 WHEN Drops, risers, tape stops, fills, chords and Section overrides are scheduled THEN the system SHALL CONTINUE TO schedule them at the same Bar times.
3.8 WHEN a Project is shared THEN the system SHALL CONTINUE TO replace every free-text field (Patch, Bank and Pad names, Guest titles) with its Neutral_Default, and a refused identifier SHALL CONTINUE TO be refused with the field kind only.
3.9 WHEN a Scene is named with a fixed form name, or any other name, on the séance table THEN the system SHALL CONTINUE TO show that name there, and shared songs already stored SHALL CONTINUE TO open with their letters.
3.10 WHEN a song is made from a form button (12-bar blues, 32-bar AABA, Verse and chorus) or has no form THEN the Song Shelf SHALL CONTINUE TO show "12-bar blues", "AABA", "Verse and chorus" or "No form set" with its bars.
3.11 WHEN a Shelf row saved before this fix is read THEN the system SHALL CONTINUE TO accept it.
3.12 WHEN anything under `src/rights` or `tests/rights` or `tests/worker/config.test.ts` is checked THEN the system SHALL CONTINUE TO find it unchanged.
3.13 WHEN a Project is exported to a file or shared THEN the system SHALL CONTINUE TO canonicalize free text and refuse out-of-shape identifiers as today, and the file export SHALL CONTINUE TO carry the live tempo.
3.14 WHEN a song was already shared before this fix THEN the system SHALL CONTINUE TO keep its stored tempo, and the owner re-shares it to correct it.
