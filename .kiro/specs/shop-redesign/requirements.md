# Requirements Document

## Introduction

The owner used the shop and found that it does not look great, that the pads make no sound on `columbia-14093-d-down-home-blues`, and that the look and the use of the séance table need to be much better. This spec redesigns the look of the whole App and the use of the séance table, from the brief at `C:\Nick\Kiroween\redesign-brief.md`.

The behavior and rules of the record-shop spec (`.kiro/specs/record-shop`) stay as they are: rights, refusals, provenance, what the Export_Sheet downloads, the pure Audio_Modules and their properties P10, P13, P20, P21 and P22. This spec changes how the screens look and how the Seance_Table is used. Where a record-shop criterion and a criterion here describe the same control, the criterion here sets the new form, and the record-shop rule behind it still holds.

The spec has two small server-side parts, both in `src/catalog` and `src/worker`:

- The record detail lists the kinds of withheld stems, by name only, so that the Seance_Table can show greyed lanes. Audio for a withheld stem stays refused exactly as now (catalog-api P12).
- The record detail carries each published stem's beat markers and loop points, because the pads need a preselected phrase on beat markers the moment the table opens. The catalog already stores both (`tempo_map_json`, `loop_points_json`) and the manifest already validates them.

Facts that shape the work:

- The design language in `.kiro/steering/design-language.md` is replaced by the new visual system (Requirement 1) and updated in this spec's tasks.
- The owner reported that pads give no sound on down-home-blues. The cause is not yet known. Requirement 5 requires finding it, fixing it, and proving the fix with a rendered-audio test.
- Many records offer only voice and band, and some have withheld stems. The App never assumes a record has instrument stems.
- The cf dev server already runs on `localhost:5173`. The browser checks use it and start no other server.
- This spec changes nothing in `src/rights/` or `tests/rights/`, runs no `cf deploy`, uses no `--remote` flag, makes no commit, and makes its edits with file tools. Every command runs in PowerShell 7 on Windows 11.

Out of scope: the audio pipeline and stem separation, the rights gate, the catalog importer, MCP, deployment and domains, and any change to the rules for what is cleared, refused or exported.

Requirement tags D1 to D8 come from the owner's request and are kept in the criterion text. Property tests are numbered from P28 (P1 to P27 are used by the rights-gate, catalog-api, record-shop and pipeline specs).

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Worker**: The single Cloudflare Worker that serves the App, the Catalog_API and the Audio_Route.
- **Catalog_API**: The Worker's read-only JSON routes under `/api/*`.
- **Audio_Route**: The Worker route `GET /audio/:id/:kind`.
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/`. They do no I/O, read no clock, touch no DOM and make no Web Audio call.
- **Engine**: The code under `src/app/engine/`, the only code that touches `AudioContext`, Tone, wavesurfer and the Stretcher.
- **Shop_Floor**: The screen that lists crates, records and the arriving shelf.
- **Turntable**: The record page that plays the original transfer.
- **Seance_Table**: The full-viewport workspace where Summon raises a record's stems as lanes.
- **Export_Sheet**: The sheet named "Leave an offering".
- **Design_Tokens**: The named CSS custom properties that hold every colour, type size, space step, radius, shadow and motion duration of the App.
- **Stem_Kind**: One of `voice`, `band` or `instrument-<name>`.
- **Glow_Colour**: The one colour assigned to a Stem_Kind. The same Glow_Colour is used for that kind's lane, pads and buttons.
- **Spirit_Badge**: A small badge on a sleeve or record page that names one Stem_Kind a record actually has.
- **Published_Stem**: A stem the Catalog_API lists with a URL for a Cleared_Record.
- **Withheld_Stem**: A stem whose separation did not pass the quality check, so it has status `withheld` in the catalog and no published audio.
- **Withheld_Listing**: The record detail field that names the Stem_Kind of each Withheld_Stem and carries nothing else.
- **Cleared_Record**: A record whose Catalog_API status is `cleared`.
- **Arriving_Record**: A record whose Catalog_API status is `arriving`.
- **Lane**: One row of the Seance_Table for one Stem_Kind (or the original), with its waveform and controls.
- **Reference_Lane**: The Lane that holds the original transfer, muted by default.
- **Greyed_Lane**: A Lane for a Withheld_Stem. It has no audio and no waveform.
- **Transport_Bar**: The bar at the top of the Seance_Table with play and stop, tempo, loop, master volume and the offering button.
- **Session_Tempo**: The whole-number tempo from 60 to 180 BPM of the Seance_Table session.
- **Playhead**: The moving line across every Lane's waveform that marks the current position in the session.
- **Beat_Markers**: The list of beat times in seconds that the pipeline stores in a stem's tempo map.
- **Loop_Point**: A pair of start and end times in seconds that the pipeline stores for a stem, each on a beat.
- **Phrase_Selection**: A start time and an end time, in seconds, on one Lane's audio. The end is at least 80 ms after the start and both lie inside the track.
- **Slice**: One of the 8 consecutive equal parts of a Phrase_Selection.
- **Pad**: One of the 8 on-screen controls that each play one Slice.
- **Pad_Keys**: The keys `A`, `S`, `D`, `F`, `J`, `K`, `L` and `;`, mapped in that order to Pads 1 to 8.
- **Step_Grid**: The sequencer of 5 drum voices by 16 steps.
- **Mini_Player**: The persistent player bar at the bottom of the App that shows what is playing.
- **Preview**: A 15-second playback of a record's original from a sleeve on the Shop_Floor.
- **Viewport_Sizes**: The three sizes every screen is designed and checked at: 1280 x 800, 768 x 1024 and 360 x 780 CSS pixels.
- **Dev_Server**: The cf dev server already running on `localhost:5173`.

## Requirements

### Requirement 1: Visual system (D1)

**User Story:** As the shop owner, I want one consistent, warm and readable visual system across every screen, so that the shop looks like one beautifully made instrument.

#### Acceptance Criteria

1. (D1) THE App SHALL define every colour, font size, space step, radius, shadow and motion duration as a Design_Token in one stylesheet, and every other stylesheet and component style SHALL read those values through the Design_Tokens and hold no colour literal of its own (a hex value, an `rgb()`, `hsl()` or other colour function, or a named colour, with `transparent`, `currentColor` and `inherit` allowed), and a test SHALL scan every stylesheet and component style outside the token stylesheet and fail on any colour literal.
2. (D1) THE Design_Tokens SHALL include a shellac-black background, a warm-charcoal surface, a parchment text colour, a candle-amber accent for primary actions, and an oxblood colour for labels and warnings.
3. (D1) THE Design_Tokens SHALL assign exactly one Glow_Colour to `voice` (pale cyan), one to `band` (candle amber), and one to each instrument name in a fixed set of at least 8 instrument names, so that no two Stem_Kinds of the fixed set share a Glow_Colour, and a unit test SHALL simulate protanopia, deuteranopia and tritanopia and fail if any pair of these Glow_Colours has a colour difference below 10 under any of the three simulations.
4. (D1) THE App SHALL draw a Stem_Kind's lane accents, waveform, pads, buttons and Spirit_Badge in that Stem_Kind's Glow_Colour, SHALL pair the colour with a text label that names the Stem_Kind so that the colour is never the only way to tell Stem_Kinds apart, and SHALL keep each Glow_Colour at a contrast ratio of at least 3 to 1 against the surface it is drawn on.
5. (D1) WHEN a record has an instrument name outside the fixed set, THE App SHALL assign it a Glow_Colour by a pure function of the name that returns the same colour for the same name on every call, that returns a colour from a fallback set of at least 8 hues that excludes the `voice` and `band` Glow_Colours, and that never returns an error for any name from 1 to 64 characters.
6. (D1) THE App SHALL set text in two typefaces: one display serif and one readable sans, both under the SIL Open Font License.
7. (D1) THE App SHALL serve both typefaces from the App's own build output, SHALL make no request to a font host outside the App's origin, and SHALL list each typeface's license in the build's license check.
8. (D1) THE App SHALL set body text at a computed size of 16 px to 18 px at each of the Viewport_Sizes, and SHALL use a type scale of named sizes with a line height of at least 1.5 for body text.
9. (D1) THE App SHALL meet a contrast ratio of at least 4.5 to 1 for normal text (under 24 px, or under 18.66 px when bold) and 3 to 1 for large text, icons, focus indicators and control boundaries (WCAG 2.2 AA) for every text and background pair the Design_Tokens produce, and a unit test SHALL compute those ratios from the token values for every foreground and background token pair the App uses and fail on any pair below its minimum.
10. (D1) THE App SHALL space and size every layout measure (margin, padding, gap, width and height) from a multiple of 8 px, with borders and outlines of 1 px to 3 px exempt, and SHALL give every touch control a target of at least 44 x 44 px, where the 44 px minimum is exempt from the multiple-of-8 rule.
11. (D1) THE App SHALL give every motion duration token a value of 100 to 1200 ms for lamp flicker, ribbon rise, pad flash and Playhead transitions, where a Playhead transition is a jump to a clicked or stopped position and continuous Playhead movement during playback follows the transport instead.
12. (D1) WHERE the user prefers reduced motion, THE App SHALL replace every decorative movement (lamp flicker, ribbon rise, pad flash, parallax and sheet slide) with a fade of no more than 300 ms and SHALL stop the lamp flicker, and the Playhead SHALL still show the transport position without easing.
13. (D1) THE App SHALL generate each record's sleeve in the browser as an illustration from a pattern, the crate's colour and the record's title, artist and year set in type, SHALL truncate any of those texts that does not fit with an ellipsis while keeping the full title, artist and year in the sleeve's accessible name, and SHALL use no photo, label logo or label artwork.
14. (D1) WHEN the same record is drawn twice, THE App SHALL draw the same sleeve, because the sleeve's pattern and colour are a pure function of the record's id and crate, and the sleeve's lettering is the record's title, artist and year.
15. (D1) THE App SHALL show no light theme, including where the user's system prefers a light colour scheme.
16. (D1) THE tasks of this spec SHALL include an update of `.kiro/steering/design-language.md` that states the tokens, Glow_Colours, typefaces, type scale, spacing grid, motion rules and sleeve rules of this requirement, and the update SHALL keep the rules of the existing file that still hold (no photos, no label logos, nothing plays until the user acts, accessibility, the interface names).
17. (D1) IF a typeface file fails to load, THEN THE App SHALL show the text in a generic serif (for the display face) or a generic sans (for the body face) from the user's system, SHALL keep all text visible, and SHALL make no request to a font host outside the App's origin.
18. (D1) IF a record's crate has no defined pattern or colour, or its artist or year is missing, THEN THE App SHALL draw the sleeve with a default pattern and the Design_Tokens' default crate colour, SHALL set in type only the title, artist and year that exist, and SHALL still draw a sleeve with no error shown to the user.

### Requirement 2: Shop floor (D2)

**User Story:** As a producer, I want to filter the shelves, see which spirits each record has, and hear a short preview, so that I find a record to sample quickly.

#### Acceptance Criteria

1. (D2) THE Shop_Floor SHALL show a compact header, no taller than 160 px at 1280 x 800, with the wordmark, a one-line promise of at most 100 characters that fits on one line at 1280 x 800, and the search box.
2. (D2) THE Shop_Floor SHALL show filter chips for "All", for each crate, and for "has voice", "has band" and "instrumental". Each chip SHALL report its pressed state to assistive technology. Crate chips SHALL be mutually exclusive, so pressing a crate chip unpresses any other crate chip. The stem chips SHALL toggle independently of each other. "All" SHALL show as pressed when no other chip is pressed. Pressing "All" SHALL unpress every other chip. Pressing a pressed chip SHALL unpress it.
3. (D2) WHEN the user presses a crate chip, THE Shop_Floor SHALL list only the records of that crate, and SHALL draw the crate's motif once in the page and not once per record.
4. (D2) WHEN the user presses "has voice", "has band" or "instrumental", THE Shop_Floor SHALL list only the records that have a Published_Stem of that kind, where "instrumental" means a record that has a Published_Stem of kind `instrument-<name>` or a `band` Published_Stem and no `voice` Published_Stem.
5. (D2) WHEN more than one chip is pressed, THE Shop_Floor SHALL list the records that match the pressed crate chip and every pressed stem chip.
6. (D2) THE Shop_Floor SHALL decide whether a record matches a chip with a pure function of the record's crate and the Stem_Kinds of its Published_Stems, with no I/O, and a unit test SHALL cover each chip and the combinations of chips.
7. (D2) THE Shop_Floor SHALL show on each sleeve the title, artist and year, and one Spirit_Badge for each Stem_Kind that the record actually has as a Published_Stem, and SHALL show no Spirit_Badge for a Stem_Kind the record lacks or for a Withheld_Stem. Each Spirit_Badge SHALL carry the Stem_Kind's name as text.
8. (D2) IF the Catalog_API lists no stems for a record, THEN THE Shop_Floor SHALL show no Spirit_Badge on that sleeve and SHALL not list the record under any stem chip.
9. (D2) WHEN the user hovers over or focuses a sleeve of a Cleared_Record that has an original, THE Shop_Floor SHALL show a Preview button of at least 44 x 44 px with an accessible name that states the record's title, and WHERE the device has no hover (the media query `(hover: none)` matches), THE Shop_Floor SHALL show the Preview button on every such sleeve without hover.
10. (D2) WHEN the user presses the Preview button, THE Shop_Floor SHALL play the record's original through the Web Audio API by the same route as the Turntable, starting at 0:00 of the original, SHALL stop after 15 seconds, within 250 ms either way, and SHALL stop any other Preview or Turntable playback that is running.
11. (D2) THE Shop_Floor SHALL start no audio and create no running audio context until the user presses a Preview button.
12. (D2) THE Shop_Floor SHALL show a Preview button on no Sealed_Sleeve and SHALL request no audio for an Arriving_Record.
13. (D2) THE Shop_Floor SHALL show a shelf titled "Arriving January 1, 2027" of Sealed_Sleeves, each with its free-on date written out in words, and a countdown to 12:00 UTC on January 1, 2027 that shows days, hours, minutes and seconds as whole numbers and updates once per second.
14. (D2) THE Shop_Floor SHALL compute the countdown with a pure function of the current time and the target time, and WHEN the current time is at or after the target, THE Shop_Floor SHALL show that the class has arrived and SHALL show a countdown of 0 days, 0 hours, 0 minutes and 0 seconds.
15. (D2) WHILE a Preview or a Turntable original is playing or paused, THE App SHALL show the Mini_Player at the bottom of every screen with the record's title, a play and pause control, and a control that opens the record. Each control SHALL be at least 44 x 44 px and have an accessible name.
16. (D2) WHEN no audio is playing and none is paused, including after a Preview has ended after 15 seconds, THE App SHALL show no Mini_Player.
17. (D2) THE App SHALL leave the last row of every screen's content uncovered by the Mini_Player at each of the Viewport_Sizes, so that every control stays reachable by scrolling.
18. (D2) IF a Catalog_API request from the Shop_Floor fails, THEN THE Shop_Floor SHALL behave as record-shop Requirement 1 criteria 11 and 12 state.
19. (D2) THE Shop_Floor SHALL keep every behavior of record-shop Requirement 1 that this requirement does not change: the search request and its limits, the content note on a sleeve, the archive credit with its link, and the keyboard operation of every control.
20. (D2) IF the original of a previewed record cannot be fetched or decoded, THEN THE Shop_Floor SHALL show a message on that sleeve that the preview could not be played, SHALL show no Mini_Player for it, SHALL leave any other playback running, and SHALL allow the user to press the Preview button again.
21. (D2) IF the pressed chips and the search leave no record to list, THEN THE Shop_Floor SHALL show a message that nothing on the shelves matches, and SHALL keep every chip in its pressed state so that the user can unpress it.
22. (D2) WHEN the user types a search query while chips are pressed, THE Shop_Floor SHALL list only the search results that also match every pressed chip.

### Requirement 3: Record page above the fold (D3)

**User Story:** As a producer, I want the main actions visible the moment a record opens, so that I do not scroll to find Summon.

#### Acceptance Criteria

1. (D3) WHEN a Cleared_Record opens at a viewport of 1280 x 800 with the page at scroll position 0, THE Turntable SHALL show the turntable on the left and, on the right, the title block, the Spirit_Badges, a primary button named "Summon the spirits", a secondary button named "Leave an offering", and the waveform with its progress and the clean / with-dust switch, and each of these SHALL lie entirely inside the viewport.
2. (D3) THE Turntable SHALL show the details card (sleeve details, personnel, label, catalog number, bio, rights text, archive credit) below the waveform, so that the top edge of the details card is lower on the page than the bottom edge of the waveform, and the details card MAY extend below the viewport.
3. (D3) WHERE the record has a content note (a content rating of `mild`), THE Turntable SHALL show the note's text in the title block, entirely inside the viewport at 1280 x 800 with the page at scroll position 0, and SHALL not place it inside the details card.
4. (D3) THE Turntable SHALL show one Spirit_Badge for each Stem_Kind that the record has as a Published_Stem, with a text label naming the Stem_Kind, in the order voice, band, then the instruments in the Catalog_API's listed order, and SHALL show no Spirit_Badge for a Withheld_Stem or for a Stem_Kind the record lacks.
5. (D3) WHEN the user presses "Summon the spirits", THE App SHALL open the Seance_Table for the same record that the Turntable shows.
6. (D3) WHEN the user presses "Leave an offering", THE App SHALL open the Export_Sheet over the Turntable, as Requirement 7 states.
7. (D3) WHILE a record is an Arriving_Record, THE Turntable SHALL show the sealed sleeve and its free-on date and SHALL render no "Summon the spirits" and no "Leave an offering" control (record-shop Requirement 8, criterion 4).
8. (D3) IF a Cleared_Record lists no Published_Stem, THEN THE Turntable SHALL show "Summon the spirits" disabled, SHALL show beside it a visible text saying that the record's spirits have not been separated yet, and SHALL link that text to the button as its accessible description.
9. (D3) THE Turntable SHALL keep every behavior of record-shop Requirement 2: the needle drop within 500 ms, no audio before the user acts, the clean / with-dust switch, the error and retry states, and the screen-reader announcements.
10. (D3) THE Turntable SHALL show "Summon the spirits" and "Leave an offering" entirely inside the viewport at scroll position 0 at 768 x 1024 and at 360 x 780, SHALL stack the turntable above the title block at 360 x 780, and SHALL cause no horizontal page scroll at either size.

### Requirement 4: Séance workspace (D4)

**User Story:** As a producer, I want one workspace with a transport and a lane for every stem, so that I can hear and shape the record without hunting through boxes.

#### Acceptance Criteria

1. (D4) WHILE the viewport is at least 1024 px wide, THE Seance_Table SHALL fill the viewport height with the Transport_Bar at the top, the Lanes in the middle, and the phrase, pads and Step_Grid below, with no vertical page scroll at 1280 x 800 for a record with four or fewer Lanes, counting the Reference_Lane and every Greyed_Lane as Lanes.
2. (D4) THE Transport_Bar SHALL hold a play and stop control, the Session_Tempo as a number field with decrease and increase nudge buttons and a tap-tempo button, a loop toggle, a master volume slider from 0 to 100 percent, and the "Leave an offering" button.
3. (D4) WHEN the user presses the decrease or increase nudge button, THE Seance_Table SHALL change the Session_Tempo by 1 BPM, and IF the change would leave the range of 60 to 180 BPM, THEN THE Seance_Table SHALL keep the Session_Tempo unchanged.
4. (D4) IF the user enters a value in the Session_Tempo number field that is not a whole number or is outside 60 to 180, THEN THE Seance_Table SHALL round it to the nearest whole number, clamp it to 60 to 180 BPM, and show the resulting value in the field.
5. (D4) WHEN the user presses the tap-tempo button for the 4th time or later in one tap sequence, THE Seance_Table SHALL set the Session_Tempo to the tempo computed from the intervals between the latest 4 taps, rounded and clamped by the rule of record-shop Requirement 4, criterion 7, and SHALL compute it with a pure function of the tap times in the Audio_Modules.
6. (D4) WHEN more than 2 seconds pass between two taps, THE Seance_Table SHALL start a new tap sequence and SHALL leave the Session_Tempo unchanged until the new sequence has 4 taps.
7. (D4) WHILE the loop toggle is on and the session is playing, THE Seance_Table SHALL restart every Lane and the Step_Grid from the start of the loop at the end of the loop length, with no gap longer than 10 ms.
8. (D4) THE Seance_Table SHALL set the loop length to the Phrase_Selection when one exists, and otherwise to the length of the longest ready stem measured in whole Bars at the Session_Tempo (one Bar is 4 beats, rounded up, at least 1 Bar), where a ready stem is a Published_Stem whose audio has been fetched and decoded.
9. (D4) WHEN the session reaches the end of the longest ready stem while the loop toggle is off, THE Seance_Table SHALL stop playback and SHALL show the Playhead at the start of the track.
10. (D4) WHEN the user moves the master volume slider, THE Seance_Table SHALL change the output level of the whole session within 100 ms and SHALL not change any Lane's own volume.
11. (D4) THE Seance_Table SHALL show one Lane for each Published_Stem Stem_Kind that the Catalog_API lists, in the order voice, band, then the instruments in the listed order, and one Lane for a stem offered in two formats.
12. (D4) THE Seance_Table SHALL show in each Lane the Stem_Kind's name as text, a full-length waveform in the Stem_Kind's Glow_Colour, a solo toggle, a mute toggle, a lock-to-tempo toggle, a volume slider, and the tempo and stretch readout of record-shop Requirement 5, criterion 12.
13. (D4) THE Seance_Table SHALL draw one Playhead that crosses every Lane's waveform at the same horizontal position, and SHALL move it in step with the transport so that its position is within 50 ms of the audible position.
14. (D4) WHILE the session is stopped, THE Seance_Table SHALL show the Playhead at the start of the track, or at the stop position when the user has stopped it mid-track.
15. (D4) WHEN the user clicks a Lane's waveform and the pointer moves less than 80 ms of audio time between press and release, THE Seance_Table SHALL move the Playhead to that position without starting playback, and a longer movement SHALL count as a drag under Requirement 5, criterion 1.
16. (D4) THE Seance_Table SHALL show a Reference_Lane that holds the original transfer, with its mute toggle on at the start of every session.
17. (D4) WHEN the user turns the Reference_Lane's mute toggle off, THE Seance_Table SHALL play the original in time with the other Lanes.
18. (D4) WHERE the record has one or more Withheld_Stems, THE Seance_Table SHALL show one Greyed_Lane for each, named by its Stem_Kind, with the text "didn't separate cleanly yet", with no waveform, and with solo, mute, lock and volume controls disabled.
19. (D4) THE Seance_Table SHALL give each Greyed_Lane an accessible name that states its Stem_Kind and that it did not separate cleanly yet, and SHALL not request audio for it.
20. (D4) WHEN a Stem_Kind appears both as a Published_Stem and a Withheld_Stem for the same record, THE Seance_Table SHALL show only the Published_Stem's Lane.
21. (D4) THE Seance_Table SHALL keep the solo and mute rules of record-shop Requirement 3, criteria 4 and 5, with the Reference_Lane counted as a Lane in them.
22. (D4) THE Seance_Table SHALL keep every other behavior of record-shop Requirement 3, Requirement 4 (tempo and sync) and Requirement 5 (tempo lock) that this requirement does not change, including no audio before the user presses play or a pad, and the unavailable-Lane marking for a stem that cannot be fetched.
23. (D4) THE Seance_Table SHALL draw the lamp and the round table as the background and lighting of the workspace and not as a separate box, and WHERE the user prefers reduced motion, THE Seance_Table SHALL show the lamp without flicker.
24. (D4) WHILE the viewport is narrower than 1024 px, THE Seance_Table SHALL stack the Transport_Bar, the Lanes, the phrase, the pads and the Step_Grid in one column, and SHALL keep the Transport_Bar sticky at the top of the viewport so that the play and stop control and the Session_Tempo stay visible and operable at any scroll position.
25. (D4) THE Seance_Table SHALL compute the Playhead's fractional position (0 to 1) and each Lane's waveform peaks with pure functions in the Audio_Modules, and the Engine SHALL read the clock.

### Requirement 5: Phrase selection and the pads (D5)

**User Story:** As a producer, I want to drag across a waveform and have the pads ready at once, and to see which pad is which, so that I can chop a phrase without typing numbers.

#### Acceptance Criteria

1. (D5) WHEN the user releases a drag across any Lane's waveform and the dragged range is 80 ms or longer in audio time, THE Seance_Table SHALL set the Phrase_Selection to the dragged range on that Lane, SHALL replace any earlier Phrase_Selection, and SHALL slice the new selection to the 8 Pads in the same action, with no separate slice button.
2. (D5) WHILE the user drags, THE Seance_Table SHALL show the selection as a region in the Lane's Glow_Colour and SHALL show its start, end and length in seconds to 3 decimal places, updated at least once per pointer move.
3. (D5) THE Seance_Table SHALL clamp a dragged range to the track, so that the Phrase_Selection starts at 0 s or later and ends at the track's duration or earlier, whichever direction the user drags and however far outside the waveform the pointer goes.
4. (D5) IF the dragged range is shorter than 80 ms when the user releases the drag, THEN THE Seance_Table SHALL keep the existing Phrase_Selection, Slices and Pad mapping, SHALL remove the dragged region, and SHALL show the message "The phrase must be at least 80 ms long."
5. (D5) WHEN the Seance_Table opens a record that has a Published_Stem with Beat_Markers or Loop_Points, THE Seance_Table SHALL preselect a Phrase_Selection on the first ready Lane (in Lane order, Reference_Lane excluded) whose stem has them, and SHALL slice it to the Pads, so that the Pads work the moment the table opens. IF that Lane is not yet ready, THEN THE Seance_Table SHALL make the preselection when it becomes ready, and SHALL not replace a Phrase_Selection the user has already set.
6. (D5) WHEN the Published_Stem has one or more Loop_Points, THE Audio_Modules SHALL preselect the first Loop_Point, with its start and end each snapped to the nearest Beat_Marker. IF the snapped range is shorter than 80 ms, THEN THE Audio_Modules SHALL apply criterion 7 instead.
7. (D5) WHEN the Published_Stem has usable Beat_Markers and no usable Loop_Point, THE Audio_Modules SHALL preselect the span from the first Beat_Marker to the Beat_Marker 8 beats later, or to the last Beat_Marker when fewer than 8 beats follow the first. A set of Beat_Markers is usable when it holds at least 2 times, strictly increasing, each from 0 s to the track's duration.
8. (D5) THE preselected Phrase_Selection SHALL start and end on Beat_Markers, SHALL lie inside the track from 0 s to its duration, and SHALL be at least 80 ms long, for every tempo map and every duration, and a property test SHALL check this.
9. (D5) IF the Published_Stem has no usable Beat_Markers and no usable Loop_Point, THEN THE Seance_Table SHALL preselect the first 2 seconds of the Lane (or the whole track when it is shorter than 2 seconds but at least 80 ms long), SHALL slice it to the Pads, and SHALL show a note that names it as a starting selection. IF the track is shorter than 80 ms, THEN THE Seance_Table SHALL make no preselection and SHALL show a note that the track is too short to slice.
10. (D5) WHILE a Lane's waveform has keyboard focus and a Phrase_Selection exists on that Lane, THE Seance_Table SHALL accept these keys: Left and Right move the whole selection by 10 ms; Shift with Left or Right moves it by 100 ms; Alt with Left or Right moves the selection's start by 10 ms; Alt and Shift with Left or Right moves the selection's end by 10 ms. WHEN the user presses `[` or `]`, THE Seance_Table SHALL set the selection's start or end at the Playhead position.
11. (D5) IF a keyboard nudge or a bracket key would put any part of the Phrase_Selection outside 0 s to the track's duration, or would make it shorter than 80 ms, THEN THE Seance_Table SHALL leave the selection unchanged and SHALL show a message that states which rule the key would break.
12. (D5) WHEN the Phrase_Selection changes, THE Seance_Table SHALL re-slice to the Pads within 250 ms of the last change, so that each Slice lies inside the Phrase_Selection, and SHALL replace the old Slices.
13. (D5) THE Audio_Modules SHALL keep the record-shop slicing rule (record-shop Requirement 6, criterion 5 and P20): 8 equal, contiguous, non-overlapping Slices that cover the selection exactly.
14. (D5) THE Seance_Table SHALL show 8 Pads in a 4 x 2 grid, each with its Pad_Key as visible text and as part of its accessible name, and a mini waveform of its Slice drawn in the source Lane's Glow_Colour.
15. (D5) WHEN a Pad is hit by a click, a touch or its key, THE Seance_Table SHALL flash that Pad within 50 ms and SHALL start its Slice's audio within 50 ms, and WHERE the user prefers reduced motion, SHALL show the flash as a fade of no more than 300 ms.
16. (D5) WHILE a Pad's Slice is rendering and not yet playable, THE Seance_Table SHALL show the Pad as loading, SHALL keep it enabled, and SHALL not show it as disabled for lack of a selection.
17. (D5) THE Seance_Table SHALL keep the other Pad behaviors of record-shop Requirement 6: the Pad_Keys map, ignoring key auto-repeat, leaving keys to a focused text field, replacing the old Slices when the selection changes, and reaching every Pad by keyboard.
18. (D5) THE Seance_Table SHALL show the 8 Pads without horizontal scrolling at 360 px wide, and each Pad SHALL be at least 44 x 44 px.
19. (D5) WHEN the owner opens `columbia-14093-d-down-home-blues` on the Seance_Table and hits each of the 8 Pads in turn, THE Seance_Table SHALL play audio with a peak above 0.001 for every Pad, and a browser check on the Dev_Server SHALL confirm it.
20. (D5) THE task that fixes the pads SHALL record the root cause of the silent pads on down-home-blues in the design document or in the task notes, with the evidence that found it (the observed values or output that showed the cause).
21. (D5) THE tests of this spec SHALL include a test that renders a Pad's Slice through the real slice renderer into an `OfflineAudioContext` (or an equivalent that runs the same renderer code) from a non-silent source, and asserts that the rendered samples hold a peak above 0.001, and the test SHALL fail if the Pad renders silence.
22. (D5) IF a Pad has no playable buffer when it is hit, THEN THE Seance_Table SHALL show a message within 100 ms that the pad is not ready and gives the reason (still rendering, or the stem is unavailable), SHALL play no audio, and SHALL leave the Phrase_Selection and the other Pads unchanged.
23. (D5) IF the user presses Escape or the pointer is cancelled during a drag, THEN THE Seance_Table SHALL end the drag, SHALL remove the dragged region, and SHALL keep the existing Phrase_Selection, Slices and Pad mapping.

### Requirement 6: Step grid (D6)

**User Story:** As a producer, I want to see where the beat is in the drum grid and to set steps by mouse or key, so that I can build a pattern in time with the stems.

#### Acceptance Criteria

1. (D6) THE Step_Grid SHALL show 5 voices (kick, snare, closed hat, open hat, clap) of 16 steps each, giving 80 toggleable cells, SHALL name each voice in text beside its row, and SHALL show every cell off when a record's Seance_Table first opens.
2. (D6) WHILE the session is playing, THE Step_Grid SHALL highlight exactly one playhead column, SHALL move it to each step within 30 ms of that step's audible start, and SHALL move it from step 16 back to step 1 without a pause when the pattern repeats.
3. (D6) WHILE the session is stopped, THE Step_Grid SHALL show no playhead column.
4. (D6) THE Step_Grid SHALL mark beat groups of four, so that steps 1 to 4, 5 to 8, 9 to 12 and 13 to 16 form four groups separated by a gap or a different surface, and each group SHALL carry its beat number (1, 2, 3 or 4) as text.
5. (D6) THE Audio_Modules SHALL provide a pure function of the transport position in seconds and the Session_Tempo that returns the playhead column as a whole number from 0 to 15, for every position from 0 up and every Session_Tempo from 60 to 180 BPM, where one step lasts one sixteenth of a Bar of the Session_Tempo and the column repeats every 16 steps.
6. (D6) WHEN the user clicks or taps a cell, THE Step_Grid SHALL toggle that cell and SHALL expose its new on or off state to assistive technology within 100 ms.
7. (D6) THE Step_Grid SHALL be fully operable from the keyboard: the Up, Down, Left and Right arrow keys SHALL move the focus to the adjacent cell and SHALL leave the focus unchanged at the edge of the grid, Space and Enter SHALL each toggle the focused cell, and the focus indicator SHALL meet a contrast ratio of at least 3 to 1.
8. (D6) THE Step_Grid SHALL give each cell an accessible name that states the voice, the step number from 1 to 16 and its on or off state, and SHALL show the on or off state by a mark other than colour alone.
9. (D6) WHEN the user toggles a cell while the session is playing, THE Step_Grid SHALL play the cell's new state the next time its step comes round, with no restart of the session and no change to the other cells.
10. (D6) THE Step_Grid SHALL keep every behavior of record-shop Requirement 4: 16 steps per Bar, the 10 ms timing, a tempo change without a restart, and the five synthesized voices with no sample file.
11. (D6) THE Step_Grid SHALL fit at 360 px wide without horizontal page scroll, where the grid MAY scroll horizontally inside its own box only if each cell stays at least 44 px wide and at least 44 px high.

### Requirement 7: Export sheet over the séance table (D7)

**User Story:** As a producer, I want "Leave an offering" to slide over the table, so that I can export without losing my place or my session.

#### Acceptance Criteria

1. (D7) WHEN the user presses "Leave an offering" on the Seance_Table or the Turntable, THE App SHALL slide the Export_Sheet over the current screen within 600 ms (a fade of no more than 300 ms WHERE the user prefers reduced motion), and SHALL leave the Seance_Table's session (Session_Tempo, lock-to-tempo toggles, Lane volume, solo and mute states, Step_Grid pattern, Phrase_Selection) and playback running underneath, with no change to any of them and no gap in playback.
2. (D7) WHEN the Export_Sheet closes by the Escape key, a close control, or the end of an export, THE App SHALL return the keyboard focus to the control that opened it, and IF that control is no longer on the screen, THEN THE App SHALL put the focus on the screen's main heading.
3. (D7) WHILE the Export_Sheet is open, THE App SHALL hold the keyboard focus inside the sheet so that Tab and Shift+Tab cycle among the sheet's controls and never reach the screen underneath, SHALL give the sheet the role of a dialog and an accessible name, and SHALL hide the screen underneath from assistive technology.
4. (D7) WHEN the user presses the Escape key while the Export_Sheet is open and the US-use confirmation is not showing, THE Export_Sheet SHALL close. WHEN the user presses the Escape key while the US-use confirmation is showing, THE Export_Sheet SHALL dismiss only the confirmation, as record-shop Requirement 7, criterion 7 states, and SHALL stay open.
5. (D7) THE Export_Sheet SHALL show each choosable stem as a checkable row with its Stem_Kind name in text, its duration in minutes and seconds, and its size in KB or MB, and SHALL report each row's checked state to assistive technology. THE Export_Sheet SHALL list as rows only the stems that the Catalog_API lists in format `wav`, as record-shop Requirement 7, criterion 2 states, and SHALL list no row for a Withheld_Stem.
6. (D7) WHEN the user starts an export, THE Export_Sheet SHALL show the US-use confirmation, and SHALL start no stem download and send no provenance request until the user gives it (record-shop Requirement 7, criteria 6 to 9).
7. (D7) WHILE files are downloading, THE Export_Sheet SHALL show each file's progress as a percentage from 0 to 100, updated at least once per second, and the count of files done out of files chosen (for example "2 of 5"), and SHALL announce each file that finishes to assistive technology within 1 second (D8).
8. (D7) IF the user closes the Export_Sheet while files are downloading, THEN THE Export_Sheet SHALL let the downloads that have started finish, SHALL keep the files already delivered, and SHALL show on reopening the progress and the count of the export in progress.
9. (D7) THE Export_Sheet SHALL keep every rule of record-shop Requirements 7 and 8: files delivered byte for byte, the file-name function and P22, the provenance file unchanged, the refusals, the error and retry rows, the "our reading of US law, not legal advice" text, the archive credit, and no download for a locked, arriving, refused or unknown record.
10. (D7) THE Export_Sheet SHALL keep its address, so that opening the Export_Sheet address of a Cleared_Record shows the Turntable with the sheet open over it (the Turntable behind it, with no Seance_Table session running), and WHEN the record is not a Cleared_Record, THE App SHALL show the not-available message with zero stem rows and zero download controls, the same message for a locked, hidden, arriving and unknown record.
11. (D7) THE Export_Sheet SHALL decide its rows with the same pure function as before, with the same result for the same Catalog_API answer (P21).
12. (D7) THE Export_Sheet SHALL be 360 px wide (the full viewport width) at a viewport of 360 px, and SHALL be at most 560 px wide at a viewport of 768 px or wider, with no horizontal scroll inside it, and every control inside it SHALL be at least 44 x 44 px.

### Requirement 8: Responsive and accessible (D8)

**User Story:** As a producer on any device, I want every screen to work at my screen size and with my keyboard, so that I can use the shop anywhere.

#### Acceptance Criteria

1. (D8) THE App SHALL lay out each screen (Shop_Floor, Turntable, Seance_Table and Export_Sheet) at each of the Viewport_Sizes so that every control and every text of that screen can be reached and read at that size, with no content clipped, hidden behind another element, or reachable only by horizontal scroll.
2. (D8) THE App SHALL show no horizontal page scroll at any of the Viewport_Sizes on any screen, and the document's scroll width SHALL equal its client width at each of them. A box that scrolls inside itself is not a page scroll.
3. (D8) THE App SHALL reach every control from the keyboard alone, SHALL move the focus in the visual reading order (left to right, top to bottom), SHALL show on every focusable control a visible focus indicator with a contrast of at least 3 to 1 against the adjacent colours, and SHALL never leave a focused control hidden behind the Mini_Player or the sticky Transport_Bar.
4. (D8) IF the keyboard focus is outside an open Export_Sheet, THEN THE App SHALL move the focus into the sheet, and WHILE no dialog is open THE App SHALL let the Tab key leave and re-enter every screen's controls with no keyboard trap.
5. (D8) THE App SHALL give every control a non-empty accessible text name, including every icon button, every slider, every toggle, every Pad and every Lane control, and the name SHALL state the Lane or record it belongs to wherever more than one control on the screen has the same role and action.
6. (D8) THE App SHALL report the pressed or checked state of every toggle, chip and checkable row to assistive technology, and SHALL update that state within 100 ms of the change.
7. (D8) WHEN playback starts, pauses or stops, WHEN a Pad that is not ready is hit, WHEN a Phrase_Selection is refused for being shorter than 80 ms, or WHEN an export finishes or fails, THE App SHALL announce the change to assistive technology in a polite live region within 1 second, and SHALL announce it once per change.
8. (D8) WHILE the Mini_Player is showing, THE App SHALL keep every control of every screen reachable by scrolling and by keyboard, with the last row of content ending at least 8 px above the Mini_Player's top edge at each of the Viewport_Sizes.
9. (D8) THE App SHALL give every touch control a target of at least 44 x 44 px at 360 x 780 and at 768 x 1024, including every Pad, step cell, chip, toggle, nudge button, Preview button and the Mini_Player's controls.
10. (D8) THE App SHALL show no image of an artist and no label logo on any screen at any of the Viewport_Sizes, and SHALL draw each sleeve only by the generated illustration of Requirement 1 criterion 13.
11. (D8) THE test suite SHALL include an automated accessibility scan of each screen's rendered markup (names, roles, states), run on the Shop_Floor, the Turntable, the Seance_Table (with a Greyed_Lane, the Reference_Lane and the Pads present) and the Export_Sheet (open), SHALL fail on any control with no accessible name, any toggle, chip or checkable row with no pressed or checked state, and any dialog with no accessible name, and SHALL run in the project's existing test runner.

### Requirement 9: Withheld stems in the record detail

**User Story:** As a producer, I want the table to say which stems did not separate cleanly, so that a record with voice and piano but no band does not feel broken, and without letting the rights or audio rules change.

#### Acceptance Criteria

1. WHEN the Catalog_API returns the detail of a Cleared_Record that has one or more Withheld_Stems, THE Catalog_API SHALL include a `withheld` list in the record detail that holds one object per Stem_Kind that has a Withheld_Stem, and each object SHALL have the field `kind` only, whose value is a valid Stem_Kind.
2. THE Catalog_API SHALL list each withheld Stem_Kind once, even when it has more than one format, and SHALL list none whose Stem_Kind also has a Published_Stem on the same record.
3. THE Catalog_API SHALL order the `withheld` list as voice, then band, then the instruments in the order the catalog lists them, so that the same record always returns the same list in the same order.
4. THE Catalog_API SHALL put no URL, no byte size, no format, no checksum, no tempo, no beat, no loop point, no model name, no quality score and no audio in any field about a Withheld_Stem, so that a `withheld` entry has exactly one field.
5. IF a stem of a Cleared_Record has a status other than `published` or `withheld`, or a Stem_Kind that is not valid, THEN THE Catalog_API SHALL leave that stem out of the `withheld` list and SHALL still return the record.
6. IF a record is arriving, locked, hidden, pending, withdrawn or unknown, THEN THE Catalog_API SHALL carry no `withheld` field in its answer, and the answer SHALL stay identical to the refusal or arriving answer of the catalog-api spec.
7. WHEN a record has no Withheld_Stem, or every Withheld_Stem's Stem_Kind also has a Published_Stem, THE Catalog_API SHALL omit the `withheld` field (and SHALL not return an empty list), so that the answer for such a record stays identical to the answer before this spec.
8. WHEN a Cleared_Record has Withheld_Stems and no Published_Stem, THE Catalog_API SHALL return the record with an empty stem list and the `withheld` list.
9. THE Audio_Route SHALL refuse a Withheld_Stem's audio with the same refusal as before (catalog-api P12 unchanged), and THE Catalog_API SHALL not make a Withheld_Stem reachable by any other route.
10. THE Worker SHALL build the `withheld` list from the policy's page decision for the record and SHALL not make any rights or visibility decision of its own (the rights rules stay in `src/rights/` and the policy).
11. THE App's API client SHALL read the `withheld` field as optional, SHALL check it against its shape (a list of objects whose only field is `kind` with a valid Stem_Kind), and SHALL treat an answer where a withheld entry has a field other than `kind` as invalid in the same way as any other answer that fails its shape check, with no part of that answer shown.
12. THE Catalog_API's other routes (crates, search, arrivals, provenance, audio) SHALL return the same answers as before this spec.

### Requirement 10: Beat markers and loop points in the record detail

**User Story:** As a producer, I want the pads preselected on the beat the moment the table opens, so that the Seance_Table needs the stem's beats and loop points.

#### Acceptance Criteria

1. WHERE a Published_Stem of a Cleared_Record has a stored tempo map whose Beat_Markers are valid, THE Catalog_API SHALL include `beats` in that stem's entry in the record detail, as the stored list of beat times in seconds, in the stored order and with no value added, dropped or rounded.
2. WHERE a Published_Stem of a Cleared_Record has stored Loop_Points that are valid, THE Catalog_API SHALL include `loopPoints` in that stem's entry, as the stored list of 1 to 16 pairs of start and end times in seconds, in the stored order and with no value added, dropped or rounded.
3. THE Catalog_API SHALL treat Beat_Markers as valid only WHEN the list holds 2 to 20,000 times, each a finite number of 0 or more, in strictly increasing order.
4. THE Catalog_API SHALL treat Loop_Points as valid only WHEN the list holds 1 to 16 pairs, each time is a finite number of 0 or more, and each pair's end is greater than its start.
5. IF the stored tempo map is missing, is not parseable, or has Beat_Markers that are not valid, THEN THE Catalog_API SHALL omit `beats` from that stem's entry, and IF the stored loop points are missing, are not parseable, or are not valid, THEN THE Catalog_API SHALL omit `loopPoints` from that stem's entry. In both cases THE Catalog_API SHALL still return the record with every other field of the record and of the stem unchanged, and the invalid field SHALL not affect the other field or any other stem.
6. THE Catalog_API SHALL include `beats` and `loopPoints` only in the entries of Published_Stems of a Cleared_Record, and SHALL include neither in any Withheld_Listing entry, in any answer for an Arriving_Record, nor in any refusal answer.
7. THE API client SHALL read `beats` and `loopPoints` as optional, SHALL accept an answer in which either is absent, and IF a present `beats` or `loopPoints` has a shape that this requirement does not allow, THEN THE API client SHALL refuse the answer in the same way it refuses any other malformed record detail.
8. THE Catalog_API SHALL leave the answers for crates, search, arrivals, provenance and audio unchanged.

### Requirement 11: Verification in a real browser

**User Story:** As the shop owner, I want the redesign checked in a real browser, so that I know the look and the pads work before I use them.

#### Acceptance Criteria

1. THE tasks of this spec SHALL include a check in a real browser against the Dev_Server on `localhost:5173`, and the check SHALL start no second server and SHALL make no request to a host other than the Dev_Server's origin.
2. THE check SHALL open the Shop_Floor, the Turntable of a Cleared_Record, the Seance_Table of a Cleared_Record and the Export_Sheet of a Cleared_Record at each of the Viewport_Sizes (1280 x 800, 768 x 1024 and 360 x 780), and SHALL save one screenshot of each of the 12 combinations in `.kiro/specs/shop-redesign/checks/`, each file named by its screen and its viewport size.
3. THE check SHALL measure, at each of the 12 combinations, whether the document's scroll width equals its client width, and SHALL record the two numbers and a pass or fail for each combination in the task notes.
4. THE check SHALL measure, at 1280 x 800 on the Turntable of a Cleared_Record, that the "Summon the spirits" button, the "Leave an offering" button and the clean / with-dust switch each lie fully inside the viewport with the page scrolled to the top, and SHALL record the result as pass or fail for each of the three controls.
5. THE check SHALL open `columbia-14093-d-down-home-blues` on the Seance_Table and hit each of the 8 Pads once by click and once by its Pad_Key (16 hits in all), and SHALL record for each hit whether the Pad flashed within 50 ms and whether audio was produced, where audio produced means that an analyser node's output or the engine's pad-play counter shows a peak above 0.001 during that hit.
6. THE check SHALL confirm, on a freshly opened Seance_Table, that a Phrase_Selection exists before any user action and that all 8 Pads are shown as ready, and SHALL record the selection's start and end in seconds.
7. THE check SHALL drag across a Lane's waveform for at least 80 ms in audio time and SHALL confirm that the Phrase_Selection's start and end differ from the preselected values and equal the dragged range within 10 ms, so that the dragged range has replaced the earlier selection.
8. THE check SHALL open the Seance_Table of a Cleared_Record whose detail carries a `withheld` list and SHALL confirm that one Greyed_Lane appears for each listed Stem_Kind, with the text "didn't separate cleanly yet" and no waveform.
9. IF the Dev_Server is not reachable on `localhost:5173`, THEN THE task notes SHALL state that the check did not run and why, THE check SHALL start no server, and THE task SHALL stay open.
10. IF any single check in criteria 2 to 8 cannot run in the browser or fails (for example because no Cleared_Record with a Withheld_Stem exists in the Dev_Server's catalog), THEN THE task notes SHALL name that check, state the reason or the failing measurement, and THE task SHALL stay open.

### Requirement 12: Guard rails for this spec

**User Story:** As the shop owner, I want the redesign to leave the rights code, deployment and history alone, so that nothing about what is free changes.

#### Acceptance Criteria

1. THE spec's work SHALL leave every file in `src/rights/` and `tests/rights/` byte-for-byte unchanged, and the final task SHALL confirm this by showing that `git diff` and `git status` report no added, modified, renamed or deleted file under those two folders.
2. THE spec's work SHALL run no `cf deploy` command and SHALL use no `--remote` flag on any command, so that every command acts on local state only (the Dev_Server and local storage).
3. THE spec's work SHALL make no git commit and SHALL make every edit to a file with file tools, and SHALL run no command that writes to a file (a redirect, a pipe to a file or a script that rewrites files) to make an edit.
4. THE spec's work SHALL run every command and npm script in PowerShell 7 on Windows 11, and SHALL add no npm script or documented command that uses bash-only syntax (for example `&&` chains written for bash, `export`, inline `VAR=value` prefixes, or `rm`/`cp` flags).
5. THE Audio_Modules added by this spec SHALL meet record-shop Requirement 9: they SHALL import nothing from `src/rights/`, `src/catalog/` or `src/worker/`, and SHALL do no I/O, DOM access, clock read or Web Audio call, and the existing purity test SHALL pass over them with every new Audio_Module included in its scan.
6. THE test suite SHALL include the property tests P28 to P33 of the Property Tests section, each run for at least 100 cases and each in its named test file, and the existing properties P10, P12, P13, P20, P21 and P22 SHALL pass with their test files unchanged.
7. THE bundle check and the license check SHALL pass at the end of this spec's work, and the license check output SHALL list both new typefaces with the license SIL Open Font License.
8. THE spec's work SHALL write no slur in any interface text, data, code, test, note or document it adds or changes, SHALL add no artist photo and no label logo to any file or screen, and the final task SHALL review every file added or changed by this spec for all three.
9. IF a task cannot be done without breaking criteria 1 to 3 (for example it would need to edit a file in `src/rights/`, deploy, use `--remote` or commit), THEN THE spec's work SHALL stop that task without taking the action, SHALL leave the task open, and SHALL record in the task notes which task it was and which criterion blocked it.

## Property Tests

Each property below is a fast-check test, run for at least 100 cases, named with its P-ID. Test files are named `P<N>-<slug>.property.test.ts`. App properties live under `tests/app/` with shared generators in `tests/app/generators.ts`. The withheld-listing property lives under `tests/worker/` because it checks the Worker's answer. The existing properties P10, P12, P13, P20, P21 and P22 are unchanged.

### Shared Generators

- **Tempo map**: a list of 0 to 200 strictly increasing Beat_Markers in seconds (spacing 0.2 to 1.5 s, including non-integer spacings), with and without a first marker at 0.
- **Loop points**: 0 to 16 pairs whose starts and ends are on the generated Beat_Markers, with each start before its end, and also pairs deliberately off the markers or past the duration to exercise snapping.
- **Track duration**: 0.1 to 600 seconds, including non-integer values and durations shorter than the last Beat_Marker.
- **Drag**: a start pointer position and an end pointer position, each from far left of the track (below 0) to far right (above the duration), in either direction.
- **Stem list with withheld**: a record with 0 to 6 Published_Stems and 0 to 6 Withheld_Stems drawn from `voice`, `band` and `instrument-<name>`, some Stem_Kinds appearing in both lists and some in several formats.
- **Transport position**: a non-negative number of seconds from 0 to 3600, and a Session_Tempo from 60 to 180.

### Property Tests

#### P28 — The preselected phrase lies on beat markers and inside the track (D5)

For any tempo map, any loop points (valid or not) and any track duration, the preselected Phrase_Selection, when there is one, starts and ends on Beat_Markers that lie inside the track, starts at 0 or later, ends at the duration or earlier, and is at least 80 ms long. Where no Beat_Markers and no Loop_Points exist, the fallback selection of Requirement 5, criterion 9 lies inside the track and is at least 80 ms long. Test file: `tests/app/P28-preselected-phrase-on-beats.property.test.ts`.

#### P29 — Every pad's slice stays within the selection after any drag (D5)

For any track duration, any starting selection and any sequence of drags (including drags outside the track and in either direction) and keyboard nudges, the resulting Phrase_Selection lies inside the track and is at least 80 ms long, or the previous selection is kept. For every accepted selection, each of the 8 Slices lies within it, the Slices are contiguous, and the 8 together cover it exactly. Test file: `tests/app/P29-pad-slices-within-selection.property.test.ts`.

#### P30 — A withheld stem never carries a URL or bytes in any response field (D4)

For any record with any mix of Published_Stems and Withheld_Stems, the full JSON text of the record detail's `withheld` list, and every field of the response that comes from a Withheld_Stem, contains no `url` key, no `/audio/` path, no `bytes` key, no `format` key and no byte content. The `withheld` list holds each withheld Stem_Kind that has no Published_Stem exactly once, with the single field `kind`, in the order voice, band, then the instruments in the catalog's order, and the `withheld` field is absent when no such Stem_Kind exists. A request to the Audio_Route for each withheld Stem_Kind returns the same refusal as for an unknown record. Test file: `tests/worker/P30-withheld-listing-has-no-url.property.test.ts`.

#### P31 — The step-grid playhead column is always a valid step and advances with time (D6)

For any transport position and any Session_Tempo from 60 to 180 BPM, the playhead column is a whole number from 0 to 15, equals `floor(position × tempo ÷ 60 × 4) mod 16`, and for positions `a ≤ b` within the same Bar the column of `b` is not less than the column of `a`. Test file: `tests/app/P31-step-playhead-column.property.test.ts`.

#### P32 — A record's Glow_Colours are distinct and stable (D1)

For any set of Stem_Kinds drawn from `voice`, `band` and the fixed set of instrument names, each is assigned a different Glow_Colour, and the same Stem_Kind receives the same Glow_Colour on every call and in every order of the set. For any instrument name of 1 to 64 characters outside the fixed set, the assigned Glow_Colour is the same on every call, comes from the fallback set, differs from the `voice` and `band` Glow_Colours, and no call returns an error. Test file: `tests/app/P32-glow-colours-distinct-and-stable.property.test.ts`.

#### P33 — Stem filter chips match exactly the records that have the stem (D2)

For any list of records with any stems, the records the "has voice", "has band" and "instrumental" chips list are exactly those with a Published_Stem that the chip's rule names ("instrumental" being a Published_Stem of kind `instrument-<name>`, or a `band` Published_Stem and no `voice` Published_Stem), and a Withheld_Stem or a missing stem list never makes a record match. For any combination of pressed chips, the listed records are exactly those that match the pressed crate chip and every pressed stem chip. Test file: `tests/app/P33-stem-chips-match-published-stems.property.test.ts`.
