# Requirements Document

## Introduction

Today the Seance_Table lets a producer raise a record's spirits as stem lanes, pick a phrase, play 8 pads and program the drum roll at one tempo. That makes a loop, not a song. This spec turns the table into a place where a producer builds a full piece from one 1925 record and plays the spirits as instruments. It adds seven things:

- Scenes: up to 8 snapshots of the table per record, lettered A to H, with a new pad-step row and a record button.
- Spirit synths: a Sampler and five generated engines, played from saved, named patches.
- Synth parts: up to 4 per scene, each with a melodic roll, plus live play from the computer keyboard and Web MIDI.
- The dance card: a song arranger that orders scenes into sections.
- Bounce: an offline render of the song or one scene to a 48 kHz 24-bit WAV, shipped with the same provenance file and credits as the stem exports.
- Save and load: automatic per-record saving in the browser and a `.gramophantom.json` project file.
- A small read-only API addition so the synths can sit in the record's key.

Facts that shape the work:

- The Audio_Modules under `src/app/audio/` are pure: no `AudioContext`, DOM, I/O or clock. The purity test scans every file there. The Engine under `src/app/engine/` is the only code that touches `AudioContext`, Tone, wavesurfer and the Stretcher. UI-side logic lives in `src/app/lib/`. Screens live in `src/app/screens/SeanceTable/` (`SeanceTable.tsx`, `StepGrid.tsx`, `Pads.tsx`). `SeanceTable.tsx` already has a phone tab bar with Pads and Drum roll (`deskTab`).
- The Table_API is `play`, `stop`, `setTempo`, `lockTrack`, `unlockTrack`, `setMix`, `setPhrase`, `setPattern`, `playPad`, `seek`, `beatPosition` and `getBuffers`. Scheduling uses the Tone Transport with `LOOK_AHEAD` 0.2 s and `SCHEDULER_INTERVAL_MS` 50 in `tableCore.ts`, and the drum `Sequence` at `"16n"` in `drums.ts`. This spec reuses that clock and look-ahead approach.
- The drum pattern is 5 voices by 16 steps (`audio/grid.ts`). Pads are 8 slices of the Phrase_Selection rendered by `renderSlices`. Pad_Keys are `A S D F J K L ;` for Pads 1 to 8. The Session_Tempo is a whole number from 60 to 180 BPM.
- Export lives in `src/app/lib/exportSheet.ts` (`exportOffer`, `StemChoice`), `src/app/screens/ExportSheet/runExport.ts` (provenance fetched first through `fetchProvenance`, then the files; a 404 means refused and nothing ships), `ConfirmUs.tsx`, `lib/fileName.ts` (`exportFileName(parts, ".wav" | ".txt")`) and `lib/exportRun.ts`. Stem WAVs are 48 kHz, 24-bit, mono. Properties P21 and P22 cover export offers and file names and are not edited.
- The pipeline stores a `musicalKey` string per published stem, such as `C minor -18c` or `G major +5c` (tonic, mode, cents offset from A440). The catalog keeps it (`stems.musical_key`), but `GET /api/records/:id` does not return it, and `src/app/api/types.ts` `StemInfo` has no such field. Requirement 1 adds it, read-only.
- The audio standards say no published file peaks above -1 dBFS (attenuate only, never boost) and that work is done at 48 kHz.
- The a11y scan of this project is the markup scanner at `tests/app/a11y/scan.ts`. There is no axe dependency and none is added.
- The design language is Look v2 (`.kiro/steering/design-language.md`). The browser checks run against the Dev_Server, using `scripts/check-browser.ts` and `scripts/look-v2-shots.ts`.
- This spec changes nothing in `src/rights/` or `tests/rights/`, deploys nothing, uses no `--remote` flag, makes no network request to any origin other than the App's own, makes no commit, and adds no runtime dependency. Every command runs in PowerShell 7 on Windows 11.

Out of scope: per-section tempo, recording synth playing into rolls, audio effects beyond those listed, sharing or cloud sync, stereo bounce, songs that use more than one record, mobile MIDI, new rights logic, the audio pipeline, and any change to what is cleared, refused or exported.

Property tests of this spec are numbered from P35 (P34 is the highest in `tests/app/`). The design and tasks phases pick the exact numbers.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Worker**: The single Cloudflare Worker that serves the App, the Catalog_API and the Audio_Route.
- **Catalog_API**: The Worker's read-only JSON routes under `/api/*`.
- **Seance_Table**: The full-viewport workspace where Summon raises a record's stems as lanes.
- **Table_API**: The Engine's interface to the Seance_Table: `play`, `stop`, `setTempo`, `lockTrack`, `unlockTrack`, `setMix`, `setPhrase`, `setPattern`, `playPad`, `seek`, `beatPosition` and `getBuffers`, plus the additions of this spec.
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/`.
- **Engine**: The code under `src/app/engine/`.
- **Session_Tempo**: The whole-number tempo from 60 to 180 BPM of the Seance_Table.
- **Bar**: 4 beats at the Session_Tempo, which is 16 steps.
- **Step**: One sixteenth of a Bar (1/16).
- **Lane**: One row of the Seance_Table for one stem or the original.
- **Reference_Lane**: The Lane that holds the original transfer.
- **Greyed_Lane**: A Lane for a withheld stem.
- **Phrase_Selection**: The chosen range of a Lane's audio that is sliced to the 8 Pads.
- **Pad**: One of the 8 slices of the Phrase_Selection, played by a Pad_Key.
- **Pad_Keys**: The keys `A`, `S`, `D`, `F`, `J`, `K`, `L` and `;`, in that order Pads 1 to 8.
- **Drum_Roll**: The 5-voice by 16-step drum grid.
- **Pad_Step_Row**: One row of 16 Steps in which each Step holds no Pad or one Pad from 1 to 8.
- **Scene**: A snapshot of the table: Lane solo, mute and lock states, the Phrase_Selection, the Drum_Roll, the Pad_Step_Row and up to 4 Synth_Parts.
- **Scene_Letter**: One of `A` to `H`, the slot of a Scene.
- **Scene_Strip**: The row of 8 Scene_Letter tabs above the Lanes.
- **Take**: One pass of recording from arming the Record_Button to disarming it, or to stopping the table.
- **Record_Button**: The control that arms capture of Pad hits into the Pad_Step_Row.
- **Spirit_Synth**: A playable instrument of one Engine_Kind with its settings.
- **Engine_Kind**: One of `sampler`, `theremin`, `music-box`, `parlour-organ`, `ether-pad` and `upright-bass`.
- **Sampler**: The Engine_Kind that turns the Phrase_Selection or a Pad slice into a chromatic instrument.
- **Generated_Engine**: Any Engine_Kind other than `sampler`. Each is built only from Web Audio nodes, with no sample file and no download.
- **Patch**: A named, saved set of settings for one Engine_Kind.
- **Factory_Preset**: A Patch that ships with the App and cannot be edited or deleted.
- **Patch_Library**: The Patches saved in the browser, shared by every record.
- **Synth_Part**: One of up to 4 parts of a Scene, with a Patch, a Melodic_Roll, a volume and a Snap_Mode.
- **Melodic_Roll**: The cream paper piano roll of a Synth_Part: 1 to 4 Bars of Steps.
- **Roll_Note**: One punched hole of a Melodic_Roll, with a pitch (MIDI note number), a Step, a length of 1 or more Steps and a velocity from 1 to 127.
- **Record_Key**: The tonic, mode and cents offset parsed from a stem's `musicalKey`.
- **Snap_Mode**: `scale` (notes snap to the Record_Key's scale) or `chromatic`.
- **Live_Play**: Playing a Synth_Part's synth from the computer keyboard or from a MIDI device.
- **Dance_Card**: The song arranger.
- **Song**: An ordered list of Sections.
- **Section**: One entry of the Song: a Scene and a length in Bars.
- **Bounce**: An offline render of the Song or of one Scene to a WAV file.
- **Project**: All Scenes, the Song and the Patches they use, for one record.
- **Project_File**: A JSON file named `<name>.gramophantom.json` that holds one Project.
- **Store**: The small interface over `localStorage` that saves Projects and the Patch_Library. Keys are namespaced `gramophantom.*`.
- **Live_Region**: The App's shared polite live region for announcements.
- **Cleared_Record**: A record whose Catalog_API status is `cleared`.
- **Published_Stem**: A stem the Catalog_API lists with a URL for a Cleared_Record.
- **Export_Offer**: The result of `exportOffer` for a record: which published WAV stems it may ship.
- **Provenance_File**: The text file the Export_Sheet ships with the stems.
- **Mini_Player**: The persistent player bar at the bottom of the App.
- **Viewport_Sizes**: 1280 x 800, 768 x 1024 and 360 x 780 CSS pixels.
- **Dev_Server**: The cf dev server on `localhost:5173`.
- **Check_Record**: `columbia-14093-d-down-home-blues`, the record used for the browser checks.

## Requirements

### Requirement 1: The record's musical key in the record detail

**User Story:** As a producer, I want the synths to know the record's key, so that new notes sit with the 1925 recording without my tuning by ear.

#### Acceptance Criteria

1. WHERE a Published_Stem of a Cleared_Record has a stored `musicalKey` that is valid, THE Catalog_API SHALL include `musicalKey` in that stem's entry of the record detail, as the stored string with no change.
2. THE Catalog_API SHALL treat a `musicalKey` as valid only WHEN it has the form `<tonic> <mode> <signed whole cents>c`, where the tonic is one of `C`, `C#`, `D`, `D#`, `E`, `F`, `F#`, `G`, `G#`, `A`, `A#` or `B`, the mode is `major` or `minor`, and the cents are a whole number from -50 to +50.
3. IF the stored `musicalKey` is missing or invalid, THEN THE Catalog_API SHALL omit `musicalKey` from that stem's entry and SHALL still return the record with every other field unchanged.
4. THE Catalog_API SHALL include `musicalKey` only in the entries of Published_Stems of a Cleared_Record, and in no withheld listing, no answer for an arriving record and no refusal.
5. THE Catalog_API SHALL leave the answers for crates, search, arrivals, provenance and audio unchanged, and SHALL make no rights or visibility decision of its own.
6. THE App's API types SHALL add `musicalKey` to `StemInfo` as optional, and THE API client SHALL accept an answer without it and SHALL refuse the answer as malformed IF a present `musicalKey` is not a string of the form in criterion 2.
7. A Worker test SHALL cover a valid key, a missing key, an invalid key and a record that is not cleared, and THE existing Worker tests SHALL pass unchanged.
8. THE Audio_Modules SHALL provide a pure function `parseRecordKey(text)` that returns the tonic as a pitch class from 0 to 11, the mode and the cents offset, and returns no key for any text that fails criterion 2.
9. FOR ALL valid Record_Keys, formatting a Record_Key and then parsing it SHALL return an equivalent Record_Key (round-trip property).
10. WHILE a record has no Record_Key, THE Seance_Table SHALL set every Synth_Part to chromatic Snap_Mode, SHALL use C4 as the Sampler root and a detune of 0 cents, and SHALL show the text "No key known for this record".

### Requirement 2: Scenes

**User Story:** As a producer, I want to save the table as lettered scenes, so that I can move between different grooves of one record.

#### Acceptance Criteria

1. THE Seance_Table SHALL show a Scene_Strip above the Lanes with 8 tabs lettered `A` to `H`, in a tablist that reports the selected tab to assistive technology, with the first Scene selected when a record opens with no saved Project.
2. THE Scene_Strip SHALL show the Scene name on each tab, where a Scene's name defaults to its Scene_Letter and is at most 24 characters, and SHALL show a tab with no content as empty.
3. WHEN the user selects a Scene tab while the table is stopped, THE Seance_Table SHALL apply that Scene within 100 ms.
4. WHEN the user selects a Scene tab while the table plays, THE Seance_Table SHALL apply that Scene at the next Bar boundary of the transport and SHALL show the waiting Scene's tab as pending until then.
5. WHEN a Scene is applied, THE Seance_Table SHALL set the solo, mute and lock state of each Lane the record has, the Phrase_Selection and its 8 Pad slices, the Drum_Roll, the Pad_Step_Row and the Synth_Parts to the Scene's values.
6. THE Seance_Table SHALL apply a Scene only to Lanes the record actually has, SHALL leave a Greyed_Lane greyed, and SHALL ignore a stored Lane state for a Lane the record lacks.
7. WHEN a Scene is applied, THE Seance_Table SHALL take the Scene's stored Phrase_Selection only IF it lies inside the track and is at least 80 ms long, and otherwise SHALL keep the current Phrase_Selection and announce that the Scene's phrase was out of range.
8. WHEN the user presses "Duplicate" on a Scene, THE Seance_Table SHALL copy that Scene into the first empty slot, and IF no slot is empty, THEN THE Seance_Table SHALL offer the choice of a slot to overwrite and SHALL change nothing until the user picks one.
9. WHEN the user renames a Scene, THE Seance_Table SHALL store the name trimmed of leading and trailing spaces, and SHALL refuse a name longer than 24 characters with a message, keeping the old name.
10. WHEN the user presses "Clear" on a Scene, THE Seance_Table SHALL empty that Scene (every Lane state to default, no Phrase_Selection, an empty Drum_Roll, an empty Pad_Step_Row, no Synth_Parts) and SHALL keep its name.
11. THE Seance_Table SHALL provide one single-level "Undo" that restores the Scene as it was before the latest Clear, Duplicate-over or Delete of a Scene, and SHALL announce each such action and its Undo in the Live_Region.
12. WHEN the user starts a second destructive Scene action, THE Seance_Table SHALL replace the Undo with the newer one, so that exactly one Undo is kept.
13. THE Seance_Table SHALL render every Scene name as text and never as markup, so that a name such as `<b>x</b>` shows those characters.
14. THE Audio_Modules SHALL provide pure functions for the Scene snapshot, duplicate, rename and clear, and a property test SHALL check that duplicating a Scene and then clearing the copy leaves the original equal to its earlier value.
15. IF a Song section refers to a Scene that is then deleted, THEN THE Dance_Card SHALL mark that Section as "empty scene" and SHALL keep it in the Song.

### Requirement 3: Pad-step row and recording

**User Story:** As a producer, I want to play pads live and have them land on the grid, so that I can build a pad pattern by playing it.

#### Acceptance Criteria

1. THE Drum_Roll panel SHALL show the Pad_Step_Row below the 5 drum voices, as a row of 16 cells in the same paper style, where each cell holds no Pad or one Pad from 1 to 8 and shows the Pad's key letter when set.
2. WHEN the user selects a cell of the Pad_Step_Row and chooses a Pad (or clears it), THE Seance_Table SHALL store the choice and SHALL announce the cell's new state.
3. WHILE the table plays, THE Seance_Table SHALL fire the Pad on each Step that holds one, through the same slice playback as a Pad hit, within 10 ms of the Step's time.
4. WHILE the Phrase_Selection is missing, THE Seance_Table SHALL keep the Pad_Step_Row editable and SHALL play no audio from it.
5. WHEN the user presses the Record_Button while the table plays, THE Seance_Table SHALL arm recording, SHALL show the Record_Button as pressed, and SHALL announce "Recording" in the Live_Region.
6. WHILE recording is armed and the table plays, THE Seance_Table SHALL write each Pad hit (click, touch or Pad_Key) to the Pad_Step_Row at the nearest Step, replacing any Pad already on that Step.
7. WHEN a Pad hit falls in the last half Step before the end of the 16-step loop, THE Seance_Table SHALL write it to Step 0 of the next pass.
8. WHEN the user presses the Record_Button while the table is stopped, THE Seance_Table SHALL arm nothing, SHALL play nothing, and SHALL show and announce "Press play first to record".
9. WHEN the table stops while recording is armed, THE Seance_Table SHALL disarm recording and SHALL close the Take.
10. WHEN the user presses "Undo take", THE Seance_Table SHALL remove every write of the latest Take and SHALL restore the Pad_Step_Row to its state before that Take, and SHALL keep at most 20 Takes, dropping the oldest when a 21st is closed.
11. WHILE no Take exists, THE Seance_Table SHALL show "Undo take" disabled with its accessible name unchanged.
12. THE Audio_Modules SHALL provide a pure function `quantiseToStep(positionSteps)` that returns the nearest whole Step from 0 to 15 (a tie goes up), and a property test SHALL check that for every position from 0 up to 16 the result is a whole number from 0 to 15, that a position within a quarter of a Step of a whole Step returns it, and that quantising an already quantised position returns it unchanged (idempotence).
13. THE Record_Button SHALL be at least 44 x 44 px, SHALL carry the text "Record" and not only a colour, and SHALL be operable from the keyboard.

### Requirement 4: Spirit synths: Sampler

**User Story:** As a producer, I want to play the record's own phrase as a keyboard, so that a snippet of 1925 becomes a melodic instrument.

#### Acceptance Criteria

1. THE Sampler SHALL take its source as either the current Phrase_Selection or one of the 8 Pad slices of it, chosen in the Patch.
2. WHILE the Phrase_Selection is missing, THE Sampler SHALL play no audio and the Synth_Part SHALL show "Pick a phrase first".
3. THE Sampler SHALL play the source at a pitch ratio of `2^((note - root) / 12)`, where the root is the Record_Key's tonic in octave 4 WHERE a Record_Key exists, and C4 otherwise.
4. THE Sampler SHALL provide an amp envelope with attack (3 ms to 2000 ms), decay (10 ms to 2000 ms), sustain (0 to 100 percent) and release (10 ms to 4000 ms).
5. THE Sampler SHALL provide a low-pass filter with a cutoff from 100 Hz to 18000 Hz and a resonance from 0 to 20 dB.
6. THE Sampler SHALL provide start and end points that lie inside the source and are at least 10 ms apart, and a loop on or off that repeats the range between them while a note is held.
7. THE Sampler SHALL provide a glide from 0 to 1000 ms between consecutive notes of a monophonic Synth_Part.
8. THE Sampler SHALL provide a warble amount from 0 to 100 percent that adds a slow pitch wobble (wow, at most 1 Hz) and a faster one (flutter, at most 8 Hz), with a combined depth of at most 40 cents at 100 percent, and 0 percent SHALL add no pitch change.
9. WHERE "tune to the record" is on (the default), THE Spirit_Synth of every Engine_Kind SHALL detune all its notes by the Record_Key's cents offset.
10. IF a Patch value is outside its range when a Patch loads, THEN THE App SHALL refuse the Patch under Requirement 7 and SHALL not clamp it silently.
11. THE Audio_Modules SHALL provide pure functions for the pitch ratio, the envelope shape and the warble curve, and a unit test SHALL check the ratio of an octave up (2), a fifth (within 0.001 of 1.4983), the root (1) and a warble of 0 percent (a flat curve).

### Requirement 5: Spirit synths: generated engines and factory presets

**User Story:** As a producer, I want ready-made ghostly instruments that need no samples, so that I can add a melody without hunting for a sound.

#### Acceptance Criteria

1. THE Engine SHALL provide five Generated_Engines built only from Web Audio nodes: Theremin (sine, vibrato, portamento), Music box (FM bell), Parlour organ (additive drawbars), Ether pad (detuned saws with a slow filter) and Upright bass (sub oscillator plus a plucked filter).
2. THE Engine SHALL fetch no sample, file or other resource for any Generated_Engine.
3. THE App SHALL ship at least 3 Factory_Presets for each Generated_Engine and at least 3 for the Sampler, each with a name in the Look v2 voice (dry and warm, a little eerie about the room, never about the people on the records).
4. THE Theremin SHALL provide vibrato rate (0.5 to 10 Hz) and depth (0 to 100 cents), and portamento (0 to 1000 ms).
5. THE Music box SHALL provide FM ratio (0.5 to 8), FM depth (0 to 100 percent) and decay (100 to 4000 ms).
6. THE Parlour organ SHALL provide 9 drawbars of 0 to 8 each.
7. THE Ether pad SHALL provide detune (0 to 50 cents), filter cutoff (100 to 8000 Hz), filter sweep rate (0.05 to 2 Hz) and attack (3 to 4000 ms).
8. THE Upright bass SHALL provide sub level (0 to 100 percent), pluck filter cutoff (100 to 4000 Hz) and decay (50 to 2000 ms).
9. THE Audio_Modules SHALL provide a pure function from an Engine_Kind, a Patch and a note to the voice's parameter set (frequencies, gains and times), with no Web Audio call, and the Engine SHALL build its nodes from that parameter set, so that the live path and the offline path read the same numbers.
10. FOR ALL Factory_Presets, THE Patch schema validation SHALL accept the preset and the parameter function SHALL return only finite numbers for every note from 24 to 108.

### Requirement 6: Synth parts and the melodic roll

**User Story:** As a producer, I want to write a melody on a piano roll that matches the drum roll, so that the spirits play notes in key.

#### Acceptance Criteria

1. THE Scene SHALL hold up to 4 Synth_Parts, each with one Patch, a volume from 0 to 100 percent, a mute toggle and a Snap_Mode.
2. WHEN the user presses "Add part" while the Scene has 4 Synth_Parts, THE Seance_Table SHALL add nothing and SHALL show "A scene holds 4 parts".
3. THE Melodic_Roll SHALL be cream paper with punched holes, grouped in beats of four Steps with a stronger rule between beats, in the same style as the Drum_Roll, with the playing column highlighted while the table plays.
4. THE Melodic_Roll SHALL be 1, 2, 3 or 4 Bars long, chosen per Synth_Part (default 1), of 16 Steps per Bar.
5. THE Melodic_Roll SHALL show one octave (12 semitones, or 7 rows in scale Snap_Mode) at a time, with "Octave up" and "Octave down" buttons that move the window by 12 semitones within MIDI notes 24 to 108 and announce the new range.
6. WHEN the user turns on a cell, THE Melodic_Roll SHALL add a Roll_Note of 1 Step at velocity 96, and WHEN the user turns it off, THE Melodic_Roll SHALL remove it.
7. WHILE a Synth_Part is in scale Snap_Mode and a Record_Key exists, THE Melodic_Roll SHALL show only the rows of the Record_Key's scale (major or minor from the key) and every Roll_Note SHALL lie on a scale note.
8. WHEN a note from any source (a roll cell, the keyboard, MIDI, an imported file) is placed in scale Snap_Mode, THE Audio_Modules SHALL snap it to the nearest scale note, with a tie going down.
9. THE Audio_Modules SHALL provide a pure function `snapToScale(note, key)`, and a property test SHALL check that the result is a scale note, that it is no further from the input than any other scale note, that a note already on the scale is unchanged (idempotence), that a tie goes down, and that for every note from 0 to 127 and every tonic and mode the result lies from 0 to 127.
10. WHERE the user turns on the "Chromatic" toggle of a Synth_Part, THE Melodic_Roll SHALL show all 12 rows per octave and SHALL keep every existing Roll_Note unchanged.
11. WHEN the user turns "Chromatic" off, THE Seance_Table SHALL snap every existing Roll_Note of that part to the scale, SHALL announce how many notes moved, and SHALL treat this as an ordinary edit that is not covered by the Scene Undo.
12. THE Melodic_Roll SHALL give each Roll_Note a velocity from 1 to 127, set with a labelled velocity control for the focused note (a number field with nudge buttons of 1 and 10).
13. WHEN the Synth_Part's length is reduced, THE Seance_Table SHALL drop the Roll_Notes that start beyond the new end and SHALL cut a Roll_Note that crosses it at the new end.
14. THE Audio_Modules SHALL provide pure functions to place, remove, resize and cut Roll_Notes, and a property test SHALL check that for every sequence of edits every Roll_Note starts at Step 0 or later, ends no later than the roll's last Step, has a length of 1 or more Steps and has a velocity from 1 to 127.
15. THE Scene's own length SHALL be the longest of its Synth_Parts in Bars, with a minimum of 1 Bar, and the Drum_Roll, the Pad_Step_Row and any shorter Synth_Part SHALL repeat to fill it.
16. WHILE the table plays, THE Seance_Table SHALL play each unmuted Synth_Part's Roll_Notes on the transport, through the look-ahead scheduler, within 10 ms of each Step's time.

### Requirement 7: Patches

**User Story:** As a producer, I want to save, copy and share my own versions of each synth, so that I can use different sounds in different scenes.

#### Acceptance Criteria

1. THE App SHALL keep a Patch_Library of any number of named Patches per Engine_Kind, saved in the browser and shared by every record, with the Factory_Presets listed first and marked as factory.
2. THE Synth editor SHALL show the Patch's name, its Engine_Kind and one labelled control for each setting of Requirements 4 and 5.
3. WHEN the user presses "Save patch", THE App SHALL store the current settings under a name of 1 to 32 characters, and IF the name is already used by another Patch of the same Engine_Kind, THEN THE App SHALL ask whether to replace it and SHALL change nothing until the user confirms.
4. WHEN the user presses "Duplicate" on a Patch, THE App SHALL save a copy named `<name> copy` (cut to 32 characters), and WHEN the user edits a Factory_Preset, THE App SHALL save the edit as a new Patch and leave the Factory_Preset unchanged.
5. WHEN the user deletes a Patch that a Synth_Part of the current Project uses, THE App SHALL warn which Scenes use it and SHALL delete it only after the user confirms, and the Synth_Parts that used it SHALL keep a copy of its settings (Requirement 17).
6. WHEN the user chooses a Patch for a Synth_Part, THE Seance_Table SHALL apply it to that Synth_Part only, so that different Scenes and different Synth_Parts can use different Patches.
7. THE Patch SHALL be a JSON object with the fields `name`, `engine`, `params` and `schemaVersion` (1), and THE Audio_Modules SHALL provide a pure validator that accepts a Patch only WHEN `engine` is an Engine_Kind, `name` is 1 to 32 characters, and every `params` field required by the Engine_Kind is present, is a finite number inside its range, and no field of another Engine_Kind is present.
8. WHEN the user presses "Export patches", THE App SHALL download the Patch_Library (without Factory_Presets) as `gramophantom-patches.json` with the format name `gramophantom-patches`.
9. WHEN the user imports a patch file, THE App SHALL refuse the whole file with a message in plain words, and change nothing, IF the file is not JSON, is not an object, has the wrong format name, has a `schemaVersion` other than 1, is over 1 MB, or holds any Patch that fails the validator, and otherwise SHALL add the Patches, renaming a clash by adding ` 2`, ` 3` and so on.
10. FOR ALL valid Patches, exporting and then importing SHALL return an equivalent Patch (round-trip property), and a property test SHALL check that the validator never throws for any input value.
11. THE App SHALL render every Patch name as text and never as markup.

### Requirement 8: Live play from the keyboard and MIDI

**User Story:** As a producer, I want to play the spirits from my keyboard, so that I can hear a patch before I write notes.

#### Acceptance Criteria

1. THE Seance_Table SHALL provide a labelled toggle "Play with keyboard", off by default, that reports its pressed state to assistive technology.
2. WHILE "Play with keyboard" is on, THE Seance_Table SHALL map the lower row `Z X C V B N M , . /` and the upper row `Q W E R T Y U I O P` to a piano, SHALL show each key's letter on a visible key, and SHALL play the selected Synth_Part's synth.
3. WHILE the selected Synth_Part is in scale Snap_Mode and a Record_Key exists, THE Seance_Table SHALL map keys to successive scale degrees, and in chromatic Snap_Mode to successive semitones, where the upper row starts one octave above the lower row.
4. THE Seance_Table SHALL leave the Pad_Keys to the Pads, and the key `A`, `S`, `D`, `F`, `J`, `K`, `L` and `;` SHALL not play a synth note.
5. THE Seance_Table SHALL ignore key auto-repeat, SHALL ignore keys typed in a text field, number field or select, and SHALL not play a note when Ctrl, Alt or Meta is held.
6. WHEN the window loses focus, WHEN the toggle turns off, or WHEN the table stops, THE Seance_Table SHALL release every note of Live_Play.
7. WHEN the user presses "Connect MIDI", THE App SHALL request Web MIDI access with sysex off, and SHALL request it at no other time.
8. IF the browser does not provide Web MIDI or the user refuses access, THEN THE App SHALL show "MIDI isn't available in this browser" and SHALL disable the "Connect MIDI" control.
9. WHILE MIDI is connected, THE Seance_Table SHALL play note-on with its velocity (1 to 127) and note-off from every input device on the selected Synth_Part, in scale Snap_Mode snapped under Requirement 6, criterion 8, and SHALL ignore every other message.
10. WHEN a MIDI device disconnects, THE Seance_Table SHALL release the notes that device held and SHALL announce "MIDI device disconnected".
11. THE Seance_Table SHALL create no audio context for Live_Play until the user presses a key or plays a note after turning the toggle on or connecting MIDI.
12. Live_Play SHALL not be written to any roll in this spec.

### Requirement 9: Audio quality, scheduling and offline parity

**User Story:** As a producer, I want clean sound with no clicks or clipping, so that the instruments are usable in a finished beat.

#### Acceptance Criteria

1. THE Engine SHALL give every synth note an amp attack of at least 3 ms and a release of at least 10 ms, ramped, so that no note starts or stops with a step change in gain.
2. THE Engine SHALL allow at most 8 simultaneous notes per Synth_Part, and WHEN a 9th note starts, THE Engine SHALL release the oldest note with a ramp of at least 10 ms.
3. WHEN the table stops, THE Engine SHALL release every synth note with a ramp of at most 100 ms and SHALL leave no oscillator or buffer source running 500 ms after the stop.
4. THE Engine SHALL route the whole table into a limiter on the master bus, and the offline render SHALL use the same limiter settings.
5. THE Engine SHALL schedule synth notes, the Pad_Step_Row and Section changes through the existing Tone Transport and look-ahead scheduler (`LOOK_AHEAD` 0.2 s, `SCHEDULER_INTERVAL_MS` 50), and SHALL not add a second clock.
6. THE new Audio_Modules SHALL import nothing from `src/rights/`, `src/catalog/`, `src/worker/` or `src/app/engine/`, SHALL do no I/O, DOM access, clock read or Web Audio call, and the existing purity test (`tests/app/audio/purity.test.ts`) SHALL pass over them with each new file included in its scan.
7. THE existing timing tests SHALL keep passing, and the Table_API additions SHALL leave the behavior of the existing Table_API calls unchanged for a Project with one Scene and no Synth_Part.
8. WHEN the same Scene is played live and bounced, THE offline render SHALL build every synth voice, drum voice and Pad slice with the same parameter functions and the same node code path as live playback, and a test SHALL render a fixed Scene through both paths and compare them, where the two renders' difference SHALL stay below -60 dBFS RMS once the master gain is aligned.
9. THE Engine SHALL add no network request for any synth, and THE Seance_Table SHALL start no audio before the user presses play, a Pad, a Preview, the Record_Button after play, a Live_Play key or a MIDI note.
10. IF the browser's audio context is suspended or fails to start, THEN THE Seance_Table SHALL show a message that the audio could not start and SHALL leave the Project unchanged.

### Requirement 10: The dance card

**User Story:** As a producer, I want to line up my scenes into a song, so that the loop becomes an arrangement.

#### Acceptance Criteria

1. THE Dance_Card SHALL show the Song as an ordered list of Sections, each with its position number, a Scene (its Scene_Letter and name) and a length in Bars from 1 to 64.
2. WHEN the user presses "Add section", THE Dance_Card SHALL add a Section at the end that uses the selected Scene, with a length of the Scene's own length, and SHALL announce it.
3. IF the Song has 64 Sections or 256 Bars in total, THEN THE Dance_Card SHALL add nothing and SHALL show which limit was reached.
4. WHEN the user changes a Section's length to a value that is not a whole number from 1 to 64, or that would take the Song over 256 Bars, THE Dance_Card SHALL keep the old length and SHALL show the reason.
5. WHEN the user presses "Remove" on a Section, THE Dance_Card SHALL remove it and SHALL announce the new count.
6. THE Dance_Card SHALL let the user reorder Sections by dragging, and by "Move up" and "Move down" buttons on each Section, where "Move up" is disabled on the first Section and "Move down" on the last.
7. WHEN a Section moves, THE Dance_Card SHALL announce it in the Live_Region in the form "Moved B to position 2 of 4".
8. THE Audio_Modules SHALL provide pure functions to add, remove, move and resize Sections and to compute the Song's timeline (each Section's start Bar, end Bar and the total in Bars), and a property test SHALL check that for every sequence of operations the Sections stay in the order given, the start of each Section equals the end of the one before, the total equals the sum of the lengths, and every limit of criteria 1, 3 and 4 holds.
9. THE Audio_Modules SHALL provide a pure function that maps a position in Bars to a Section index and an offset in Bars, and a property test SHALL check that every position from 0 up to the total (excluded) maps to exactly one Section and that moving a Section changes no Section's length.
10. WHEN the user presses "Play song", THE Seance_Table SHALL start from Section 1 at Bar 0, and WHEN the user presses "Play from here" on a Section, THE Seance_Table SHALL start at that Section's first Bar.
11. WHILE the Song plays, THE Seance_Table SHALL apply each Section's Scene at the Section's first Bar (Requirement 2, criterion 5), SHALL repeat the Scene's content to fill the Section's length, SHALL cut it at the Section's end, and SHALL play the stems from the Phrase_Selection's start (or the record's start when there is no Phrase_Selection) and loop them by the existing loop rule.
12. WHILE the Song plays, THE Dance_Card SHALL highlight the current Section and SHALL show a playhead whose position is within 50 ms of the audible position, and SHALL mark the current Section for assistive technology with `aria-current`.
13. WHEN the user presses "Loop section" on a Section, THE Seance_Table SHALL loop that Section until the user turns it off, and SHALL show the loop toggle as pressed.
14. WHEN the Song reaches its last Bar with no loop on, THE Seance_Table SHALL stop and SHALL put the playhead at the start of the Song.
15. THE Dance_Card SHALL keep the Session_Tempo of the table and SHALL offer no per-Section tempo.
16. WHILE the Song plays, THE Seance_Table SHALL keep the Session_Tempo field, the Scene tabs and the Section list operable, and WHEN the user selects a Scene tab during Song playback, THE Seance_Table SHALL apply it as a live override until the next Section boundary.
17. THE Dance_Card SHALL render each Scene name as text and never as markup, and SHALL name each Section's controls with the Section's position and Scene (for example "Move up section 2, B").

### Requirement 11: Bounce

**User Story:** As a producer, I want to render my song to a WAV file with its credits, so that I can take it into my own session.

#### Acceptance Criteria

1. THE Dance_Card and the Scene_Strip SHALL each show a "Bounce" control, "Bounce song" and "Bounce scene" respectively, and the control SHALL be offered only WHERE the record's Export_Offer says it is cleared and has at least one WAV stem choice.
2. WHEN the user presses "Bounce", THE App SHALL show the existing US-use confirmation (`ConfirmUs`), SHALL start no render and send no provenance request until the user gives it, and SHALL include the text "our reading of US law, not legal advice".
3. WHEN the user gives the confirmation, THE App SHALL fetch the Provenance_File through the existing provenance path first, and IF the provenance request returns a refusal (a 404), THEN THE App SHALL ship nothing and SHALL show the same refusal message as the Export_Sheet.
4. THE Bounce SHALL use only the Published_Stems that the Export_Offer lists as WAV, SHALL not use the Reference_Lane (the original) and SHALL not use a withheld stem.
5. THE Bounce SHALL render with an `OfflineAudioContext` at 48 kHz, mono, and SHALL write a 24-bit PCM WAV file.
6. THE Bounce SHALL apply the same synth, drum, Pad, lane-mix and tempo-lock code paths as live playback, and WHERE a locked Lane cannot be stretched, THE Bounce SHALL fall back to unlocked playback exactly as live playback does.
7. THE Bounce SHALL end with the limiter and a final attenuation so that the file's peak is no higher than -1 dBFS, with the gain only reduced and never raised.
8. WHILE the Bounce renders, THE App SHALL show progress in whole percent from 0 to 100, updated at least once per second, SHALL announce the start and the end in the Live_Region, and SHALL offer a "Cancel" control that stops the render within 1 second and ships nothing.
9. IF the audio to render is longer than 10 minutes, THEN THE App SHALL refuse the Bounce before it starts, with a message that states the length and the limit.
10. IF the Song has no Section, or the Scene has no audible content, THEN THE App SHALL refuse the Bounce with a message and SHALL render nothing.
11. THE WAV SHALL carry a RIFF `LIST` `INFO` chunk with the title (`INAM`), the artist (`IART`), the date (`ICRD`), and a comment (`ICMT`) that names UCSB Library's Discography of American Historical Recordings as the source of the transfer, with its link, and the record's players WHERE the record lists them.
12. THE App SHALL name the WAV file with `exportFileName` and a kind of `song` for the Song or `scene-<letter>` for a Scene, so that the file name carries the artist, title and date as the stem exports do, and the cleaning of `exportFileName` SHALL apply to any user text that reaches a file name.
13. THE App SHALL deliver the Provenance_File with the WAV, byte for byte as the Export_Sheet delivers it, and SHALL reuse `runExport`, `exportFileName` and `exportRun` code and not re-decide rights.
14. THE Audio_Modules SHALL provide a pure WAV writer that takes mono float samples, a sample rate and an INFO field list and returns the bytes of a 24-bit PCM WAV, and a property test SHALL check that for every sample array the header sizes equal the actual lengths, the data length is 3 bytes per sample, the sample rate and bit depth read back from the header are 48000 and 24, and reading the data back returns each sample within 1 / 2^23 of its input (round-trip property).
15. THE Audio_Modules SHALL provide a pure peak and gain function, and a unit test SHALL check that a signal peaking above -1 dBFS is attenuated to -1 dBFS within 0.01 dB and that a signal peaking below -1 dBFS is returned unchanged.
16. IF the render fails, THEN THE App SHALL show a message that the bounce failed and why in plain words, SHALL ship no file and no provenance, and SHALL leave the Project unchanged.
17. THE App SHALL leave the Export_Sheet, its offer rules, P21 and P22 unchanged, and SHALL not change how rights are decided.

### Requirement 12: Save and load

**User Story:** As a producer, I want my work saved without pressing anything, and a file I can keep, so that I never lose a song.

#### Acceptance Criteria

1. THE App SHALL save the Project automatically for each record id in the Store, within 500 ms (debounced) of the last change, and WHEN the user leaves the Seance_Table.
2. THE Store SHALL be an interface over `localStorage` with keys namespaced `gramophantom.*`, SHALL hold JSON only and no audio, and SHALL add no IndexedDB, server or Cloudflare resource.
3. IF a save fails or the browser storage is full, THEN THE App SHALL show a message that the Project could not be saved in the browser and that "Export project" still works, and SHALL keep the table working in memory.
4. WHEN the user opens a record that has a saved Project, THE Seance_Table SHALL restore its Scenes, Song and Patches.
5. IF the saved Project cannot be read or fails the validator, THEN THE App SHALL set it aside under a key `gramophantom.setaside.<record id>`, SHALL start the table fresh, and SHALL show a notice that the saved Project could not be read.
6. THE Project SHALL embed a copy of every Patch that a Synth_Part uses, so that a Project_File is self-contained.
7. WHEN the user opens a Project, THE App SHALL add any embedded Patch that the Patch_Library lacks (renaming a clash with a different setting by adding ` 2`) and SHALL leave Patches already in the Patch_Library unchanged.
8. THE Project_File SHALL be a JSON object with the fields `format` (`gramophantom-project`), `schemaVersion` (1), `recordId`, `tempo`, `scenes`, `song` and `patches`.
9. WHEN the user presses "Export project", THE App SHALL download the Project as `<name>.gramophantom.json`, where the name goes through `exportFileName` cleaning.
10. WHEN the user imports a Project_File, THE App SHALL refuse it with a message in plain words, and change nothing in the saved Project, IF the file is not JSON, is not an object, has the wrong format name, has a `schemaVersion` that is older or newer than 1, has a `recordId` that differs from the open record (the message SHALL name both ids), is over 1 MB, or has any field out of range or of the wrong type under the validators of Requirements 2, 6, 7 and 10.
11. IF an import is refused, THEN THE App SHALL not throw, SHALL not leave the table in a half-loaded state, and SHALL keep the Project that was open.
12. WHEN an import succeeds, THE App SHALL ask for confirmation if the open Project has any non-empty Scene, and SHALL replace the Project only after the user confirms.
13. THE Audio_Modules SHALL provide the pure Project validator and serializer, and a property test SHALL check that for every valid Project, serialising and then parsing returns an equivalent Project (round-trip), and that for every JSON value (valid or not) the validator returns either a valid Project or a refusal reason and never throws.
14. THE Project SHALL hold the Session_Tempo and SHALL restore it as a whole number from 60 to 180.

### Requirement 13: Layout and phone tabs

**User Story:** As a producer on any device, I want the new panels to fit my screen, so that I can build a song anywhere.

#### Acceptance Criteria

1. THE Seance_Table SHALL show the Scene_Strip above the Lanes, and below the Lanes a desk with Pads, Drum roll (with the Pad_Step_Row), Synths and Dance card.
2. WHILE the viewport is at least 768 px wide, THE Seance_Table SHALL show Synths and Dance card as panels of the desk, with no content clipped and no horizontal page scroll.
3. WHILE the viewport is narrower than 768 px, THE Seance_Table SHALL show the desk as four tabs (Pads, Drum roll, Synths, Dance card) extending the existing `deskTab` bar, with the selected tab reported to assistive technology.
4. THE Melodic_Roll SHALL scroll horizontally inside its own container at 360 px wide, with each cell at least 44 x 44 px, and the document's scroll width SHALL equal its client width at each Viewport_Size.
5. THE Seance_Table SHALL keep the sticky Transport_Bar and the Mini_Player clear of the new content, so that the last control of every panel can be reached by scrolling, ending at least 8 px above the Mini_Player.
6. THE Seance_Table SHALL keep every behavior of the shop-redesign spec for the Transport_Bar, Lanes, Pads and Drum_Roll that this spec does not change.

### Requirement 14: Accessibility

**User Story:** As a producer who uses a keyboard or a screen reader, I want every new control to be reachable and named, so that I can build a song without a mouse.

#### Acceptance Criteria

1. THE App SHALL give every new control an accessible name, reachable from the keyboard in visual reading order, with a visible focus indicator of at least 3 to 1 contrast, and a target of at least 44 x 44 px (the 44 px minimum is exempt from the multiple-of-8 rule).
2. THE Melodic_Roll SHALL be a grid with roving tabindex, WHERE the arrow keys move the focus to the adjacent cell and leave it unchanged at an edge, and Space and Enter toggle the focused cell.
3. THE Melodic_Roll SHALL name each cell with its note, Step, state and velocity, in the form "C4, step 3, on, velocity 96", and "C4, step 3, off" for an empty cell, and SHALL show on or off by a mark other than colour alone.
4. THE Scene_Strip SHALL be a tablist, with arrow keys moving between tabs.
5. THE Dance_Card SHALL be operable without a pointer, using "Move up", "Move down", "Remove" and the length field of each Section.
6. THE App SHALL announce, once per change, in the Live_Region within 1 second: a Scene change, recording on and off, a Take undone, a Section moved, a Bounce start, progress milestones (every 25 percent), the end or failure of a Bounce, a refused import, and a save failure.
7. WHERE the user prefers reduced motion, THE App SHALL replace the new decorative movements (the pending-Scene pulse, the Section highlight slide, the record light pulse and the roll playhead glow) with a fade of at most 300 ms or no movement, and the playhead SHALL still show the position without easing.
8. THE test suite SHALL include component tests of the Scene_Strip, the Pad_Step_Row, the synth editor, the Melodic_Roll, the Dance_Card and the Bounce dialog, and each SHALL pass the markup scanner at `tests/app/a11y/scan.ts` (no control without a name, no toggle, tab or checkable cell without a state, no dialog without a name). THE scanner SHALL be extended only to add rules, never to remove them, and no axe dependency SHALL be added.
9. THE App SHALL render every user-entered name (Scene, Patch, Project) as text and SHALL never insert it as markup.

### Requirement 15: Look v2, tokens and licences

**User Story:** As the shop owner, I want the new screens to look like the rest of the shop, so that the table is one instrument.

#### Acceptance Criteria

1. THE new styles SHALL read every colour, size, space step, radius, shadow and duration through the Design_Tokens of `src/app/styles/tokens.css`, and the existing colour-literal test SHALL pass over every new stylesheet and component style.
2. IF a new colour or texture is needed, THEN THE tasks SHALL add its token to `src/app/styles/tokens.css` first, with its contrast pairs covered by the existing contrast test.
3. THE new screens SHALL use the four Look v2 typefaces (Bodoni Moda, Big Shoulders Display, Atkinson Hyperlegible, IBM Plex Mono) for their roles, and SHALL load no font or other asset from a host outside the App's origin.
4. THE new controls SHALL be drawn as bakelite and brass controls, with each Synth_Part and each Spirit_Synth accent in a glow token and a text label (colour never alone), and the melodic roll SHALL use the roll tokens (`--roll-paper`, `--roll-ink`, `--roll-hole`, `--roll-playhead`, `--roll-rule*`).
5. THE new motion SHALL use only the existing duration tokens, each from 100 to 1200 ms.
6. THE spec's work SHALL add no runtime dependency, and IF a task finds one is unavoidable, THEN THE task SHALL stop and record it in the task notes, unless the licence is MIT, ISC, BSD, Apache or OFL and `npm run check:licenses` and `npm run check:bundle` pass.
7. THE spec's tasks SHALL include an update of `.kiro/steering/design-language.md` that names the new motifs (scene strip, dance card, melodic roll, spirit synth panel) using existing tokens.
8. THE copy of the new screens SHALL be dry and warm and never about the people on the records, SHALL show no artist photo and no label logo, and SHALL write no slur anywhere.

### Requirement 16: Guard rails

**User Story:** As the shop owner, I want the song builder to leave rights, deployment and history alone, so that nothing about what is free changes.

#### Acceptance Criteria

1. THE spec's work SHALL leave every file in `src/rights/` and `tests/rights/` byte-for-byte unchanged, and the final task SHALL confirm this by showing that `git diff` and `git status` report no added, modified, renamed or deleted file under those two folders.
2. THE spec's work SHALL run no `cf deploy` command, SHALL use no `--remote` flag, and SHALL make no network request from the App to any origin other than its own.
3. THE spec's work SHALL make no git commit.
4. THE spec's work SHALL leave the properties P10, P12, P13, P20, P21 and P22 and their test files unchanged and passing, and every existing test SHALL still pass.
5. THE spec's work SHALL not change what is cleared, refused or exported, nor the contents of the Provenance_File.
6. THE spec's work SHALL run every command and npm script in PowerShell 7 on Windows 11 and SHALL add no bash-only syntax to any script or documented command.
7. THE spec's work SHALL add no `any` escape and SHALL compile in TypeScript strict mode for the app and the Worker, and the scripts SHALL compile under `tsconfig.cli.json`.
8. THE final task SHALL review every file added or changed by this spec for slurs, artist photos and label logos, and for colour literals outside the token file.
9. IF a task cannot be done without breaking criteria 1 to 3 or Requirement 15 criterion 6, THEN THE spec's work SHALL stop that task, SHALL leave it open, and SHALL record in the task notes which task it was and which criterion blocked it.

### Requirement 17: Tests and browser checks

**User Story:** As the shop owner, I want the song builder tested and seen in a real browser, so that I know it works before I use it.

#### Acceptance Criteria

1. THE test suite SHALL include a unit test for each new pure Audio_Module: `parseRecordKey`, `quantiseToStep`, `snapToScale`, the Roll_Note edit functions, the Scene snapshot functions, the Song timeline functions, the Patch validator, the Project validator and serializer, the synth parameter functions, the peak and gain function and the WAV writer.
2. THE test suite SHALL include the property tests named in Requirements 1, 3, 6, 7, 10, 11 and 12, numbered from P35, each run for at least 100 cases and each in a file named `P<N>-<slug>.property.test.ts` under `tests/app/`, with shared generators added to `tests/app/generators.ts`.
3. THE test suite SHALL include a test that renders a fixed Scene through the offline path and asserts a peak above 0.001, a peak at or below -1 dBFS after the Bounce attenuation, and no sample jump above 0.5 between neighbouring samples at any note start or stop of a Generated_Engine.
4. THE test suite SHALL include a test of the Store with a full `localStorage` (a save that throws) that asserts the message and the table's continued operation, and a test that a refused import changes nothing.
5. `scripts/check-browser.ts` SHALL be extended to open `columbia-14093-d-down-home-blues` on the Dev_Server at each of the Viewport_Sizes and SHALL check that: the Scene_Strip shows 8 tabs; selecting Scene B and adding a Synth_Part with a Factory_Preset works; a note can be placed on the Melodic_Roll by keyboard; a hit of Pad 1 while recording lands on a Step of the Pad_Step_Row; a Song of 3 Sections plays and highlights each Section in turn; a Bounce of Scene A runs, reaches 100 percent and delivers a WAV whose header says 48000 Hz and 24 bits; the document's scroll width equals its client width.
6. `scripts/look-v2-shots.ts` SHALL be extended to save a screenshot of the Scene_Strip with the Synths panel, the Melodic_Roll, the Dance_Card and the Bounce dialog at each Viewport_Size, and the results (screenshots, measurements, pass or fail) SHALL be written to `.kiro/specs/song-builder/checks/`.
7. IF the Dev_Server is not reachable on `localhost:5173`, THEN THE task notes SHALL state that the browser checks did not run and why, no server SHALL be started, and the task SHALL stay open.
8. IF any single browser check cannot run or fails, THEN THE task notes SHALL name that check and the failing measurement, and the task SHALL stay open.
9. THE browser checks SHALL make no request to any host other than the Dev_Server's origin.

## Assumptions and open questions

Every item below was decided without the owner, who is away. Each is open for the owner to change on review.

1. **`musicalKey` needs a small API addition.** The catalog stores it but `GET /api/records/:id` does not return it. Requirement 1 adds it read-only in the Worker and the API types. It touches no rights or cleared/refused logic. The key may be absent, and then synths fall back to chromatic with the note "No key known for this record".
2. **Key string format.** Requirement 1 assumes `<tonic> <mode> <+/-cents>c` with sharps only (no flats), cents from -50 to +50. If the pipeline writes flats or other forms, the validator in the design phase must follow the pipeline's real output. Open question: does any stored key use flats?
3. **Accessibility scan.** The "a11y scan" is the project's markup scanner at `tests/app/a11y/scan.ts`, not axe. No axe dependency is added. Extending the scanner means adding rules only.
4. **Recording captures pad hits only.** Synth Live_Play is not recorded into rolls (out of scope). Notes are written by hand in the Melodic_Roll.
5. **The bounce is mono.** It matches the 48 kHz 24-bit mono stem WAVs. Stereo is out of scope.
6. **Storage.** `localStorage` behind a Store interface, JSON only. Patches are a library shared across records. A Project embeds copies of the Patches it uses. A full or failing save shows a message and the table keeps working in memory. No IndexedDB, no server.
7. **Autosave timing.** About 500 ms after the last change and on leaving the table. Assumed that a debounce of 500 ms is acceptable.
8. **File limits.** 1 MB for Project and patch files. Open question: a Project with 8 Scenes, 4 parts of 4 Bars each and 64 Sections is well under this, but the design phase should confirm the size of the largest valid Project.
9. **Single-level Undo for Scenes.** One "Undo" covers Clear, Duplicate-over and Delete of a Scene, and a newer action replaces it. Recording has its own Undo of up to 20 Takes. Requirement 6, criterion 11 (chromatic off) was simplified with the reviewer's approval (the owner was away): turning Chromatic off snaps every note at once, announces how many moved, and is an ordinary edit that the Scene Undo does not cover.
10. **Scene switching.** While playing, a Scene change waits for the next Bar boundary. While stopped, it is immediate. During Song playback, a Scene tab acts as a live override until the next Section boundary.
11. **Section and Scene length.** Section length 1 to 64 Bars, at most 64 Sections and 256 Bars. A Scene's own length is its longest Synth_Part (1 to 4 Bars, minimum 1). Drums and the Pad_Step_Row are 1 Bar and repeat. The Scene's content loops to fill a Section and is cut at its end.
12. **Stems in a Song.** Stems play from the Phrase_Selection start (or the record start) and loop by the existing loop rule. Whether stems should instead run continuously across Sections is an open question for the design phase.
13. **Synth limits.** 8 simultaneous notes per part, attack at least 3 ms and release at least 10 ms, at most 4 parts per Scene, 32-character Patch names, 24-character Scene names.
14. **Detune.** "Tune to the record" is on by default and detunes every synth by the Record_Key's cents offset. The Sampler's root is the key's tonic in octave 4.
15. **Offline equals live.** Both paths share the same parameter functions and node code. The -60 dBFS RMS difference in Requirement 9, criterion 8 is a starting value to be tuned in the design phase, since the Stretcher and the Tone Transport may add small timing differences.
16. **Bounce rules.** Offered only for cleared records with a WAV offer, after the same US-use confirmation. The provenance is fetched first, and a 404 ships nothing. The 10-minute limit and the INFO chunk fields (`INAM`, `IART`, `ICRD`, `ICMT`) are assumptions. Open question: whether the players should go in `ICMT` or in a custom chunk.
17. **Reused export code.** The Bounce delivers the Provenance_File and file names through the existing export code. P21 and P22 stay untouched. If `exportFileName` cannot take the kinds `song` and `scene-<letter>` without a change, the design phase must add a wrapper and not edit the function.
18. **Phone layout.** Under 768 px the desk has four tabs. At 768 px and wider, Synths and Dance card are panels. The boundary is an assumption and could instead follow the 1024 px breakpoint of the shop-redesign spec.
19. **MIDI.** Requested only on "Connect MIDI", no sysex, desktop browsers only. Mobile MIDI is out of scope.
20. **Keyboard map.** Two letter rows as a piano, with `A S D F J K L ;` left to the Pads. Because the Pad_Keys occupy the home row, the piano rows are Z-row and Q-row only.
21. **Scope.** The brief is large for about a week of tasks. If the schedule slips, the suggested order of cutting is: the Sampler's start/loop points and glide, then the Parlour organ and Ether pad engines, then Project file import, then the Bounce of a single Scene. The Bounce of the whole Song and the scenes themselves are the core and should not be cut.
22. **Property numbers.** The design and tasks phases assign the numbers from P35.
