# Requirements Document

## Introduction

The song-builder and the-program specs gave the Seance_Table a starter song, a Program grid and a bounce. A judge who lands on the shop with no instructions still has to find all of that alone. This spec adds the first minute: a "Hear it built" button on the shop floor that opens the featured record in Arrange mode, builds a starter and plays it, a starter that has real chord movement, a dismissible guide on the first visit to a Seance_Table, and a fix for the last cut-off labels in the Program. It also adds the real-pointer drag from a Lane onto a Pad that the-program's browser checks did not drive.

Facts that shape the work, read from the earlier specs, their screenshots and the code:

- The hero in `ShopFloor.tsx` has a brass link "Summon tonight's spirits" that goes to `seanceHash(featured.id)` WHEN the featured record's spirits are known and to `recordHash(featured.id)` otherwise. The featured record is the first of `FEATURED_SIDE_IDS` in `src/app/lib/featured.ts` (`columbia-14093-d-down-home-blues`).
- `buildStarter` in `src/app/audio/starter.ts` is pure and seeded. Its Sections are Intro (2 Bars), Verse (4), Chorus (4), Break (2), Verse (4), Chorus (4), none with Chords, so every Bar reads "Cm i" in the Program. The Upright bass part already has Follow_Chords on. `forms.ts` already holds the chord lists of the three Forms and `chords.ts` the Chord names.
- The Mode lives in page state only and defaults to Play (`SeanceTable.tsx`). "Summon a starter" already asks for confirmation when the Project has content, and keeps the earlier Project in the Scene Undo.
- In the-program's screenshots at 1280 x 800 the track label "Voice p..." (pad bank A) and the header of the 2-bar sections "2 bars · ..." are cut off, and at 360 x 780 the 2-bar headers are cut off again. The Program grid scrolls sideways inside its card, and its label column stays in view.
- The-program's browser checks drove "Put it on pad n" and Chop, and note that a real pointer drag between a Lane and a Pad was not driven.
- The a11y scan is the markup scanner at `tests/app/a11y/scan.ts`. There is no axe dependency and none is added.

Out of scope: any change to `src/rights/` or `tests/rights/`, new audio, new Forms, a deploy, anything run with `--remote`, a tour that dims the page, a guide for the shop floor or the turntable, and changes to what is cleared, refused or exported. No runtime dependency is added.

Property tests of this spec are numbered from P65 (P64 is the highest used, in the-program).

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Shop_Floor**: The home screen with the hero, the crates and the shelf.
- **Hero**: The top band of the Shop_Floor with the title, the actions and tonight's record.
- **Featured_Record**: The record that `pickFeatured` returns from `src/app/lib/featured.ts`, currently Down Home Blues.
- **Hear_It_Built**: The primary brass button in the Hero's action row, next to "Summon tonight's spirits".
- **Seance_Table**, **Mode**, **Arrange**, **Program**, **Track**, **Section**, **Scene**, **Starter_Arrangement**, **Scene Undo**, **Project**, **Record_Key**, **Chord**, **Form**, **Pad**, **Lane**, **Live_Region**, **Mini_Player**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**: As defined in the song-builder and the-program specs.
- **Starter**: The pure result of `buildStarter`: Scenes, Song, Patches and banks.
- **Record_Style**: The crate key of the record (`blues`, `hot-jazz`, `dance-band`, `old-time`, `stage-and-parlor`, or any other or missing value).
- **Starter_Form**: The progression family chosen for a Starter from its Record_Style: `blues`, `aaba` or `verse-chorus`.
- **Chord_Plan**: The pure result of `starterChords`: for each Section of the Starter's Song, its list of Chords, one per Bar.
- **Starter_Play**: The act of starting the Song from its first Bar in Arrange mode, as "Play song" does.
- **Audio_Gesture**: A user click, tap or key press, which a browser requires before audio may start.
- **Hear_Intent**: The request, carried from the Shop_Floor to the Seance_Table, to build a Starter and play it. It is used once and is not stored.
- **Seance_Guide**: The small dismissible card on the Seance_Table with four numbered steps.
- **Guide_Button**: The button named "Guide" in the Seance_Table's header that shows the Seance_Guide again.
- **Guide_Flag**: The per-browser record that the Seance_Guide was dismissed, stored under the key `gramophantom.guide.seen`.
- **Track_Label**: The text in the Program's label column that names a Track.
- **Short_Name**: A shortened Track_Label of at most 12 characters that still tells the Tracks apart, for example "Voice p. A".
- **Section_Header**: The text in a Program column header: the Scene name, the bar count and the Scene_Letter.
- **Real_Pointer_Drag**: A drag made with pointer events from a real browser input (press, moves, release), not with a click on a button.
- **Check_Script**: The browser check script under `scripts/`, run on the Dev_Server only.
- **Design_Tokens**: The custom properties of `src/app/styles/tokens.css`.

## Requirements

### Requirement 1: Hear it built

**User Story:** As a judge who has just landed on the shop, I want one button that builds a song from the featured record and plays it, so that I hear what the app does within seconds and without instructions.

#### Acceptance Criteria

1. WHILE the Featured_Record is known, THE Hero SHALL show Hear_It_Built as a primary brass button named "Hear it built", in the Hero's action row next to "Summon tonight's spirits".
2. WHILE the Featured_Record is not known, THE Hero SHALL show neither Hear_It_Built nor "Summon tonight's spirits".
3. WHEN the user activates Hear_It_Built AND the Featured_Record's published stems include at least one stem, THE App SHALL create a Hear_Intent and open the Featured_Record's Seance_Table with the Mode set to Arrange.
4. WHEN the user activates Hear_It_Built, THE App SHALL unlock the audio context inside that same click or key event, before it navigates.
5. WHEN the Seance_Table opens with a Hear_Intent AND the Project is empty, THE Seance_Table SHALL build and apply the Starter without a confirmation, SHALL keep the earlier Project in the Scene Undo, and SHALL announce the starter and "Undo" in the Live_Region.
6. WHEN the Seance_Table opens with a Hear_Intent AND the Project already has content, THE Seance_Table SHALL keep that Project as it is, SHALL build no Starter, and SHALL announce "Playing your song".
7. WHEN the Starter or the existing Project's Song is ready AND the Seance_Table's stems have decoded, THE Seance_Table SHALL start Starter_Play from the first Bar within 2 seconds, and SHALL not require a second click.
8. IF the Project's Song has no Sections after the Hear_Intent is handled, THEN THE Seance_Table SHALL start nothing and SHALL show the message "Nothing to play yet. Press Summon a starter."
9. IF the audio context cannot start, THEN THE Seance_Table SHALL leave the Song stopped and SHALL show a "Play song" button that starts it on the next click, with the message "Press Play song to hear it."
10. WHEN the user activates Hear_It_Built AND the Featured_Record has no published stems, THE App SHALL open the Featured_Record's record page and SHALL show the message "This record has no spirits yet, but you can still hear the record." above the player.
11. THE App SHALL use each Hear_Intent once, so that reloading the page, going back, or opening the Seance_Table again by any other route builds no Starter and starts no playback.
12. WHEN the user opens a Seance_Table by any route other than Hear_It_Built, THE Seance_Table SHALL keep the Mode default Play and SHALL start no audio.
13. WHEN the user activates Hear_It_Built, THE App SHALL start Starter_Play within 20 seconds of the click on the Dev_Server, counted from the click to the first Bar playing, with the Check_Record's stems served locally.
14. THE Hero SHALL give Hear_It_Built the same size, focus ring and colours as the other brass buttons (`--amber`, `--amber-ink`), at least 44 x 44 px, and SHALL leave "Browse the crates" as the ghost button.
15. THE App SHALL send no request to another origin for Hear_It_Built.

### Requirement 2: A starter with chord movement

**User Story:** As a producer, I want the starter's bass to move with real chords in the record's key, so that the first song I hear sounds like a song and not a drone on one chord.

#### Acceptance Criteria

1. THE Starter_Form SHALL be `blues` WHERE the Record_Style is `blues`, `aaba` WHERE the Record_Style is `dance-band` or `stage-and-parlor`, and `verse-chorus` for every other or missing Record_Style.
2. THE Starter SHALL give every Section a Chord list with exactly one Chord per Bar, drawn only from the eight Chord values `1` to `7` and `V7`.
3. WHERE the Starter_Form is `blues`, THE Chord_Plan SHALL give every Intro and Break Section the Chord `1` on each of its Bars.
4. WHERE the Starter_Form is `blues`, THE Chord_Plan SHALL lay the twelve Chords of the `twelve-bar-blues` Form across the Bars of the Verse and Chorus Sections, taken in Song order and as one run, and SHALL start the progression again from its first Chord WHEN the run is longer than 12 Bars.
5. WHERE the Starter_Form is `aaba`, THE Chord_Plan SHALL lay the Chords of the A section of the `aaba-32` Form across the Bars of the Verse and Chorus Sections as one run in Song order, starting again at its first Chord when the run is longer than that list, and SHALL give every Intro and Break Bar the Chord `1`.
6. WHERE the Starter_Form is `verse-chorus`, THE Chord_Plan SHALL give each Verse Section the Chords of the `verse-chorus` Form's verse, and each Chorus Section the Chords of its chorus, each list repeated or cut to the Section's Bar count, and SHALL give every Intro and Break Bar the Chord `1`.
7. THE Chord_Plan SHALL take every progression from the `FORMS` table in `forms.ts`, so that a chord list exists in one place only.
8. THE Chord_Plan SHALL be a pure function of the Starter's Song and its Starter_Form, with no clock and no random call, and SHALL return the same lists for the same inputs.
9. THE Chord_Plan SHALL be a function of the Record_Style only through the Starter_Form, so that the Record_Key changes the Chord names and the notes the Chords give (through the existing Chord rules) and does not change the Chord values.
10. WHERE the Record_Key is missing, THE Chord_Plan SHALL give the same Chords and the Program SHALL name them in C major, as the existing Chord rules do.
11. THE Starter SHALL keep its Scenes, its Song's Sections and Bar counts, its Patches, its banks and its seeded choices exactly as they are today, so that only the Section Chords differ from the earlier Starter.
12. THE Starter's Upright bass part SHALL keep Follow_Chords on, and WHERE the bass part uses the Sampler Patch the Starter SHALL turn Follow_Chords on for it as well, so that the bass follows the Chords in both cases.
13. WHEN the Program shows a blues Starter, THE Chord_Row SHALL name the Chords of the 12-bar blues in the Record_Key, for example `1 1 1 1 4 4 1 1 V7 4 1 V7` as the names the existing rules give, across the Verse and Chorus columns.
14. THE Seance_Table SHALL read the Record_Style from the record's crate and SHALL pass it to `buildStarter`, and WHERE the crate is unknown THE Seance_Table SHALL pass no style.
15. A property test (P65) SHALL check, over generated Record_Styles, Record_Keys, tempos, phrase selections and stem lists, that every Chord in the Chord_Plan is one of the eight valid Chords, that each Section's list has exactly its Bar count, that the Starter is deterministic, that the Starter's Scenes, Song Bar counts and banks do not depend on the Record_Style, and that for the `blues` Starter_Form the first 12 Verse and Chorus Bars carry exactly the `twelve-bar-blues` Chords in order.
16. THE Starter's existing tests (P45 and `tests/app/audio/starter.test.ts`) SHALL keep passing without edits, except for any assertion that the Starter's Sections have no Chords, which the task notes SHALL list.

### Requirement 3: The Seance_Guide

**User Story:** As a first-time visitor to a Seance_Table, I want a short guide that points at the real controls, so that I find Summon, Play, the Program and Bounce without reading the manual.

#### Acceptance Criteria

1. WHEN the user opens any Seance_Table AND the Guide_Flag is not set, THE Seance_Table SHALL show the Seance_Guide.
2. THE Seance_Guide SHALL be a labelled region (`role="region"` with an accessible name "Séance guide"), not a modal dialog, SHALL not trap focus, SHALL not dim or block the page, and SHALL not move focus when it appears.
3. THE Seance_Guide SHALL list four numbered steps in an ordered list: "Summon a starter", "Play song", "Light a cell in the Program", and "Bounce song", each with one short sentence.
4. THE Seance_Guide SHALL make each step a button that moves focus to the real control it names (the "Summon a starter" button, the "Play song" button, the first Program cell, and the "Bounce song" button) and scrolls it into view, and WHERE a control is not shown in the current Mode THE Seance_Guide SHALL switch to the Mode that shows it first.
5. WHEN a step's control is disabled or absent, THE Seance_Guide SHALL still show the step as text and SHALL say why in its accessible description, for example "Play song is available after you summon a starter".
6. THE Seance_Guide SHALL show a "Got it" button, and WHEN the user presses "Got it", THE Seance_Table SHALL hide the Seance_Guide, SHALL set the Guide_Flag, SHALL announce "Guide closed" in the Live_Region, and SHALL move focus to the Guide_Button.
7. WHEN the user presses Escape while focus is inside the Seance_Guide, THE Seance_Table SHALL close it as "Got it" does.
8. THE Seance_Table SHALL show the Guide_Button named "Guide" in its header at all times, with `aria-expanded` reporting whether the Seance_Guide is shown, and WHEN the user presses it, THE Seance_Table SHALL show the Seance_Guide and move focus to its heading.
9. WHEN the user presses the Guide_Button while the Seance_Guide is shown, THE Seance_Table SHALL hide it without setting the Guide_Flag.
10. THE App SHALL read and write the Guide_Flag only inside try and catch, and IF storage is missing, full or blocked, THEN THE App SHALL treat the flag as not set, SHALL keep working, and SHALL keep the Seance_Guide hidden for the rest of the page session once it is closed.
11. WHEN the Seance_Table opens because of a Hear_Intent, THE Seance_Table SHALL show the Seance_Guide only if the Guide_Flag is not set, in the same way as for any other first visit, and SHALL not let it cover or move the Program, the Transport_Bar or the Mini_Player.
12. THE Seance_Guide SHALL be drawn in the Look v2 language from Design_Tokens only: `--surface-1` and `--surface-2` grounds, a `--line-brass` edge, `--parchment` text, `--font-display` for its heading, `--font-label` for the step numbers, and `--amber` with `--amber-ink` for "Got it", with no colour literal.
13. THE Seance_Guide SHALL keep every control at least 44 x 44 px, show a visible focus ring, and meet the contrast rules of the design language for every token pair it uses.
14. WHILE `prefers-reduced-motion: reduce` is set, THE Seance_Guide SHALL appear and disappear with a fade of at most `--dur-fade` or with no motion, and WHILE it is not set, THE Seance_Guide SHALL use at most `--dur-sheet`.
15. THE Seance_Guide SHALL fit inside the viewport at 1280 x 800, 768 x 1024 and 360 x 780 with no sideways scroll, and SHALL be no taller than half the viewport height at 360 x 780 before it scrolls inside itself.
16. THE Seance_Guide SHALL show its text as text and never as markup, and SHALL use the interface names of the design language ("Summon a starter", "Play song", "Bounce song").
17. THE App SHALL keep the Guide_Flag as a page-level record only, so that it is not part of the Project or the Project_File and a Project file loaded or saved carries no guide state.
18. A property test (P66) SHALL check that, for every storage behaviour (a working store, a store that throws on read, on write or on both, and no store), reading the Guide_Flag returns a boolean and never throws, that writing never throws, and that after a successful write a working store reads true.

### Requirement 4: Labels that fit in the Program

**User Story:** As a producer, I want every track name and section header in the Program to be readable, so that I know which row and column I am editing.

#### Acceptance Criteria

1. THE Program SHALL show each Track_Label in full on up to two lines, wrapping at word boundaries, and SHALL cut a label with an ellipsis only WHEN it does not fit in two lines.
2. WHERE a Track_Label does not fit in two lines in the label column, THE Program SHALL show its Short_Name instead, SHALL give the label element a `title` with the full name, and SHALL keep the full name in the row's accessible name.
3. THE Program SHALL never show a Track_Label whose visible text is cut off in the middle of a word without an ellipsis, and SHALL not use a `...` or an ellipsis inside a name that the Short_Name produces.
4. THE Short_Name function SHALL be pure and SHALL return, for every Track_Label, a non-empty text of at most 12 characters that begins with the same first word as the Track_Label, WHERE the label is longer than 12 characters, and SHALL return the label unchanged WHERE it is 12 characters or fewer.
5. THE Short_Name function SHALL keep two Tracks that have different full labels distinct, by keeping the bank letter or the instrument name in the Short_Name, so that "Voice phrases" (bank A) and "Voice licks" (bank D) do not both read "Voice p...".
6. THE Program SHALL show each Section_Header on three parts in order: the Scene name, the bar count on its own line (for example "2 bars"), and the Scene_Letter under it (for example "Scene A"), and SHALL cut none of the three.
7. WHEN a Section is 4 Bars or longer, THE Program MAY show the bar count and the Scene_Letter on one line ("4 bars · Scene B") WHEN the whole line fits the column, and OTHERWISE SHALL use the three-line form of criterion 6.
8. THE Program SHALL keep the column width rules of the-program (at least one 48 px Chord cell per Bar) and SHALL not widen a column beyond that to fit a header.
9. THE Program SHALL keep the label column visible while the grid scrolls sideways, at every Viewport_Size, and SHALL keep the label column no wider than 40 percent of the card at 360 x 780.
10. THE Program SHALL give each Section_Header an accessible name with the full Scene name, the bar count and the Scene_Letter, whatever its visible text.
11. THE Program SHALL set every size, gap and padding it adds from Design_Tokens (multiples of 8 px, borders of 1 to 3 px excepted) and SHALL add no colour literal.
12. WHEN the Check_Script runs at 1280 x 800, 768 x 1024 and 360 x 780 with the Check_Record's Starter in Arrange, THE Check_Script SHALL verify that for every Track_Label and every Section_Header in the Program, the element's text is not clipped (its `scrollWidth` is at most its `clientWidth` and its `scrollHeight` is at most its `clientHeight`, except where the text shows an ellipsis by the rule of criterion 1), and SHALL report each element that fails.
13. A property test (P67) SHALL check, over generated Track_Labels (1 to 40 characters, including bank labels, instrument names and spirit names), that the Short_Name is non-empty, is at most 12 characters, equals the label WHEN the label is 12 characters or fewer, contains no ellipsis, and is deterministic, and that two generated bank labels with different bank letters give different Short_Names.

### Requirement 5: A real drag from a Lane onto a Pad

**User Story:** As a producer, I want to drag a stretch of a lane onto a pad with the mouse, so that I can fill a pad by ear as the shop promises.

#### Acceptance Criteria

1. WHEN the Check_Script runs at 1280 x 800 on the Check_Record, THE Check_Script SHALL select a stretch of the voice Lane with a Real_Pointer_Drag (pointer down, at least 5 pointer moves, pointer up), SHALL then drag that selection from the Lane onto an empty Pad of the Current_Bank with a Real_Pointer_Drag, and SHALL check that the Pad now holds a Pad_Slice from the voice Lane with the selected start and end within 10 ms.
2. THE Check_Script SHALL check that during the drag each Pad shows the visible outline in `--glow-voice` that the-program requires (Requirement 4.6 there), by reading the computed style of a Pad while the pointer is held.
3. THE Check_Script SHALL check that the Live_Region announces "Pad <n> filled from <Lane> <start> to <end> seconds" after the drop.
4. THE Check_Script SHALL check that a Real_Pointer_Drag released outside every Pad changes no Pad.
5. IF the Real_Pointer_Drag does not fill the Pad, THEN THE task that finds this SHALL fix the cause in the App (for example pointer capture, touch-action or the drop target), SHALL keep the "Fill from selection" button working, and SHALL record the cause in the notes.
6. THE Check_Script SHALL send its pointer input through the browser's real input channel (the automation tool's mouse API) and SHALL not dispatch synthetic DOM events to fake the drag.

### Requirement 6: Browser checks and screenshots

**User Story:** As the owner reviewing a spec I was not there for, I want pictures and a pass-or-fail list from a real browser, so that I can see the first visit works without running it.

#### Acceptance Criteria

1. THE Check_Script SHALL run only against the local Dev_Server, SHALL send no request to a remote origin, SHALL run no deploy and no command with `--remote`, and SHALL write its files under `.kiro/specs/first-visit/checks/`.
2. THE Check_Script SHALL capture a viewport screenshot of the Shop_Floor at 1280 x 800 that shows Hear_It_Built in the Hero.
3. THE Check_Script SHALL, at each of 1280 x 800, 768 x 1024 and 360 x 780, click Hear_It_Built on the Shop_Floor, wait for the Song to be playing, and capture the Arrange view right after, with the Program and the playing Section visible.
4. THE Check_Script SHALL check, at each of those three sizes, that the Mode is Arrange, that the Starter was applied without a confirmation, that the Song is playing (the "Stop" control is available or the playhead moves), that the time from the click to the first Bar playing is at most 20 seconds, and that the page has no sideways scroll.
5. THE Check_Script SHALL capture the Seance_Guide, shown on a first visit with an empty browser profile, at 1280 x 800 and at 360 x 780.
6. THE Check_Script SHALL check the Seance_Guide behaviours: it is a region and not a dialog, "Got it" hides it and keeps it hidden after a reload, the Guide_Button brings it back, and each of the four steps moves focus to the control it names.
7. THE Check_Script SHALL capture the blues Starter's Chord_Row for the Check_Record, at 1280 x 800, so that the 12-bar progression is visible across the Verse and Chorus columns.
8. THE Check_Script SHALL check that, with storage blocked (a profile with site data blocked), the Seance_Table loads, the Seance_Guide shows, and "Got it" closes it for the page session.
9. THE Check_Script SHALL check that the Starter_Play fallback of Requirement 1.10 shows its message for a record with no stems, WHERE the Dev_Server data has such a record, and otherwise SHALL cover it with a component test.
10. THE Check_Script SHALL save a `results.json` with each check's name, the viewport, pass or fail and the measured value, and a `summary.md` that lists every screenshot and every failed check.
11. THE Check_Script SHALL read the label checks of Requirement 4.12 and the drag checks of Requirement 5 as part of the same run.
12. THE Check_Script SHALL reuse the existing `scripts/check-browser.ts` and `scripts/look-v2-shots.ts` entry points with an `--only first-visit` option and a new module `scripts/first-visit-checks.ts`, and SHALL add no runtime dependency.

### Requirement 7: House rules

**User Story:** As the owner, I want this work to follow every project rule, so that nothing I rely on breaks while I am away.

#### Acceptance Criteria

1. THE spec's work SHALL leave `src/rights/` and `tests/rights/` unchanged, and the task notes SHALL record that `git status` on both prints nothing.
2. THE spec's work SHALL add no runtime dependency, no Wrangler file and no deploy step, and SHALL run nothing with `--remote`.
3. THE spec's work SHALL put every new colour, size and duration in Design_Tokens or use an existing token, and the existing test that rejects colour literals outside `src/app/styles/tokens.css` SHALL keep passing.
4. THE new pure code (the Chord_Plan, the Short_Name function and the Guide_Flag reader) SHALL live under `src/app/audio/` or `src/app/lib/` with no `AudioContext`, DOM or clock, and the existing purity test SHALL keep passing, WHERE the Guide_Flag access itself takes its storage as an argument.
5. THE Hear_It_Built audio unlock SHALL be written inside `src/app/engine/` and the screens SHALL call it, because only the Engine touches `AudioContext`.
6. THE spec's work SHALL write no slur, no artist photo and no label logo, and SHALL show the artist, title and date of the Featured_Record wherever it names the record.
7. THE spec's work SHALL update an existing test only WHERE its subject changes by this spec, SHALL list each such test in the task notes, and SHALL leave every other existing test unchanged.
8. THE spec's work SHALL end with `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses` all passing, and SHALL make no commit.
