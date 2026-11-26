# Requirements Document

## Introduction

A Song built on the Seance_Table starts cold on Bar 1 of its first Section and stops dead at the end of its last Bar. This spec lets a producer give the Active_Song an Intro and an Ending, and lets Takes 2 and up arrive with an Intro and an Ending that fit their form, so that a built song starts and ends like a finished record.

Facts read from the code:

- A Song is a list of Sections (`src/app/audio/songTimeline.ts`). It is played by the Song_Player (`songPlayer.ts`) and rendered by `scheduleSong` (`bounceSchedule.ts`) at one constant tempo. Both stop at the end of the last Bar.
- Transitions (riser, drop, tape stop) exist only between Sections or inside a Section. Nothing shapes the start or the end of the whole Song.
- The Project_File is at schema version 4 (`PROJECT_SCHEMA_VERSION` in `projectSchema.ts`; version 4 added the Mix). Versions 1 to 3 migrate in memory.
- `bounceLimit` refuses a render longer than `BOUNCE_LIMIT_SECONDS` (600).
- `MELODY_RANGE` is MIDI 60 to 84 and `BASS_RANGE` is 28 to 55 (`starter.ts`). A Melody_Part is found by `melodyPartIndex`: the first Synth_Part whose median pitch is at least `MELODY_RANGE.min`.
- `buildStarter` takes an optional Take_Number. Take 1 is the existing path and is pinned by `tests/app/fixtures/starter-take1-golden.json`, by the Legacy_Starter and by property P89.
- The Frozen_Reference (`tests/app/engine/frozen/`) and its goldens pin the default Bounce, Stem_Bounce and Scene Bounce, byte for byte.
- The highest property number in use is P119. This spec numbers its properties from P120.

Assumptions made where the brief left room (each is listed again in `notes.md` when the work finishes):

- The default length of each choice is: Hold 2 beats, Ritardando 2 Bars to 80 percent, Fade 4 Bars, Count-in 1 Bar of sticks, Pickup 2 beats, Fade in 2 Bars.
- "Piano roll" as the end of a Hold is a short rolled chord on the Song's own Synth_Parts. "Piano roll" as a Count-in sound is a ticking sound of the player-piano roll, synthesized from the existing engines. The design names the voices.
- A Hold rings the last Chord on the Song's Synth_Parts. A Song whose last Scene has no Synth_Part gets the cymbal alone.
- Ritardando and Fade cannot be combined. Hold and Ritardando can.
- A Scene Bounce never gets an Intro or an Ending.
- The Intro plays only when the Song starts from the top of Section 1, and the Ending plays only when whole-Song playback reaches the end of the last Bar.

Out of scope: any change under `src/rights/` or `tests/rights/`, new dependencies, a deploy, anything run with `--remote`, new audio files or samples, tempo changes inside a Song other than the Ritardando, and changes to the Shelf_Index schema.

## Glossary

- **Seance_Table**, **Program_View**, **Song_Shelf**, **Active_Song**, **Shelf_Song**, **Take**, **Take_Number**, **Song_Form**, **Legacy_Starter**, **Seance_Chunk**, **Entry_Budget**, **Checks_Folder**: As defined in the song-shelf, the-program and scene-variations specs. The Checks_Folder here is `.kiro/specs/song-endings/checks/`.
- **Project**, **Project_File**, **Song**, **Section**, **Scene**, **Chord**, **Synth_Part**, **Patch**, **Pad_Bank**, **Track**, **Track_Id**, **Bounce**, **Stem_Bounce**, **Provenance_File**, **Starter**, **Starter_Form**, **Live_Region**, **Mini_Player**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**, **Design_Tokens**, **Frozen_Reference**, **Default_Mix**, **Song_Player**: As defined in the song-builder, the-program, first-visit, song-form-polish, song-shelf and mixing-desk specs.
- **Melody_Part**: The Synth_Part that `melodyPartIndex` picks in a Scene, as in the scene-variations spec.
- **MELODY_RANGE**: The constant `{ min: 60, max: 84 }` in `src/app/audio/starter.ts`.
- **Key_Set**: The pitches in key for a Song: the pitch classes of `scaleRows` for the record's key, or the fixed C major set when the record has no key.
- **Intro**: One of the Song's start choices, with its parameters: `none`, `count-in`, `pickup` or `fade-in`.
- **Ending**: One of the Song's end choices, with its parameters: `none`, `hold`, `ritardando`, `hold-ritardando`, `fade` or `cold`.
- **Ends**: The pair of an Intro and an Ending.
- **Default_Ends**: The Ends of `none` and `none`.
- **Ends_Plan**: The pure result of `planEnds` in `src/app/audio/songEnds.ts` for a Song, a tempo, an Intro, an Ending and the Song's Melody_Part. It holds the Lead_Time, the Tempo_Curve, the Tail_Time, the Gain_Curve, the Ends_Events and the total length. It uses no clock, no `Math.random`, no DOM and no I/O.
- **Lead_Time**: The seconds the Intro adds before Bar 1 of Section 1: the Count-in Bars at the Song tempo, or the Pickup beats at the Song tempo, or 0.
- **Tail_Time**: The seconds the Ending adds after the last Bar: the Hold_Beats at the Hold tempo, or one beat at the Song tempo for a Cold ending, or 0.
- **Hold_Beats**: The length of the fermata, 1 to 4 whole beats.
- **Hold_Tempo**: The end tempo of the Ritardando when the Ending is `hold-ritardando`, else the Song tempo.
- **Ritardando_Bars**: The number of last Bars that slow, 1 to 4 whole Bars.
- **End_Percent**: The Ritardando end tempo as a whole percent of the Song tempo, 50 to 95.
- **Tempo_Curve**: The tempo, in beats per minute, at each beat position inside the Ritardando_Bars. It is continuous, starts at the Song tempo, ends at Song tempo times End_Percent, and is not clamped to the 60 to 180 range of the tempo control.
- **Fade_Bars**: The number of last Bars the master fades out over, 2 to 8 whole Bars.
- **Fade_In_Bars**: The number of first Bars the master fades in over, 1 to 4 whole Bars.
- **Gain_Curve**: The master gain, 0 to 1, at each time of the full mix. It is 1 everywhere unless a Fade or a Fade in is set.
- **Count_In_Bars**: 1 or 2 whole Bars.
- **Count_In_Sound**: One of `sticks`, `woodblock` or `roll`. Each is synthesized from the existing drum kit and synth engines.
- **Pickup_Beats**: The length of the Pickup, 1 to 3 whole beats.
- **Pickup_Notes**: The notes the Melody_Part plays in the Pickup_Beats before Bar 1, taken from the pitches of the Melody_Part's first notes.
- **Hold_End**: How a Hold finishes: `cymbal` (a short cymbal) or `roll` (a short rolled chord on the Song's Synth_Parts).
- **Ends_Events**: The list of timed sounds the Ends_Plan asks for: Count-in ticks, Pickup_Notes, the held Chord, the Hold_End, and the Cold ending's Band_Hit.
- **Band_Hit**: The one hit of a Cold ending: the last Chord struck once by the Song's Synth_Parts together with one kick-and-cymbal hit from the drum kit.
- **Ends_Controls**: The "Intro" control before the first Section column and the "Ending" control after the last Section column of the Program grid.
- **Ends_Module**: `src/app/audio/songEnds.ts` and the Ends_Controls code, all loaded only in the Seance_Chunk.
- **Live_Render**: The test render that drives the same node builders the live table uses, on the stand-in audio context, as in song-form-polish.
- **Bounce_Render**: The output of `bounce()` for a Song target.
- **Check_Script**: A browser script under `scripts/`, run on the Dev_Server only.

## Requirements

### Requirement 1: The Ends model and its ranges

**User Story:** As a producer, I want a small, bounded set of choices for how a song starts and ends, so that every choice has a clear meaning and a safe range.

#### Acceptance Criteria

1. THE Ends_Module SHALL define the Intro as one of `none`, `count-in` (Count_In_Bars 1 or 2 and a Count_In_Sound), `pickup` (Pickup_Beats 1 to 3) or `fade-in` (Fade_In_Bars 1 to 4).
2. THE Ends_Module SHALL define the Ending as one of `none`, `hold` (Hold_Beats 1 to 4 and a Hold_End), `ritardando` (Ritardando_Bars 1 to 4 and an End_Percent 50 to 95), `hold-ritardando` (both sets of parameters), `fade` (Fade_Bars 2 to 8) or `cold`.
3. THE Ends_Module SHALL use these defaults when a kind is chosen: Count_In_Bars 1, Count_In_Sound `sticks`, Pickup_Beats 2, Fade_In_Bars 2, Hold_Beats 2, Hold_End `cymbal`, Ritardando_Bars 2, End_Percent 80 and Fade_Bars 4.
4. THE Ends_Module SHALL treat every parameter as a whole number, and SHALL refuse a value outside its range instead of clamping it, except in criterion 5.
5. IF the Song has fewer Bars than the chosen Ritardando_Bars, Fade_Bars or Fade_In_Bars, THEN THE Ends_Plan SHALL use the Song's total Bars for that span.
6. THE Ends_Plan SHALL be a pure, deterministic function of the Song, the tempo, the Ends and the Melody_Part, with no clock and no `Math.random` call, so that equal inputs give equal results.
7. WHERE the Song has no Melody_Part, THE Ends_Controls SHALL not offer `pickup`, and THE Ends_Plan SHALL treat a stored `pickup` as `none`.
8. WHERE the last Scene of the Song has no Synth_Part, THE Ends_Controls SHALL not offer the Hold_End `roll`, and THE Ends_Plan SHALL use `cymbal` for a stored `roll`.
9. THE Ends_Plan SHALL never change the Song's Sections, Scenes or Bars, and SHALL never count the Intro or the Ending against `MAX_SECTIONS` or `MAX_TOTAL_BARS`.

### Requirement 2: The Hold ending

**User Story:** As a producer, I want the last chord to ring on a fermata after the band stops, so that the song ends on a held chord.

#### Acceptance Criteria

1. WHEN the Ending is `hold`, THE Ends_Plan SHALL start the Hold on the downbeat after the last Bar of the last Section, and SHALL set the Tail_Time to Hold_Beats times 60 divided by the Hold_Tempo.
2. WHILE the Hold sounds, THE Song_Player and THE Bounce SHALL silence every Track at the Hold downbeat, except the held Chord and the Hold_End.
3. THE Ends_Plan SHALL strike the last Chord of the last Section once on the Hold downbeat on the Song's Synth_Parts, and SHALL hold it for the Hold_Beats.
4. WHEN the Hold_End is `cymbal`, THE Ends_Plan SHALL add one synthesized cymbal hit that ends the Hold at the end of the Tail_Time.
5. WHEN the Hold_End is `roll`, THE Ends_Plan SHALL add one short rolled chord on the Song's Synth_Parts that ends the Hold at the end of the Tail_Time.
6. WHERE the last Scene has no Synth_Part, THE Ends_Plan SHALL add the cymbal alone for the Hold, and the Tail_Time SHALL stay the same.
7. THE Ends_Plan SHALL end every sound of the Hold by the end of the Tail_Time, so that the Bounce ends in silence.
8. WHEN the Ending is `hold-ritardando`, THE Ends_Plan SHALL apply Requirement 3 to the last Bars and then this Requirement, with the Hold_Tempo equal to the End_Percent of the Song tempo.

### Requirement 3: The Ritardando ending

**User Story:** As a producer, I want the last bars to slow down smoothly, so that the song eases to a stop.

#### Acceptance Criteria

1. WHEN the Ending is `ritardando` or `hold-ritardando`, THE Ends_Plan SHALL slow the last Ritardando_Bars of the Song along the Tempo_Curve.
2. THE Tempo_Curve SHALL start at the Song tempo at the first beat of the Ritardando_Bars and SHALL end at the Song tempo times End_Percent divided by 100 at the end of the last Bar.
3. THE Tempo_Curve SHALL be non-increasing, and the tempo change between two consecutive beats SHALL not exceed twice the mean change per beat, so that the slowing is smooth.
4. THE Ends_Plan SHALL derive the seconds of each beat inside the Ritardando_Bars from the Tempo_Curve, by one function used for every Track, so that the drums, the pads, the Synth_Parts, the stems and the transitions stay on the same beats.
5. THE Ends_Plan SHALL leave the Song tempo, the displayed tempo value and the Bars before the Ritardando_Bars unchanged.
6. WHILE the Song_Player plays the Ritardando_Bars, THE Song_Player SHALL follow the Ends_Plan's Tempo_Curve without writing it to the tempo control.
7. THE Tempo_Curve SHALL not be clamped to the range 60 to 180 of the tempo control.
8. WHERE a Section override puts a Transition in the last Bars, THE Ends_Plan SHALL place it on the Tempo_Curve's beats.

### Requirement 4: The Fade ending

**User Story:** As a producer, I want the song to fade out over its last bars, so that it can end like a record that fades.

#### Acceptance Criteria

1. WHEN the Ending is `fade`, THE Ends_Plan SHALL set the Gain_Curve to fall over the last Fade_Bars of the Song.
2. THE Gain_Curve SHALL be 1 at the first beat of the Fade_Bars, non-increasing across the Fade_Bars, and exactly 0 at the end of the last Bar.
3. THE Ends_Plan SHALL add no Tail_Time for a Fade, so that the total length of a Song with a Fade equals the length of the Song without it.
4. THE Gain_Curve SHALL be one value per time for the live table and the Bounce.
5. THE Bounce SHALL apply the Gain_Curve to the full mix only, and THE Stem_Bounce SHALL not apply it (Requirement 10).
6. THE Gain_Curve SHALL have no step larger than 0.05 between two samples taken every 10 milliseconds.

### Requirement 5: The Cold ending

**User Story:** As a producer, I want the song to stop on one hit, so that it ends sharply like a tape cut.

#### Acceptance Criteria

1. WHEN the Ending is `cold`, THE Ends_Plan SHALL place the Band_Hit on the downbeat after the last Bar, and SHALL set the Tail_Time to one beat at the Song tempo.
2. THE Ends_Plan SHALL silence every Track at that downbeat except the Band_Hit.
3. THE Ends_Plan SHALL end the Band_Hit's sound by the end of the Tail_Time.
4. WHERE the last Scene has no Synth_Part, THE Band_Hit SHALL be the drum kit hit alone.

### Requirement 6: The Count-in intro

**User Story:** As a producer, I want one or two bars of counted beats before the song, so that the song starts on a count.

#### Acceptance Criteria

1. WHEN the Intro is `count-in` and the Song starts from the top of Section 1, THE Ends_Plan SHALL set the Lead_Time to Count_In_Bars times four beats at the Song tempo, and SHALL place Bar 1 of Section 1 after the Lead_Time.
2. THE Ends_Plan SHALL place one tick of the Count_In_Sound on every beat of the Count-in, with beat one of each Bar louder than the other beats.
3. THE Ends_Plan SHALL make each Count_In_Sound only from the existing synthesized drum kit and synth engines.
4. WHILE the Count-in sounds, THE Song_Player and THE Bounce SHALL play no Section Track.
5. THE Count-in SHALL stay at the Song tempo, whatever the Ending is.

### Requirement 7: The Pickup intro

**User Story:** As a producer, I want the melody to lead into bar one with a short pickup, so that the song starts the way a tune does.

#### Acceptance Criteria

1. WHEN the Intro is `pickup` and the Song starts from the top of Section 1, THE Ends_Plan SHALL set the Lead_Time to Pickup_Beats at the Song tempo, and SHALL place the Pickup_Notes inside those beats, before Bar 1.
2. THE Ends_Plan SHALL choose the Pickup_Notes only from the pitches of the first notes of the Melody_Part of Section 1's Scene, keeping only pitches whose pitch class is in the Key_Set.
3. THE Ends_Plan SHALL move each Pickup_Note by whole octaves, so that its pitch lies inside `MELODY_RANGE`.
4. IF the first notes of the Melody_Part hold no pitch in the Key_Set, THEN THE Ends_Plan SHALL treat the Pickup as `none`.
5. THE Ends_Plan SHALL end the last Pickup_Note on or before the downbeat of Bar 1, and SHALL place no Pickup_Note outside the Lead_Time.
6. THE Pickup SHALL sound on the Song's own Melody_Part patch and no other source.
7. WHILE the Pickup sounds, THE Song_Player and THE Bounce SHALL play no other Track.

### Requirement 8: The Fade in intro

**User Story:** As a producer, I want the song to rise from silence over its first bars, so that it starts like a record fading up.

#### Acceptance Criteria

1. WHEN the Intro is `fade-in`, THE Ends_Plan SHALL set the Gain_Curve to rise over the first Fade_In_Bars of the Song.
2. THE Gain_Curve SHALL be exactly 0 at the start of Bar 1, non-decreasing across the Fade_In_Bars, and 1 at the end of the last of those Bars.
3. THE Ends_Plan SHALL add no Lead_Time for a Fade in.
4. WHEN the Ending is `fade` and the Intro is `fade-in`, THE Gain_Curve SHALL be the product of the two curves.
5. THE Gain_Curve SHALL have no step larger than 0.05 between two samples taken every 10 milliseconds.

### Requirement 9: One plan for live play and Bounce

**User Story:** As a producer, I want what I hear on the table to be what I bounce, so that an intro and an ending sound the same live and in the file.

#### Acceptance Criteria

1. THE Song_Player and THE Bounce SHALL read the same `planEnds` result for the same Song, tempo, Ends and Melody_Part, and SHALL not compute the Tempo_Curve, the Gain_Curve, the Lead_Time or the Tail_Time by any other function.
2. THE total length of the Ends_Plan SHALL equal the Lead_Time plus the seconds of the Song's Bars along the Tempo_Curve plus the Tail_Time.
3. THE Bounce SHALL render a length of the total length in seconds times `BOUNCE_SAMPLE_RATE`, rounded up to a whole sample.
4. THE `bounceLimit` check SHALL count the total length, including the Lead_Time and the Tail_Time, against `BOUNCE_LIMIT_SECONDS`.
5. IF the total length is over 600 seconds, THEN THE Bounce dialog SHALL refuse the Bounce, and SHALL state the length including the Intro and the Ending and the limit.
6. THE Bounce dialog SHALL state the length of the Bounce including the Intro and the Ending, and SHALL name the Intro and the Ending that it includes.
7. FOR ALL Ends and Songs, the Live_Render of the Ends_Plan and the Bounce_Render SHALL differ by less than -60 dBFS RMS after one master-gain fit, and the Live_Render with the Ends_Events left out SHALL differ by more than -60 dBFS.
8. WHEN the Song is looped by "Loop section", THE Song_Player SHALL play no Intro and no Ending.
9. WHEN `playSong` starts from a Section other than Section 1, THE Song_Player SHALL play no Intro.
10. WHEN whole-Song playback reaches the end of the last Bar, THE Song_Player SHALL play the Ending, and SHALL stop after the Tail_Time.
11. WHEN the user stops the Song during the Intro or the Tail_Time, THE Song_Player SHALL silence every Ends_Event at once.
12. THE Bounce of a single Scene SHALL ignore the Ends, and SHALL equal the Frozen_Reference's Scene Bounce.

### Requirement 10: Stem Bounce

**User Story:** As a producer who exports stems, I want every stem to line up with the full mix, so that I can drop them into a session together.

#### Acceptance Criteria

1. THE Stem_Bounce SHALL use the Lead_Time, the Tempo_Curve and the Tail_Time of the same Ends_Plan as the Bounce for every stem file.
2. THE Stem_Bounce SHALL render every stem file with the same length in samples as the Bounce of the same Song.
3. THE Stem_Bounce SHALL not apply the Gain_Curve to any stem file, because a stem is raw material for a producer's own mix and a fade burned into it would remove the sound from the stem for good.
4. THE Bounce dialog SHALL state, when a Fade or a Fade in is set, that the fade is in the full mix and not in the stems.
5. THE Stem_Bounce SHALL place each Ends_Event in the file of the Track that makes it: Count-in ticks, the Hold_End `cymbal` and the Band_Hit's kit hit in the `drums` file; the Pickup_Notes in the Melody_Part's `part:<index>` file; the held Chord, the `roll` Hold_End and the Band_Hit's Chord in the files of the Synth_Parts that sound them.
6. WHEN a Song's Ends are not the Default_Ends, THE Stem_Bounce SHALL list the same skipped Tracks as it does for the Default_Ends of the same Song, except a Track that only an Ends_Event makes sound.
7. FOR ALL Songs and Ends, the sum of the stem files of a Stem_Bounce SHALL equal the Bounce within the tolerance the mixing-desk spec's P105 uses, when the Gain_Curve is 1 everywhere.
8. THE Provenance_File of a Bounce and of a Stem_Bounce SHALL equal, byte for byte, the Provenance_File of the same Song with the Default_Ends.

### Requirement 11: Nothing changes by default

**User Story:** As the owner, I want every song that has no intro and no ending to sound exactly as it does today, so that this feature cannot change old work.

#### Acceptance Criteria

1. WHEN the Ends are the Default_Ends, THE Ends_Plan SHALL have a Lead_Time of 0, a Tail_Time of 0, a Gain_Curve of 1 everywhere, a Tempo_Curve equal to the Song tempo everywhere and no Ends_Events.
2. WHEN the Ends are the Default_Ends, THE Bounce SHALL equal, byte for byte, the Frozen_Reference's Bounce for the same Project and inputs.
3. WHEN the Ends are the Default_Ends, THE Stem_Bounce SHALL equal, byte for byte, the Frozen_Reference's file for each Bounce_Track, and SHALL list the same skipped Tracks.
4. THE Bounce of each Scene SHALL equal, byte for byte, the Frozen_Reference's Bounce of that Scene, whatever the Ends are.
5. WHEN the Ends are the Default_Ends, THE live schedule SHALL equal today's: the same list of timed events from `scheduleSong`, the same Bar callbacks and the same tempo, with no added node in the live graph.
6. WHEN the user sets an Intro or an Ending and then sets both back to `none` (by the controls, by Undo or by loading a Project_File), THE Bounce, each Stem_Bounce file and each Scene Bounce SHALL equal the Frozen_Reference's byte for byte.
7. IF a Bounce or Stem_Bounce output with the Default_Ends differs from the Frozen_Reference by one byte, THEN THE test SHALL fail and SHALL report the file, the first differing byte offset and the Project it ran on.
8. THE implementation SHALL leave the Frozen_Reference, its fixtures, `frozen-manifest.json` and `bounce-goldens.json` unmodified.

### Requirement 12: Storage, schema version and migration

**User Story:** As a producer, I want my intro and ending to be saved with the song, so that they come back when I reload, switch songs or save a file.

#### Acceptance Criteria

1. THE Project_File SHALL store the Ends of the Active_Song in two fields, `intro` and `ending`, each an object with a `kind` and the parameters of that kind.
2. THE Ends_Module SHALL raise `PROJECT_SCHEMA_VERSION` from 4 to 5, because a version 4 table that reads a project with the new fields would drop them at its next save and the choice would be lost without a message, while a version 5 file makes a version 4 table refuse it with the existing "saved by a version this table does not understand" message, as version 4 did for the Mix.
3. THE Project validator SHALL accept versions 1, 2, 3, 4 and 5, and SHALL return a version 5 Project.
4. WHEN a Project of version 1 to 4 loads, THE migration SHALL return a version 5 Project with `intro` of `none` and `ending` of `none` and every other field equal to the loaded Project's field, so that nothing is lost.
5. THE Project validator SHALL refuse a version 5 Project whose `intro` or `ending` has an unknown kind, a missing parameter, a non-integer parameter or a parameter outside its range, with the reason `field-out-of-range`, and SHALL leave the Active_Song unchanged.
6. FOR ALL valid Projects, serializing and then validating SHALL return an equal Project (round trip), including the Ends.
7. THE Shelf_Index schema version, the Shelf_Song names and counters SHALL stay unchanged, and a Shelf_Song stored before this spec SHALL load with the Default_Ends.
8. THE Project_File SHALL stay within `MAX_PROJECT_BYTES` for a Song with the largest Ends.
9. WHEN the user changes the Ends, THE Seance_Table SHALL save the Active_Song through the same path as any other Song edit, and SHALL announce the new choice through the Live_Region, for example "Ending: Hold, 2 beats".
10. WHEN the user loads a Project_File or switches the Active_Song, THE Ends_Controls SHALL show the Ends of the newly loaded Project.

### Requirement 13: The Intro and Ending controls

**User Story:** As a producer, I want to set the intro and the ending where I arrange the song, so that I do not have to look for them.

#### Acceptance Criteria

1. THE Program_View SHALL show an "Intro" control before the first Section column of the Program grid and an "Ending" control after the last Section column.
2. THE "Intro" control SHALL offer None, Count-in, Pickup and Fade in, and THE "Ending" control SHALL offer None, Hold, Ritardando, Hold and Ritardando, Fade and Cold.
3. WHEN a kind is chosen, THE Ends_Controls SHALL show the parameter controls of that kind (for example "Hold length, beats", "End tempo, percent", "Fade length, bars", "Count-in bars", "Count-in sound", "Pickup length, beats") with the ranges of Requirement 1.
4. THE Ends_Controls SHALL show a one-line summary in text of the current choice, for example "Count-in, 2 bars, woodblock", and the added time in seconds, for example "adds 4.0 s".
5. WHILE the Intro sounds during playback, THE Program_View SHALL light the "Intro" cell as the playing cell, and WHILE the Tail_Time sounds, THE Program_View SHALL light the "Ending" cell.
6. WHILE the Song has no Section, THE Ends_Controls SHALL be disabled and SHALL say why in text.
7. WHEN a choice is not offered (Requirement 1.7, 1.8), THE Ends_Controls SHALL show it disabled with the reason in text, and SHALL not hide it.
8. THE Ends_Controls SHALL name the control and its value to a screen reader, for example "Ending, Hold, 2 beats", and SHALL report a pressed or selected state in text and in ARIA.
9. EVERY Ends control SHALL work from the keyboard alone, with a visible brass focus outline, a touch size of at least 44 by 44 px and a name.
10. WHEN a control changes the Ends, THE Program_View SHALL keep keyboard focus on that control.
11. THE Ends_Controls SHALL not play a sound by themselves, and no audio context SHALL start before the user presses play or a Preview button.
12. THE Ends_Controls SHALL sit inside the Program grid's own horizontal scroll, and SHALL keep the label column of the grid in view.

### Requirement 14: Takes choose an Intro and an Ending

**User Story:** As a producer who writes another take, I want the song to arrive with an intro and an ending that suit its form, so that each take is a finished song.

#### Acceptance Criteria

1. WHEN `buildStarter` runs with a Take_Number of 1, absent or invalid, THE Starter builder SHALL return a Starter with no `intro` and no `ending` field, and its serialization SHALL be byte-identical to the Legacy_Starter's for the same input.
2. THE Starter builder SHALL leave the draws from the existing PRNG, in their existing order, untouched for every Take.
3. WHEN `buildStarter` runs with a Take_Number of 2 or more, THE Starter builder SHALL choose the Intro and the Ending from a pure table keyed by the Starter_Form and the Take_Number only, with no clock and no `Math.random`.
4. FOR Starter_Form `blues`, THE table SHALL choose the Ending from `hold`, `hold-ritardando` and `cold`, and SHALL choose `hold` or `hold-ritardando` on at least half of Takes 2 to 9.
5. FOR Starter_Form `aaba`, THE table SHALL choose the Ending from `ritardando`, `hold-ritardando` and `hold`, and SHALL choose `ritardando` or `hold-ritardando` on at least half of Takes 2 to 9.
6. FOR Starter_Form `verse-chorus`, THE table SHALL choose the Ending from `fade`, `cold` and `ritardando`.
7. THE table SHALL choose the Intro from `none`, `count-in`, `pickup` and, for Starter_Form `verse-chorus` only, `fade-in`.
8. WHERE the Starter has no Melody_Part, THE table SHALL replace `pickup` with `count-in`.
9. WHEN a Take's Ending is `hold` or `hold-ritardando`, THE Starter builder SHALL give the last Bar of the last Section the Chord of degree 1, so that the held Chord is the tonic.
10. THE Starter builder SHALL choose, across Takes 2 to 9 of each Starter_Form, at least 2 different Endings and at least 2 different Intros.
11. THE Starter SHALL keep its Scenes, Patches, Pad_Banks and Sections independent of the Intro and the Ending, except the final Chord of criterion 9.
12. WHEN a Take is written into the Song_Shelf, THE Seance_Table SHALL store its Intro and Ending in the Shelf_Song's Project_File, and THE user SHALL be able to change them afterwards like any other Ends.
13. THE Take's Ends SHALL stay within the ranges of Requirement 1, and a Bounce of a Take at any tempo from 60 to 180 SHALL stay under the bounce limit including the Intro and the Ending.

### Requirement 15: Rights and provenance

**User Story:** As the owner, I want the intro and the ending to add no sound that is not already ours or the record's, so that the rights evidence stays true.

#### Acceptance Criteria

1. THE Ends_Plan SHALL add no audio source other than synthesized sticks, woodblock, roll ticks and cymbal from the existing drum kit and synth engines, and the Song's own Synth_Parts and Melody_Part.
2. THE Ends_Plan SHALL load no audio file, fetch no resource and decode no buffer.
3. THE Pickup SHALL use only the Melody_Part's own pitches and patch.
4. THE Provenance_File of a Bounce and Stem_Bounce SHALL be unchanged by the Ends (Requirement 10.8).
5. THE Ends_Module SHALL import nothing from `src/rights/` and SHALL touch nothing under `src/rights/` or `tests/rights/`.
6. THE Ends_Module SHALL write no slur, no artist photo reference and no label logo reference in any name, comment, message or fixture.

### Requirement 16: Look and access

**User Story:** As a producer on any screen and any input, I want the new controls to look like the rest of the table and work for everyone.

#### Acceptance Criteria

1. THE Ends_Controls SHALL use only Design_Tokens from `src/app/styles/tokens.css`, with the dance-card and Program grid motifs of the Look v2 design language (paper-like cells on `--surface-1`, `--surface-2` and `--surface-3`, `--line-brass` rules, `--parchment` text, `--amber` and `--amber-halo` for the playing cell), and SHALL add no colour literal outside the token file.
2. WHERE a width or height token is missing, THE implementation SHALL add the token to `tokens.css` first, as a multiple of 8 px, and SHALL add no other change to an existing token.
3. THE Ends_Controls SHALL meet WCAG 2.2 AA: at least 4.5:1 for text and 3:1 for icons, focus indicators and control boundaries, on every Design_Token pair they use.
4. THE Ends_Controls SHALL work at 360 x 780, 768 x 1024 and 1280 x 800, with every control at least 44 by 44 px at 360 wide.
5. WHEN the Ends change, THE Program_View SHALL move no other element, so that the cumulative layout shift measured by the Check_Script around the change is 0.
6. THE Ends_Controls SHALL reserve a fixed width for the "Intro" and the "Ending" cells, so that a longer summary text is cut with an ellipsis and keeps its full text in its accessible name.
7. WHILE `prefers-reduced-motion: reduce` is set, THE Ends_Controls SHALL add no movement, and the playing cell SHALL change by colour and text only.
8. THE Ends_Controls SHALL add no light theme rule and no `prefers-color-scheme: light` rule.
9. THE interface text SHALL use plain words: "Intro", "Ending", "Hold", "Ritardando", "Fade", "Cold", "Count-in", "Pickup", "Fade in", and SHALL write the rights text, where shown, as the design language does.

### Requirement 17: Bundle, size and dependencies

**User Story:** As the owner, I want the first load to stay as fast as it is, so that the shop opens as quickly as before.

#### Acceptance Criteria

1. THE App SHALL include the Ends_Module only in the Seance_Chunk, with no module of it reachable from the entry chunk through a static import, so that the built entry chunk contains none of its code.
2. THE App SHALL keep every Entry_Budget value unchanged from its value before this feature, and `npm run check:bundle` SHALL exit with code 0 against those unchanged values.
3. THE Check_Script `scripts/first-load-check.ts` SHALL run with `--label before` before any code change (task 0) and with `--label after` at the end, and `notes.md` SHALL record the transfer size in bytes and the load time in milliseconds for both, and SHALL show that the entry chunk is no larger after than before.
4. THE feature SHALL add zero entries to the dependencies and devDependencies of `package.json`, and `npm run check:licenses` SHALL exit with code 0 with no new package in its report.
5. WHEN the user sets or changes the Ends, THE Seance_Table SHALL make zero network requests and zero audio decode calls.
6. IF the Seance_Chunk fails to load, THEN THE App SHALL keep the shop floor and the turntable usable, show an error indication with a retry control, and keep the current screen state unchanged.

### Requirement 18: Property tests

**User Story:** As the owner, I want property tests on the pure plan, so that a change to the timing or the Takes cannot slip through.

#### Acceptance Criteria

1. THE tests SHALL add these properties as `tests/app/P<N>-<slug>.property.test.ts`, each with at least 100 generated cases, and SHALL report the seed and the shrunk counterexample on failure:
   - P120, default plan equals today's schedule: for all Songs, scenes, tempos and banks, the Ends_Plan of the Default_Ends has no Lead_Time, no Tail_Time, a Gain_Curve of 1 and a constant Tempo_Curve, and the live schedule equals `scheduleSong`'s output event for event.
   - P121, Ritardando tempo curve: for all Songs, tempos 60 to 180, Ritardando_Bars 1 to 4 and End_Percent 50 to 95, the Tempo_Curve is non-increasing, starts at the Song tempo, ends at the chosen end tempo and meets the smoothness bound of Requirement 3.3.
   - P122, Fade gains: for all Songs and Fade_Bars 2 to 8 and Fade_In_Bars 1 to 4, the fade-out Gain_Curve is non-increasing from 1 to exactly 0, the fade-in Gain_Curve is non-decreasing from exactly 0 to 1, and no step exceeds the bound of Requirement 4.6.
   - P123, total length: for all Songs, tempos and Ends, the total length equals the Lead_Time plus the Song's seconds along the Tempo_Curve plus the Tail_Time, and the rendered Bounce length in samples matches Requirement 9.3.
   - P124, Pickup: for all Melody_Parts, keys (including none) and Pickup_Beats 1 to 3, every Pickup_Note is in the Key_Set, inside `MELODY_RANGE`, inside the Lead_Time and made from a pitch of the Melody_Part's first notes.
   - P125, Takes are deterministic: for all Starter inputs and Take_Numbers, two calls to `buildStarter` with deep-cloned equal inputs give equal serializations, including the Intro and the Ending, and the choices follow Requirement 14's table.
   - P126, Take 1 is unchanged: for all Starter inputs, `buildStarter` with Take_Number 1 or none serializes byte for byte like the Legacy_Starter, and `starter-take1-golden.json` still matches. P89 stays green and unedited.
   - P127, storage and migration: for all valid Projects of versions 1 to 5, validating returns a version 5 Project; versions 1 to 4 get `none` and `none` with every other field equal; serializing and validating a version 5 Project returns an equal Project; damaged Ends fields are refused with `field-out-of-range`.
   - P128, stems line up: for all Songs and Ends, every stem file has the length in samples of the Bounce, the Gain_Curve is not applied to any stem file, and the sum of the stems equals the Bounce within P105's tolerance when the Gain_Curve is 1.
   - P129, Default_Ends equals the Frozen_Reference: for all generated Projects and Songs on the fixtures, the Bounce, each Stem_Bounce file and each Scene Bounce with the Default_Ends equal the Frozen_Reference's byte for byte, and so do those after the Ends are set and set back.
2. THE shared generators for Ends, Intros, Endings, Melody_Parts and Songs SHALL live in one file under `tests/app/`, and SHALL generate only values inside the ranges of Requirement 1, plus a separate generator of damaged values for P127.
3. THE tests SHALL include the Live_Render parity test of Requirement 9.7 with a Count-in, a Pickup, a Hold, a Ritardando, a Hold and Ritardando, a Fade, a Fade in and a Cold ending, each as one case.
4. THE tests SHALL check by a static scan that the Ends_Module imports nothing from `src/rights/`, that `songEnds.ts` imports nothing outside `src/app/audio/`, that no stylesheet or component outside `tokens.css` holds a colour literal, and that the entry chunk imports no Ends_Module code.
5. THE tests SHALL run against the stand-in contexts that the existing Engine tests use, with no real `AudioContext`.
6. THE tests SHALL keep scratch files in `%TEMP%`, SHALL not add files to `tests/rights/`, and SHALL write no slur in any fixture, name, comment or message.
7. IF a test of this spec needs a file in `tests/rights/`, THEN THE work SHALL stop and ask the owner, and SHALL leave that folder unchanged.

### Requirement 19: Checks, browser scenario and records

**User Story:** As the owner, I want the full checks, the browser scenario and a record of the results, so that I can trust the work without re-running it.

#### Acceptance Criteria

1. THE implementation SHALL run these checks in the foreground, one at a time and each alone, in this order: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, and SHALL pass them all with exit code 0.
2. IF any check in criterion 1 exits with a non-zero code, THEN THE implementation SHALL stop, SHALL record the failing command and its output in `notes.md`, SHALL fix the cause, and SHALL re-run the failed check and every check after it, in the same order.
3. THE implementation SHALL then run these browser checks against the Dev_Server on `http://localhost:5173`, each writing to its own subfolder of the Checks_Folder, never to an earlier spec's folder: `npx tsx scripts/check-browser.ts` into `check-browser/`, `npx tsx scripts/look-v2-shots.ts` into `look-v2-shots/`, `npx tsx scripts/first-visit-checks.ts` into `first-visit/`, `npx tsx scripts/check-guest-scenario.ts` into `guest-scenario/`, `npx tsx scripts/song-shelf-checks.ts` into `song-shelf/`, `npx tsx scripts/check-desk-scenario.ts` into `desk-scenario/`, `npx tsx scripts/scene-variations-checks.ts` into `scene-variations/`, `npx tsx scripts/first-load-check.ts --label after` into `first-load-check/`, and this spec's own `scripts/song-endings-checks.ts` into `song-endings/`.
4. IF any browser check exits with a non-zero code, THEN THE implementation SHALL record the failing script and its output in `notes.md`, SHALL fix the cause, and SHALL re-run that script until it exits with code 0.
5. THE implementation SHALL add a browser scenario, `scripts/song-endings-checks.ts`, that runs these steps in order and fails if any one does not hold:
   1. open the Check_Record, summon the spirits and build the starter song at a known tempo;
   2. bounce the Song with the Default_Ends and record its length in seconds and a hash of its WAV;
   3. set the Ending to Hold and Ritardando (Hold_Beats 2, Ritardando_Bars 2, End_Percent 80) and the Intro to a Count-in of 1 Bar of sticks;
   4. press play from the top, and check that the Intro cell lights, then the Section cells in order, then the Ending cell, and that the transport stops by itself after the Tail_Time;
   5. bounce the Song again, and check that the WAV is longer than the default by the Lead_Time plus the Ritardando's extra time plus the Tail_Time, each computed from the same formulas as the Ends_Plan, within 2 samples of rounding, and that the WAV is not silent;
   6. run the Stem_Bounce, and check that every stem file has the length of the full Bounce;
   7. reload the page, and check that the Ends are still set;
   8. set the Intro and the Ending back to None, bounce again, and check the WAV is byte-identical to the Default_Ends bounce of step 2;
   9. at each of the three Viewport_Sizes, take an element screenshot of the Program grid with the Ends_Controls, with a non-None Intro and Ending set, and check at each size that setting the Ending moves no other element (layout shift 0) and that the controls are reachable by keyboard.
6. THE scenario SHALL save screenshots at 1280 x 800, 768 x 1024 and 360 x 780 into `song-endings/` of the Checks_Folder.
7. THE scripts SHALL open only the `http://localhost:5173` origin, SHALL abort every request to any other origin, SHALL wait up to 5 seconds for the Dev_Server, and IF it does not answer, THEN THE implementation SHALL stop the browser checks, record that in `notes.md` and ask the owner. The exception is task 0, which records the problem and goes on.
8. THE implementation SHALL use only the Dev_Server the owner already runs, and SHALL not start one.
9. THE implementation SHALL run every command in PowerShell 7, in the foreground, one build at a time, SHALL use no `Start-Process` and no `Start-Sleep`, SHALL write no log file into the repository, SHALL make no git commit, SHALL add no dependency, SHALL keep scratch files in `%TEMP%` and not in `tests/`, and SHALL touch nothing under `src/rights/` or `tests/rights/`.
10. THE implementation SHALL write `.kiro/specs/song-endings/notes.md` with the pass or fail result and the exit code of every check, every deviation from this spec (or the word "none"), every assumption of the Introduction as it was kept or changed, the first-load numbers before (from task 0) and after, and the tasks ticked in `tasks.md`.
11. THE implementation SHALL run the first-load check with `--label before` as task 0, before any code change, into `first-load-check/` of the Checks_Folder, and IF the Dev_Server is unreachable, THEN THE implementation SHALL record that in `notes.md` and continue without stopping.
