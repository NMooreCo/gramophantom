# Requirements Document

## Introduction

A full song needs sections that sound related but not identical: Verse 1 and Verse 2, a quieter last chorus. Today the Scene_Strip offers `duplicateScene` (`src/app/audio/sceneModel.ts`), which makes an exact copy, so a producer who wants a second verse copies the first and then re-edits it by hand. The Takes of song-shelf (`src/app/audio/starterTake.ts`) vary a whole starter song, never one Scene.

This spec adds Scene_Variations: one press writes a new Scene that is related to the selected Scene and different from it. It has four parts:

1. "Write a variation" on the Scene_Strip, with five choices and a Strength.
2. A pure, seeded Variation_Module that every variation comes from, so the same inputs always give the same Scene.
3. "Another", which re-rolls the variation just written.
4. "Vary the repeats" in the Program_View, which gives each repeated Section of a Song its own variation.

Facts read from the code and the earlier specs:

- A `Scene` holds `name`, `lanes` (mute, solo and locked per Lane), `phrase`, `pattern` (the drum roll, five voices by 16 steps), `padSteps` (one 16-step row of Pad_Refs) and `parts` (up to `MAX_PARTS` = 4 Synth_Parts, each with `patchId`, `volume`, `mute`, `snapMode`, `bars`, `notes` and `followChords`). There are `SCENE_SLOTS` = 8 slots, lettered A to H, and a Scene name is 1 to `MAX_NAME` = 24 characters. A new Scene's name is its slot letter.
- `firstEmptySlot` returns the first slot that is null or holds an empty Scene, or -1. `duplicateScene` is a deep copy with the same name. `validateScene` checks a Scene.
- The Starter's tables of drum patterns (`INTRO_PATTERNS`, `VERSE_PATTERNS`, `CHORUS_PATTERNS` in `starterTake.ts`) list hits per voice for 16 steps. `BASS_RANGE` is MIDI 28 to 55 and `MELODY_RANGE` is 60 to 84 (`starter.ts`). `scaleRows(key)` lists the notes of a Record_Key's scale. `mulberry32` and `hashSeed` (`prng.ts`) are the seeded PRNG.
- A Section is `{ sceneIndex, bars, chords?, overrides? }`. Its overrides name Synth_Parts by index (`mutedParts`) and Tracks by id (`trackMutes`). A Song has at most 64 Sections and 256 Bars.
- The Project_File is schema version 4. It stores Scenes, the Song, Pad_Banks, embedded Patches, Guest_Entries and the Mix. `validateProject` checks all of it, including that every Pad_Ref names a bank that exists and every borrowed record resolves to a Guest_Entry.
- The Scene Undo in `useScenes.ts` is a single level: it keeps the slot as it was before the last Scene action.
- The Mixing_Desk's Frozen_Reference (`tests/`) fixes the default-mix Bounce byte for byte. Its property is P103.
- The highest property number in use is P111 (mixing-desk). This spec numbers its properties from P112.

Out of scope: any change to the rights gate, `src/rights/`, `tests/rights/` or the Worker; the Frozen_Reference and its fixtures; a change to what the Bounce renders or to the Provenance_File; variation of the Song's Sections, Chords, transitions or Mix; creating Lanes, Guest_Entries or Pad_Banks; learning from the user's edits; new runtime dependencies.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Seance_Table**: The full-viewport workspace where Summon raises a record's stems as lanes.
- **Scene_Strip**: The row of Scene tabs above the Seance_Table, with its Scene actions.
- **Program_View**: The Arrange mode of the Seance_Table, which holds the Program grid.
- **Project**, **Project_File**, **Scene**, **Scene_Slot**, **Lane**, **Pad_Bank**, **Pad_Ref**, **Section**, **Song**, **Chord**, **Synth_Part**, **Patch**, **Patch_Library**, **Factory_Preset**, **Guest_Entry**, **Starter**, **Record_Key**, **Bounce**, **Provenance_File**, **Frozen_Reference**, **Default_Mix**, **Live_Region**, **Mini_Player**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**: As defined in the song-builder, the-program, guest-spirits, first-visit, song-shelf and mixing-desk specs. The Record_Key is the `RecordKey` type in `src/app/audio/recordKey.ts`.
- **Source_Scene**: The Scene a variation is made from. It is the selected Scene for "Write a variation" and the Scene a repeated Section points at for "Vary the repeats".
- **Variation**: A Scene written by the Variation_Module from a Source_Scene.
- **Variation_Module**: The pure module in `src/app/audio/` that turns a Source_Scene, a Variation_Input and the record's data into a Variation.
- **Variation_Input**: The Seed, the Aspect_Choices, the Strength, the Record_Key, the Patch pool and the Pad_Banks that one variation reads.
- **Aspect**: One of five things a variation may change: melody, bass, drums, pads, sound.
- **Aspect_Choices**: The set of Aspects the producer has ticked. All five are ticked by default.
- **Strength**: One of Subtle, Clear or Bold. Clear is the default.
- **Aspect_Budget**: The most Aspects a variation may change: 1 for Subtle, 2 for Clear, 5 for Bold.
- **Seed**: A whole number from 0 to 4294967295 that the Variation_Module draws from through `mulberry32`.
- **Rhythm**: Of a Scene, the set of drum hits (voice and step), the set of occupied pad-step cells, and the start step and length of every Synth_Part note.
- **Melody_Part**: A Synth_Part whose notes have a median pitch of `MELODY_RANGE.min` or higher.
- **Bass_Part**: A Synth_Part whose notes have a median pitch of `BASS_RANGE.max` or lower. A Synth_Part with no notes, or with a median pitch between the two, is neither.
- **Effective_Key**: The Record_Key, or C major (tonic 0, mode major) when the record has no key.
- **Variation_Name**: The name given to a Variation, built from its Source_Scene's name by the rule in Requirement 1.
- **Variation_Undo**: The single-level Undo entry that restores the Scene_Slots, the Song and the embedded Patches that a variation action changed.
- **Variation_Panel**: The control group on the Scene_Strip that holds "Write a variation", the Aspect_Choices, the Strength and "Another".
- **Repeat_Pass**: One press of "Vary the repeats".
- **Repeated_Section**: A Section whose Scene is also the Scene of an earlier Section of the same Song.
- **Seance_Chunk**: The lazily loaded chunk that holds the Seance_Table code.
- **Entry_Budget**: The size limit that `npm run check:bundle` enforces on the entry chunk.
- **Design_Tokens**: The custom properties of `src/app/styles/tokens.css`.
- **Checks_Folder**: `.kiro/specs/scene-variations/checks/`.

## Requirements

### Requirement 1: Write a variation

**User Story:** As a producer, I want one press to turn the selected Scene into a related but different Scene, so that Verse 2 does not sound like Verse 1.

#### Acceptance Criteria

1. THE Scene_Strip SHALL show a "Write a variation" button that acts on the selected Scene.
2. WHEN the user presses "Write a variation", `firstEmptySlot` of the Scene_Slots is not -1 and the Source_Scene holds content, THE Seance_Table SHALL write a Variation into the slot at `firstEmptySlot`.
3. WHEN a Variation is written, THE Seance_Table SHALL select the new Scene, put it on the table, and announce in the Live_Region the Variation_Name, the slot letter, the Source_Scene's letter and that Undo is available.
4. THE Variation_Name SHALL be built from the Source_Scene's name with all trailing spaces and digits removed (the base), followed by the smallest whole number from 2 up that makes the name different from every Scene name in the Scene_Slots. WHERE the base is a single Scene letter, THE Variation_Name SHALL be the base followed directly by the number, such as "A2". WHERE the base is anything else, THE Variation_Name SHALL be the base, one space and the number, such as "Verse 2".
5. IF the Variation_Name would be longer than `MAX_NAME` characters, THEN THE Variation_Module SHALL cut characters from the end of the base until the whole name is at most `MAX_NAME` characters, keeping the number.
6. IF `firstEmptySlot` is -1, THEN THE "Write a variation" button SHALL be disabled with `aria-disabled` set to true and SHALL show the visible reason "All 8 scenes are in use. Clear or delete one to make room."
7. IF the Source_Scene is empty (`isEmptyScene`), THEN THE "Write a variation" button SHALL be disabled with `aria-disabled` set to true and SHALL show the visible reason "This scene is empty. There is nothing to vary."
8. WHEN the "Write a variation" button shows a reason from criterion 6 or 7, THE Scene_Strip SHALL show the reason as text in a line whose height is reserved whether or not a reason is shown, and SHALL name that text as the button's accessible description.
9. WHEN the user presses Undo after a variation is written, THE Seance_Table SHALL restore the new Variation's Scene_Slot to empty, restore the selected Scene to the Source_Scene, and announce the undo in the Live_Region.
10. WHEN a Variation is written, THE Seance_Table SHALL leave the Source_Scene, every other Scene_Slot, the Song, the Pad_Banks, the Guest_Entries and the Mix unchanged, except for the Patch embedding of Requirement 2, criterion 8.
11. IF the Variation_Module cannot produce a Variation that differs from the Source_Scene, THEN THE Seance_Table SHALL write nothing, SHALL show and announce in the Live_Region the reason "Nothing to change with these choices. Tick more, or choose a stronger Strength.", and SHALL leave the Undo entry unchanged.

### Requirement 2: What a variation changes

**User Story:** As a producer, I want to choose which parts of the Scene change, so that I keep the parts I like.

#### Acceptance Criteria

1. THE Variation_Panel SHALL show five checkboxes named "Melody", "Bass", "Drums", "Pads" and "Sound", all ticked by default, and a Strength group with Subtle, Clear and Bold, with Clear chosen by default.
2. WHEN "Melody" is ticked and the Source_Scene has a Melody_Part with at least one note, THE Variation_Module SHALL change that part's notes in one of two ways chosen from the Seed: (a) keep every note's start step and length and give each note a new pitch from a seeded contour, or (b) keep the part's Bars and the Chords, and give the notes new start steps and lengths, with the same note count as the source and pitches from the same seeded contour.
3. WHEN "Bass" is ticked and the Source_Scene has a Bass_Part with at least one note, THE Variation_Module SHALL rewrite that part's notes as one of three bass shapes chosen from the Seed (root and fifth, walking, or pedal), with every pitch inside `BASS_RANGE`.
4. WHEN "Drums" is ticked and the Source_Scene's drum roll has at least one hit, THE Variation_Module SHALL replace the roll with one pattern that is chosen from the Seed, comes from `INTRO_PATTERNS`, `VERSE_PATTERNS` or `CHORUS_PATTERNS`, is not equal to the source's roll, and meets the density rule the Seed chose: the same number of hits as the source (same density), fewer hits (lighter), or more hits (busier).
5. IF no pattern in those tables meets the density rule that the Seed chose, THEN THE Variation_Module SHALL leave the drum roll unchanged and SHALL count Drums as not changed.
6. WHEN "Pads" is ticked and the Source_Scene's pad-step row has at least one filled cell, THE Variation_Module SHALL give each filled cell a different filled Pad of the same Pad_Bank, chosen from the Seed, keeping which cells are filled, and SHALL leave a cell unchanged when its bank has no other filled Pad.
7. WHEN "Sound" is ticked, THE Variation_Module SHALL give each of up to two Synth_Parts, chosen from the Seed, a different Patch of the same engine, taken from the Patch_Library entries the producer saved first and then from the Factory_Presets, and SHALL leave a part unchanged when no other Patch of its engine exists.
8. WHEN a Variation uses a Patch that the Project does not yet embed, THE App SHALL embed it in the Project in the way the Project_File already embeds a Patch that a Synth_Part uses.
9. IF the Project cannot embed a Patch that a Variation uses, THEN THE Variation_Module SHALL leave that part's Patch unchanged, SHALL count Sound as not changed for that part, and SHALL leave the Project's embedded Patches as they were before the Variation.
10. THE Variation_Module SHALL keep the Lanes' mute, solo and locked states, the Scene's phrase, the Synth_Parts' count and order, each part's `volume`, `mute`, `snapMode`, `bars` and `followChords`, and the Section Chords exactly as in the Source_Scene.
11. THE Variation_Module SHALL treat a Synth_Part that is neither a Melody_Part nor a Bass_Part as unchanged by "Melody" and "Bass", and SHALL change it only through "Sound".
12. THE Strength SHALL set the Aspect_Budget: WHEN the Strength is Subtle, THE Variation_Module SHALL change at most one Aspect; WHEN Clear, at most two Aspects; WHEN Bold, every ticked Aspect that can change. An Aspect "can change" when its criterion above (2, 3, 4, 6 or 7) finds a source part to change and does not fall under criterion 5 or 9.
13. WHEN the ticked Aspects that can change number more than the Aspect_Budget, THE Variation_Module SHALL choose which of them to change from the Seed, and SHALL leave the others unchanged.
14. WHILE the Strength is Subtle, THE Variation_Module SHALL keep the Source_Scene's Rhythm: it SHALL offer only melody option (a), bass shapes that keep the source's note start steps and lengths, pad picks and Sound, and SHALL NOT change the drum roll or use melody option (b) of criterion 2.
15. WHILE the Strength is Subtle and only "Drums" is ticked, THE Variation_Panel SHALL show the reason "Subtle keeps the rhythm, so it can't change the drums. Choose Clear or Bold." and SHALL disable the "Write a variation" button, with that reason as its accessible description.
16. THE Variation_Panel SHALL keep the Aspect_Choices and the Strength as page state for the Visit and SHALL NOT store them in the Project, the browser's storage or the server.

### Requirement 3: Deterministic, safe variations

**User Story:** As a producer, I want a variation to be repeatable and always valid, so that I can trust it and never lose a song to it.

#### Acceptance Criteria

1. THE Variation_Module SHALL be a pure module with no I/O, no DOM, no clock, no `Math.random` and no Web Audio, and SHALL return, for the same Source_Scene and Variation_Input, a Scene that serializes to the same text on every call (property P112).
2. WHEN a Variation is written for the first time, THE Variation_Module SHALL derive its Seed from the Source_Scene's content, the record id and the counter of variations written in the Visit, so that the Seed is a whole number from 0 to 4294967295.
3. WHEN a Project containing a Variation is reloaded, THE App SHALL leave every note, Aspect value and Seed of that existing Variation unchanged.
4. THE Variation_Module SHALL never change its Source_Scene value, and THE App SHALL never change the Source_Scene's Scene_Slot (property P113).
5. THE Variation_Module SHALL give every melody and bass pitch it writes a pitch that lies on the Effective_Key's scale (`scaleRows`), inside `MIN_PITCH` to `MAX_PITCH`, inside `MELODY_RANGE` for a melody note and inside `BASS_RANGE` for a bass note (property P114).
6. THE Variation_Module SHALL give every note it writes a step inside the roll of its part, a length of at least 1 step that ends at or before the last step of the roll, and a velocity from 1 to 127 (property P114).
7. IF the record has no Record_Key, THEN THE Variation_Module SHALL use C major as the Effective_Key.
8. THE Variation_Module SHALL refer only to the record's own Lanes already present in the Source_Scene's `lanes`, and to Pad_Banks, Pads and Guest_Entries that the Project already holds, and SHALL add no Lane, Pad_Bank, Pad or Guest_Entry (property P115).
9. WHEN a Variation is written into a Project that passes `validateProject`, THE resulting Project SHALL pass `validateProject`, with its Scene passing `validateScene`, its Scene name 1 to 24 characters long, every Pad_Ref resolving to a filled Pad, every `patchId` resolving to an embedded Patch, and every Section's `sceneIndex` and part index still valid (property P116).
10. THE Variation_Module SHALL write a Variation whose count of Aspects with values that differ from the Source_Scene is at most the Aspect_Budget of the chosen Strength, for all Source_Scenes, Variation_Inputs and Strengths (property P117).
11. WHERE the Strength is Subtle, THE Variation_Module SHALL write a Variation whose Rhythm equals the Source_Scene's Rhythm, for all Source_Scenes and Variation_Inputs (property P118).
12. IF the first Seed gives a Variation equal to the Source_Scene, THEN THE Variation_Module SHALL try the next seven Seeds in order (eight Seeds in total), use the first that gives a Variation that differs, and write no Scene change until one is found.
13. IF none of the eight Seeds gives a Variation that differs from the Source_Scene, THEN THE Variation_Module SHALL return the refusal that Requirement 1, criterion 11 shows, and THE App SHALL leave the Project unchanged.
14. THE Variation_Module SHALL write each Aspect from its own PRNG stream, derived from the Seed and the Aspect's name, so that ticking or unticking one Aspect leaves the values another Aspect writes unchanged for the same Seed.

### Requirement 4: Another

**User Story:** As a producer, I want to re-roll a variation I do not like, so that I can find one I do without piling up Scenes.

#### Acceptance Criteria

1. WHEN a Variation has just been written or re-rolled, THE Variation_Panel SHALL show an enabled "Another" button that acts on that Variation's slot, within 100 ms of the write completing.
2. WHEN the user presses "Another", THE Seance_Table SHALL replace the contents of the slot of the Variation just written with a new Variation made from the same Source_Scene, using a new Seed, the Aspect_Choices and Strength current at the time of the press, and the same Variation_Name as before.
3. WHEN the user presses "Another" and the new Variation has been written, THE Seance_Table SHALL select the new Variation and announce it in a screen-reader live region, naming the Variation_Name, within 500 ms of the write completing.
4. WHEN the user presses "Another", THE Seance_Table SHALL leave the Source_Scene and every other Scene_Slot unchanged, so that the number of Scene_Slots in use is the same before and after the press.
5. WHEN the user presses "Another" and the new Variation has been written, THE Seance_Table SHALL record exactly one Variation_Undo entry, so that one Undo restores the slot to the Variation as it was before "Another", including its Variation_Name and the Seed, Aspect_Choices and Strength held in page state for it.
6. IF writing the new Variation fails, THEN THE Seance_Table SHALL leave the slot, the selection and the Undo history as they were before the press, show an error message indicating that the variation could not be re-rolled, and keep the "Another" button enabled.
7. WHILE the slot of the Variation just written has been edited, cleared, deleted, renamed or overwritten since it was written, or the Source_Scene has been edited since the Variation was written, THE Variation_Panel SHALL disable the "Another" button and show the visible reason "Another works on a variation you have not edited yet." next to the button, also exposed as the button's accessible description.
8. THE Seance_Table SHALL compute the new Seed of criterion 2 as a deterministic function of the previous Seed and the count of "Another" presses for that Variation (1 for the first press), so that the same presses in the same order from the same starting Seed give the same sequence of Variations.

### Requirement 5: Use in the Song

**User Story:** As a producer, I want to point a Section at a variation, and to give the repeats of a Song their own variations in one press, so that the form of my song stops repeating itself.

#### Acceptance Criteria

1. WHEN the user chooses a Variation in the existing Scene choice of the Section editor or the Dance_Card, THE Program_View SHALL point that Section at the Variation with no new control, and the Section's Bars, Chords and overrides SHALL stay unchanged.
2. THE Program_View SHALL show a "Vary the repeats" button.
3. WHEN the user presses "Vary the repeats", THE Seance_Table SHALL walk the Song's Sections in order and, for each Repeated_Section, write a Variation of that Section's current Scene with the Strength Clear and the current Aspect_Choices into the lowest-numbered free slot, and point that Section at it.
4. WHEN a Repeat_Pass writes a Variation, THE Seance_Table SHALL leave unchanged the first Section that plays each Scene and that Scene itself, and SHALL give each Repeated_Section its own Variation with its own Seed, derived from the Scene, the Section's index and the record id, so that the same Song, Scene, Section index and record id always give the same Seed and two Repeated_Sections in one pass never share a Seed.
5. IF a Repeat_Pass has fewer free slots than Repeated_Sections, THEN THE Seance_Table SHALL vary the earliest Repeated_Sections in Song order that fit, leave the remaining Repeated_Sections pointing at their Scene, and announce "Varied <n> of <m> repeats. No free scenes left." where n is the number varied and m is the number of Repeated_Sections.
6. IF the Song has no Repeated_Section, THEN THE Program_View SHALL disable the "Vary the repeats" button and show the visible reason "No scene repeats in this song."
7. IF the Song has at least one Repeated_Section and no Scene_Slot is free, THEN THE Program_View SHALL disable the "Vary the repeats" button and show the visible reason "All 8 scenes are in use. Clear or delete one to make room."
8. WHEN a Repeat_Pass completes, THE Seance_Table SHALL record exactly one Variation_Undo entry, so that one Undo restores every changed slot and every changed Section to its state before the pass, and SHALL announce how many repeats were varied and that Undo is available.
9. WHEN a Repeat_Pass completes, THE Seance_Table SHALL leave each Section's `bars`, `chords` and `overrides` unchanged, and every Section override that names a Synth_Part index or a Track id SHALL stay valid, because a Variation keeps the Source_Scene's parts and Lanes.
10. FOR ALL Songs and Scene_Slots, a Repeat_Pass SHALL change no Scene_Slot that held content, SHALL write only into slots that were empty, SHALL leave the Song's Section count and every Section's Bars unchanged, and SHALL give a Project that passes `validateProject` (property P119).
11. WHEN a Project has a Song in which a Scene plays in several Sections and the user presses "Vary the repeats" on a Starter song, THE Seance_Table SHALL play the Song with the first Section on the original Scene and each later Section of that Scene on its own Variation.

### Requirement 6: Storage, Bounce and Provenance

**User Story:** As the owner, I want the feature to add no new file format and to leave every existing Bounce untouched, so that nothing already shipped moves.

#### Acceptance Criteria

1. THE App SHALL store a Variation as an ordinary Scene in the Project_File at schema version 4, with no added field and no new schema version, and SHALL NOT store the Seed, the Aspect_Choices or the Strength.
2. IF the design finds a field it needs that schema version 4 cannot hold, THEN THE design SHALL record the reason, bump the schema version, migrate every older Project, and keep every existing version 4 Project loading with identical content.
3. WHEN a Project has no Variation, THE Bounce, each Stem_Bounce file and each Scene Bounce SHALL equal the Frozen_Reference's output byte for byte, including the WAV header and the INFO chunk.
4. THE existing P103 SHALL pass with no edit to the test file or its generators.
5. THE feature SHALL add no line to the Bounce, the Stem_Bounce, the offline render or the live graph, so that a Variation plays and bounces through the code that exists today.
6. WHEN a Project holds a Variation, THE Provenance_File of its Bounce SHALL equal, byte for byte, the Provenance_File the existing code writes for the same records, and SHALL contain no mention of the Variation.
7. WHEN the user exports a Project that holds one or more Variations and imports the exported file, THE App SHALL load a Project whose Variation Scenes equal the exported Scenes in every stored field, in the same order, with the same count.
8. THE feature SHALL leave the Mix, the Default_Mix and the Mix validation unchanged, so that every Mix input accepted or rejected before the feature is accepted or rejected the same way after it.

### Requirement 7: Look, keyboard and screen readers

**User Story:** As a producer on any device, with any input method, I want the variation controls to feel like the rest of the shop, so that I can use them without thinking about it.

#### Acceptance Criteria

1. THE Variation_Panel and "Vary the repeats" SHALL be drawn in the look-v2 language and the Program mockup (`.kiro/specs/shop-redesign/look-v2/Program.dc.html`) using Design_Tokens only, with no colour literal (hex, `rgb()`, `hsl()`, other colour function or named colour, other than `transparent`, `currentColor` and `inherit`) in any stylesheet or component, and the Scene_Strip's brass-edged tabs SHALL stay as the design language draws them.
2. IF the Variation_Panel needs a colour or a size that no Design_Token provides, THEN THE implementer SHALL add the token to `tokens.css` first, together with a contrast pair in the existing contrast test, and the contrast test SHALL fail if any text pair is below 4.5:1 or any control boundary, icon or focus pair is below 3:1.
3. THE Variation_Panel SHALL work from the keyboard alone: every control reachable by Tab, checkboxes toggled with Space, the Strength group as a radio group with one Tab stop that moves selection between options with the Arrow keys, and buttons pressed with Enter or Space.
4. THE Variation_Panel SHALL give each checkbox, each Strength option and each button an accessible name that states the action and names the Scene and section it acts on, such as "Write a variation of Scene A, Verse".
5. WHEN a Variation is written, re-rolled or undone, THE Seance_Table SHALL move focus to the selected Scene's tab and announce the change in the Live_Region exactly once, naming the action and the Scene.
6. IF a write, re-roll or undo fails, THEN THE Seance_Table SHALL keep the Scene unchanged, keep focus on the control that was pressed, and announce the failure in the Live_Region once.
7. THE Variation_Panel SHALL make every control at least 44 by 44 px and SHALL show a visible focus ring in `--amber` with at least 3:1 contrast against the surface it sits on.
8. THE Variation_Panel SHALL be fully usable at 360 by 780, 768 by 1024 and 1280 by 800 px, with no horizontal page scroll at any of the three sizes, and SHALL keep `--miniplayer-h` reserved at the bottom so the Mini_Player covers no control.
9. THE Variation_Panel and its reason line SHALL have a reserved height, so that enabling, disabling or showing a reason, and writing a Variation, moves no content that is already shown (layout shift of 0 for elements outside the panel).
10. WHEN the Variation_Panel moves focus to a control or to the Scene's tab, THE sticky transport plate SHALL cover none of the focused element, using the existing `scroll-padding-top`.
11. WHERE the user prefers reduced motion, THE Variation_Panel SHALL use no movement other than a fade of at most 300 ms.
12. THE Variation_Panel SHALL pass the markup scanner at `tests/app/a11y/scan.ts` with zero reported violations.
13. THE interface text of the Variation_Panel SHALL use plain words, SHALL contain no slur, and SHALL name no musician as a ghost.

### Requirement 8: Loading and size

**User Story:** As a visitor to the shop floor, I want the new code to cost nothing until I reach the table, so that the first visit stays as fast as before.

#### Acceptance Criteria

1. THE App SHALL include the Variation_Module and the Variation_Panel code only in the Seance_Chunk, with no module of either reachable from the entry chunk through a static import, so that the built entry chunk contains none of their code.
2. THE App SHALL keep every Entry_Budget value unchanged from its value before this feature, and `npm run check:bundle` SHALL exit with code 0 against those unchanged values.
3. THE feature SHALL add zero entries to the dependencies and devDependencies of package.json, and `npm run check:licenses` SHALL exit with code 0 with no new package in its report.
4. WHEN the user writes a variation, THE Seance_Table SHALL complete the write with zero network requests and zero audio decode calls.
5. IF the Seance_Chunk fails to load, THEN THE App SHALL keep the shop floor and the turntable usable, show an error indication that the table could not be loaded with a retry control, and keep the current screen state unchanged.

### Requirement 9: Property tests

**User Story:** As the owner, I want the variation rules checked by many generated cases, so that no Seed finds a broken Scene.

#### Acceptance Criteria

1. THE spec's work SHALL write exactly one property test for each of the properties P112 to P119, each in its own file `tests/app/P<N>-<slug>.property.test.ts`, where N is the property number and slug is a lowercase hyphenated name of the property: P112 deterministic (Requirement 3, criterion 1), P113 source untouched (3), P114 in key and in range (3), P115 only known Lanes, Pad_Banks and Guest_Entries (3), P116 valid Project (3), P117 Aspect_Budget (3), P118 Subtle keeps the Rhythm (3), P119 Repeat_Pass writes only free slots and keeps the Song valid (5).
2. THE property tests SHALL use fast-check and SHALL run at least 100 generated cases each.
3. IF a generated case fails, THEN THE property test SHALL fail and SHALL report the fast-check seed and the shrunk counterexample, so that the same failure replays from the reported seed.
4. THE shared generators for Source_Scenes, Variation_Inputs, Songs, Record_Keys (including none) and Projects SHALL live in one file under `tests/app/`, and SHALL generate only values that pass the App's own validity checks for that type. THE generated Scenes SHALL include, across the 100 cases of a run, Scenes with empty parts, parts in neither range, Pad_Refs into banks with exactly one filled Pad, Synth_Parts of every engine, and Guest_Entry Pads.
5. THE spec's work SHALL add example tests, each asserting one named expected result and passing when run, for: the naming rule (Requirement 1, criteria 4 and 5), each disabled reason, "Another" (Requirement 4), the refusal of Requirement 1 criterion 11, and the Default_Mix Bounce of a Project with no Variation, whose output SHALL be identical to the Bounce made before any Variation existed.
6. THE spec's work SHALL leave every file under `tests/rights/` unchanged, and SHALL leave the Frozen_Reference and its fixtures unchanged.

### Requirement 10: Checks and notes

**User Story:** As the owner, I want proof that variations work in a real browser at three sizes and that nothing else moved, so that I can trust the change.

#### Acceptance Criteria

1. THE implementation SHALL run these checks in the foreground, one at a time and each alone, in this order: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, and SHALL pass them all with exit code 0.
2. IF any check in criterion 1 exits with a non-zero code, THEN THE implementation SHALL stop, SHALL record the failing command and its output in `notes.md`, SHALL fix the cause, and SHALL re-run the failed check and every check after it, in the same order, before continuing.
3. WHEN the checks in criterion 1 have all passed, THE implementation SHALL run the browser checks, one at a time in the foreground, each with its output in its own subfolder of the Checks_Folder: `npx tsx scripts/check-browser.ts` in `check-browser/`, `npx tsx scripts/look-v2-shots.ts` in `look-v2-shots/`, the first-visit check (`scripts/first-visit-checks.ts`) in `first-visit/`, `npx tsx scripts/check-guest-scenario.ts` in `guest-scenario/`, `npx tsx scripts/song-shelf-checks.ts` in `song-shelf/`, `npx tsx scripts/check-desk-scenario.ts` in `desk-scenario/`, and `npx tsx scripts/first-load-check.ts --label after` in `first-load-check/`, each through `GRAMOPHANTOM_CHECKS_DIR` or `--out`, so that earlier specs' records stay as they are.
4. IF any browser check in criterion 3 exits with a non-zero code, THEN THE implementation SHALL record the failing script and its output in `notes.md`, SHALL fix the cause, and SHALL re-run that script until it exits with code 0.
5. THE implementation SHALL add a browser scenario, `scripts/scene-variations-checks.ts`, with its output in `scene-variations/` of the Checks_Folder, that runs these steps in order and fails if any one does not hold:
   - writes a Variation of a Scene with content, and finds it selected in the next free slot with the expected name;
   - bounces the Source_Scene and the Variation as Scene Bounces, and checks that the Variation's file is not silent (peak amplitude above 0) and is not byte-equal to the Source_Scene's file;
   - presses "Another", and checks that the slot changed and that the Source_Scene's content is unchanged;
   - presses Undo, and checks that the slot is back to the previous Variation;
   - presses Undo again where a write is undone, and checks that the slot is empty;
   - presses "Vary the repeats" on a Starter song, and checks that each later repeated Section points at its own Variation and that the first occurrence of the Section still points at its Source_Scene;
   - bounces the Song, and checks that the file is not silent;
   - takes a screenshot of the Variation_Panel (element capture, never a full-page capture) at 1280 by 800, 768 by 1024 and 360 by 780 px.
6. WHEN the scenario in criterion 5 runs at each of the three sizes, THE scenario SHALL measure the top and left position of one content element (the first Scene tab) before and after a write, and SHALL fail if either position differs by more than 0 px.
7. THE implementation SHALL use the Dev_Server on `http://localhost:5173` and SHALL start none itself.
8. IF no Dev_Server answers on `http://localhost:5173` within 5 seconds, THEN THE implementer SHALL stop the browser checks and ask the owner to start it, and SHALL resume only after the owner confirms.
9. THE scripts SHALL open only the `http://localhost:5173` origin, and SHALL abort every request to any other origin.
10. THE implementation SHALL keep scratch files in `%TEMP%` and not in `tests/`, SHALL write no log file into the repository, SHALL use no `Start-Process` and no `Start-Sleep`, SHALL make no git commit, SHALL add no dependency, and SHALL touch nothing under `src/rights/` or `tests/rights/`.
11. WHEN all checks have finished, THE implementation SHALL write a `notes.md` in the spec folder holding the pass or fail result and exit code of every check, every deviation from this spec (or the word "none"), the first-load numbers before and after (transfer size in bytes and load time in milliseconds), and the tasks ticked in `tasks.md`.
