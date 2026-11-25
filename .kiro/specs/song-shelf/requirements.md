# Requirements Document

## Introduction

Today a record holds exactly one Project. The App stores it under `gramophantom.project.<record id>` (`projectKey` in `src/app/lib/store.ts`), and `useProject` loads and saves that one entry. "Hear it built" calls `buildStarter` (`src/app/audio/starter.ts`), whose seed comes only from the record (key, tempo, phrase and stems), so the same record always writes the same song. A producer who wants to try several songs from one record, and keep the ones they like, has nowhere to put them.

This spec adds the Song_Shelf: one record holds many Shelf_Songs, and "Hear it built" can write a different Take from the same record each time. It has five parts:

1. The Song_Shelf in the Program view: list, switch, new, write another take, duplicate, rename, delete with undo.
2. A storage layout of one Shelf_Index plus one entry per Shelf_Song, with a lossless migration of the existing single Project.
3. A Take_Number on `buildStarter`, where Take 1 is byte-identical to today's output and later takes vary within what suits the record.
4. "Hear it built" never overwrites a Shelf_Song.
5. Bounce file names that name the Shelf_Song and its take.

Facts read from the code and the earlier specs:

- A saved Project is a `ProjectFile` (`src/app/audio/projectSchema.ts`, schema version 3): tempo, Pad_Banks, Scenes, the Song (Sections), embedded Patches and Guest_Entries. Everything the Program, Scenes, Pad_Banks and Synth_Parts edit lives in it. Project import and export use the same file.
- `useProject` already has `replaceProject`, which swaps the whole Project. The import path in `SeanceTable.tsx` (`onImportProject`) stops the Song_Player, replaces the Project and puts the first Scene on the table. A switch of Shelf_Song can reuse that path.
- The Patch_Library (`gramophantom.patches`) is one list for the whole browser, not for a record.
- The Mode, the selected Scene, the selected Section and each part's octave window are page state, not stored.
- `buildStarter` draws from one seeded PRNG in a fixed order. `starterFormOf` picks `blues` for the crate `blues`, `aaba` for `dance-band` and `stage-and-parlor`, and `verse-chorus` for everything else. `starterSections(form)` gives the Sections; `starterChords` gives the chords.
- `Hear it built` sets a one-shot intent (`hearIntent.ts`); `SeanceTable.tsx` then plays the existing Song if the Project has content, and builds a starter only when it has none.
- The Song holds at most 64 Sections and 256 Bars (`MAX_SECTIONS`, `MAX_TOTAL_BARS`). A Track may not render for more than 600 seconds.
- File names are built only through `exportFileName` (`src/app/lib/fileName.ts`), whose `kind` slot is capped at 48 characters. The Provenance_File text comes from the Worker for each record and the bounce lists those records.
- The highest property number in use is P88. This spec numbers its properties from P89.
- `localStorage` allows about 5 MB for the whole origin, and it is shared by every record and the Patch_Library.

Out of scope: any change to the rights gate, `src/rights/`, `tests/rights/` or the Worker; cloud sync or sharing of Shelf_Songs; moving a Shelf_Song to another record; merging songs; a per-song Patch_Library; new runtime dependencies; changes to what the bounce renders; changes to what is cleared, refused or exported.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Seance_Table**: The full-viewport workspace where Summon raises a record's stems as lanes.
- **Program_View**: The Arrange mode of the Seance_Table, which holds the Program grid and the Song_Shelf.
- **Project**, **Project_File**, **Store**, **Scene**, **Pad_Bank**, **Section**, **Synth_Part**, **Patch**, **Patch_Library**, **Guest_Entry**, **Starter**, **Starter_Form**, **Record_Key**, **Bounce**, **Provenance_File**, **Live_Region**, **Mini_Player**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**: As defined in the song-builder, the-program, guest-spirits, first-visit and song-form-polish specs.
- **Song**: The ordered list of Sections of one Project, as in song-builder. A Shelf_Song contains one Song; the two words are not interchangeable.
- **Shelf_Song**: One saved Project of a record, with a name. It is stored as one Project_File.
- **Song_Shelf**: The list of one record's Shelf_Songs, with the Active_Song, shown in the Program_View.
- **Active_Song**: The Shelf_Song whose Project the Seance_Table is editing and playing. A record with a Song_Shelf of one or more Shelf_Songs has exactly one.
- **Draft**: The in-memory Project of a record that has no Shelf_Song stored. A Draft is stored as a Shelf_Song only after the user changes it.
- **Shelf_Index**: The one stored entry per record that lists its Shelf_Songs (id, name, take, form, bars, edited time), the Active_Song id and two counters.
- **Song_Entry**: The stored entry that holds one Shelf_Song's Project_File.
- **Shelf_Cap**: The most Shelf_Songs one record may hold: 12.
- **Song_Name**: The text name of a Shelf_Song, 1 to 40 characters after trimming.
- **Song_Form**: The form label of a Shelf_Song: `blues`, `aaba`, `verse-chorus`, or none for a song that did not come from a Take. It is set when a Take is written and shown as "12-bar blues", "AABA", "Verse and chorus" or "No form set".
- **Take**: A Starter built with a Take_Number. A Shelf_Song that came from a Take keeps that Take_Number.
- **Take_Number**: A whole number from 1 to 9999 passed to `buildStarter`.
- **Take_Counter**: The Shelf_Index field `nextTake`: the Take_Number the next written Take gets. It never goes down.
- **Variant_Table**: The pure table, per Starter_Form family, of Section layouts that Takes after Take 1 draw from.
- **Arrangement**: The Scenes, Song, Patches and Pad_Banks of a Starter, compared as one serialized value.
- **Legacy_Starter**: A frozen test-only copy of `buildStarter` as it is before this spec, used to check Take 1.
- **Undo_Stack**: The in-memory list of Shelf_Songs deleted during the current visit, most recent last.
- **Visit**: The time from opening the Seance_Table for a record until it unmounts or the page is reloaded.
- **Set_Aside_Entry**: A copy of an unreadable stored value kept under a `gramophantom.setaside.` key.
- **Quiet_Message**: A short text in the Shelf_Status line, not announced as an alert and not a dialog.
- **Shelf_Status**: The one line under the Song_Shelf list with a reserved height, where Quiet_Messages and Undo appear.
- **Song_Tag**: The short text naming a Shelf_Song in file names, built from its Song_Name and Take_Number.
- **Entry_Budget**: The size limit that `npm run check:bundle` enforces on the entry chunk.
- **Seance_Chunk**: The lazily loaded chunk that holds the Seance_Table code.
- **Checks_Folder**: `.kiro/specs/song-shelf/checks/`.
- **Design_Tokens**: The custom properties of `src/app/styles/tokens.css`.

## Requirements

### Requirement 1: The Song_Shelf in the Program view

**User Story:** As a producer, I want to see all the songs I have made from a record in one list, so that I can pick one up where I left it.

#### Acceptance Criteria

1. WHILE the Mode is Arrange, THE Program_View SHALL show the Song_Shelf above the Program grid.
2. THE Song_Shelf SHALL list every Shelf_Song of the record in shelf order, one row each, showing the Song_Name, the Song_Form label, the length in Bars, and the time it was last edited.
3. THE Song_Shelf SHALL compute the length in Bars as the sum of the Bars of the Sections of the Shelf_Song's Song, and show "0 bars" for a Shelf_Song with no Sections.
4. THE Song_Shelf SHALL show the last edited time as a fixed-width local date and time, such as "12 May, 14:05", and SHALL show it with a machine-readable `datetime` value.
5. THE Song_Shelf SHALL mark the Active_Song row with `aria-current="true"` and a visible mark that does not depend on colour alone.
6. THE Song_Shelf SHALL show a count of the form "3 of 12 songs".
7. IF the record has no Shelf_Song stored, THEN THE Song_Shelf SHALL show the Draft as one row named "Song 1" marked "not saved yet", and THE Song_Shelf SHALL keep the actions New song and Write another take available.
8. THE Song_Shelf SHALL render every Song_Name as text and never as markup.
9. WHILE the Mode is Listen or Play, THE Seance_Table SHALL show the Active_Song's Song_Name as text beside the Mode_Bar.

### Requirement 2: What belongs to the song and what stays with the record

**User Story:** As a producer, I want editing one song to leave my other songs alone, so that I can try ideas without losing a version I like.

#### Acceptance Criteria

1. THE Seance_Table SHALL store the Scenes, the Song, the tempo, the Pad_Banks, the Guest_Entries and the embedded Patches of the Project in the Active_Song's Song_Entry, so that every edit made in the Program, the Scene_Strip, the Pad_Bank panel and the Synth panel belongs to the Active_Song only.
2. THE Seance_Table SHALL keep the Patch_Library as one list for the whole browser, shared by every Shelf_Song of every record.
3. THE Shelf_Index SHALL hold, for each record, the shelf order, the Active_Song id, the Take_Counter and the id counter.
4. THE Seance_Table SHALL keep the Mode, the selected Scene, the selected Section, each part's octave window and the Undo_Stack as page state and SHALL store none of them.
5. THE Seance_Table SHALL keep the record's Record_Key, tempo map and stems as the record's own data, read from the catalog and never copied into a Shelf_Song.
6. WHEN the user accepts a Project import, THE Seance_Table SHALL replace the Active_Song's Project only, after the confirmation that import already asks for, and SHALL leave every other Shelf_Song as it was.
7. THE design document SHALL give the reason for each of the placements in criteria 1 to 5.

### Requirement 3: Shelf actions

**User Story:** As a producer, I want to start a song, write another take, copy, rename, delete and switch songs, so that I can keep the ones I like.

#### Acceptance Criteria

1. WHEN the user presses "New song" and the Shelf_Cap is not reached, THE Seance_Table SHALL add an empty Shelf_Song at the end of the shelf, named "Song <n>" where n is the id counter value, make it the Active_Song, and announce "New song added".
2. WHEN the user presses "Write another take" and the Shelf_Cap is not reached, THE Seance_Table SHALL build a Take with the Take_Counter value, add it as a Shelf_Song named "Take <n>" at the end of the shelf, make it the Active_Song, raise the Take_Counter by 1, and announce "Take <n> written".
3. WHEN the user presses "Duplicate" and the Shelf_Cap is not reached, THE Seance_Table SHALL add a copy of the Active_Song's Project directly after it, named "<Song_Name> copy" cut to 40 characters, with the same take and form, make it the Active_Song, and announce it.
4. WHEN the user chooses "Rename" and enters a name, THE Seance_Table SHALL store the name trimmed of leading and trailing spaces and SHALL refuse an empty name or a name over 40 characters with a Quiet_Message, keeping the old name.
5. WHEN the user chooses a Shelf_Song other than the Active_Song, THE Seance_Table SHALL stop playback, save the Active_Song, load the chosen Shelf_Song's Project, put its first Scene and its tempo on the table, make it the Active_Song, and announce "<Song_Name> is open".
6. WHEN the user presses "Delete", THE Seance_Table SHALL remove the Active_Song from the shelf, put it on the Undo_Stack, announce the removal and "Undo", and make the next Shelf_Song (or the previous one when the deleted song was last) the Active_Song.
7. WHEN the user deletes the only Shelf_Song, THE Seance_Table SHALL show an empty Draft as the Active_Song.
8. WHEN the user presses "Undo" and the Undo_Stack is not empty and the Shelf_Cap is not reached, THE Seance_Table SHALL restore the most recently deleted Shelf_Song at its former position with its id, name, take, form, edited time and Project, make it the Active_Song, and announce it.
9. IF the user presses "Undo" and the Shelf_Cap is reached, THEN THE Seance_Table SHALL restore nothing, keep the entry on the Undo_Stack, and show "The shelf is full. Delete a song to bring this one back."
10. THE Seance_Table SHALL keep the Undo_Stack for the rest of the Visit, SHALL clear it when the Visit ends, and SHALL hold at most 12 entries, dropping the oldest first.
11. THE Song_Shelf actions SHALL act on the Active_Song, and THE Song_Shelf SHALL name the Active_Song in the accessible name of each action.
12. WHEN the user switches Shelf_Song, THE Seance_Table SHALL leave the Undo_Stack, the Mode and the Patch_Library unchanged.
13. WHEN a switch of Shelf_Song loads a Project, THE Seance_Table SHALL leave that Shelf_Song's edited time unchanged, and WHEN the user edits the Active_Song, THE Seance_Table SHALL set its edited time to the time of the save.
14. THE Audio_Modules SHALL provide pure functions to add, duplicate, rename, delete, restore and switch Shelf_Songs on a Shelf_Index value, and a property test (P93) SHALL check that for every sequence of operations the count stays from 0 to 12, every id is unique, the Active_Song id names a listed Shelf_Song whenever the shelf is not empty, every Song_Name is 1 to 40 characters, the Take_Counter never goes down, and a delete followed by its Undo returns an equal Shelf_Index.

### Requirement 4: Storage layout and migration

**User Story:** As a producer who already has a song on a record, I want it to be there on the shelf after the update, so that nothing I made is lost.

#### Acceptance Criteria

1. THE Store SHALL keep one Shelf_Index entry per record under `gramophantom.shelf.<record id>` and one Song_Entry per Shelf_Song under `gramophantom.song.<record id>.<song id>`.
2. THE Shelf_Index SHALL be JSON with `format` "gramophantom-shelf", `schemaVersion` 1, the record id, the Active_Song id or null, the Take_Counter, the id counter, and for each Shelf_Song its id, Song_Name, Take_Number or null, Song_Form or null, length in Bars and edited time.
3. THE Store SHALL keep each Song_Entry as the same Project_File text that `serializeProject` writes today, so that the Project_File schema, import and export are unchanged.
4. WHEN the Store loads a record that has no Shelf_Index and has an entry under `gramophantom.project.<record id>`, THE Store SHALL migrate it by writing that Project as the first Shelf_Song, named "Song 1", with no take and no form, and the Active_Song set to it.
5. WHEN the Store migrates, THE Store SHALL write the Song_Entry first and the Shelf_Index second, read both back and parse them, and only then remove the old `gramophantom.project.<record id>` key.
6. IF any write or read-back of the migration fails, THEN THE Store SHALL leave the old key in place, SHALL write nothing that hides it, and SHALL migrate again the next time the record loads.
7. IF the old key holds a value that does not parse as a Project, THEN THE Store SHALL copy it to the existing `gramophantom.setaside.<record id>` key, show the existing set-aside notice, and start the record with no Shelf_Song.
8. WHEN a Shelf_Index exists, THE Store SHALL treat it as the only source of the list and SHALL ignore a lingering `gramophantom.project.<record id>` key.
9. WHEN the Store saves a Shelf_Song, THE Store SHALL write the Song_Entry first and the Shelf_Index second, so that the Shelf_Index is the commit point.
10. WHEN the Store creates a Shelf_Song, THE Store SHALL leave no Song_Entry behind if the Shelf_Index write fails.
11. THE Store SHALL keep `loadPatchLibrary` and `savePatchLibrary` and their keys unchanged.
12. FOR ALL Project_Files, migrating a stored Project and then loading the first Shelf_Song SHALL give a Project_File equal to the original, with nothing lost (property P95).
13. THE Shelf_Index validator SHALL never throw, SHALL return a readable Shelf_Index or a refusal for every input, and FOR ALL valid Shelf_Index values, serializing then parsing then serializing SHALL give the same text (property P94).

### Requirement 5: Damaged and full storage, and the cap

**User Story:** As a producer, I want a damaged or full browser store to cost me as little as possible, so that one bad entry never takes the shelf with it.

#### Acceptance Criteria

1. IF a Song_Entry does not parse as a Project_File, THEN THE Store SHALL copy its text to `gramophantom.setaside.song.<record id>.<song id>`, remove its row from the Shelf_Index, keep every other Shelf_Song readable, and show "One song could not be read and was set aside."
2. IF the Active_Song's Song_Entry is the unreadable one, THEN THE Store SHALL make the first remaining Shelf_Song the Active_Song, or an empty Draft when none remains.
3. IF the Shelf_Index lists a Shelf_Song whose Song_Entry is missing, THEN THE Store SHALL drop that row and show no message.
4. IF the Shelf_Index does not parse, THEN THE Store SHALL copy its text to `gramophantom.setaside.shelf.<record id>`, rebuild the list from the Song_Entry keys of that record where the storage can list keys, naming each "Recovered song <n>", and show "The shelf list could not be read. The songs it could find were put back."
5. IF the storage cannot list keys, THEN THE Store SHALL start the record with no Shelf_Song and leave the Song_Entries in place.
6. IF a write fails because the storage is full or blocked, THEN THE Store SHALL leave the last good Song_Entry and the last good Shelf_Index unchanged, and THE Seance_Table SHALL show the existing quiet save-failed text and keep the work in memory while the page is open.
7. IF a New song, Write another take or Duplicate cannot be stored, THEN THE Seance_Table SHALL add nothing to the shelf, keep the Active_Song, and show "There is no room in this browser to keep another song."
8. THE Shelf_Cap SHALL be 12 Shelf_Songs for one record.
9. WHEN the shelf holds 12 Shelf_Songs, THE Song_Shelf SHALL show "The shelf is full (12 songs). Delete one to make room.", SHALL disable New song, Write another take and Duplicate, and SHALL keep each disabled button described by that text.
10. THE design document SHALL give the reason for the number 12, including the measured size of a starter Project_File.
11. FOR ALL sequences of shelf operations with a write failing at any chosen write, THE Store SHALL load back a Shelf_Index and Song_Entries equal to the state after the last operation that fully succeeded (property P96).

### Requirement 6: A Take_Number on buildStarter, and Take 1

**User Story:** As a producer, I want the first song a record writes to stay exactly what it is today, so that nothing I know changes.

#### Acceptance Criteria

1. THE Starter builder SHALL accept an optional `take` field on its input, a whole number from 1 to 9999, and SHALL use 1 when the field is absent.
2. IF the `take` field is not a finite whole number from 1 to 9999, THEN THE Starter builder SHALL build Take 1.
3. WHEN `buildStarter` runs with a Take_Number of 1, THE Starter builder SHALL return a Starter whose serialization is byte-identical to the serialization the Legacy_Starter returns for the same input.
4. FOR ALL valid starter inputs, including inputs with no key, no phrase, greyed stems, no stems, any crate and any tempo from 60 to 180, the Starter for Take 1 SHALL equal the Legacy_Starter's Starter (property P89).
5. THE Starter builder SHALL leave its draws from the existing PRNG, in their existing order, untouched for Take 1.
6. THE Legacy_Starter SHALL be a copy of `starter.ts` as it is before this spec, taken before any edit, kept under `tests/` only and never imported by `src/`.
7. THE Starter builder SHALL stay pure, with no clock, no I/O and no `Math.random`.

### Requirement 7: Takes after Take 1

**User Story:** As a producer, I want "Write another take" to give me a different piece in the same style, so that I can try many songs from one record.

#### Acceptance Criteria

1. WHEN `buildStarter` runs with a Take_Number above 1 on a record whose crate key is `blues`, THE Starter builder SHALL use the 12-bar blues form, with Sections that each cover whole 12-bar cycles in Pairs of a 4-Bar Verse and an 8-Bar Chorus.
2. WHEN `buildStarter` runs with a Take_Number above 1 on any other record, THE Starter builder SHALL choose AABA or verse and chorus for that Take.
3. WHEN `buildStarter` runs with a Take_Number above 1, THE Starter builder SHALL choose the Section order and Section lengths from the Variant_Table of the form's family.
4. THE Variant_Table SHALL hold, for each form, at least 12 layouts other than the Take 1 layout, with every layout a list of Sections of whole Bars.
5. WHEN `buildStarter` runs with a Take_Number above 1 and the record has a live spirit, THE Starter builder SHALL choose which live spirit leads: the one whose Lane holds the phrase and plays in the intro.
6. WHEN `buildStarter` runs with a Take_Number above 1, THE Starter builder SHALL choose the melody Patch from the Factory_Presets of the engines Music box, Theremin and Parlour organ, and, WHERE the record has a phrase, from the Sampler engine.
7. WHEN `buildStarter` runs with a Take_Number above 1, THE Starter builder SHALL choose the bass Patch between the Upright bass and, WHERE the record has a phrase, the Sampler.
8. WHEN `buildStarter` runs with a Take_Number above 1, THE Starter builder SHALL choose the Pad_Step_Row picks, the drum pattern of each Scene from at least 4 patterns per Scene, and which Sections end with a Drum_Fill.
9. THE Starter builder SHALL keep every Take in the record's own Record_Key: every Roll_Note of every Synth_Part SHALL lie in the pitch set of the Record_Key, or in the fixed C major set when the record has no key.
10. THE Starter builder SHALL keep every Take at the tempo it was given, and SHALL add no tempo change to any Section.
11. THE Starter builder SHALL choose the chords of every Take with the existing chord plan for its form, so that the chords follow the form.
12. THE Starter builder SHALL keep every Take to at most 64 Bars in total and at most 24 Sections, so that a Bounce stays under 600 seconds at tempos from 60 to 180.
13. THE Starter builder SHALL build every Take from the same Scenes, the same four Scene slots and the same Pad_Bank rules as Take 1, so that a Take loads, plays and bounces through the code that exists today.

### Requirement 8: Properties of takes

**User Story:** As the owner, I want takes to be repeatable and different from each other, so that "try another" is both trustworthy and worth pressing.

#### Acceptance Criteria

1. FOR ALL starter inputs and Take_Numbers, building the same Take twice SHALL give equal Starters, and building it SHALL leave its input unchanged (property P90).
2. FOR ALL starter inputs, the Takes 1 to 8 SHALL give at least 6 distinct Arrangements (property P91).
3. THE Starter builder SHALL make the Takes 2 to 8 differ from each other and from Take 1 in their Section layout, so that the Takes 1 to 8 give 8 distinct Arrangements.
4. FOR ALL starter inputs and Take_Numbers, every Take SHALL keep these invariants (property P92): the chords of each Section number as many as its Bars and follow the form's chord plan; every bass note lies from `BASS_RANGE.min` to `BASS_RANGE.max`; every melody note lies from `MELODY_RANGE.min` to `MELODY_RANGE.max`; every Section has a whole number of Bars from 1; the Song stays within `MAX_SECTIONS` and `MAX_TOTAL_BARS`; every Section refers to a non-empty Scene; every Pad slice, Pad_Step_Row cell and phrase refers to a Lane of the record only; and no Guest_Entry is added.
5. FOR ALL starter inputs and Take_Numbers, every Roll_Note SHALL lie in the Record_Key's pitch set and the Starter SHALL carry no tempo of its own (property P92).
6. FOR ALL starter inputs and Take_Numbers, a Starter serialized into a Project_File SHALL pass `validateProject` (property P92).
7. THE Starter builder SHALL leave greyed Lanes greyed in every Take, and SHALL never write a pad hit, a phrase or an unmuted lane for a greyed Lane.

### Requirement 9: "Hear it built" never overwrites

**User Story:** As a producer, I want "Hear it built" to add a song and never replace one of mine, so that pressing it again is always safe.

#### Acceptance Criteria

1. WHEN "Hear it built" runs on a record whose shelf holds no stored Shelf_Song, THE Seance_Table SHALL write Take 1 into the Draft, store it as the first Shelf_Song named "Take 1", make it the Active_Song, and play it.
2. WHEN "Hear it built" runs on a record whose shelf holds one or more Shelf_Songs and the Shelf_Cap is not reached, THE Seance_Table SHALL add the Take with the Take_Counter value as a new Shelf_Song, make it the Active_Song, and play it.
3. THE Seance_Table SHALL leave every existing Shelf_Song's Song_Entry unchanged when "Hear it built" runs.
4. WHEN "Hear it built" runs on a record whose shelf holds 12 Shelf_Songs, THE Seance_Table SHALL write nothing, play the Active_Song, and show "The shelf is full (12 songs). Playing your current song."
5. WHEN "Hear it built" runs on a record that was migrated from a single Project, THE Seance_Table SHALL write Take 1 as a second Shelf_Song and keep the migrated Shelf_Song as it is.
6. WHEN "Hear it built" runs on a record with no spirits, THE Seance_Table SHALL keep the existing behaviour of landing on the Turntable with its short note and write no Shelf_Song.
7. THE Audio_Modules SHALL provide a pure function that, given a Shelf_Index and the Shelf_Cap, returns what "Hear it built" does: write Take 1 into an empty shelf, add the next Take, or play the Active_Song because the shelf is full. FOR ALL Shelf_Index values the result SHALL never remove or replace a listed Shelf_Song (property P97).
8. WHEN the user presses "Summon a starter" on the Active_Song, THE Seance_Table SHALL keep the existing confirmation when the Active_Song has content, build the Take with the Take_Counter value into the Active_Song only, raise the Take_Counter by 1, set the Active_Song's take and form, and keep the existing single-level Undo.
9. IF a Take cannot be stored, THEN "Hear it built" SHALL still play the Take from memory and show the existing quiet save-failed text.

### Requirement 10: Bounce names the song

**User Story:** As a producer, I want a bounced file to say which song it came from, so that I can tell several bounces of one record apart.

#### Acceptance Criteria

1. WHEN the user bounces a song, a stem set or a Provenance_File, THE Seance_Table SHALL include the Song_Tag of the Active_Song in every file name the bounce produces, through `exportFileName` and its `kind` slot.
2. THE Song_Tag SHALL be the Song_Name reduced to lower-case letters, digits and single hyphens, followed by `-take-<n>` WHEN the Shelf_Song came from a Take (not repeated when the reduced name already ends in that Take's own `take-<n>`), and SHALL be cut so that the whole `kind` stays within the 48-character cap, keeping the base kind and any track name.
3. IF the Song_Name reduces to no characters, THEN THE Seance_Table SHALL use "song" for the Song_Name part of the Song_Tag.
4. THE Seance_Table SHALL leave the content of the Provenance_File unchanged: it lists the records exactly as before, with no line added for the Shelf_Song.
5. THE Seance_Table SHALL leave the audio of every bounce unchanged for the same Project.
6. THE Song_Tag function SHALL be pure, SHALL always produce a `kind` that `exportFileName` accepts without further cutting, and SHALL give different tags for different take numbers on the same Song_Name (property P98).

### Requirement 11: Look, keyboard and screen readers

**User Story:** As a producer on any device, with any input method, I want the shelf to feel like the rest of the shop, so that I can use it without thinking about it.

#### Acceptance Criteria

1. THE Song_Shelf SHALL be drawn in the look-v2 language and the Program mockup (`.kiro/specs/shop-redesign/look-v2/Program.dc.html`) using Design_Tokens only, with no colour literal in any stylesheet or component.
2. IF the shelf needs a colour or a size that no Design_Token provides, THEN THE implementer SHALL add the token to `tokens.css` first, with a contrast pair in the existing contrast test.
3. THE Song_Shelf SHALL work from the keyboard alone: one Tab stop for the list, Up and Down arrows, Home and End moving focus between rows, and Enter or Space switching to the focused row.
4. THE Song_Shelf SHALL give the list an accessible name "Songs on this record", each row an accessible name of the form "<Song_Name>, <form>, <n> bars, edited <time>", and each action a name that includes the Active_Song's Song_Name.
5. WHEN the user chooses "Rename", THE Song_Shelf SHALL show a labelled text field in the Active_Song's row, move focus to it, commit on Enter, cancel on Escape, and return focus to the row afterwards.
6. WHEN a Shelf_Song is deleted, switched, added or restored, THE Song_Shelf SHALL move focus to the Active_Song's row and announce the change in the Live_Region.
7. THE Song_Shelf SHALL make every control at least 44 by 44 px, and SHALL keep a visible focus ring in `--amber` that has at least 3:1 contrast on its surface.
8. THE Song_Shelf SHALL show the Shelf_Status line as text, with Undo as a button in it, and SHALL announce Quiet_Messages once through the Live_Region.
9. THE Song_Shelf SHALL stay fully usable at 360 by 780, 768 by 1024 and 1280 by 800 px, with no horizontal page scroll, and SHALL keep Mini_Player space reserved at the bottom.
10. THE Song_Shelf SHALL add no layout shift: its list region and its Shelf_Status line SHALL have a reserved height, a long list SHALL scroll inside its own region, and loading the shelf SHALL not move content that is already shown.
11. WHERE the user prefers reduced motion, THE Song_Shelf SHALL use no movement other than a fade of at most 300 ms.
12. THE Song_Shelf SHALL pass the markup scanner at `tests/app/a11y/scan.ts`.

### Requirement 12: Loading and size

**User Story:** As a visitor to the shop floor, I want the shelf to cost the shop nothing until I reach the table, so that the first visit stays as fast as before.

#### Acceptance Criteria

1. THE App SHALL load the Song_Shelf code, the Take code and the shelf Store code only from the Seance_Chunk, and SHALL import none of it from the entry chunk.
2. THE App SHALL keep the Entry_Budget as it is, with `npm run check:bundle` passing with no change to the budget.
3. THE Take code SHALL add no dependency, and `npm run check:licenses` SHALL pass with no new package.
4. WHEN the user switches Shelf_Song, THE Seance_Table SHALL do so without a network request and without decoding any audio again.

### Requirement 13: Checks and notes

**User Story:** As the owner, I want proof that the shelf works in a real browser at three sizes and that nothing else moved, so that I can trust the change.

#### Acceptance Criteria

1. THE implementation SHALL pass `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`, each run alone in the foreground.
2. THE implementation SHALL pass `npx tsx scripts/check-browser.ts`, `npx tsx scripts/look-v2-shots.ts`, the first-visit check, the guest-scenario check and `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/song-shelf/checks`, with every output that supports `GRAMOPHANTOM_CHECKS_DIR` or `--out` written to the Checks_Folder, so that earlier specs' records stay as they are.
3. THE implementation SHALL add a browser scenario that writes three Takes, renames one, deletes one and undoes the delete, reloads and finds all three, and bounces one, with a screenshot of the Song_Shelf at 1280 by 800, 768 by 1024 and 360 by 780 px.
4. WHEN the browser scenario bounces a Shelf_Song, THE scenario SHALL check that the downloaded file names contain the Song_Tag.
5. THE implementation SHALL write no log file into the repository, SHALL use no `Start-Process` and no `Start-Sleep`, and SHALL touch nothing under `src/rights/` or `tests/rights/`.
6. THE implementation SHALL end with a `notes.md` in the spec folder holding the results of every check and every deviation, with the tasks ticked.
