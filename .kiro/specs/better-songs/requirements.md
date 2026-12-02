# Requirements Document

## Introduction

The songs that "Summon a starter" makes sound bad, the shared song page does not show a song, and Arrange shows too much at once. This spec fixes all three, in three Parts that ship in order. Each Part can ship without the next.

- **Part A (Requirements 1 to 10): a starter that sounds like the record.** Today `buildStarter` in `src/app/audio/starter.ts` loops one short phrase (the user's selection, cut anywhere) through every Scene, adds a melody that is a random walk on theremin or music box, adds a bass that follows a generic chord chart (`starterChords`) rather than the record's real harmony, and fires random pad hits on every beat of Scene A. The new starter is a remix: each Scene gets its own bar-aligned passage of the record, chosen by what is in it, the session tempo comes from those passages' own beats, the drums are light and sit under the record, and no melody, bass or random pad is generated.
- **Part B (Requirements 11 to 13): the shared song page shows the song.** Today the Song_Page shows each spirit's whole waveform from the original record, so it looks like the record with tracks muted. It will show the Sections in order and each Scene's passage.
- **Part C (Requirements 14 to 18): a simpler Arrange.** Arrange shows the song shelf, Share, the form buttons, the Program grid and the mix desk at once. The default view becomes the simple path, and the rest moves into one collapsed "Shape it yourself" panel.

Facts read from the code and earlier specs that shape the work:

- `GET` of a record returns, per stem, `tempoBpm`, `beats` (2 to 20,000 strictly increasing times in seconds) and `musicalKey` when the pipeline stored them (`src/worker/routes/tempo.ts`, `src/app/api/client.ts`). Each field can be absent on any stem.
- `StarterInput.lanes` carries one overall RMS per lane (`StarterLane.rms`). There is no loudness over time yet, so Part A adds one.
- `StarterInput.tempo` is 60 to 180. `Scene.phrase` is `{ kind, start, end }` in seconds. A Section carries `bars`, optional `chords` and overrides (`drumsOff`, `fill`, and others).
- The Mix has a `drums` strip (`deskModel.ts`, `mixSchema.ts`). The starter does not set it today.
- `starterTake.ts` gives Take 2 and above a plan (lead lane, drum variants, fills, pad picks, bass and melody presets). Take 1 has a byte-for-byte golden (`tests/app/fixtures/starter-take1-golden.json`).
- Old starter rules are encoded in: `P45-starter-arrangement`, `P55-starter-banks`, `P65-starter-chords`, `P68-starter-whole-cycles`, `P89-take-one-unchanged`, `P90-take-deterministic`, `P91-takes-distinct`, `P92-take-invariants`, `tests/app/audio/starter.test.ts`, `starterGolden.test.ts`, `starterTake.test.ts`, `starterLegacy.ts` and `starterSongs.ts`, and in the first-visit spec (R2: the starter bass follows the chords and carries a chord plan), the-program (R7: starter banks and pad picks), song-form-polish (R1: whole cycles) and song-shelf (R6 to R8: Take 1 unchanged, Take plans). The tasks phase lists the exact tests; this spec sets the rule for each.
- The storage keys module is `src/app/lib/storageKeys.ts`. Other keys already in use: `gramophantom.guide.seen` (`guideFlag.ts`), `gramophantom.shelf.*`, `gramophantom.song.*`, `gramophantom.patches`.
- The highest property number used is P128. Property tests of this spec are numbered from P129.

Out of scope: `src/rights/` and `tests/rights/` (no change), `tests/worker/config.test.ts` (unchanged), the Worker's record response (it already carries beats, tempo and key), the pipeline, new runtime dependencies, Listen mode, Play mode, the Mix and Program features themselves, and melody or bass generation (the synth tools stay for hand use).

Assumptions to confirm at review:

- A bar is 4 beats. The beat maps carry no time signature, so a waltz is treated as 4/4 and may be found unusable by the checks below.
- The starter carries no Chords on its Sections (see Requirement 4), because the record's harmony is not known.
- "Take 1" is no longer frozen: the Take 1 golden is replaced, not kept (Requirement 10).

## Glossary

- **Starter**, **Take**, **Take_Number**, **Scene**, **Section**, **Song**, **Project**, **Lane**, **Pad**, **Program**, **Mix**, **Arrange**, **Listen**, **Play**, **Seance_Table**, **Seance_Guide**, **Song_Shelf**, **Song_Page**, **Mode**: As defined in the song-builder, the-program, first-visit, song-shelf, song-sharing and mixing-desk specs.
- **Beat_Map**: The strictly increasing beat times, in seconds, in a stem's `beats` field.
- **Beat_Lane**: The Lane whose Beat_Map the Starter uses to cut passages for a record: band if it has a usable Beat_Map, otherwise the first live Lane (in the order voice, instrument lanes, original) that has one. A Lane's Beat_Map is usable when it holds at least 33 beats.
- **Bar**: 4 consecutive beats of the Beat_Lane.
- **Passage**: A time range of the record whose start and end are both beats of the Beat_Lane and whose length is a whole number of Bars. It is stored as the Scene's `phrase`.
- **Passage_Length**: The Bar count of a Passage. The default lengths are 4 Bars (16 beats) and 8 Bars (32 beats). A blues record may use 12 Bars (48 beats).
- **Loudness_Profile**: For one Lane, the RMS level of each Bar of the Beat_Lane, measured from the Lane's decoded samples.
- **Voiced_Bar**: A Bar of a record's voice Lane whose loudness is at least `VOICE_PRESENT_FRACTION` times the voice Lane's 90th-percentile Bar loudness. A Bar below that fraction is quiet. `VOICE_PRESENT_FRACTION` is one named constant, set in the design.
- **Instrument_Passage**: A Passage in which no Bar of the voice Lane is a Voiced_Bar, or in which the record has no voice Lane.
- **Role**: One of Intro, Verse, Chorus or Break: the four Scenes of a Starter, in slots A to D.
- **Session_Tempo**: The Project's tempo in BPM, 60 to 180.
- **Span_Tempo**: A Passage's own tempo, 60 × beats / (end − start), where beats is the Passage's Beat_Map interval count (16, 32 or 48), folded into 60 to 180 BPM by doubling or halving. It is the tempo at which the Passage's whole loop period fits its Bars.
- **Stretch_Ratio**: A Passage's Span_Tempo divided by the Session_Tempo. A ratio of 1 means no time-stretching.
- **Room**: The Beat_Map has room when, among the candidate Passages that pass the Requirement 3.4 filter, there exist four that pairwise do not overlap in time. Two Passages overlap when their time ranges share more than a single instant; one that ends exactly where the next begins does not overlap it.
- **Fallback_Starter**: The Starter built for a record whose Lanes have no usable Beat_Map (Requirement 8).
- **Light_Kit**: The Starter's drum patterns: kick, snare or brush on beats 2 and 4, and hats.
- **Starter_Drums_Level**: A named constant for the highest level the Starter sets on the Mix's `drums` strip. It is at most half of the Mix's full level for a Lane.
- **Take_Seed**: The hash of the record's id, the Take_Number and the Beat_Lane's beat count. Every random choice in the Starter is drawn from a PRNG seeded by it.
- **Section_Strip**: The Song_Page's row of the Song's Sections in order (Requirement 11).
- **Simple_Arrange**: The default Arrange view: the Song_Shelf, one primary button ("Summon a starter" while the active song has no Section, otherwise "Play song") and Share.
- **Shape_Panel**: The one collapsible panel named "Shape it yourself" that holds the form buttons, the Program and the mix desk.
- **Shape_Flag**: The stored open or closed state of the Shape_Panel, kept per browser under a key defined in `src/app/lib/storageKeys.ts`.
- **Viewport_Sizes**: 360 x 780, 768 x 1024 and 1280 x 800.

## Requirements

### Requirement 1: Cut passages on the record's own beats

**User Story:** As a producer, I want each loop of a starter to start and end on the record's own beats, so that the record does not stutter at the loop point.

#### Acceptance Criteria

1. WHEN the Starter is built for a record whose Beat_Lane exists, THE Starter SHALL give each of its four Scenes a Passage as that Scene's `phrase`.
2. THE Starter SHALL choose every Passage start and every Passage end from the times in the Beat_Lane's Beat_Map, with no rounding or snapping to another time.
3. THE Starter SHALL give every Passage a length of 16 beats, 32 beats, or, for a blues record, 48 beats.
4. WHERE the record's crate is blues AND a 12-Bar Passage with both ends on beats of the Beat_Map exists, THE Starter SHALL be allowed to use 12-Bar Passages and 12-Bar Sections.
5. IF the record's crate is not blues OR no 12-Bar Passage exists, THEN THE Starter SHALL use only 4-Bar and 8-Bar Passages.
6. THE Starter SHALL ignore the user's current phrase selection when it chooses Passages.
7. THE Starter SHALL choose only Passages that lie wholly inside the Beat_Lane's Beat_Map and inside the Beat_Lane's decoded duration.
8. FOR ALL Beat_Maps and Passages the Starter produces, each Passage start and end SHALL equal an element of the Beat_Map, and the number of Beat_Map intervals between them SHALL be 16, 32 or 48 (property test).

### Requirement 2: Choose each Passage by what is in it

**User Story:** As a producer, I want the intro, verse, chorus and break to come from the parts of the record that fit those names, so that the song follows the shape of the record.

#### Acceptance Criteria

1. WHEN the Starter is built, THE App SHALL measure a Loudness_Profile for the voice Lane, the band Lane and every live instrument Lane over the Bars of the Beat_Lane, and SHALL pass them to `buildStarter` as plain numbers.
2. THE measurement of a Loudness_Profile SHALL be a pure function of a Lane's samples, its sample rate and the Beat_Map, with no clock and no random value.
3. WHERE the record has a voice Lane AND a Passage exists in which every Bar of the voice Lane is quiet while the band Lane has sound, THE Starter SHALL give the Intro Scene such a Passage, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.
4. WHERE the record has a voice Lane, THE Starter SHALL give the Verse Scene the Passage that contains the first Voiced_Bar, with that Voiced_Bar inside the first Bar of the Passage when the Beat_Map allows it, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.
5. WHERE the record has a voice Lane AND a voiced Passage exists that starts after the Verse Passage ends, THE Starter SHALL give the Chorus Scene such a Passage, and SHALL prefer the one with the highest mean Bar loudness across the voice Lane and the band Lane, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.
6. WHERE a voiced Passage that starts after the Verse Passage ends does not exist, THE Starter SHALL give the Chorus Scene the next Passage after the Verse Passage that lies inside the Beat_Map.
7. THE Starter SHALL give the Break Scene an Instrument_Passage, choosing one that holds an instrument Lane's sound when the record has an instrument Lane, otherwise one that holds only band sound, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.
8. WHERE the record has no voice Lane, THE Starter SHALL choose all four Passages from band Lane and instrument Lane loudness, with the Intro and Break taken from the quietest and the Chorus from the loudest of the available Passages.
9. IF no Passage meets the condition for a Role, THEN THE Starter SHALL give that Role the nearest Passage that lies inside the Beat_Map and SHALL NOT leave the Scene without a Passage.
10. THE Starter SHALL give the four Scenes at least two distinct Passages, and SHALL give no two Scenes the same Passage WHEN the Beat_Map holds enough beats for it. WHEN the Beat_Map has Room, THE Starter SHALL give the four Scenes Passages that pairwise do not overlap in time, so the Break comes from a different stretch of the record than the Intro. WHEN the Beat_Map has no Room, THE Starter SHALL still give distinct Passages and SHALL choose the assignment with the least total overlap. This applies to every Take.
11. THE Starter SHALL choose among equally good Passages by the Take_Seed (Requirement 7) and by nothing else.

### Requirement 3: Set the session tempo from the passages

**User Story:** As a producer, I want the starter's tempo to come from the record, so that the loops land on the beat with little or no time-stretching and the drum grid lines up with the record.

#### Acceptance Criteria

1. THE Starter SHALL compute each Passage's own tempo as its Span_Tempo: 60 × beats / (end − start), where beats is the Passage's Beat_Map interval count (16, 32 or 48).
2. THE Starter SHALL choose the Session_Tempo first, before it accepts any Passage for a Role: it SHALL be the median of the Span_Tempos of the Role-qualifying candidate Passages (the candidates that meet each Role's condition in Requirement 2, or the Role's nearest candidates when none does), rounded to the nearest whole BPM.
3. IF a Passage's Span_Tempo is outside 60 to 180 BPM, THEN THE Starter SHALL multiply or divide it by 2 until it is inside that range before it takes the median, and SHALL keep the Passage's ends on beats.
4. THE Starter SHALL accept a Passage for a Role only when its Stretch_Ratio is between 1/1.01 (about 0.9901) and 1.01, so that both the span tempo and the loop period are within 1% of the Session_Tempo. A Passage whose Span_Tempo needed folding is not accepted by this rule, because its loop period would be a whole multiple of the Bars it fills.
5. IF a Passage's Stretch_Ratio is outside 1/1.01 to 1.01, THEN THE Starter SHALL replace it with another Passage for the same Role whose Stretch_Ratio is inside that range.
6. IF no Passage for a Role has a Stretch_Ratio inside 1/1.01 to 1.01, THEN THE Starter SHALL use the Role's closest Passage, SHALL mark the Role as must-stretch, and SHALL lock that Role's Lanes so that the Scene's playback stretches them to the Session_Tempo. Every other Role's Lanes stay unlocked at rate 1.
7. THE Starter SHALL place the Light_Kit's step 0 on the first beat of the Passage, so that the drum grid and the record share beat 1.
8. FOR ALL Starters whose Beat_Maps are usable, the Session_Tempo SHALL be an integer from 60 to 180 (property test).
9. FOR ALL Starters whose Beat_Maps are usable and every Role that is not must-stretch, the Role's loop period (end − start) SHALL differ from Bars × 240 / Session_Tempo by at most 1% (property test).

### Requirement 4: No generated melody or bass

**User Story:** As a producer, I want the starter to add nothing that clashes with the record, so that it sounds like the record and not like a competing tune.

#### Acceptance Criteria

1. THE Starter SHALL have no synth part in any Scene.
2. THE Starter SHALL list no Factory_Preset patch in `patches`.
3. THE Starter SHALL give no Section a `chords` list.
4. THE Starter SHALL NOT call `starterChords`, `bassPart` or `melodyPart`.
5. THE Seance_Table SHALL keep the synth tools (spirit synth parts, the melodic roll and Follow_Chords) available for the user to add by hand.
6. FOR ALL Starter inputs, every Scene SHALL have an empty `parts` list (property test).

### Requirement 5: Light drums under the record

**User Story:** As a producer, I want the drums to be simple and quiet, so that the record stays in front.

#### Acceptance Criteria

1. THE Starter SHALL give the Verse and Chorus Scenes a Light_Kit pattern whose snare or brush falls only on steps 4 and 12 of the 16-step pattern, whose kick falls only on steps 0 and 8 (with one extra kick step 10 allowed in the Chorus), and whose hats fall on even steps.
2. THE Starter SHALL give the Intro and Break Scenes an empty drum pattern.
3. THE Starter SHALL set the Mix's `drums` strip level to a value at or below Starter_Drums_Level.
4. THE Starter SHALL use no open hat and no clap.
5. WHERE the Take_Number is above 1, THE Starter SHALL choose the Light_Kit variant from a fixed list of at least 4 variants by the Take_Seed.
6. WHEN a Starter's Section uses a Scene with an empty drum pattern, THE Song SHALL play no drum hit in that Section.
7. FOR ALL Starters, drum hits SHALL appear only in Scenes with the Role Verse or Chorus, and the `drums` level SHALL be at or below Starter_Drums_Level (property test).

### Requirement 6: No random pad hits

**User Story:** As a producer, I want the starter to play only the record, so that no stray slice breaks the groove.

#### Acceptance Criteria

1. THE Starter SHALL give the Intro, Verse and Chorus Scenes an empty `padSteps` row.
2. WHERE the Break Scene uses pads, THE Starter SHALL set that Scene's pad steps to play slices of the Break Passage only, each slice starting on a Bar boundary of the Passage, on step 0 of a Bar, in order from the first Bar to the last.
3. WHERE the Break Scene does not use pads, THE Starter SHALL give it an empty `padSteps` row.
4. THE Starter SHALL NOT use `padPicks` or any random draw to place a pad hit.
5. THE Starter SHALL still build its pad banks from the record's Lanes, as it does today, so that the user can play them by hand.
6. FOR ALL Starters, every pad step SHALL be in the Break Scene, on a step divisible by 16 (the first step of a Bar), and in non-decreasing slice order (property test).

### Requirement 7: A song made of whole passages

**User Story:** As a producer, I want sections that are whole repeats of their passage, so that no section stops in the middle of a loop.

#### Acceptance Criteria

1. THE Starter SHALL give every Section a Bar count equal to a whole multiple of its Scene's Passage_Length in Bars.
2. THE Starter SHALL repeat a Passage at most twice in a row, so that no Section's Bar count exceeds twice its Scene's Passage_Length.
3. THE Starter's default form SHALL be Intro, Verse, Chorus, Break, Verse, Chorus, with Bar counts 4, 8, 8, 4, 8, 8 when the Passage_Lengths are 4, 8, 8, 4.
4. WHERE the Intro or Break Passage is 8 Bars, THE Starter SHALL give that Section 8 Bars.
5. WHERE the record is blues AND the Verse and Chorus Passages are 12 Bars, THE Starter SHALL give the Verse and Chorus Sections 12 Bars each.
6. IF the record is blues AND the Passages are not cut on 12-Bar boundaries, THEN THE Starter SHALL use the default form.
7. THE Starter's Song SHALL NOT exceed `MAX_SECTIONS` Sections or `MAX_TOTAL_BARS` Bars from `songTimeline.ts`.
8. FOR ALL Starters, each Section's Bars SHALL be a whole multiple of its Scene's Passage_Length, and a Passage SHALL play for no more than two repeats in a row (property test).

### Requirement 8: Records without a usable beat map

**User Story:** As a producer, I want a record without beat data to still make a clean loop, so that the starter never cuts mid-beat or plays drums over a record it cannot follow.

#### Acceptance Criteria

1. IF no live Lane has a usable Beat_Map, THEN THE Starter SHALL build a Fallback_Starter.
2. THE Fallback_Starter SHALL set the Session_Tempo to the median of the stems' `tempoBpm` values, rounded to a whole BPM and kept inside 60 to 180 by the doubling and halving rule of Requirement 3.3.
3. IF no stem has a `tempoBpm`, THEN THE Fallback_Starter SHALL set the Session_Tempo to the `tempo` of the Starter input.
4. THE Fallback_Starter SHALL give each Scene a Passage whose length is a whole number of beats at the Session_Tempo, from 4 to 32 beats, with a start of 0 or a time that a stem's `tempoBpm` places on a beat from the start of the record.
5. THE Fallback_Starter SHALL give every Scene an empty drum pattern and an empty `padSteps` row, and SHALL set no `drums` level.
6. THE Fallback_Starter SHALL have no synth part and no Chords, as in Requirement 4.
7. THE Fallback_Starter SHALL NOT start or end a Passage at a time that is not a whole number of beats from the start of the record at the stem's tempo.
8. IF a record has no stem with a `tempoBpm` and no usable Beat_Map, THEN THE Starter SHALL use the Starter input's `tempo`, and SHALL still give no drums.
9. FOR ALL Starters built without a usable Beat_Map, every drum pattern SHALL be empty (property test).

### Requirement 9: Another take is another song from the same record

**User Story:** As a producer, I want "Write another take" to make a different arrangement of the same record, so that I can hear other parts of it.

#### Acceptance Criteria

1. WHEN the user chooses "Write another take", THE Seance_Table SHALL build the Starter for the next Take_Number under every rule of Requirements 1 to 8.
2. WHERE the Take_Number is above 1 AND the record has more than one usable Passage for a Role, THE Starter SHALL give that Role a different Passage from the one it had in Take 1 when the Beat_Map allows it.
3. WHERE the Take_Number is above 1, THE Starter SHALL choose a different lead Lane when the record has more than one live Lane, and SHALL choose a different Light_Kit variant from the one in Take 1.
4. WHEN the same record data and the same Take_Number are given, THE Starter SHALL return an equal Starter, field for field.
5. THE Starter SHALL draw every choice from the Take_Seed and SHALL NOT use `Math.random`, the clock or any I/O.
6. FOR ALL Take_Numbers 1 to 8 on a record whose Beat_Map holds at least 160 beats, at least 6 of the 8 Starters SHALL differ in at least one Scene's Passage (property test).

### Requirement 10: Supersede the old starter rules

**User Story:** As the owner, I want the old starter rules and their tests retired in plain view, so that no test quietly guards behaviour I replaced.

#### Acceptance Criteria

1. WHEN a finished spec's test encodes an old starter rule that this spec replaces, THE work SHALL change that test to the new rule and SHALL add one line to that spec's `notes.md` that names the test and says better-songs superseded the rule.
2. THE work SHALL replace `starter-take1-golden.json` and its test with a golden for the new Take 1, and SHALL record that in the song-shelf `notes.md`.
3. THE work SHALL change the first-visit rule "every starter bass follows the chords" and the chord-plan rule (`P65-starter-chords`) so that the Starter has no bass, no melody and no Chords, and SHALL record that in the first-visit `notes.md`.
4. THE work SHALL change the pad-pick rule (the-program R7) so that the Starter's only pad steps are those of Requirement 6, and SHALL record that in the the-program `notes.md`.
5. THE work SHALL change the whole-cycles rule (`P68-starter-whole-cycles`, song-form-polish R1) so that it checks the Section Bar counts of Requirement 7, and SHALL record that in the song-form-polish `notes.md`.
6. THE work SHALL change `P89-take-one-unchanged`, `P90-take-deterministic`, `P91-takes-distinct` and `P92-take-invariants` to the rules of Requirements 7 and 9, and SHALL record that in the song-shelf `notes.md`.
7. THE work SHALL NOT weaken, skip or delete any other test, and SHALL NOT change any file under `src/rights/` or `tests/rights/`, or `tests/worker/config.test.ts`.
8. THE Starter's songs, as `starterSongs.ts` builds them, SHALL still be accepted by the Worker's shared-song validation (`tests/worker/starterSongsPost.test.ts`).
9. THE Starter SHALL still produce a Project that `projectSchema` validates, and that `restore` and the shelf store read back equal.
10. THE `purity` test's file list SHALL include every new pure module under `src/app/audio/`, and those modules SHALL import no DOM, `AudioContext`, Tone or wavesurfer.

### Requirement 11: The shared page shows the song's sections

**User Story:** As someone who opens a shared link, I want to see the song's structure, so that the page looks like a song and not like a record with muted tracks.

#### Acceptance Criteria

1. THE Song_Page SHALL show a Section_Strip with one cell per Section, in Song order.
2. THE Section_Strip's cell SHALL show the Section's number, its Scene's name, its Bar count in the form "8 bars", and the names of the spirits that sound in it.
3. THE spirits named in a Section's cell SHALL be the Lanes that are not muted in its Scene, with a Scene's solo Lanes alone when any Lane is soloed, after the Section's `trackMutes` are applied, and SHALL be named by their Stem_Kind label as text.
4. WHERE a Section's Scene has drums, THE cell SHALL name "drums".
5. WHILE the Song plays, THE Song_Page SHALL highlight the cell of the Section that is playing, and SHALL mark it with `aria-current="true"`.
6. WHEN the Song stops, THE Song_Page SHALL remove the highlight.
7. WHEN a Section refers to a Scene that does not exist, THE cell SHALL show "empty scene" in the withheld style of the design language.
8. THE Section_Strip SHALL use only tokens from `src/app/styles/tokens.css`, with no colour literal, and SHALL follow the dance card's look in design-language.md.
9. THE Section_Strip SHALL wrap or scroll inside its own box at 360 px so that the page has no sideways scroll at any Viewport_Size.
10. THE Section_Strip SHALL work with a Project that has no Section (it shows "This song has no sections yet.") and with a Project made by hand, by an older starter, or by any Take.
11. THE Section_Strip SHALL be read-only: it has no control that changes the Project.
12. THE Section_Strip's cell text SHALL be built by a pure function of the Project, with a unit test and a property test that every Section yields exactly one cell.

### Requirement 12: Each Scene's passage is shown on the waveforms

**User Story:** As someone who opens a shared link, I want to see which part of the record each part of the song uses, so that the waveforms say something about the song.

#### Acceptance Criteria

1. WHEN a Scene has a `phrase`, THE Song_Page SHALL mark that Passage on each spirit's waveform in the Scene's colour or label.
2. THE Song_Page SHALL name each marked Passage by its Scene name, as text, so that colour does not stand alone.
3. WHILE the Song plays, THE Song_Page SHALL show the playing Section's Passage as the highlighted one.
4. WHEN a Scene has no `phrase`, THE Song_Page SHALL show no Passage mark for that Scene and SHALL NOT show an error.
5. THE Song_Page SHALL draw each waveform as it does today, and SHALL add the Passage marks on top of it as a drawn layer.
6. THE Song_Page SHALL follow the Respect rules: it shows no artist photo and no label logo.

### Requirement 13: Keep the shared page's controls and its safety

**User Story:** As someone who opens a shared link, I want the page to keep working as it does, so that the new view costs me nothing.

#### Acceptance Criteria

1. THE Song_Page SHALL keep its Play and Stop buttons, "Make your own from this" and the "Why it's free" link, with the same names and behaviour as today.
2. THE Song_Page SHALL stay read-only: no store is made before the user activates "Make your own from this".
3. THE Song_Page SHALL start no audio before the user activates Play.
4. THE Song_Page SHALL show the same page, with the Section_Strip and Passage marks, at every Viewport_Size without a sideways scroll.
5. EVERY control on the Song_Page SHALL be at least 44 x 44 px and SHALL work from the keyboard with a visible focus.
6. THE Song_Page SHALL give the Section_Strip an accessible name and SHALL announce a change of the playing Section in a polite live region no more than once per Section.

### Requirement 14: A simple default Arrange

**User Story:** As a producer new to the table, I want Arrange to show one clear path, so that I know what to press first.

#### Acceptance Criteria

1. WHEN the Mode is Arrange AND the Shape_Panel is closed, THE Seance_Table SHALL show the Song_Shelf, one primary button and "Share", and nothing else in the Arrange body.
2. WHILE the active song has no Section, THE primary button SHALL read "Summon a starter".
3. WHILE the active song has at least one Section, THE primary button SHALL read "Play song", and the Seance_Table SHALL show no second "Play song" control and no "Summon a starter" button in Simple_Arrange. New takes come from the Song_Shelf's own "Write another take".
4. WHEN the active song has no Section AND the user activates "Summon a starter", THE Seance_Table SHALL use the existing starter flow. Simple_Arrange SHALL have no replace-with-confirmation button once a song exists. The existing paths (the Song_Shelf's "Write another take" through `writeTakeNow`, and the Hear_Intent path) SHALL keep their present Undo behaviour.
5. THE primary button (as "Summon a starter" or as "Play song") and "Share" SHALL use the primary and secondary button styles of the design language, at least 44 x 44 px.
6. THE Seance_Table SHALL keep every existing behaviour of "Play song", "Share" and the Song_Shelf unchanged.
7. WHEN the user opens a Seance_Table with a Hear_Intent, THE Seance_Table SHALL still build and play the Starter under the first-visit rules, with the Starter replaced by the one of Part A.

### Requirement 15: A "Shape it yourself" panel

**User Story:** As a producer, I want the detailed tools in one place that I can open when I want them, so that they do not crowd the simple path.

#### Acceptance Criteria

1. THE Seance_Table SHALL show one Shape_Panel in Arrange, labelled "Shape it yourself", as a disclosure with `aria-expanded` and `aria-controls`.
2. THE Shape_Panel SHALL hold the form buttons, the Program and the mix desk, and SHALL hold no other Arrange control.
3. WHEN no Shape_Flag is stored, THE Shape_Panel SHALL be closed.
4. WHEN the user opens or closes the Shape_Panel, THE Seance_Table SHALL store the Shape_Flag in the browser's local storage under a key and a pure read and write function defined in `src/app/lib/storageKeys.ts`.
5. WHEN the Seance_Table loads AND a Shape_Flag is stored, THE Shape_Panel SHALL open in the stored state.
6. IF local storage is absent or throws, THEN THE Seance_Table SHALL keep the Shape_Panel closed, SHALL still let the user open it for the current page view, and SHALL show no error.
7. THE Shape_Flag SHALL be shared across all records in the browser, not stored per record.
8. WHILE the Shape_Panel is closed, THE Seance_Table SHALL keep its contents out of the tab order and out of the accessibility tree.
9. THE Shape_Panel SHALL keep its contents' state (a selected Section, a typed value) when it closes and opens within one page view.
10. THE Shape_Panel SHALL use only tokens and SHALL follow the plate and card look in design-language.md.
11. FOR ALL values stored or read, the Shape_Flag read function SHALL return a closed panel for anything but the exact stored open value (property test).

### Requirement 16: The Séance guide still works

**User Story:** As a producer following the guide, I want a step that points inside the panel to take me there, so that the guide does not point at hidden controls.

#### Acceptance Criteria

1. WHEN the user activates a Seance_Guide step whose control is inside the Shape_Panel AND the Shape_Panel is closed, THE Seance_Table SHALL open the Shape_Panel and then move focus to that control.
2. WHEN the guide's step opens the Shape_Panel, THE Seance_Table SHALL leave the stored Shape_Flag as it was.
3. WHEN the user activates a step whose control is outside the Shape_Panel, THE Seance_Table SHALL behave as it does today.
4. THE Seance_Guide's four steps SHALL keep their ids, names and notes.
5. WHEN the guide step "summon" is activated, THE Seance_Table SHALL move focus to the primary "Summon a starter" button WHILE the active song has no Section, and otherwise to the Song_Shelf's "Write another take" button.

### Requirement 17: Phones and keyboard

**User Story:** As a producer on a phone or at a keyboard, I want Arrange to work without sideways scrolling, so that I can use it anywhere.

#### Acceptance Criteria

1. THE Simple_Arrange and the open Shape_Panel SHALL show no page-level sideways scroll at 360 x 780, 768 x 1024 and 1280 x 800.
2. THE Program grid SHALL keep scrolling sideways inside its own card, as it does today.
3. EVERY control in Simple_Arrange and in the Shape_Panel header SHALL be reachable by keyboard in a visible order, SHALL show a visible focus, and SHALL be at least 44 x 44 px.
4. WHEN the Shape_Panel header has focus, THE Enter key and the Space key SHALL toggle the panel.
5. THE Mini_Player's reserved space SHALL remain at the bottom of the page, so that no content is covered.
6. WHERE the user has set `prefers-reduced-motion: reduce`, THE Shape_Panel SHALL open and close with no movement beyond a fade of at most 300 ms.
7. THE browser check (`scripts/check-browser.ts` or the existing equivalent) SHALL cover the Viewport_Sizes for Simple_Arrange, the open panel and the Song_Page.

### Requirement 18: Listen and Play do not change

**User Story:** As a producer who uses Listen and Play, I want them to stay as they are, so that Arrange work does not break them.

#### Acceptance Criteria

1. THE work SHALL leave Listen mode and Play mode's controls, layout and behaviour unchanged.
2. THE existing tests for Listen and Play SHALL pass without change.
3. WHEN the Mode changes between Listen, Play and Arrange, THE Seance_Table SHALL keep the Shape_Panel's open or closed state for the current page view.

### Requirement 19: Delivery rules

**User Story:** As the owner, I want small, ordered, separately shippable work with every claim tested, so that Part A can ship on Friday even if the rest is not done.

#### Acceptance Criteria

1. THE work SHALL be ordered Part A, then Part B, then Part C, and each Part SHALL leave `npm test` and `npm run typecheck` passing.
2. THE tasks phase SHALL split each Part into small tasks, each of which changes one pure module, one component or one test group.
3. THE work SHALL commit at each checkpoint with a plain message such as "better-songs (part A): starters cut from the record's own beats".
4. THE work SHALL add no runtime dependency.
5. THE work SHALL use only tokens for styles, with no colour literal outside `src/app/styles/tokens.css`.
6. THE work SHALL change nothing under `src/rights/` or `tests/rights/`, and SHALL leave `tests/worker/config.test.ts` as it is.
7. EVERY Requirement of this document SHALL be covered by at least one test, and each property test SHALL be named `P<N>-<slug>.property.test.ts` from P129.
8. THE work SHALL write no slur anywhere, and SHALL credit the artist and the archive as the Respect rules say wherever it shows a record.
9. THE work SHALL write one `notes.md` in `.kiro/specs/better-songs/` that records each deviation and each check result.
