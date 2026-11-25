# Requirements Document

## Introduction

The song-builder spec gave the Seance_Table scenes, spirit synths, a dance card and a bounce. A producer can now make a short song from one 1925 record, but three things hold the song back. The 8 pads are one slice of one phrase, so a record cannot become a played instrument. Arranging means reading a list of sections, so nobody can see which spirit plays where. A section has no key movement and no way into the next one. This spec adds "The Program": the pad banks, the chop tool, an arrangement grid, chords, transitions and a stem-by-stem bounce, plus a round of polish from the latest screenshots. It is built in eight steps, in this order:

1. Pad banks: any number of named banks of 16 pads, each pad with its own slice and settings.
2. Chop: slice a stretch of any lane into pads.
3. The Program: a grid of sections by tracks, with modes Listen, Play and Arrange.
4. A chord track, synth parts that follow chords, and three era forms.
5. Transitions between sections: fill, riser, drop and tape stop.
6. Polish: the melodic roll's opening octave, patch cards, bakelite knobs, and a sticky transport that never covers content.
7. Multitrack bounce: one WAV per track.
8. Browser checks and screenshots.

Facts that shape the work, read from the song-builder spec, its notes and screenshots, and the code:

- The Audio_Modules under `src/app/audio/` are pure: no `AudioContext`, DOM, I/O or clock. The purity test (`tests/app/audio/purity.test.ts`) scans every file there. The Engine under `src/app/engine/` is the only code that touches `AudioContext`, Tone, wavesurfer and the Stretcher. Screens live in `src/app/screens/SeanceTable/`.
- Today a Scene holds a Phrase_Selection and a Pad_Step_Row of 16 steps whose cells hold no pad or a pad from 1 to 8. The 8 pads are the 8 equal slices of the Phrase_Selection (`sliceSelection` in `chop.ts`), played by Pad_Keys `A S D F J K L ;`.
- A Section is `{ sceneIndex, bars, overrides? }`, and `overrides` holds `drumsOff`, `mutedParts` and `fill` (the Drum_Fill Seed). Project files carry `schemaVersion` 1. The Song holds at most 64 Sections and 256 Bars. Properties P35 to P49 are used (P49 is the bounce schedule honouring overrides); this spec numbers its properties from P50.
- The Bounce renders mono, 48 kHz, 24-bit WAV through the same code as live playback, uses only the Published_Stems that the Export_Offer lists as WAV, never the Reference_Lane, ends in a limiter and an attenuate-only final gain to -1 dBFS, and ships the Provenance_File fetched first (song-builder Requirement 11).
- The record's tempo map is one marker per beat, returned by the Catalog_API as `beats` with a `tempoBpm`. The record's key arrives as `musicalKey` (song-builder Requirement 1).
- The latest song-builder screenshots (`.kiro/specs/song-builder/checks/`) show that: the Upright bass part opens its melodic roll at C4 to B4 where its notes are an octave or more lower, so the line cannot be seen; the Patch_Browser rows are plain boxes with two buttons; the synth settings are number fields; and the sticky transport sits on top of the Synths panel in a full-page capture.
- The a11y scan of this project is the markup scanner at `tests/app/a11y/scan.ts`. There is no axe dependency and none is added.
- The owner-approved visual reference is `.kiro/specs/shop-redesign/look-v2/Program.dc.html`. Its inline styles are the values and its `renderVals()` data is made up. Every colour in it maps to a token in `src/app/styles/tokens.css`, and this spec names tokens only.

Out of scope: per-section tempo, recording pad or synth playing into the Program, audio effects beyond those named, stereo, sharing or cloud sync, songs that use more than one record, time-stretching or pitch-correcting slices, chord audio (the chord track makes no sound of its own), new rights logic, the audio pipeline, and any change to what is cleared, refused or exported. The P48 test timeout fix is done and is not part of this spec.

Property tests of this spec are numbered from P50 (P49 is the highest used, in song-builder). The design and tasks phases pick the exact numbers; the numbers below are the proposal.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Seance_Table**: The full-viewport workspace where Summon raises a record's stems as lanes.
- **Table_API**: The Engine's interface to the Seance_Table (`play`, `stop`, `setTempo`, `playPad`, `seek`, `beatPosition`, `getBuffers` and the song-builder additions).
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/`.
- **Engine**: The code under `src/app/engine/`.
- **Lane**, **Reference_Lane**, **Greyed_Lane**, **Phrase_Selection**, **Scene**, **Scene_Letter**, **Scene_Strip**, **Synth_Part**, **Roll_Note**, **Melodic_Roll**, **Patch**, **Patch_Browser**, **Record_Key**, **Snap_Mode**, **Song**, **Section**, **Section_Override**, **Drum_Fill**, **Seed**, **Bounce**, **Project**, **Project_File**, **Store**, **Live_Region**, **Export_Offer**, **Provenance_File**, **Mini_Player**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**, **Starter_Arrangement**, **Bar**, **Step**, **Session_Tempo**: As defined in the song-builder spec.
- **Pad_Bank**: A named, ordered set of exactly 16 Pads that belongs to the Project. Banks are shown by position as bank A, B, C and so on, and are referred to from Scenes by a stable bank id.
- **Bank_Name**: The text name of a Pad_Bank, 1 to 24 characters.
- **Bank_Tab**: The tab that selects a Pad_Bank in the Pad_Bank panel.
- **Current_Bank**: The Pad_Bank that the Pad_Keys play and the Pad_Step_Row picks from.
- **Pad**: One of the 16 positions of a Pad_Bank, holding no slice or one Pad_Slice with its Pad_Settings.
- **Pad_Slice**: The source Lane (any spirit or the Reference_Lane), a start and an end in seconds, with at least 10 ms between them.
- **Pad_Settings**: Per-Pad pitch, gain, attack, release, low-pass cutoff, warble, Pad_Mode, reverse and choke group.
- **Pad_Mode**: `one-shot`, `hold` or `loop`.
- **Choke_Group**: None, or a whole number from 1 to 4. A Pad that starts silences every sounding Pad of the same group.
- **Pad_Keys**: The 16 keys that play the Pads: `1 2 3 4 5 6 7 8` for Pads 1 to 8 and `A S D F J K L ;` for Pads 9 to 16.
- **Pad_Ref**: A Pad_Step_Row cell value: a Pad_Bank id and a Pad index from 0 to 15.
- **Chop_Panel**: The panel beside the Pad_Bank panel that slices a stretch of a Lane.
- **Stretch**: The chosen range of one Lane that the Chop_Panel slices, 80 ms or longer. It defaults to the Phrase_Selection.
- **Chop_Method**: One of `equal-8`, `equal-16`, `transients`, `beats` or `by-hand`.
- **Chop_Slice**: One slice produced by a Chop_Method: a start and an end in seconds.
- **Slice_Marker**: A draggable and keyboard-movable boundary between Chop_Slices in the Chop_Panel.
- **Zero_Crossing_Snap**: Moving a slice boundary to the nearest zero crossing of the decoded audio within 5 ms.
- **Mode**: One of Listen, Play or Arrange, chosen in the Mode_Bar.
- **Mode_Bar**: The tablist at the top of the Seance_Table that selects the Mode.
- **Program**: The arrangement grid. Its columns are the Song's Sections in order and its rows are Tracks.
- **Track**: One row of the Program: a spirit Lane, the Reference_Lane, the drums, a Pad_Bank or a Synth_Part slot. A Track has a stable Track_Id.
- **Track_Id**: `lane:<kind>`, `original`, `drums`, `bank:<bank id>` or `part:<index>` (index 0 to 3).
- **Cell**: The meeting of one Track and one Section in the Program.
- **Track_Mute**: A Track_Id stored with a Section, meaning the Track is off in that Section only. Stored in `overrides.trackMutes`, an extension of the Section_Override.
- **Track_Plan**: The pure result, for one Section and its Scene, of which Tracks play and what each plays, for each Bar.
- **Cell_State**: `on` (the Track plays in the Section), `off` (the Section mutes the Track), or `empty` (the Scene gives the Track nothing to play).
- **Section_Editor**: The panel below the Program that edits the selected Section.
- **Chord**: One of the 8 values `1` to `7` (the diatonic triad on that scale degree of the Record_Key) and `V7` (the dominant seventh on degree 5).
- **Chord_Row**: The row above the Program grid that shows one Chord for each Bar of the Song.
- **Section_Chords**: The list of Chords of a Section, one for each of its Bars.
- **Chord_Offset**: For a Chord, its root's distance from the tonic, in scale steps (for scale Snap_Mode) and in semitones (for chromatic Snap_Mode).
- **Follow_Chords**: A Synth_Part setting. WHERE on, the part's notes are shifted by the Chord_Offset of each Bar's Chord.
- **Form**: A preset that builds Sections and Chords: `twelve-bar-blues`, `aaba-32` or `verse-chorus`.
- **Transition**: One effect at the boundary after a Section: `fill`, `riser`, `drop` or `tape-stop`. A boundary holds at most one.
- **Transitions_Row**: The row under the Program grid that shows and sets each boundary's Transition.
- **Riser**: A swell over the last Bar of the Section before the boundary, from the record's own crackle or from a noise swell.
- **Drop**: A first Bar of the Section after the boundary in which only the voice spirit Lane plays.
- **Tape_Stop**: A fall of pitch and tempo to a stop over the last beat of the Section before the boundary.
- **Knob**: A bakelite round control with `role="slider"` for one numeric setting.
- **Knob_Scale**: The pure mapping between a setting's value and its Knob position, linear or logarithmic.
- **Patch_Card**: One Patch in the Patch_Browser, drawn as a card.
- **Transport_Bar**: The sticky bar at the top of the Seance_Table with play, tempo and volume.
- **Stem_Bounce**: The Bounce that renders one WAV for each Track, for the whole Song.
- **Bounce_Track**: A Track the Stem_Bounce renders: each spirit Lane the Export_Offer lists as WAV, the drums, each Pad_Bank that the Song plays, and each Synth_Part slot that the Song plays. The Reference_Lane is never a Bounce_Track.
- **Transitions_Track**: The extra Stem_Bounce file that holds the Risers of the Song, rendered WHERE the Song has any.
- **Zip_Writer**: A pure writer of an uncompressed ZIP archive, added only under Requirement 22.
- **Design_Tokens**: The custom properties of `src/app/styles/tokens.css`.

## Requirements

### Requirement 1: Pad banks

**User Story:** As a producer, I want many banks of 16 pads, so that one record can become several played instruments.

#### Acceptance Criteria

1. THE Project SHALL hold an ordered list of Pad_Banks, each with a stable id, a Bank_Name and exactly 16 Pads.
2. THE Project SHALL support at least 8 Pad_Banks, and at most 26, shown as bank A to bank Z by position.
3. WHEN the Project is new, THE Seance_Table SHALL create one Pad_Bank named "Bank A" with 16 empty Pads.
4. THE Pad_Bank panel SHALL show one Bank_Tab for each Pad_Bank inside a tablist that reports the selected tab to assistive technology, with the letter and the Bank_Name on each tab, and arrow keys moving between tabs.
5. THE Pad_Bank panel SHALL show the 16 Pads of the Current_Bank as bakelite pads, each with its Pad_Key letter, its Pad_Mode, a mini waveform of its Pad_Slice and its label, and a Pad with no Pad_Slice SHALL show as empty with the text "empty".
6. WHEN a Pad_Bank is selected, THE Seance_Table SHALL make it the Current_Bank and announce its letter and Bank_Name in the Live_Region.
7. WHEN the user presses "+ New bank" while the Project has 26 Pad_Banks, THE Seance_Table SHALL add nothing and SHALL show "A project holds 26 banks".
8. WHEN the user presses "+ New bank" while the Project has fewer than 26, THE Seance_Table SHALL add a Pad_Bank with 16 empty Pads at the end, named "Bank <letter>", select it and announce it.
9. WHEN the user renames a Pad_Bank, THE Seance_Table SHALL store the name trimmed of leading and trailing spaces, and SHALL refuse an empty name or a name over 24 characters with a message, keeping the old name.
10. WHEN the user presses "Duplicate" on a Pad_Bank, THE Seance_Table SHALL add a copy with a new id, named `<name> copy` (cut to 24 characters), directly after the source, with every Pad_Slice and Pad_Setting equal to the source, and select it.
11. WHEN the user presses "Delete" on a Pad_Bank, THE Seance_Table SHALL remove it, SHALL announce the removal and an "Undo", and SHALL show every Pad_Step_Row cell that referred to it as empty.
12. THE Seance_Table SHALL keep at least one Pad_Bank, and WHEN the user deletes the last Pad_Bank, THE Seance_Table SHALL replace it with one empty Pad_Bank named "Bank A".
13. WHEN the user presses "Undo" after a Pad_Bank delete, THE Seance_Table SHALL restore the Pad_Bank at its former position with its Pads, and SHALL restore the Pad_Step_Row cells that referred to it.
14. THE Seance_Table SHALL keep one single-level Undo for Pad_Bank deletes, fills and replacements, where a newer such action replaces the earlier Undo, and SHALL keep it separate from the Scene Undo and the Take Undo.
15. THE Audio_Modules SHALL provide pure functions to add, rename, duplicate, delete, restore and reorder Pad_Banks, and a property test (P51) SHALL check that for every sequence of operations the bank count stays from 1 to 26, every id is unique, every bank has exactly 16 Pads, every name is 1 to 24 characters, and a delete followed by its Undo returns an equal list.
16. THE Seance_Table SHALL render every Bank_Name as text and never as markup.

### Requirement 2: Playing the pads

**User Story:** As a producer, I want to play the current bank from my keyboard and switch banks without the mouse, so that I can play a record like a sampler.

#### Acceptance Criteria

1. WHEN a Pad_Key is pressed while the Pad_Bank panel is shown, THE Seance_Table SHALL play the Pad of that key in the Current_Bank, where the keys `1` to `8` play Pads 1 to 8 and `A S D F J K L ;` play Pads 9 to 16.
2. WHEN a Pad that holds no Pad_Slice is hit, THE Seance_Table SHALL play no audio and SHALL announce "Pad <n> is empty" at most once per second.
3. WHEN `Shift` and a digit from `1` to `8` are pressed, THE Seance_Table SHALL select the Pad_Bank in that position (bank A to bank H) WHERE it exists, and SHALL play no Pad.
4. WHEN `Shift` and a digit are pressed for a position with no Pad_Bank, THE Seance_Table SHALL change nothing and SHALL announce "No bank <letter>".
5. THE Seance_Table SHALL read the digit keys by key code, so that `Shift` and `1` selects bank A on every keyboard layout.
6. THE Seance_Table SHALL ignore Pad_Keys and bank keys typed in a text field, number field or select, SHALL ignore auto-repeat, and SHALL not act when Ctrl, Alt or Meta is held.
7. WHEN focus is inside the Pad_Step_Row, THE Seance_Table SHALL treat the digits `1` to `8` as the choice of Pad 1 to 8 of the Current_Bank for the focused Step, as the Pad_Step_Row does today, and SHALL not play a Pad from those keys.
8. WHILE the Mode is Listen, THE Seance_Table SHALL show no Pad_Bank panel and SHALL play no Pad from a Pad_Key.
9. WHEN a Pad is hit by key, click or touch, THE Seance_Table SHALL light the Pad's edge in `--glow-voice` and SHALL play the Pad within 10 ms of the event on the audio clock.
10. THE Pad_Bank panel SHALL show the text of the key map: the top row `1` to `8`, the home row `A S D F J K L ;`, and `Shift` plus a digit switching bank.
11. WHILE the Phrase_Selection is missing, THE Pad_Bank panel SHALL still play every Pad that holds a Pad_Slice.
12. THE Seance_Table SHALL let at most 16 Pad voices sound at once, and WHEN a 17th starts, THE Seance_Table SHALL release the oldest with a ramp of at least 10 ms.

### Requirement 3: Pad slices and pad settings

**User Story:** As a producer, I want each pad to hold its own slice and its own sound settings, so that a bank can mix bits from different spirits.

#### Acceptance Criteria

1. THE Pad SHALL hold a Pad_Slice (source Lane, start and end in seconds) and Pad_Settings, where the source Lane is any spirit the record has or the Reference_Lane.
2. THE Audio_Modules SHALL validate a Pad_Slice only WHEN the source Lane is a string, the start is a finite number from 0 up, the end is greater than the start by at least 0.010 s, and the end is at most 3600.
3. THE Pad_Settings SHALL be: pitch from -24 to +24 semitones, gain from -36 to +6 dB, attack from 3 to 2000 ms, release from 10 to 4000 ms, low-pass cutoff from 100 to 18000 Hz, warble from 0 to 100 percent, a Pad_Mode, reverse on or off, and a Choke_Group of none or 1 to 4.
4. THE default Pad_Settings SHALL be pitch 0, gain 0 dB, the attack and release that pad playback uses today, cutoff 18000 Hz, warble 0, `one-shot`, reverse off and no Choke_Group, so that a Pad with default settings sounds as a pad sounds today.
5. THE Pad SHALL play its slice at a pitch ratio of `2^(pitch / 12)`, apply the gain, an attack ramp and a release ramp, a low-pass filter at the cutoff, and a warble that follows the Sampler's warble curve (song-builder Requirement 4, criterion 8), where a warble of 0 percent SHALL add no pitch change.
6. WHILE the Pad_Mode is `one-shot`, THE Pad SHALL play its slice once to the end after a hit, ignoring the release of the key.
7. WHILE the Pad_Mode is `hold`, THE Pad SHALL play its slice while the Pad_Key, pointer or touch is held and SHALL release it with the release ramp when the hold ends or the slice ends.
8. WHILE the Pad_Mode is `loop`, THE Pad SHALL repeat its slice while the Pad_Key, pointer or touch is held, with a crossfade of at most 10 ms at the loop point, and SHALL release it with the release ramp when the hold ends.
9. WHERE reverse is on, THE Pad SHALL play the slice from its end to its start, with the same attack and release ramps.
10. WHEN a Pad with a Choke_Group starts, THE Seance_Table SHALL release every sounding Pad of the same Choke_Group, in any Pad_Bank, with a ramp of at least 10 ms.
11. WHEN the user opens a Pad, THE Pad_Bank panel SHALL show its label, its source Lane and times, and one Knob for each of pitch, gain, start, end, attack, release, filter and warble, plus toggles for each Pad_Mode, reverse and a choice of Choke_Group, each named with the Pad.
12. THE Pad_Bank panel SHALL show a Pad's label as text, defaulting to the source Lane name and the time (for example "voice 18.42 s"), editable to 1 to 24 characters, and never as markup.
13. WHEN the user changes a start or an end so that the slice would be shorter than 10 ms or fall outside the source's length, THE Pad_Bank panel SHALL keep the old value and show the reason.
14. WHEN a Pad_Setting is changed, THE Seance_Table SHALL apply it to the next hit and SHALL not click or restart a Pad that is sounding.
15. THE Audio_Modules SHALL provide pure functions for the Pad's voice parameters (pitch ratio, gain, ramp times, filter, warble curve, loop and reverse flags) with no Web Audio call, and the Engine SHALL build its nodes from those parameters for both live and offline playback.
16. A property test (P63) SHALL check, over generated Pad_Settings and hit sequences, that the pure voice plan returns only finite numbers, that every attack is at least 3 ms and every release at least 10 ms, and that after a hit of a Pad in Choke_Group g every earlier sounding Pad of group g is released within 10 ms.

### Requirement 4: Filling pads

**User Story:** As a producer, I want to drag a selection from any lane onto a pad, so that I can fill a bank by ear.

#### Acceptance Criteria

1. WHEN the user drags a selection from any Lane (the Phrase_Selection handle or a new drag on the Lane) onto a Pad, THE Pad_Bank panel SHALL set that Pad's Pad_Slice to the Lane and the selected start and end, keeping the Pad_Settings, and SHALL announce "Pad <n> filled from <Lane> <start> to <end> seconds".
2. THE Pad_Bank panel SHALL offer the same action without a pointer: a "Fill from selection" button on each Pad, named with the Pad, that sets the Pad_Slice from the current Lane selection.
3. WHILE no selection of at least 80 ms exists, THE Pad_Bank panel SHALL show "Fill from selection" disabled with its name unchanged and the description "Pick a stretch of a lane first."
4. WHEN a drag ends on a Pad that already holds a Pad_Slice, THE Pad_Bank panel SHALL replace the slice and announce the replacement.
5. THE Pad_Bank panel SHALL offer "Clear pad" for a Pad, and WHEN used, SHALL leave the Pad empty with default Pad_Settings and announce it.
6. WHEN the user starts a drag, THE Pad_Bank panel SHALL show each Pad as a drop target with a visible outline in `--glow-voice`, and a drop outside any Pad SHALL change nothing.
7. WHEN the user presses a Pad's "Preview" button, THE Seance_Table SHALL play the Pad as a one-shot with its Pad_Settings and no other effect on the Project.
8. WHEN a Pad is filled from a Lane that is a Greyed_Lane, THE Pad_Bank panel SHALL refuse with the message "That spirit didn't come through cleanly" and change nothing.

### Requirement 5: Pad banks in Projects and Scenes

**User Story:** As a producer, I want banks to belong to the project and scenes to use them, so that every scene can play any pad of any bank.

#### Acceptance Criteria

1. THE Pad_Step_Row of a Scene SHALL hold, for each of its 16 Steps, no Pad or one Pad_Ref (a Pad_Bank id and a Pad index from 0 to 15).
2. WHEN the user selects a Step of the Pad_Step_Row, THE Seance_Table SHALL offer the Pads of the Current_Bank and a choice of Pad_Bank, and SHALL show each filled Step with the Pad_Bank letter and the Pad_Key letter.
3. WHILE the table plays, THE Seance_Table SHALL fire the Pad of each Step's Pad_Ref with its Pad_Settings, within 10 ms of the Step's time, and SHALL play nothing for a Pad_Ref that points at an empty Pad or a missing Pad_Bank.
4. WHEN recording is armed and a Pad is hit, THE Seance_Table SHALL write the Pad_Ref of the Current_Bank and that Pad to the nearest Step, as the song-builder rules for recording say.
5. THE Project SHALL hold the Pad_Banks, and THE Project_File SHALL carry them as `banks`, with `schemaVersion` 2.
6. WHEN the user applies a Scene, THE Seance_Table SHALL leave the Pad_Banks as they are, and WHEN the user clears, duplicates or deletes a Scene, THE Seance_Table SHALL leave the Pad_Banks unchanged.
7. THE Project validator SHALL accept `schemaVersion` 1 and 2, SHALL refuse any other version, and SHALL refuse a Pad_Step_Row Pad_Ref whose Pad_Bank id is not in `banks`, a Pad index outside 0 to 15, a Pad_Setting outside its range and a Pad_Slice that fails Requirement 3, criterion 2.
8. THE Audio_Modules SHALL provide the Project validator, serializer and migration as pure functions, and a property test (P52) SHALL check that for every valid version 2 Project, serialising and then parsing returns an equal Project (round-trip), and that for every JSON value the validator returns a valid Project or a refusal and never throws.
9. THE largest valid Project (26 Pad_Banks of 16 filled Pads, 8 Scenes of 4 parts of 4 Bars, 64 Sections with Chords and Transitions) SHALL serialise to under 1 MB, and a test SHALL build it and check the size.
10. THE Starter_Arrangement SHALL build Pad_Banks from the record (Requirement 7), and the existing starter rules for Scenes, Song, Synth_Parts and announcements SHALL otherwise hold.
11. THE spec's work SHALL update an existing test only WHERE its subject changes by this spec (the number of Pads, the Pad_Step_Row cell type, the accepted `schemaVersion` values and the Pad_Keys), SHALL list each such test in the task notes, and SHALL leave every other existing test unchanged.

### Requirement 6: Migrating existing Projects

**User Story:** As a producer with saved work, I want my projects to load and sound exactly as before, so that the new pads cost me nothing.

#### Acceptance Criteria

1. WHEN a Project or Project_File with `schemaVersion` 1 is loaded, THE App SHALL migrate it in memory to version 2 and SHALL save version 2 on the next save.
2. THE migration SHALL create one Pad_Bank for each distinct Phrase_Selection (Lane kind, start and end) among the Scenes, in the order of first appearance by Scene slot, naming the first "Bank A" and the others "Bank B", "Bank C" and so on.
3. THE migration SHALL place the 8 slices of a Phrase_Selection, from `sliceSelection`, into Pads 9 to 16 of its Pad_Bank in order, so that each Slice keeps the Pad_Key it has today (`A S D F J K L ;`), SHALL give each Pad the default Pad_Settings, SHALL leave Pads 1 to 8 empty, and SHALL label each Pad with its key letter.
4. THE migration SHALL change each Pad_Step_Row cell that holds the number n (1 to 8) to the Pad_Ref of the Scene's Pad_Bank and Pad index 7 + n, and SHALL keep each empty cell empty.
5. WHERE a Scene has no Phrase_Selection and its Pad_Step_Row is not empty, THE migration SHALL point its cells at the first Pad_Bank, which plays nothing there, as today.
6. THE migration SHALL create at most 8 Pad_Banks, because a Project holds at most 8 Scenes, and so stays inside the limit of 26.
7. THE migration SHALL give each existing Synth_Part Follow_Chords on WHERE its Patch's engine is `upright-bass` and off otherwise, and SHALL give each Section no Chords and no Track_Mutes, so that a migrated Project plays the same notes as before.
8. THE migration SHALL keep every Sampler Patch's source (the Phrase_Selection or a pad slice of it) resolving to the same audio as before.
9. THE migration SHALL not change any Song, Scene name, Lane state, Drum_Roll, Synth_Part, Patch or Section_Override, and SHALL not read a clock or random source.
10. A property test (P50) SHALL check, for every generated version 1 Project, that the migrated Project is valid, that for every Scene and every Step the Pad playback it describes (source Lane, start, end and Pad_Settings, resolved through the Pad_Ref) equals the pad playback of the version 1 Project (lossless), that the migrated Project's Song, Scenes' other fields and Patches equal the originals, and that migrating a version 2 Project returns it unchanged (idempotence).
11. IF a stored Project cannot be migrated, THEN THE App SHALL set it aside as the song-builder rules say (`gramophantom.setaside.<record id>`), SHALL start fresh and SHALL show the notice.
12. THE test suite SHALL include a version 1 fixture Project and Project_File, taken from the song-builder starter, and SHALL check that each loads, migrates and plays the same events in the offline schedule as the version 1 code path gave.

### Requirement 7: The starter builds banks

**User Story:** As a first-time producer, I want a starter to hand me banks made from the record, so that I can play the record's voice and band on the pads at once.

#### Acceptance Criteria

1. WHEN a starter is built, THE App SHALL also build Pad_Banks from the record's own Lanes, as pure data from the record's stem list and slice lists, where the slice lists come from the pure transient function applied by the App to the decoded buffers.
2. THE starter SHALL build bank A "Voice phrases" from the voice Lane (up to 16 transient slices), bank B "Band hits" from the band Lane (up to 16), and bank C from the most prominent instrument Lane, named "<Instrument> licks", WHERE those Lanes exist and are not Greyed_Lanes.
3. THE starter SHALL pick the most prominent instrument as the published instrument stem with the highest RMS level over its length, with ties going to the earlier kind name in alphabetical order, and SHALL build no bank C WHERE the record has no published instrument stem.
4. THE starter SHALL slice over the Phrase_Selection WHERE one exists, and otherwise over the first 10 seconds of the Lane, and SHALL fall back to 16 equal slices of that stretch WHERE the buffer has not been decoded.
5. THE starter SHALL name the banks from the Lane names and the instrument name, and SHALL not use a performer's name in a Bank_Name.
6. THE starter SHALL set the Pad_Step_Row of Scene A to Pads of bank A and SHALL set the Pad_Mode of the band-hit Pads to `one-shot` and of the longest voice Pad to `hold`.
7. THE starter's Pad_Banks SHALL be a pure function of its inputs, with no clock and no random call, and a property test (P55) SHALL check determinism, that every Pad_Slice lies inside its source Lane's length, every bank has 16 Pads and at most 16 are filled, and that a Greyed_Lane contributes no bank.
8. WHEN the starter replaces the Project's content, THE App SHALL keep the earlier Pad_Banks in the starter's Undo.

### Requirement 8: The Chop panel

**User Story:** As a producer, I want to slice a stretch of a lane into pads by transients, beats or by hand, so that I do not have to find every hit by ear.

#### Acceptance Criteria

1. THE Seance_Table SHALL show the Chop_Panel beside the Pad_Bank panel, with the Stretch's Lane and times as text, a waveform of the Stretch, the Slice_Markers numbered over it, a choice of Chop_Method, and the buttons "Fill bank <letter> from <n>" and "Add as new bank".
2. THE Chop_Panel SHALL default the Stretch to the current Phrase_Selection, and SHALL let the user pick the Lane from a labelled select and the start and end from number fields, or by dragging on any Lane.
3. WHILE the Stretch is missing or shorter than 80 ms, THE Chop_Panel SHALL show "Pick a stretch of a lane first" and SHALL disable its action buttons with their names unchanged.
4. WHEN the user chooses `equal-8` or `equal-16`, THE Chop_Panel SHALL place 8 or 16 slices of equal length across the Stretch.
5. WHEN the user chooses `transients`, THE Chop_Panel SHALL place slices at the onsets that the pure onset function finds in the decoded buffer of the Lane within the Stretch.
6. WHEN the user chooses `beats`, THE Chop_Panel SHALL place a slice boundary at each beat marker of the record's tempo map inside the Stretch, using every beat WHERE that gives at most 16 slices and otherwise every 2nd, 4th or 8th beat, whichever is the first to give at most 16.
7. IF the Stretch holds fewer than 2 beat markers, THEN THE Chop_Panel SHALL place no slice and SHALL show "No beats in this stretch".
8. IF `transients` finds no onset, THEN THE Chop_Panel SHALL place no slice and SHALL show "No transients found here. Try Equal 8."
9. WHEN the user chooses `by-hand`, THE Chop_Panel SHALL keep the current Slice_Markers and let the user move, add and remove them.
10. THE Chop_Panel SHALL let the user drag a Slice_Marker by pointer and SHALL give each Slice_Marker a role of slider named "Slice marker <n> at <time> seconds", where the arrow keys move it by 10 ms, `Shift` and an arrow by 1 ms, and `Home` and `End` to its neighbours' limits, and SHALL refuse a move that would leave a slice shorter than 30 ms.
11. THE Chop_Panel SHALL offer "Add marker" and "Remove marker" buttons, and the keys `Insert` and `Delete` for the focused marker or the playhead, each announcing the new slice count, and SHALL hold at most 16 slices.
12. THE Chop_Panel SHALL offer "Preview slice <n>", playing slice n once, and a preview SHALL create an audio context only after the press.
13. THE Chop_Panel SHALL show a "Snap to zero crossings" toggle, on by default, that reports its pressed state.
14. THE Chop_Panel SHALL stay usable while the table plays, and a change of the Stretch SHALL not change playback.

### Requirement 9: Slicing functions

**User Story:** As a producer, I want slices that are clean and predictable, so that a pad never clicks or starts mid-air.

#### Acceptance Criteria

1. THE Audio_Modules SHALL provide a pure onset function of the decoded samples, the sample rate, the Stretch and a maximum count, with no Web Audio call, that returns Chop_Slices.
2. FOR ALL inputs, THE onset function SHALL return slices ordered by start, each ending no later than the next starts (non-overlapping), each inside the Stretch, each at least 30 ms long, at most 16 in number, and the same result on a second call (determinism).
3. WHERE more than 16 onsets are found, THE onset function SHALL keep the 16 strongest and then order them by time.
4. THE onset function SHALL return no slice for silence and for a Stretch shorter than 80 ms, and SHALL never throw for an empty, constant or very short buffer.
5. THE Audio_Modules SHALL provide pure functions for `equal-8`, `equal-16`, `beats` and the by-hand edits that meet the same ordering, bounds, length and count rules as criterion 2 (with the length rule of 30 ms applying WHERE the Stretch is long enough).
6. THE Audio_Modules SHALL provide a pure Zero_Crossing_Snap function of the samples and the slices that moves each boundary to the nearest zero crossing within 5 ms, leaves a boundary with no zero crossing in range unchanged, and keeps the slices ordered, non-overlapping, inside the Stretch and at least 30 ms long.
7. A property test (P53) SHALL check criteria 2 to 4 for generated buffers (tones, noise bursts, silence and clicks) and Stretches, and a property test (P54) SHALL check criteria 5 and 6, including that Zero_Crossing_Snap moves no boundary by more than 5 ms, that a boundary it moves lands on a sample where the signal changes sign or is zero, and that applying it twice gives the same result (idempotence).
8. A unit test SHALL check the onset function against a synthetic buffer of clicks at known times, finding each within 10 ms, with no real record audio.

### Requirement 10: Writing slices to pads

**User Story:** As a producer, I want to put the slices into a bank in one press, so that a chopped phrase is playable straight away.

#### Acceptance Criteria

1. WHEN the user presses "Fill bank <letter> from <n>", THE Chop_Panel SHALL write Chop_Slice 1 to Pad n of the chosen Pad_Bank, slice 2 to Pad n+1, and so on, as Pad_Slices of the Stretch's Lane, with Zero_Crossing_Snap applied WHERE the toggle is on.
2. THE Chop_Panel SHALL let the user choose the Pad_Bank and the first Pad n (1 to 16), defaulting to the Current_Bank and Pad 1.
3. WHEN the slices would not fit from Pad n to Pad 16, THE Chop_Panel SHALL write those that fit and announce how many were left out.
4. WHEN a write replaces filled Pads, THE Chop_Panel SHALL keep their Pad_Settings, SHALL set only the Pad_Slice and the default label, and SHALL announce how many Pads were replaced, and the Pad_Bank Undo (Requirement 1, criterion 14) SHALL restore them.
5. WHEN the user presses "Add as new bank", THE Chop_Panel SHALL add a Pad_Bank named "<Lane> chops" (cut to 24 characters) with the slices in Pads 1 onward and default Pad_Settings, select it, and WHEN the Project has 26 Pad_Banks, SHALL add nothing and show "A project holds 26 banks".
6. WHEN no Chop_Slice exists, THE Chop_Panel SHALL disable both buttons, with names unchanged.
7. THE Chop_Panel SHALL announce each write in the Live_Region, in the form "Filled bank B from pad 1 with 8 slices".
8. THE Chop_Panel SHALL decode no audio of its own, and SHALL read the buffers that the Table_API's `getBuffers` returns, including the Reference_Lane's.
9. WHERE a Pad_Slice's source is the Reference_Lane, THE Pad_Bank panel SHALL mark the Pad with the text "original" so that the Bounce rule of Requirement 21, criterion 4 is visible.

### Requirement 11: Modes

**User Story:** As a producer, I want three clear modes for listening, playing and arranging, so that I see only what I need.

#### Acceptance Criteria

1. THE Seance_Table SHALL show a Mode_Bar at the top, a tablist named "Mode" with the tabs Listen, Play and Arrange, reporting the selected tab to assistive technology, with arrow keys moving between tabs.
2. WHILE the Mode is Listen, THE Seance_Table SHALL show the Transport_Bar and the Lanes with solo, mute, lock and volume, and SHALL show no desk panel.
3. WHILE the Mode is Play, THE Seance_Table SHALL show the Transport_Bar, the Scene_Strip, the Lanes and the desk (Pad_Bank panel, Chop_Panel, Drum roll with the Pad_Step_Row, Synths), so that every control of the song-builder desk stays reachable.
4. WHILE the Mode is Arrange, THE Seance_Table SHALL show the Transport_Bar, the Program above everything else, the Section_Editor below it, and the desk.
5. WHEN the page opens, THE Seance_Table SHALL select Play, and WHEN the user changes Mode, THE Seance_Table SHALL keep playback, the Phrase_Selection and every Project value unchanged and SHALL move focus to the Mode_Bar tab that was pressed.
6. THE Seance_Table SHALL keep the Mode for the session of the page, and SHALL not store it in the Project.
7. WHILE the viewport is narrower than 768 px, THE Seance_Table SHALL show the desk as the four tabs of the song-builder phone layout (Pads, Drum roll, Synths, Dance card) with the Pad_Bank panel and Chop_Panel under Pads, and SHALL keep the Mode_Bar usable at 360 px.
8. THE Mode_Bar tabs SHALL be at least 44 px high, and SHALL be named "Listen", "Play" and "Arrange".

### Requirement 12: The Program grid

**User Story:** As a producer, I want one grid that shows which spirit plays in which section, so that I arrange by looking, not by reading.

#### Acceptance Criteria

1. WHILE the Mode is Arrange, THE Program SHALL show one column for each Section in Song order and one row for each Track.
2. THE Program SHALL show these Tracks, in this order, each with its colour dot, name and kind (as text): each spirit Lane the record has (voice, band, instruments), the Reference_Lane named "original", the drums, each Pad_Bank by position, and each Synth_Part slot (0 to 3) that any Scene uses.
3. THE Program SHALL colour each Track's dot and cells with its glow token (the Lane's glow, `--glow-reference` for the original, `--amber` for the drums, the Pad_Bank's first-pad Lane glow, and the Synth_Part's engine accent), and SHALL name each Track in text, so colour never stands alone.
4. THE Program SHALL make each column as wide as its Bar count (flex proportion) with a minimum of 64 px, and SHALL scroll horizontally inside its own card WHERE the Song is wider than the card, so that the document never scrolls sideways.
5. THE Program SHALL keep the Track labels in a left column that stays in view while the columns scroll sideways.
6. THE Program SHALL show in each column header the Scene's name, the Bar count and the Scene label, as in the visual reference, with the text cut by an ellipsis WHERE it does not fit, and the full text in the header's accessible name.
7. THE Program SHALL show each Cell as `on`, `off` or `empty` with a mark other than colour (a wave for `on`, a flat line for `off`, a dashed outline for `empty`), and a Greyed_Lane's row SHALL show the hatched "didn't come through cleanly" row with no toggle.
8. THE Program SHALL hold, in its grid header, the buttons "Summon a starter" and "Add section", with the behaviour that the song-builder Dance_Card gives them (Requirement 19 and Requirement 10, criterion 2 there).
9. WHILE the Song has no Section, THE Program SHALL show "Add a section: pick a scene and how many bars." and the buttons "Summon a starter" and "Add section", and the Dance_Card's empty-state rules SHALL hold.
10. THE Program SHALL render every name as text and never as markup, and SHALL show a Section whose Scene was deleted as "empty scene" with a dashed `--withheld-edge`.
11. THE Program SHALL be a view on the Dance_Card's model: THE Song, the Section functions of `songTimeline.ts`, and the controls of song-builder Requirements 10, 18, 19 and 21 SHALL keep their behaviour, names and tests, and each of "Play song", "Stop", "Play from here", "Loop section", "Move up", "Move down", "Remove", the length field, "Options" and the Section_Override toggles SHALL stay reachable for the selected Section through the Section_Editor.
12. WHILE the Mode is Play, THE Seance_Table SHALL show the Dance_Card as the song-builder spec does.
13. THE Program SHALL use the tokens `--surface-1`, `--surface-2`, `--line`, `--line-brass`, `--line-control`, `--parchment*`, `--amber*`, `--withheld-*` and the glow tokens, and no colour literal.

### Requirement 13: Editing the Program

**User Story:** As a producer, I want to click and key through the grid, so that I can arrange fast, with a pointer or without.

#### Acceptance Criteria

1. WHEN the user clicks a column header, THE Program SHALL select that Section, mark it with `aria-current` and a brass edge, and show it in the Section_Editor.
2. THE Section_Editor SHALL show for the selected Section: its position, a labelled select for its Scene, its length field (1 to 64), its Chords (Requirement 16), its Transition (Requirement 19), and the controls "Play from here", "Loop section", "Move up", "Move down" and "Remove", each named with the Section's position and Scene label.
3. WHEN the user clicks a Cell or presses Space or Enter on it, THE Program SHALL toggle the Track's Track_Mute for that Section, and SHALL announce "<Track>, section <n>, <Scene label>: on" or ": off".
4. THE Program SHALL give each Cell an accessible name of the form "<Track>, section <n>, <Scene label>", report its state (`aria-pressed` or an equivalent role state) and append "silent in this scene" WHERE its Cell_State is `empty`.
5. THE Program SHALL use a roving tabindex, WHERE the arrow keys move the focus to the neighbouring Cell, leave it unchanged at an edge, `Home` and `End` move to the first and last Cell of the row, and `Page Up` and `Page Down` to the first and last row, and the focused Cell SHALL scroll into view inside the card.
6. WHEN the user presses `Shift` and an arrow key on a Cell, THE Program SHALL move focus along the arrow but toggle nothing.
7. WHEN the user toggles a Cell whose Cell_State is `empty` because the Scene mutes or lacks the Track, THE Program SHALL toggle the Track_Mute as for any Cell and SHALL announce "<Track> is silent in scene <label>: change the scene to bring it in".
8. WHEN the user selects another Scene for a Section in the Section_Editor, THE Seance_Table SHALL keep the Section's Track_Mutes and Section_Override fields, and SHALL ignore Track_Mutes whose Track the new Scene lacks.
9. WHEN the user drags a column header to a new place, THE Program SHALL move the Section, as the Dance_Card does, and each Section SHALL keep its Track_Mutes, Chords and Transition.
10. THE Program SHALL announce each change once, in the Live_Region within 1 second.
11. THE Program SHALL give every control a target of at least 44 x 44 px, with a visible focus (brass outline, 3 to 1 contrast), at all Viewport_Sizes.
12. THE Program SHALL keep the Song at most 64 Sections and 256 Bars, with the refusals of song-builder Requirement 10.

### Requirement 14: Track mutes and the Track_Plan

**User Story:** As a producer, I want to turn a spirit off in one section without making a new scene, so that the song changes shape while the scenes stay the same.

#### Acceptance Criteria

1. THE Section_Override SHALL gain an optional field `trackMutes`, a list of unique Track_Ids, each of the forms in the glossary, in sorted order, with `drumsOff` and `mutedParts` staying as they are (the drums and Synth_Part mutes of a Section are those fields, and the Program reads and writes them for the `drums` and `part:<index>` Tracks).
2. THE Project validator SHALL refuse `trackMutes` that holds a non-string, an unknown form, a duplicate, or more than 128 entries, SHALL ignore a Track_Id that the Project lacks (a deleted Pad_Bank), and SHALL accept every Project saved before this spec, with no `trackMutes`.
3. THE App SHALL save a Section with no Track_Mutes and no other override with no `overrides` field.
4. THE Audio_Modules SHALL provide a pure Track_Plan function of a Section, its Scene, the Song position and the Project that gives, for each Bar, the drum Steps, the Synth_Part mutes, the Pad_Step_Row (empty WHERE the Pad_Banks' Track is muted), the Lane mutes and the Transitions' effects, and the song player and the Bounce schedule SHALL both take their events from it.
5. WHEN a Lane Track is muted for a Section, THE Seance_Table SHALL play no audio from that Lane in that Section, and SHALL apply the Scene's own mute and solo for Lanes that are not Track-muted, so that a Lane plays only WHEN the Scene lets it play and the Section does not mute it.
6. WHEN a `bank:<id>` Track is muted for a Section, THE Seance_Table SHALL fire no Pad of that Pad_Bank from the Pad_Step_Row in that Section.
7. WHEN the Reference_Lane's Track is muted for a Section, THE Seance_Table SHALL play no original audio in that Section.
8. WHEN a Section has no Track_Mutes, THE Track_Plan SHALL equal the plan of the song-builder rules (Requirement 21 there), and a test SHALL check it over generated Songs.
9. THE song player SHALL apply a Section's Track_Mutes at the Section's first Bar through the same boundary call that applies the Scene, with the live Scene override rule of song-builder Requirement 10, criterion 16 unchanged.
10. A property test (P56) SHALL check that for every Song with any valid Track_Mutes, the Bounce schedule's events for each Bar equal the Track_Plan's, that no event comes from a muted Track, that the Track_Mutes of a Section survive a move and a resize, and that the Project round-trips.

### Requirement 15: The playhead and the Program in playback

**User Story:** As a producer, I want to see the song move across the grid, so that I know where I am while arranging.

#### Acceptance Criteria

1. WHILE the Song plays and the Mode is Arrange, THE Program SHALL show a playhead that crosses the grid at the song position, within 50 ms of the audible position, using the Table_API's `beatPosition`.
2. WHILE the Song plays, THE Program SHALL mark the playing Section's header with `aria-current` and a lit edge in `--amber`.
3. WHERE the user prefers reduced motion, THE Program SHALL show the playhead position without easing or glow pulse, and SHALL replace any slide with a fade of at most 300 ms.
4. WHEN the Song reaches its end with no loop on, THE Program SHALL put the playhead at the start of the Song.
5. WHEN the playing Section moves out of the visible part of a horizontally scrolled grid, THE Program SHALL scroll the grid to keep it in view, unless the user scrolled the grid in the last 2 seconds.
6. WHEN the user clicks the Program's header at a Bar, THE Seance_Table SHALL not seek, and the Program SHALL keep "Play from here" as the way to start at a Section.
7. THE Program SHALL not add a second clock, and SHALL schedule nothing beyond what the transport already does.

### Requirement 16: The chord track

**User Story:** As a producer, I want to write one chord per bar in the record's key, so that the bass and other parts move with the song.

#### Acceptance Criteria

1. THE Section SHALL hold an optional list `chords` of Chords, with one entry for each of its Bars, and an absent list SHALL mean the Chord `1` on every Bar.
2. THE Seance_Table SHALL show the Chord_Row above the Program grid, with one cell for each Bar aligned with the Section columns, each cell showing the Chord's name in the Record_Key (for example `Cm`, `Fm`, `G7` for C minor, `C`, `F`, `G7` for C major) and its degree.
3. WHEN the user selects a Chord cell, THE Seance_Table SHALL offer the 8 Chords and set the cell to the choice, announcing "Section <n>, bar <b>: <chord>".
4. THE Chord_Row SHALL be operable from the keyboard, with the arrow keys moving between cells, the keys `1` to `7` setting the Chord of that degree on the focused cell, and the key `7` pressed with `Shift` setting `V7`.
5. THE Seance_Table SHALL name each Chord cell "Chord, section <n>, bar <b>: <chord>" and SHALL give each cell a target of at least 44 x 44 px.
6. WHEN a Section is resized to more Bars, THE Seance_Table SHALL fill the new Bars with the last Chord of the Section (or `1` WHERE it has none), and WHEN to fewer Bars, SHALL drop the Chords of the removed Bars.
7. WHEN a Section moves or is duplicated, THE Seance_Table SHALL keep its Chords.
8. THE Chord's name SHALL come from the Record_Key's scale: for a major key, degrees 1 to 7 are major, minor, minor, major, major, minor and diminished triads, and for a minor key (natural minor) degrees 1 to 7 are minor, diminished, major, minor, minor, major and major triads, and `V7` is the dominant seventh on degree 5 in both.
9. WHILE the record has no Record_Key, THE Chord_Row SHALL use C major as the key and SHALL show "No key known for this record, chords are in C".
10. THE Chord track SHALL make no sound on its own.
11. THE Audio_Modules SHALL provide the Chord names, the Chord_Offset and the scale tables as pure functions, and the Project validator SHALL refuse a `chords` list of the wrong length or with an unknown Chord, and SHALL accept every Project saved without `chords`.

### Requirement 17: Synth parts follow the chords

**User Story:** As a producer, I want the bass to move with the chords, so that the song has harmony without me rewriting the roll for each section.

#### Acceptance Criteria

1. THE Synth_Part SHALL gain a field `followChords` (boolean), default on for a part whose Patch's engine is `upright-bass` and off otherwise, shown as a toggle "Follow chords" that reports its pressed state.
2. THE Seance_Table SHALL treat the notes of a Roll as written relative to the tonic, so that a Roll with Follow_Chords off or a Chord `1` plays the notes as written.
3. WHILE Follow_Chords is on and the part is in scale Snap_Mode, THE Seance_Table SHALL shift each Roll_Note on each Bar by the Chord's Chord_Offset in scale steps of the Record_Key's scale, so that the shifted note lies on the scale, the notes of one Bar all move by the same number of scale steps, and octaves are kept.
4. WHILE Follow_Chords is on and the part is in chromatic Snap_Mode, THE Seance_Table SHALL shift each Roll_Note by the Chord's Chord_Offset in semitones, from the tonic to the Chord's root in the scale.
5. WHEN a Chord changes at a Bar line while a note is held, THE Seance_Table SHALL end the held note at the Bar line, with the release ramp of at least 10 ms, and SHALL play the following notes at their shifted pitch.
6. THE shift SHALL be a pure function of the note, the Chord, the Record_Key and the Snap_Mode, in `src/app/audio/`, and a note SHALL stay inside MIDI notes 0 to 127, WHERE a shifted note would leave that range, the function SHALL move it by an octave toward the range.
7. THE Melodic_Roll SHALL show the notes as written, SHALL not move them when the Chord changes, and SHALL show the part's Follow_Chords state.
8. THE Bounce SHALL apply the same shift through the same function as live playback.
9. A property test (P57) SHALL check, for every note from 0 to 127, every Record_Key, every Chord and a part in scale Snap_Mode, that the shifted note is a scale note and inside 0 to 127, that the Chord `1` returns the note unchanged (identity), and that shifting by Chord a and then by the inverse offset returns the note's scale degree, in the same octave unless the range rule applied.
10. A part that existed before this spec SHALL play exactly as before WHEN its Section has no Chords, and a test SHALL check it.

### Requirement 18: Era forms

**User Story:** As a producer, I want one press to set up a twelve-bar blues or a 32-bar tune, so that I start from a form a 1925 band would know.

#### Acceptance Criteria

1. THE Seance_Table SHALL show in the Transport area a "Form" group with the buttons "12-bar blues", "32-bar AABA" and "Verse and chorus", each at least 44 px high, and the button of the last applied Form shown as pressed.
2. THE `twelve-bar-blues` Form SHALL build one Section of 12 Bars with the Chords `1 1 1 1 4 4 1 1 V7 4 1 V7`, with `V7` as the dominant seventh.
3. THE `aaba-32` Form SHALL build four Sections of 8 Bars, named A, A, B and A, where each A holds the Chords `1 6 2 V7 1 6 2 V7` and the B holds `4 4 1 1 2 2 V7 V7`.
4. THE `verse-chorus` Form SHALL build two Sections of 4 Bars, the verse with the Chords `1 4 V7 1` and the chorus with `4 1 V7 1`.
5. THE Form SHALL use the selected Scene for every Section, except that the `aaba-32` B Section SHALL use the next non-empty Scene after the selected one WHERE one exists, and the `verse-chorus` chorus SHALL do the same.
6. WHEN a Form is applied to a Song that has any Section, THE Seance_Table SHALL ask "Replace your dance card with this form?" in a named dialog with "Replace", "Add after" and "Cancel", and SHALL change nothing until the user chooses.
7. WHEN the user chooses "Replace", THE Seance_Table SHALL replace the Song, and WHEN "Add after", append the Sections after the last Section, refusing with the limit message WHERE the Song would pass 64 Sections or 256 Bars, and in both cases SHALL select the first new Section and announce "<form> applied: <n> bars".
8. WHEN a Form is applied, THE Seance_Table SHALL keep the earlier Song as the single-level Undo of the Scene Undo family, and SHALL start no playback.
9. WHERE the Song is empty, THE Seance_Table SHALL apply the Form with no dialog.
10. THE Audio_Modules SHALL provide the Forms as pure data and functions of the Form, the Record_Key, the selected Scene and the Scene list, and a property test (P58) SHALL check, over every Form and Record_Key (or none), that the Form's Bar count is 12, 32 or 8, that every Chord is one of the 8 values, that the Chord names in the Record_Key are all notes of the key's scale or the dominant seventh's notes, that every Section is between 1 and 64 Bars and refers to an existing Scene, and that the result passes the Project validator.
11. THE Form SHALL write Chords only and SHALL not change any Scene, Patch, Pad_Bank or Synth_Part.

### Requirement 19: Transitions

**User Story:** As a producer, I want a riser, a drop, a fill or a tape stop between sections, so that the song moves instead of switching.

#### Acceptance Criteria

1. THE Section SHALL hold at most one Transition for the boundary after it, one of `fill`, `riser`, `drop` and `tape-stop`, stored as the Section_Override `fill` Seed for `fill` and as the Section_Override field `transition` for the other three, and a Section SHALL not hold both.
2. THE Transitions_Row SHALL show for each Section a control named "Transition after section <n>, <Scene label>" with the choices "None", "Fill", "Riser", "Drop" and "Tape stop", showing the current choice as text, and SHALL align it under the Section's column.
3. THE `fill` choice and the "Fill on last bar" toggle of the Section options SHALL stay in step, so that setting one sets the other, with the same Seed rule as song-builder Requirement 21, criterion 7.
4. THE `drop` choice SHALL be offered only WHERE the record has a voice Lane that is not a Greyed_Lane and WHERE the Section is not the last, and otherwise SHALL show disabled with the description "Needs a voice spirit and a section after it", with its name unchanged.
5. WHEN a Transition is chosen, THE Seance_Table SHALL replace the boundary's earlier Transition, announce "Section <n>, <Scene label>: <transition> after", and treat the change as an ordinary edit.
6. WHILE the Song plays, THE Seance_Table SHALL apply a Transition at the boundary through the same schedule that the Bounce uses (Requirement 20).
7. THE Project validator SHALL accept every Project saved before this spec, SHALL refuse a `transition` that is not one of `riser`, `drop` or `tape-stop`, and SHALL refuse a Section that holds both `fill` and `transition`.
8. A Transition on the last Section SHALL be offered for `fill`, `riser` and `tape-stop`, and applies to the end of the Song.
9. A Section shorter than the effect's length SHALL apply the effect over the Section's own length (a 1-Bar Section holds a 1-Bar Riser).
10. THE Transitions_Row SHALL use the visual reference's dashed brass chip for a set Transition, and the Section, Transition and key of the row SHALL be reachable by keyboard in reading order.

### Requirement 20: Rendering transitions

**User Story:** As a producer, I want a transition to sound the same in the room and in the bounce, so that what I hear is what I take away.

#### Acceptance Criteria

1. THE Riser SHALL swell, over the last Bar of its Section, from silence to a level at most 12 dB below the Section's loudest Track, from the dust stem WHERE the Export_Offer lists it as WAV (live playback uses the dust stem WHERE the record has it) and otherwise from filtered noise, with a rising low-pass cutoff, and SHALL end with a ramp to silence of at least 10 ms at the boundary.
2. THE Drop SHALL mute every Track except the voice Lane in the first Bar of the Section after the boundary, SHALL apply the mute with ramps of at least 10 ms, and SHALL bring every Track back at the start of the second Bar of that Section, or at the end of the Section WHERE it is 1 Bar.
3. THE Tape_Stop SHALL slow the playback rate of every sounding Track from 1 to 0 over the last beat of the Section with a smooth curve, so that pitch and tempo fall together, SHALL silence the output by the end of the beat with a ramp of at least 10 ms, and SHALL start the next Section on time.
4. THE Transition effects SHALL be pure schedule data (start, end, curve points and level) computed by one function in `src/app/audio/` from the Song, the Scenes and the Session_Tempo, and the Engine and the Bounce SHALL both build their nodes from that data.
5. WHEN the Song is bounced, THE Bounce SHALL apply each Transition exactly as live playback does, and a parity test SHALL render a fixed Song with one Transition of each kind through both paths and compare them, where the difference SHALL stay below -60 dBFS RMS once the master gain is aligned, as song-builder Requirement 9, criterion 8 does.
6. THE Transition rendering SHALL cause no click: a test SHALL assert that no sample jump above 0.5 occurs between neighbouring samples at the start or the end of each effect for a fixed Song.
7. THE Transition rendering SHALL keep the master limiter in the chain, and a Riser SHALL not push the Bounce's peak above -1 dBFS after the final attenuation.
8. A property test (P59) SHALL check, over generated Songs with any Transitions, that each boundary holds at most one Transition, that each effect's start and end lie inside its Section (or the next Section's first Bar for a Drop), that no effect has a negative length, and that the schedule's events for a Song with no Transitions equal the schedule before this spec.

### Requirement 21: Multitrack bounce

**User Story:** As a producer, I want one WAV for each part of my song, so that I can mix them in my own session.

#### Acceptance Criteria

1. THE Dance_Card and the Program SHALL each show a "Bounce stems" control beside "Bounce song", offered under the same conditions as "Bounce song" (song-builder Requirement 11, criterion 1) and disabled with the same description WHILE the Song has no Section.
2. WHEN the user presses "Bounce stems", THE App SHALL show the existing US-use confirmation, SHALL start no render and send no provenance request until the user gives it, and SHALL fetch the Provenance_File first, refusing as the song-builder Bounce does on a 404.
3. THE Stem_Bounce SHALL render the whole Song, once for each Bounce_Track, at 48 kHz, mono, 24-bit, through the same code paths as live playback and the full Bounce, applying the Track_Plan, the Chords and the Transitions.
4. THE Stem_Bounce SHALL use only Published_Stems that the Export_Offer lists as WAV and SHALL not use the Reference_Lane, and WHERE a Pad's source is the Reference_Lane, the Pad SHALL be silent in the Stem_Bounce and the Bounce dialog SHALL state how many Pad hits were left out and name their banks.
5. THE Stem_Bounce SHALL skip a Bounce_Track that is silent for the whole Song, and SHALL list the skipped Tracks in the dialog and in the Live_Region.
6. THE Stem_Bounce SHALL render the Transitions_Track WHERE the Song holds a Riser, and SHALL render the Tape_Stop and Drop effects inside each Track they affect.
7. THE Stem_Bounce SHALL apply no master limiter to the Bounce_Tracks together, and SHALL attenuate each file by its own gain, only down and never up, so that its peak is at most -1 dBFS, and SHALL record each file's gain in the dialog.
8. FOR ALL Songs, THE Stem_Bounce's files, before their own attenuation, SHALL add up to the full Bounce's signal before its limiter and final attenuation, within 1 / 2^23 of full scale per sample (the partition property), and a test SHALL check it on the stand-in renderer for a fixed Song.
9. THE Stem_Bounce SHALL name each file with `exportFileName` and the kind `song-<track>` (for example `song-voice`, `song-drums`, `song-bank-a`, `song-part-1`, `song-transitions`), SHALL write the INFO chunk fields of the full Bounce with the Track named in the title (`INAM`), and SHALL reuse `runExport`, `exportFileName` and `exportRun`, changing none.
10. THE Stem_Bounce SHALL ship the Provenance_File once, byte for byte as the Export_Sheet delivers it.
11. WHILE the Stem_Bounce renders, THE App SHALL show progress in whole percent over all Tracks, updated at least once per second, SHALL announce the start, each 25 percent and the end, and SHALL offer "Cancel", which stops within 1 second and ships nothing.
12. IF the audio of one Track is longer than 10 minutes, THEN THE App SHALL refuse the Stem_Bounce before it starts, with a message that gives the length and the limit.
13. IF any Track's render fails, THEN THE App SHALL ship no file and no provenance, SHALL name the Track and the reason in plain words, and SHALL leave the Project unchanged.
14. THE Stem_Bounce SHALL deliver the files as separate downloads one after another, WHERE no Zip_Writer exists, and as one ZIP together with the Provenance_File WHERE Requirement 22 adds one.
15. A property test (P61) SHALL check, for every generated Song and Project, that the union of the per-Track event lists equals the full Bounce's event list with no event in two Tracks (partition), and that every Track's list holds only events of that Track.

### Requirement 22: The zip writer

**User Story:** As a producer, I want all my stems in one file when the browser allows it, so that I do not click ten downloads.

#### Acceptance Criteria

1. THE spec's work SHALL add a Zip_Writer only as first-party code in `src/app/audio/`, pure, with no compression (stored entries), a CRC-32 for each entry, and no dependency.
2. WHERE the design does not add the Zip_Writer, THE Stem_Bounce SHALL deliver separate downloads, and criteria 3 to 7 of this requirement SHALL not apply.
3. THE Zip_Writer SHALL take a list of names and byte arrays and return the bytes of a ZIP archive that holds each entry in order, with a valid local header, central directory and end record, and with names in UTF-8 flagged as such.
4. IF a name is empty, longer than 255 bytes, holds a path separator or `..`, or a name repeats, THEN THE Zip_Writer SHALL refuse with a reason and return no archive.
5. IF the total size passes 4 GiB or an entry count passes 65535, THEN THE Zip_Writer SHALL refuse with a reason.
6. A property test (P62) SHALL check that for every list of names and bytes the central directory's entry count and sizes equal the real lengths, that each stored CRC-32 equals the CRC-32 of the entry, and that reading the archive with a test-only pure reader returns each name and its bytes unchanged (round-trip).
7. THE Zip_Writer's test reader SHALL live under `tests/` and SHALL not ship.

### Requirement 23: The melodic roll opens where the notes are

**User Story:** As a producer, I want the roll to open on my notes, so that a bass line is not hidden below the window.

#### Acceptance Criteria

1. WHEN a Synth_Part is selected or loaded, THE Melodic_Roll SHALL open on the window of 12 semitones (7 rows in scale Snap_Mode) whose octave holds the most of the part's Roll_Notes, with a tie going to the lower octave.
2. WHERE the part has no Roll_Note, THE Melodic_Roll SHALL open on the octave of C2 to B2 for an `upright-bass` Patch and on C4 to B4 for any other Patch.
3. THE Melodic_Roll SHALL keep the user's own octave moves ("Octave up", "Octave down") until the part is selected or loaded again, and SHALL not move the window when a note is added.
4. WHERE the part holds Roll_Notes outside the window, THE Melodic_Roll SHALL show the text "<n> notes above" and "<n> notes below", at the window's top and bottom edges, as buttons that move the window to the nearest such note, each at least 44 x 44 px.
5. THE Melodic_Roll SHALL keep the window inside MIDI notes 24 to 108, and SHALL announce the window's range WHEN it opens, as the song-builder rules do for a move.
6. THE Audio_Modules SHALL provide the window choice as a pure function, and a property test (P60) SHALL check that the window lies inside MIDI notes 24 to 108, holds at least as many notes as any other octave window, goes to the lower octave on a tie, and is the same on a second call.
7. A component test SHALL check that the starter's Upright bass line is visible (at least one punched cell) WHEN the Melodic_Roll opens.

### Requirement 24: Patch cards

**User Story:** As a producer, I want to browse sounds as cards, so that I pick by look and name as well as by ear.

#### Acceptance Criteria

1. THE Patch_Browser SHALL list each Patch as a Patch_Card under a heading for each Engine_Kind, showing the engine's colour (its accent glow token) as an edge and a dot, the Patch's name, and the text "Factory" or "Yours".
2. THE Patch_Card SHALL hold the buttons "Audition", "Duplicate", "Rename" and "Delete", each named with the Patch's name (for example "Audition Ether"), each at least 44 x 44 px, WHERE "Rename" and "Delete" are not offered for a Factory_Preset.
3. THE Patch_Browser SHALL lay the cards out in a grid that fills the dialog's width, with no more than one column at 360 px, and the dialog SHALL fit the viewport with its own scroll and no sideways scroll of the document.
4. THE Patch_Browser SHALL keep the behaviour of song-builder Requirement 20, criteria 11 to 16 (a named panel with "Close", focus returned, the audition, the pick-a-phrase message, the rules for rename, duplicate and delete, and the announcements).
5. WHEN the user presses a Patch_Card's name, THE Patch_Browser SHALL select that Patch for the selected Synth_Part, close, return focus to the "Patch browser" button and announce "Selected <name>".
6. THE Patch_Card SHALL render the name as text and never as markup, and SHALL show a Patch in use by the open Project with the text "In use".
7. THE Patch_Card SHALL use only Design_Tokens, the bakelite and brass style, and SHALL name its engine in text so colour never stands alone.
8. A component test SHALL check the cards' text, names, the 44 px targets, the absence of Rename and Delete on a Factory_Preset, and the scanner rules.

### Requirement 25: Bakelite knobs

**User Story:** As a producer, I want the synth and pad settings as knobs, so that turning a sound feels like a machine and not a form.

#### Acceptance Criteria

1. THE Seance_Table SHALL draw each numeric Patch setting of a Synth_Part, and each numeric Pad_Setting of Requirement 3, criterion 11, as a Knob: a bakelite disc of at least 48 x 48 px, a brass pointer, a label in `--font-label` capitals and a value in `--font-mono`, grouped under a group name (for example "Envelope", "Filter", "Tone") for each engine.
2. THE Knob SHALL have `role="slider"`, an accessible name, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and an `aria-valuetext` that reads the value with its unit (for example "6.2 kHz", "-2 dB", "+3 st"), and a tabindex of 0.
3. WHEN a Knob has focus, THE Knob SHALL change by one step on the Left, Down, Right and Up arrows, by a large step (one tenth of its travel) on `Page Down` and `Page Up`, to its minimum on `Home` and to its maximum on `End`, and SHALL announce the new `aria-valuetext`.
4. WHEN the user drags a Knob vertically with a pointer, THE Knob SHALL change by its travel in proportion to the drag, and `Shift` while dragging SHALL slow it to a tenth, and a touch drag SHALL do the same without scrolling the page.
5. THE Knob SHALL show its value as a focusable text control, WHEN that control has focus THE Knob SHALL allow typed entry of a number with its unit optional, and `Enter` SHALL commit the value, `Escape` SHALL restore the earlier value, and a value outside the range or not a number SHALL be refused with a message that names the range, keeping the earlier value.
6. THE Knob SHALL use the Knob_Scale of its setting (linear for semitones, dB and percent, logarithmic for Hz and milliseconds), where the position 0 to 1 maps to the range and back.
7. THE Audio_Modules SHALL provide the Knob_Scale, the step sizes and the value formatting as pure functions, and a property test (P64) SHALL check, for every setting range, that value to position and back returns the value within the setting's step, that every key step keeps the value inside the range and moves in the pressed direction (clamped at the ends), that `Home` and `End` give the range's ends, and that the typed-entry parser never throws and accepts a value only inside the range.
8. THE Patch settings SHALL keep their ranges, Patch validation and refusal rules of song-builder Requirements 4, 5 and 7, with the Knob changing the same Patch field that the number field changed.
9. WHEN a Knob is turned, THE Seance_Table SHALL apply the new value to the next note or hit without a click, and SHALL treat the edit as an ordinary Patch edit (a Factory_Preset edit saves as a new Patch).
10. THE Knob SHALL show its focus as a brass outline of at least 3 to 1 contrast, and SHALL not rely on colour alone: the pointer position and the text value both show the setting.
11. THE Knob SHALL fit four to a row at 360 px wide inside its panel, with no sideways scroll of the document, and a group SHALL wrap to the next row WHERE it does not fit.
12. A component test SHALL check the role, names, the value attributes, each key, the typed entry and its refusal, and the scanner rules.

### Requirement 26: The sticky transport never covers content

**User Story:** As a producer, I want to scroll the whole table with the transport staying in view and never on top of what I am reading.

#### Acceptance Criteria

1. THE Seance_Table SHALL reserve the Transport_Bar's height at the top of its scroll area (a `scroll-padding-top` equal to `--transport-h` plus a space step) so that a control scrolled into view or focused by keyboard lies fully below the Transport_Bar.
2. THE Seance_Table SHALL keep the Mini_Player's reserved height (`--miniplayer-h`) at the bottom so that the last control of every panel ends at least 8 px above the Mini_Player.
3. WHEN the user scrolls the page in normal use (wheel, keys and touch) from the top to the bottom at each Viewport_Size, THE Transport_Bar SHALL not cover any control or text of any panel at rest, where a control that lies under the Transport_Bar only WHILE it scrolls past is not covered.
4. THE browser check SHALL verify criterion 3 in a real browser, scrolling the page in steps of one viewport height minus the Transport_Bar's height, and at each step checking that no control or heading whose centre lies in the visible area is hidden by the Transport_Bar (the element at the control's centre point is the control or its descendant), and SHALL verify criterion 1 by focusing each control by keyboard in order and checking its top edge is at or below the Transport_Bar's bottom.
5. THE check's result (each Viewport_Size, the number of controls checked, the number covered and the name of each covered control) SHALL be written to `.kiro/specs/the-program/checks/results.json` and summarised in the task notes, and a covered control SHALL fail the check.
6. THE screenshot script SHALL capture the table by scrolling the viewport and joining or taking separate captures, and not by a full-page capture in which a sticky bar appears mid-page, and SHALL say so in its summary.
7. THE Transport_Bar SHALL keep its behaviour in all three Modes, including the compact phone transport.

### Requirement 27: Audio quality

**User Story:** As a producer, I want every new sound to be clean, so that pads, transitions and stems are usable in a finished beat.

#### Acceptance Criteria

1. THE Engine SHALL give every Pad voice, every Transition effect and every chord-shifted note an attack ramp of at least 3 ms and a release ramp of at least 10 ms, so that no sound starts or stops with a step change in gain.
2. THE Engine SHALL start a Pad slice at a Zero_Crossing_Snap-corrected boundary WHERE the toggle was on when the slice was written, and SHALL apply the attack ramp for every Pad regardless.
3. THE Engine SHALL route Pad voices, Transition effects and Track plan changes through the master chain that already ends in the limiter, and the offline render SHALL use the same limiter settings.
4. THE Engine SHALL schedule Pad hits, chord changes, transitions and Track_Mute changes through the existing Tone Transport and look-ahead scheduler (`LOOK_AHEAD` 0.2 s, `SCHEDULER_INTERVAL_MS` 50), and SHALL add no second clock.
5. WHEN the table stops, THE Engine SHALL release every Pad voice with a ramp of at most 100 ms, and SHALL leave no oscillator or buffer source running 500 ms after the stop.
6. WHEN the same Song is played live and bounced, THE offline render SHALL build every Pad voice and Transition from the same parameter functions and the same node code as live playback, and the parity test of song-builder Requirement 9, criterion 8 SHALL be extended with a Song that holds a Pad bank hit with a reverse Pad and a Choke_Group, a chord change, and one Transition of each kind, where the difference SHALL stay below -60 dBFS RMS after the master gain is aligned.
7. THE Full Bounce and the Stem_Bounce SHALL end at a peak of at most -1 dBFS by attenuation only.
8. THE new Audio_Modules SHALL import nothing from `src/rights/`, `src/catalog/`, `src/worker/` or `src/app/engine/`, SHALL do no I/O, DOM access, clock read or Web Audio call, and SHALL be added to the file list of `tests/app/audio/purity.test.ts`, which SHALL pass.
9. THE Engine SHALL create no audio context before the user presses play, a Pad, a Preview, an Audition or a Live_Play key, and SHALL make no network request for any Pad or Transition.
10. IF the browser's audio context is suspended or fails to start, THEN THE Seance_Table SHALL show a message that the audio could not start and SHALL leave the Project unchanged.

### Requirement 28: Look v2, tokens and accessibility

**User Story:** As a producer who uses a keyboard or a screen reader, I want the new screens to look like the rest of the shop and to work without a mouse, so that the table stays one instrument.

#### Acceptance Criteria

1. THE new styles SHALL read every colour, size, space step, radius, shadow and duration through the Design_Tokens, and the existing colour-literal test SHALL pass over every new stylesheet and component style.
2. IF a new colour or texture is needed (for example the Program's cell wash or the playhead), THEN THE tasks SHALL add its token to `src/app/styles/tokens.css` first, with its contrast pairs covered by the existing contrast test.
3. THE new screens SHALL use the four Look v2 typefaces for their roles (Bodoni Moda for headings, Big Shoulders Display for kickers and key letters, Atkinson Hyperlegible for text, IBM Plex Mono for numbers and times) and SHALL load no font or other asset from a host outside the App's origin.
4. THE Program, Chord_Row, Transitions_Row, Pad_Bank panel, Chop_Panel, Knobs, Patch_Cards and Mode_Bar SHALL pass `tests/app/a11y/scan.ts` (no control without a name, no toggle, tab or checkable cell without a state, no dialog without a name), and the scanner SHALL be extended only to add rules, never to remove them, with no axe dependency added.
5. THE new controls SHALL have an accessible name, be reachable from the keyboard in reading order, have a visible focus indicator of at least 3 to 1 contrast, and be at least 44 x 44 px (the 44 px minimum is exempt from the multiple-of-8 rule).
6. THE Program, Pad_Bank panel and Chop_Panel SHALL pair each glow colour with a text label that names the Track or Lane.
7. THE new motion (the playhead glow, the pad flash, the section selection edge) SHALL use only the existing duration tokens, each from 100 to 1200 ms, and WHERE the user prefers reduced motion, SHALL become a fade of at most 300 ms or stop, with the playhead still showing the position without easing.
8. THE tasks SHALL include an update of `.kiro/steering/design-language.md` that names the new motifs (the Program grid, the chord row, the transitions row, the pad bank and its tabs, the chop panel and its slice markers, the knob, and the patch card) using existing tokens, and SHALL list which glow token each Track kind takes.
9. THE copy SHALL be dry and warm and never about the people on the records, SHALL show no artist photo and no label logo, and SHALL write no slur anywhere.
10. THE Program, Pad_Bank panel and Chop_Panel SHALL fit at 360 px wide with the Program scrolling sideways inside its own card and the document's scroll width equal to its client width.
11. THE Seance_Table SHALL announce in the Live_Region, once per change and within 1 second, a Mode change, a bank selected, renamed, duplicated or deleted, a Pad filled, a chop written, a Cell toggled, a Chord set, a Form applied, a Transition set, a Patch selected, a Knob-typed refusal and the progress and end of a Stem_Bounce.

### Requirement 29: Guard rails

**User Story:** As the shop owner, I want The Program to leave rights, deployment and history alone, so that nothing about what is free changes.

#### Acceptance Criteria

1. THE spec's work SHALL leave every file in `src/rights/` and `tests/rights/` byte-for-byte unchanged, and the final task SHALL confirm this by showing that `git diff` and `git status` report no added, modified, renamed or deleted file under those two folders.
2. THE spec's work SHALL run no `cf deploy` command, SHALL use no `--remote` flag, and SHALL make no network request from the App or the checks to any origin other than the App's own.
3. THE spec's work SHALL make no git commit.
4. THE spec's work SHALL add no runtime dependency, and IF a task finds one is unavoidable, THEN THE task SHALL stop and record it in the task notes, unless the licence is MIT, ISC, BSD, Apache or OFL and `npm run check:licenses` and `npm run check:bundle` pass.
5. THE spec's work SHALL leave the properties P10, P12, P13, P20, P21 and P22 and their test files unchanged and passing, and every other existing test SHALL pass, except those that Requirement 5, criterion 11 lists.
6. THE spec's work SHALL not change what is cleared, refused or exported, nor the contents of the Provenance_File, `exportFileName`, `runExport`, `exportRun`, `exportOffer` or the Export_Sheet.
7. THE spec's work SHALL run every command and npm script in PowerShell 7 on Windows 11 and SHALL add no bash-only syntax to any script or documented command.
8. THE spec's work SHALL add no `any` escape and SHALL compile in TypeScript strict mode for the app and the Worker, and the scripts SHALL compile under `tsconfig.cli.json`.
9. THE final task SHALL review every file added or changed by this spec for slurs, artist photos, label logos and performer names in bank names, and for colour literals outside the token file.
10. IF a task cannot be done without breaking criteria 1 to 4, THEN THE spec's work SHALL stop that task, leave it open, and record in the task notes which task it was and which criterion blocked it.
11. THE Project SHALL keep loading for every Project saved by an earlier build, and the migrations of Requirements 6, 14, 16 and 19 SHALL each be covered by a property test (P50, P52 and P56 and the Project round-trip properties).

### Requirement 30: Tests and browser checks

**User Story:** As the shop owner, I want The Program tested and seen in a real browser, so that I know it works before I use it.

#### Acceptance Criteria

1. THE test suite SHALL include a unit test for each new pure Audio_Module: the Pad_Bank functions, the Pad voice plan, the onset function, the slicing functions, Zero_Crossing_Snap, the Track_Plan, the Chord and scale tables, the chord shift, the Forms, the Transition schedule, the Knob_Scale, the roll window, the Project migration, the stem partition and the Zip_Writer (WHERE added).
2. THE test suite SHALL include the property tests named above, numbered from P50, each run for at least 100 cases and each in a file named `P<N>-<slug>.property.test.ts` under `tests/app/`, with shared generators added to `tests/app/generators.ts`: P50 migration is lossless and idempotent, P51 bank operations keep their invariants, P52 the Project round-trips and the validator never throws, P53 transient slices are ordered, bounded and deterministic, P54 equal, beat, by-hand and zero-crossing slices keep their invariants, P55 the starter's banks are valid and deterministic, P56 Track_Mutes round-trip and the Bounce schedule agrees with the Track_Plan, P57 chord shifts keep notes on the scale, P58 Forms are in key and have the right Bar count, P59 Transitions stay one per boundary and inside their Sections, P60 the roll window holds the most notes, P61 the stem partition, P62 the zip round-trip, P63 the Pad voice plan and choke groups, P64 the Knob_Scale.
3. THE test suite SHALL include component tests of the Mode_Bar, the Pad_Bank panel, the Chop_Panel, the Program, the Chord_Row, the Transitions_Row, the Knob, the Patch_Browser cards and the Stem_Bounce dialog, each passing the scanner.
4. THE test suite SHALL include the extended parity test of Requirement 27, criterion 6 and the no-click test of Requirement 20, criterion 6.
5. `scripts/check-browser.ts` SHALL be extended to open `columbia-14093-d-down-home-blues` on the Dev_Server with a starter at each of the Viewport_Sizes and check that: the Mode_Bar shows Listen, Play and Arrange and Arrange shows the Program; the Program shows 6 Section columns and a row for each Track; a Cell can be toggled by click and by Space; arrow keys move between Cells; bank B can be added, renamed, duplicated and deleted with Undo; Shift+1 and Shift+2 switch banks; pressing `1` and `A` plays a Pad (an audio event is scheduled); a drag from a Lane onto a Pad fills it; Chop on transients fills a bank; a Knob changes by key and by typed entry; the 12-bar blues Form applies 12 Bars of Chords; a Transition can be set on a boundary; the Melodic_Roll of the Upright bass shows at least one punched cell on open; the Patch_Browser shows cards; "Bounce stems" renders every Track and reaches 100 percent; and the document's scroll width equals its client width.
6. AT 360 x 780 THE browser check SHALL verify that the Program scrolls sideways inside its card (`overflow-x: auto`, the card no wider than the viewport) and that the document never scrolls sideways.
7. THE browser check SHALL include the sticky-transport check of Requirement 26.
8. `scripts/look-v2-shots.ts` SHALL be extended to save, at 1280 x 800, 768 x 1024 and 360 x 780, a screenshot of: the Arrange view with a starter on the Check_Record (`columbia-14093-d-down-home-blues`), a Pad_Bank filled by Chop on transients, a Pad's Knobs, and the 12-bar blues Form applied, with the measurements and pass or fail, written to `.kiro/specs/the-program/checks/` (screenshots, `results.json` and a summary).
9. THE checks SHALL leave the song-builder and shop-redesign check folders unchanged, restoring any file they overwrite as the earlier runs did, and SHALL make no request to any host other than the Dev_Server's origin.
10. IF the Dev_Server is not reachable on `localhost:5173`, THEN THE task notes SHALL state that the checks did not run and why, no server SHALL be started, and the task SHALL stay open.
11. IF any single browser check cannot run or fails, THEN THE task notes SHALL name that check and the failing measurement, and the task SHALL stay open.
12. THE final task SHALL run `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses` in PowerShell, and SHALL record each result in the task notes.

## Assumptions and open questions

The owner is away and pre-approved the approach. Each item below was decided without the owner and is open for the owner to change on review.

1. **Schema version 2.** The Pad_Step_Row cell type changes from a number to a bank and index, which a version 1 reader cannot read. Requirement 5 raises `schemaVersion` to 2 and migrates version 1 on load. This changes the old rule that refused any version other than 1, so a few song-builder tests change (Requirement 5, criterion 11). All other new fields (`trackMutes`, `transition`, `chords`, `followChords`) are optional extras. An alternative is to stay at version 1 and accept both cell forms; it was not chosen because the round-trip properties would then mix two forms.
2. **Where migrated slices land.** Existing slices go to Pads 9 to 16, so that they keep the keys `A S D F J K L ;` that producers already know. This leaves Pads 1 to 8 (keys `1` to `8`) empty in a migrated bank. The owner may prefer Pads 1 to 8.
3. **One bank for each distinct phrase.** The brief says existing projects migrate to bank A. Scenes can hold different phrases, so the first phrase becomes bank A and any other distinct phrase gets its own bank. A Project with one phrase gets exactly bank A.
4. **Bank limit 26.** "Any number" is capped at 26 (A to Z) so that letters stay unique and a Project stays far under 1 MB. At least 8 are guaranteed.
5. **Pad setting ranges.** Pitch, filter, warble and the Pad_Mode set follow the brief. The gain range (-36 to +6 dB), the attack (3 to 2000 ms) and the release (10 to 4000 ms) are my choices, matching the Sampler's ranges and the click-free minimums.
6. **Mode defaults.** Play is the default, so the table looks as it does today. Listen hides the desk. Arrange hides the Lanes, as the visual reference does, and keeps the Lanes available in Play for dragging selections onto Pads.
7. **Cell state.** A Cell is `on` only WHEN the Scene gives the Track something to play and the Section does not mute it. Toggling an `empty` Cell still toggles the Section's mute. The brief's "stored as per-section track mutes" is kept: drums and parts use the existing `drumsOff` and `mutedParts` fields; the rest use the new `trackMutes`.
8. **The original in the Program.** The Reference_Lane has a row, since the starter's Break plays it, but the Bounce and the Stem_Bounce never use it (the song-builder rule), and Pads sourced from it are silent in a bounce. The dialog says so.
9. **Chords.** A Chord is a scale degree 1 to 7 or `V7`, not a free chord symbol. Without a Record_Key, chords are in C major. The chord track makes no sound by itself. The forms' `V` is the dominant seventh in every form, as in the visual reference (G7 in C minor).
10. **Chord following by scale steps.** In scale mode the shift is in scale steps, not semitones, so shifted notes stay on the scale (the property the brief asks for). In chromatic mode it is in semitones. Notes are treated as written relative to the tonic, so no stored note changes.
11. **Form details.** The brief gives chords only. The 12-bar blues is one 12-bar Section. The 32-bar AABA is four 8-bar Sections. Verse and chorus are two 4-bar Sections. Sections use the selected Scene; the contrasting Section uses the next non-empty Scene. Applying a Form to a non-empty Song asks first and is undoable.
12. **Transition storage.** `fill` keeps its existing field (the Seed under `overrides.fill`), and the three new effects share one `overrides.transition` field, so a Project from before loads unchanged. A boundary holds one effect. A Drop needs a voice spirit and a later Section.
13. **Riser source.** The brief says "the record's own crackle or a noise swell". The dust stem is used where the record has it and the Export_Offer lists it, and noise otherwise, so the live and bounced sounds can match.
14. **Stem bounce partition.** Each file is attenuated only by its own gain (never boosted), as the audio standards say no published file may peak above -1 dBFS. Files therefore do not share one gain; the dialog lists each gain. The partition property (the files add up to the full mix before the limiter) is the guarantee that they belong together. Tape stop and drop act inside each Track, and the riser has its own file.
15. **Zip writer.** Requirement 22 is conditional on the design adding a small stored-only ZIP writer. If it is not added, the Stem_Bounce delivers separate downloads, as the brief allows. Browsers may ask the user to allow several downloads.
16. **Bank names from the record.** The visual reference shows "Ethel's phrases", which uses a performer's first name. The respect rules allow performer names as factual credits only, so the starter names banks from the Lane ("Voice phrases", "Band hits", "<Instrument> licks"). The owner can allow performer names if wanted.
17. **Starter banks and decoding.** Slicing "on transients" needs the decoded audio, which the pure starter function does not hold. The App computes the slice lists from the decoded buffers with the pure onset function and passes them in, so the starter stays a pure function of its inputs. Before decoding, 16 equal slices are used. The stretch is the Phrase_Selection or the first 10 seconds.
18. **Pad keys 1 to 8 and the Pad_Step_Row.** The digits play Pads except while focus is inside the Pad_Step_Row, where they keep choosing a Pad for the Step, as today.
19. **Voice limits.** At most 16 Pad voices at once, with the oldest released with a ramp. Choke groups reach across banks.
20. **Property numbers.** P50 to P64 are proposed in Requirement 30. P49 is the last number used (song-builder, bounce schedule honours Section overrides).
21. **Scope order if time is short.** The brief's order stands. The suggested cut order, most expendable first, is: the zip writer, the Tape_Stop, the Drop, the knob grouping of existing synth settings, the Beats chop method, and By hand marker dragging (keeping the keyboard form). Pad banks, the Program grid, Summon and export with the provenance file are never cut.
