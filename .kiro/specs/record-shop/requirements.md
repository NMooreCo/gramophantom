# Requirements Document

## Introduction

The record shop is the behavior of the four screens in the React app (Vite) that the Worker serves: the shop floor, the turntable, the séance table and the export sheet ("Leave an offering"). Every screen reads its data from the Catalog_API routes that the catalog-api spec built (`/api/crates`, `/api/crates/:crate`, `/api/search`, `/api/arrivals`, `/api/records/:id`, `/api/records/:id/provenance`) and its audio from `/audio/:id/:kind`. The look already exists from earlier design work and is not respecified here. Much of the shop floor and the turntable already exists in `src/app/screens/ShopFloor` and `src/app/screens/Turntable`, and the séance table's look and its solo and mute state already exist in `src/app/screens/SeanceTable` and `src/app/lib/seance.ts`. This spec states the behavior those screens must have, and the design says what changes.

All timing, tempo and slicing math lives in pure TypeScript modules under `src/app/audio/`. Those modules read no clock, touch no DOM and make no Web Audio call, so fast-check can test them without a browser. The screens call them.

This spec uses the shop-level requirement tags below, which are kept in the criterion text and in the property headings. The tags are the same ones the catalog-api spec uses for the matching server behavior.

- R4.1 to R4.6: crates and listings, the needle drop, Summon, tempo lock, chop pads, and arriving records.
- R5.1 to R5.3: export with the provenance file, locked records, and the US-use confirmation.

Property tests carry the IDs P10, P13, P20, P21 and P22. P11 is already used by the catalog-api spec, so the fold property is P13. Their files live under `tests/app/`, because `tests/rights/` is protected.

Facts that shape the work:

- No stems are published yet, because the separation pipeline comes later. Stem playback, tempo lock and chop are therefore built and tested with fixtures and small generated buffers. The design lists what can only be checked once real stems exist.
- The pipeline has already locked every stem to its record's median tempo. The browser first folds that tempo by octaves (treats the stem as half time or double time, as many times as needed) so that the session tempo is as close to the folded tempo as it can get, then applies one even, pitch-preserving stretch from the folded tempo to the session tempo. The stretch rate therefore always lies between 1/√2 and √2 (about 0.71 to 1.41).
- Many records offer only voice and band. The App never assumes a record has instrument stems.
- The App adds two browser dependencies: Tone.js (the drum kit and the transport) and a pitch-preserving time-stretch library. Both must be permissively licensed. Their exact versions and licenses are stated in the design before either is installed. At the time of writing, `npm view` reports `tone` 15.1.22 (MIT) and `signalsmith-stretch` 1.3.2 (MIT), and the design confirms both, with their transitive dependencies.
- This spec changes nothing in `src/rights/` or `tests/rights/`, runs no `cf deploy`, uses no `--remote` flag, and every `cf` data command it runs carries `--local`.

Out of scope: the audio pipeline and stem separation, the catalog importer, the rights gate, MCP, deployment and domains, and the visual design.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Catalog_API**: The Worker's read-only JSON routes under `/api/*`, as defined by the catalog-api spec.
- **Worker**: The single Cloudflare Worker that serves the App, the Catalog_API and the Audio_Route.
- **Audio_Route**: The Worker route `GET /audio/:id/:kind`, which supports HTTP Range requests.
- **Provenance_Route**: The Worker route `GET /api/records/:id/provenance`, which requires `us=confirmed`.
- **Shop_Floor**: The screen that lists crates, the arriving shelf and the search box.
- **Turntable**: The screen for one record that plays the original transfer.
- **Seance_Table**: The screen where Summon shows a record's stems as tracks, with the drum grid, the tempo lock and the chop pads.
- **Export_Sheet**: The screen named "Leave an offering", where the user chooses stems and downloads them with the provenance file.
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/` that hold the timing, tempo and slicing math. They do no I/O, read no clock and make no Web Audio call.
- **Record**: One side of a disc as the Catalog_API lists it, the same thing as a Side in the catalog-api spec.
- **Cleared_Record**: A Record whose Catalog_API status is `cleared`.
- **Arriving_Record**: A Record whose Catalog_API status is `arriving`: locked, with a known free-on date.
- **Sealed_Sleeve**: The way the Shop_Floor shows an Arriving_Record: the sleeve, its date, and no play control.
- **Needle_Drop**: The user action that starts the original on the Turntable.
- **Click_To_Sound_Time**: The time from the user's click on the needle control to the first audible sample of the original.
- **Stem**: A published audio file of kind `voice`, `band` or `instrument-<name>`, as the Catalog_API lists it. The kinds `original`, `clean` and `dust` are takes of the transfer, not Stems.
- **Track**: One Stem shown on the Seance_Table with its own solo and mute controls.
- **Summon**: The action that raises a Record's Stems as Tracks on the Seance_Table.
- **Session_Tempo**: The tempo of the Seance_Table session, a whole number of beats per minute (BPM) from 60 to 180 inclusive.
- **Stem_Tempo**: The median tempo, in BPM, at which the pipeline locked a Stem, taken from the Stem's tempo map.
- **Tempo_Map**: The pipeline's tempo data for a Stem. A Stem with no Stem_Tempo has no Tempo_Map.
- **Fold**: The octave adjustment applied to a Stem_Tempo before stretching: `half time` (the Stem_Tempo is halved), `double time` (the Stem_Tempo is doubled) or `none`. A Fold may repeat, so it is a whole power k of 2 (k = 0 is `none`; k = 1 or more is `double time`, k = -1 or less is `half time`).
- **Folded_Tempo**: The Stem_Tempo × 2^k, in BPM, for the whole number k that the Fold chooses, such that no other k gives a Stretch_Rate closer to 1 on a log scale.
- **Stretch_Rate**: The single playback-speed ratio, Session_Tempo ÷ Folded_Tempo, that the Stretcher applies to a Stem. It always lies in [1/√2, √2].
- **Stretcher**: The permissively licensed, pitch-preserving time-stretch engine that applies the Stretch_Rate in the browser.
- **Bar**: Four beats.
- **Step_Grid**: The 16-step sequencer on the Seance_Table. One pass of 16 steps is one Bar, and each step is one sixteenth note.
- **Drum_Kit**: The five synthesized drum voices: kick, snare, closed hat, open hat and clap. The Drum_Kit uses no sample files.
- **Phrase_Selection**: A start time and an end time, in seconds, that the user selects on a Track's waveform. The end is later than the start.
- **Slice**: One of the 8 consecutive parts of a Phrase_Selection.
- **Pad**: One of 8 on-screen controls, each playing one Slice.
- **Pad_Keys**: The keyboard keys `A`, `S`, `D`, `F`, `J`, `K`, `L` and `;`, mapped in that order to Pads 1 to 8.
- **Offering**: The set of Stems the user chooses on the Export_Sheet, together with the provenance file.
- **US_Use_Confirmation**: The user's explicit confirmation on the Export_Sheet that the Offering will be used in the US.
- **Content_Note**: The short note the Catalog_API gives for a Record with a `mild` content rating.

## Requirements

### Requirement 1: Shop floor, crates and search

**User Story:** As a producer, I want to open a crate and see its records, and to search the shop, so that I can find a record to drop the needle on.

#### Acceptance Criteria

1. (R4.1) WHEN the user opens a crate, THE Shop_Floor SHALL list the crate's records from `GET /api/crates/:crate`, each with artist, title, year and style.
2. (R4.1) WHEN the Shop_Floor loads, THE Shop_Floor SHALL list every crate that `GET /api/crates` returns, each with its display name and its record count as a whole number.
3. (R4.1) WHEN the user selects a listed record, THE App SHALL open that Record's Turntable.
4. (R4.6) WHEN the Catalog_API returns a record with status `arriving`, THE Shop_Floor SHALL show the record as a Sealed_Sleeve with its free-on date written out in words (for example, "January 1, 2027").
5. (R4.6) THE Shop_Floor SHALL give a Sealed_Sleeve no play control and SHALL request no audio for it.
6. (R4.6) WHEN the Shop_Floor loads, THE Shop_Floor SHALL read the Sealed_Sleeves from `GET /api/arrivals` for the next January 1 on which records arrive.
7. WHEN the user types a non-empty query into the search box, THE Shop_Floor SHALL, within 500 ms of the last keystroke, request `GET /api/search?q=` with the trimmed query and SHALL list the records returned, each with artist, title, year and style.
8. THE Shop_Floor SHALL limit the search box to 100 characters, because the Catalog_API refuses a longer query.
9. WHEN the search box is empty or holds only spaces, THE Shop_Floor SHALL send no search request and SHALL show the crates.
10. WHEN a search returns zero records, THE Shop_Floor SHALL show a message that nothing on the shelves matches the query, including the trimmed query text.
11. IF a Catalog_API request from the Shop_Floor fails or does not respond within 10 seconds, THEN THE Shop_Floor SHALL show a message in the voice of the shop with a "Try again" control, SHALL keep any records already listed, and SHALL expose no status code or internal detail.
12. WHEN the user activates the "Try again" control, THE Shop_Floor SHALL repeat the failed request once per activation.
13. WHEN a record has a Content_Note, THE Shop_Floor SHALL show the Content_Note on that record's sleeve.
14. THE Shop_Floor SHALL show no artist photo, no label logo and no label artwork.
15. THE Shop_Floor SHALL name UCSB Library's Discography of American Historical Recordings, with a link, as the source of the transfers.
16. THE Shop_Floor SHALL be usable at a viewport width of 360 px without horizontal scrolling, and SHALL let the user reach and activate every control from the keyboard alone, with a visible focus indicator on each focused control.

### Requirement 2: Turntable and the needle drop

**User Story:** As a producer, I want the original to start the moment I drop the needle, so that I can hear the record without waiting.

#### Acceptance Criteria

1. (R4.2) WHEN the user drops the needle on a Cleared_Record whose original has loaded enough to play, THE Turntable SHALL start the original within 500 ms of the click, measured as Click_To_Sound_Time.
2. (R4.2) WHEN the Turntable opens a Cleared_Record, THE Turntable SHALL start loading the original so that it can start playing within 500 ms of a needle drop.
3. (R4.2) THE Turntable SHALL play the original through the Web Audio API, by routing the media element that wavesurfer.js plays through into the audio context with `createMediaElementSource`, and the browser SHALL stream the original with its own Range requests.
4. (R4.2) WHEN the needle is dropped before the original can play, THE Turntable SHALL show a loading indicator within 100 ms of the click and SHALL start playing within 500 ms of the original becoming playable.
5. THE Turntable SHALL start no audio, and create no running audio context, until the user drops the needle or presses play.
6. WHEN the user lifts the needle, THE Turntable SHALL stop playback within 100 ms and keep the playback position, and WHEN the user drops it again, THE Turntable SHALL carry on from that position to within 100 ms.
7. WHERE a Record offers both a clean and a dust take, THE Turntable SHALL show a switch that chooses between "Clean" and "With dust".
8. WHEN the user flips the switch while a take is playing, THE Turntable SHALL start the other take from 0:00 and SHALL keep the needle down.
9. WHERE a Record does not offer both a clean and a dust take, THE Turntable SHALL show no switch and SHALL play the original transfer.
10. WHERE the build is a development build, THE Turntable SHALL show a readout of the Click_To_Sound_Time of the latest needle drop, in milliseconds.
11. THE Turntable SHALL leave the Click_To_Sound_Time readout and its measurement code out of the production bundle.
12. (R4.6) WHEN the Turntable opens an Arriving_Record, THE Turntable SHALL show the Sealed_Sleeve and its free-on date, with no needle control, and SHALL request no audio.
13. THE Turntable SHALL show the sleeve details, the artist credit, the Content_Note where one exists, the approved bio with its source links where one exists, and the Archive credit with its link.
14. IF the original cannot be fetched or decoded, THEN THE Turntable SHALL lift the needle, show a message that the record could not be played, offer a retry control, and keep the Record's details on screen.
15. WHEN the needle state changes between down and lifted, THE Turntable SHALL announce the new state to screen readers within 1 second.
16. WHERE the user prefers reduced motion, THE Turntable SHALL use fades in place of moving motion.
17. THE Turntable SHALL be usable at a viewport width of 360 px with no horizontal scrolling, SHALL have every control operable from the keyboard alone with a visible focus, and SHALL give every icon button an accessible label.

### Requirement 3: Summon, tracks, solo and mute

**User Story:** As a producer, I want Summon to split the record into tracks I can solo and mute, so that I can hear the voice, the band and the instruments apart.

#### Acceptance Criteria

1. (R4.3) WHEN the user selects Summon on a Cleared_Record, THE Seance_Table SHALL show each Stem that the Catalog_API lists for the record as its own Track with a solo control and a mute control, each Track starting with solo off and mute off.
2. (R4.3) THE Seance_Table SHALL show only the Stems that the Catalog_API lists, so that a record with voice and band alone shows exactly two Tracks.
3. (R4.3) THE Seance_Table SHALL show the Tracks in the order voice, band, then the instruments in the order the Catalog_API lists them, and SHALL show a Stem offered in two formats (for example mp3 and wav) as one Track.
4. (R4.3) WHILE no Track is soloed, THE Seance_Table SHALL play every Track that is not muted.
5. (R4.3) WHILE one or more Tracks are soloed, THE Seance_Table SHALL play only the soloed Tracks that are not muted, and SHALL play no Track if every soloed Track is muted.
6. (R4.3) THE Seance_Table SHALL present the solo and mute controls as toggle buttons that report their pressed state to assistive technology, work from the keyboard with a visible focus, and carry a label naming the Track and the action.
7. WHEN the user selects Summon on a Record that lists no Stems, THE Seance_Table SHALL show a message that the record's spirits have not been separated yet and SHALL show no Track.
8. WHEN a Stem rises as a Track, THE Seance_Table SHALL animate the rise over 600 to 1200 milliseconds, and WHERE the user prefers reduced motion, THE Seance_Table SHALL use a fade of no more than 300 milliseconds instead of movement.
9. THE Seance_Table SHALL start no audio until the user presses play or plays a Pad.
10. WHERE the build is a development build, IF the Record lists no Stems, THEN THE Seance_Table SHALL offer the development-only preview ribbons.
11. THE Seance_Table SHALL leave the development-only preview ribbons out of the production bundle.
12. WHEN the user opens the Seance_Table for an Arriving_Record or an unknown record, THE Seance_Table SHALL show a message that the record is not on the table and SHALL show no Track.
13. IF a Stem cannot be fetched or decoded, THEN THE Seance_Table SHALL mark that Track as unavailable with a visible text indication and an accessible name stating it is unavailable, SHALL disable that Track's solo and mute controls, SHALL keep the other Tracks playable, and SHALL exclude the unavailable Track from the solo logic in criteria 4 and 5.
14. THE Seance_Table SHALL credit the artist, title and year of the record, and SHALL give each Track a visible label that names its Stem.

### Requirement 4: Step grid and drum kit

**User Story:** As a producer, I want a 16-step drum grid on the table, so that I can build a beat under the stems.

#### Acceptance Criteria

1. THE Step_Grid SHALL offer 16 steps for each of the five Drum_Kit voices: kick, snare, closed hat, open hat and clap, giving 80 toggleable cells in total.
2. WHEN the user toggles a step, THE Step_Grid SHALL switch that voice on or off at that step, and SHALL expose the new on/off state to assistive technology within 100 ms of the toggle.
3. WHILE the session is playing, THE Step_Grid SHALL play each active step at its sixteenth-note position, so that one pass of 16 steps lasts exactly one Bar (four beats) at the Session_Tempo, with each step starting within 10 ms of its scheduled time.
4. THE Drum_Kit SHALL synthesize all five voices in the browser with Tone.js.
5. THE App SHALL ship no sample file for the Drum_Kit.
6. WHEN the user changes the Session_Tempo while the session is playing, THE Step_Grid SHALL keep every toggled step unchanged and SHALL play at the new tempo from the next step, without restarting the pass or skipping a step.
7. IF the user sets a Session_Tempo below 60 BPM, above 180 BPM, or to a value that is not a whole number, THEN THE Seance_Table SHALL set the Session_Tempo to the nearest whole number within 60 to 180 BPM, and SHALL show the resulting value to the user. A value exactly halfway between two whole numbers (for example 100.5) SHALL round up.
8. IF the user enters a Session_Tempo that is not a number (empty or non-numeric), THEN THE Seance_Table SHALL keep the previous Session_Tempo and SHALL show that the entry was not accepted.
9. WHILE the session is playing, THE Seance_Table SHALL start every Track on the Step_Grid's first step, so that the Tracks and the Drum_Kit stay in time, and each Track's start SHALL fall within 10 ms of that step's scheduled time.
10. THE Step_Grid SHALL be fully operable from the keyboard alone, with every step reachable by Tab or arrow keys, toggled by Space or Enter, and showing a visible focus indicator that meets WCAG 2.2 AA contrast on each focused step.

### Requirement 5: Tempo lock

**User Story:** As a producer, I want a stem I drag onto the table to lock to my session tempo, so that it plays in time with my beat without changing its pitch.

#### Acceptance Criteria

1. (R4.4) WHEN the user drags a Track onto the Seance_Table, THE Seance_Table SHALL lock that Track to the Session_Tempo.
2. (R4.4) WHERE the Stem has a Stem_Tempo, THE Audio_Modules SHALL choose the Fold by doubling or halving the Stem_Tempo as many times as needed until Session_Tempo ÷ Folded_Tempo is as close to 1 as it can get on a log scale, and THE Stretcher SHALL apply one even Stretch_Rate of Session_Tempo ÷ Folded_Tempo across the whole Stem, so that the Stretch_Rate is always in [1/√2, √2] (about 0.71 to 1.41). When two Folds give rates with the same |log2(rate)| (the Stem_Tempo is exactly √2 times, or 1/√2 times, a candidate Folded_Tempo), THE Audio_Modules SHALL choose the Fold with the smaller |log2(rate)|, and on an exact tie SHALL keep the lower Fold power k.
3. (R4.4) THE Stretcher SHALL preserve the pitch of the Stem, so that the stretched Stem sounds within 10 cents of the original pitch for every Stretch_Rate from 1/√2 to √2 inclusive.
4. (R4.4) WHEN the Stem has a Stem_Tempo and plays n Bars, THE Seance_Table SHALL schedule n Bars of playback that last n × 4 × 60 ÷ Session_Tempo seconds, within 1 ms, for n from 1 to 64 inclusive.
5. (R4.4) WHEN the user changes the Session_Tempo, THE Seance_Table SHALL recompute the Fold and the Stretch_Rate of every locked Track from its own Stem_Tempo, and SHALL show each updated Folded_Tempo, Fold and Stretch_Rate within 500 ms of the change.
6. (R4.4) WHERE the Stem has no Tempo_Map, THE Seance_Table SHALL play the Stem unstretched and SHALL mark its Track "tempo map coming".
7. WHEN the user activates the labelled lock control on a Track using the keyboard (Enter or Space while the control has focus), THE Seance_Table SHALL lock that Track to the Session_Tempo with the same result as dragging it, and THE Seance_Table SHALL offer this control on every Track, reachable by the Tab key with a visible focus.
8. THE Stretcher SHALL be a library under a permissive license (MIT, BSD, ISC or Apache-2.0), and THE App SHALL include no GPL, LGPL or AGPL code in the browser bundle.
9. THE App SHALL add Tone.js and the Stretcher only after the design records the exact version and license of each, and of every dependency each pulls in.
10. THE Audio_Modules SHALL compute the Fold, the Folded_Tempo, the Stretch_Rate and the scheduled playback length without reading a clock, a DOM or an AudioContext.
11. IF a Stem_Tempo is missing, zero, negative or not a finite number, THEN THE Audio_Modules SHALL treat the Stem as having no Tempo_Map.
12. WHEN a Track is locked, THE Seance_Table SHALL show beside it the Session_Tempo (in beats per minute) and the Stretch_Rate (to 3 decimal places), and the tempo of the Stem: WHERE the Fold is `half time` or `double time`, the Stem_Tempo and the Folded_Tempo with the Fold named (for example "80 → 160 BPM, double time"); WHERE the Fold is `none`, the Stem_Tempo alone, plainly (for example "120 BPM").
13. IF the Stretcher fails to process a Stem when a Track is locked, THEN THE Seance_Table SHALL play that Stem unstretched, SHALL mark its Track as not locked, and SHALL show an error message indicating the stretch failed.

### Requirement 6: Chop pads

**User Story:** As a producer, I want to select a vocal phrase and play it across 8 pads from the keyboard, so that I can chop it into a new line.

#### Acceptance Criteria

1. (R4.5) WHEN the user selects a Phrase_Selection of 80 ms or longer on a Track's waveform and slices it, THE Seance_Table SHALL divide the selection into 8 Slices of equal length (each 1/8 of the selection, with the last Slice ending exactly at the selection end) and map Slice 1 to 8 to the 8 Pads.
2. (R4.5) THE Seance_Table SHALL map Slice 1 to 8 to the Pad_Keys `A`, `S`, `D`, `F`, `J`, `K`, `L` and `;`, in that order, each key to its own Pad.
3. (R4.5) WHEN the user presses a Pad_Key while the Pads are mapped, THE Seance_Table SHALL start playback of the matching Slice within 50 ms of the key press and SHALL play it from the Slice start to the Slice end.
4. (R4.5) WHEN the user presses or clicks a Pad while the Pads are mapped, THE Seance_Table SHALL start playback of the matching Slice within 50 ms and SHALL play it from the Slice start to the Slice end.
5. THE Audio_Modules SHALL compute every Slice boundary from the Phrase_Selection without a DOM or an AudioContext, so that the 8 Slices are contiguous, do not overlap, and together cover exactly the Phrase_Selection.
6. THE Seance_Table SHALL show each Pad with its Pad_Key as its visible text label and as its accessible name.
7. WHILE a Pad_Key is held down, THE Seance_Table SHALL play the Slice once and SHALL ignore the key's auto-repeat events.
8. WHILE the user is typing in a text field, THE Seance_Table SHALL leave the Pad_Keys to the text field and SHALL play no Slice.
9. IF the user selects a Phrase_Selection shorter than 80 ms, THEN THE Seance_Table SHALL refuse the slice, SHALL keep any existing Slices and Pad mapping unchanged, and SHALL show a message stating that the phrase must be at least 80 ms long.
10. WHEN the user changes the Phrase_Selection to one of 80 ms or longer and slices it, THE Seance_Table SHALL replace the Slices and the Pad mapping with those of the new selection, and a Slice still playing from the old selection SHALL stop.
11. WHERE the Track is locked to the Session_Tempo, THE Seance_Table SHALL play each Slice at the same Stretch_Rate (Session_Tempo ÷ Folded_Tempo) as its Track.
12. THE Seance_Table SHALL show all 8 Pads without horizontal scrolling on a screen 360 px wide, and SHALL make every Pad reachable with the Tab key, with a visible focus indicator, and operable with the Enter and Space keys.

### Requirement 7: Export sheet

**User Story:** As a producer, I want to choose stems and download them with a provenance file, so that I can sample them and show where they came from and why they are free.

#### Acceptance Criteria

1. (R5.1) WHEN the user starts an export after giving the US_Use_Confirmation, THE Export_Sheet SHALL deliver each chosen Stem as a WAV file and deliver the provenance file taken from `GET /api/records/:id/provenance?us=confirmed`.
2. (R5.1) THE Export_Sheet SHALL list as choices only the Stems that the Catalog_API lists for the record in format `wav`, and SHALL list no choice for a Stem kind the Catalog_API does not list.
3. (R5.1) THE Export_Sheet SHALL deliver each Stem as the published file, byte for byte, and SHALL apply no stretch, no mix and no processing.
4. (R5.1) THE Export_Sheet SHALL name each downloaded Stem file with the artist, title, year and Stem kind, in that order, using a pure function in a module under `src/app/audio/` or `src/app/lib/` (no I/O) that makes the name safe for Windows, macOS and Linux file systems: the name SHALL contain none of the reserved characters `<`, `>`, `:`, `"`, `/`, `\`, `|`, `?`, `*` or a control character, SHALL not be a Windows reserved device name (CON, PRN, AUX, NUL, COM1 to COM9, LPT1 to LPT9, with or without an extension), SHALL have no trailing dot or space, SHALL never be empty, and SHALL be at most 120 characters including the extension. WHEN the name is too long, THE function SHALL truncate the artist and title portion and SHALL keep the year, the Stem kind and the `.wav` extension, so that the name carries artist, title, year and Stem kind wherever space allows.
5. (R5.1) WHEN the provenance file is delivered, THE Export_Sheet SHALL deliver the text the Provenance_Route returns, unchanged.
6. (R5.3) WHEN the user starts an export, THE Export_Sheet SHALL ask the user to confirm use in the US, and SHALL start no Stem download and no provenance request until the user has given the US_Use_Confirmation.
7. (R5.3) IF the user declines or dismisses the US confirmation, THEN THE Export_Sheet SHALL start no download, SHALL send no provenance request, and SHALL keep the chosen Stems selected.
8. (R5.3) THE Export_Sheet SHALL request the provenance file with `us=confirmed` only after the US_Use_Confirmation, and SHALL send no such request before it.
9. (R5.3) THE Export_Sheet SHALL state, before the user can give the US_Use_Confirmation, that outside the US the song can still be protected.
10. THE Export_Sheet SHALL show the rule applied to the record and the date evaluated, in plain words, with the exact phrase "our reading of US law, not legal advice".
11. WHILE no Stem is chosen, THE Export_Sheet SHALL disable the export control and SHALL show text saying that at least one Stem must be chosen.
12. IF a Stem download or the provenance request fails, THEN THE Export_Sheet SHALL show an error naming each file that failed, SHALL keep the choices and the US_Use_Confirmation, SHALL keep files already delivered, and SHALL offer a retry control for each failed file that requests only that file.
13. IF the Provenance_Route refuses the request, THEN THE Export_Sheet SHALL deliver no file, including no Stem file that has not already been delivered, and SHALL show that the record is not on the table.
14. THE Export_Sheet SHALL credit the artist, title and year, and SHALL name UCSB Library's Discography of American Historical Recordings as the source of the transfer, with a working link to it.
15. THE Export_Sheet SHALL make every control operable from the keyboard alone, SHALL show a visible focus on the focused control, and SHALL give every control an accessible text label.

### Requirement 8: Locked and arriving records never export

**User Story:** As the shop owner, I want locked and arriving records to have no export, so that nothing leaves the shop before its date.

#### Acceptance Criteria

1. (R5.2) IF a recording is locked, THEN THE Export_Sheet SHALL disable the "Leave an offering" control for it, SHALL list zero Stem choices, and SHALL offer zero download links or buttons.
2. (R5.2) IF the Catalog_API reports a record as `arriving`, THEN THE Export_Sheet SHALL offer zero download links or buttons, even when the response also contains audio addresses, stem lists or a provenance address.
3. (R5.2) IF the Catalog_API refuses a record because it is locked with no known date, hidden, or unknown, THEN THE Export_Sheet SHALL offer zero download links or buttons and SHALL show the same message text for all three cases as it shows for an unknown record, so that the message does not reveal which case applies.
4. (R5.2) WHILE a Record is an Arriving_Record, THE App SHALL render no Summon control and no "Leave an offering" control for it.
5. (R5.2) WHEN the user opens the Export_Sheet address for a Record that is not a Cleared_Record, THE App SHALL render zero Stem choices and zero download controls, and SHALL show a message that the record is not available for export.
6. (R5.2) THE Export_Sheet SHALL decide which choices to offer in a pure function that takes only the Catalog_API's answer for the record and returns the list of choices (empty for locked, arriving, refused and unknown records), with no browser, network or clock access, so that a property test can check it without a browser.
7. (R5.2) THE Worker SHALL refuse a locked record's audio and its provenance file regardless of what the App requests, as the catalog-api spec requires.
8. (R5.2) IF the Worker refuses a request for a record's audio or provenance file, THEN THE App SHALL treat the refusal as final: it SHALL make zero retries of that request, SHALL offer no download for that record, and SHALL keep the refusal message visible.

### Requirement 9: Pure audio modules and test support

**User Story:** As the shop owner, I want the timing, tempo and slicing math in pure modules, so that it is property-tested without a browser.

#### Acceptance Criteria

1. THE Audio_Modules SHALL live under `src/app/audio/`, written in TypeScript in strict mode.
2. THE Audio_Modules SHALL import nothing from `src/rights/`, from `src/catalog/` or from `src/worker/`.
3. THE Audio_Modules SHALL perform no file I/O, network requests, DOM access, clock reads (including `Date.now`, `performance.now` and timers) or Web Audio API calls, and SHALL return the same output for the same input on every call.
4. THE App SHALL test stem playback, tempo lock and chop with fixtures and generated buffers of at most 10 seconds of audio each, because no real stems are published yet.
5. THE App's design document SHALL list every behavior that can only be checked once real stems exist, each with the reason a fixture cannot cover it.
6. THE App SHALL name each property test file `P<N>-<slug>.property.test.ts`, where N is the property ID from this spec, and place it under `tests/app/`, with shared fast-check generators in `tests/app/generators.ts`.
7. THE App SHALL leave every file in `src/rights/` and `tests/rights/` byte-for-byte unchanged.
8. THE App SHALL run every npm script and test command in PowerShell 7 on Windows 11, with no bash-only syntax.
9. WHILE the App runs in development or testing, THE App SHALL use the local D1 and R2 only, with every `cf` data command carrying `--local`.
10. IF an Audio_Modules file imports from `src/rights/`, `src/catalog/` or `src/worker/`, or uses a DOM, network, clock or Web Audio API, THEN THE test suite SHALL fail with an error naming the offending file and the forbidden import or API. This check is a unit test under `tests/app/`.

## Property Tests

Each property below is a fast-check test, run for at least 100 cases, and is named with its P-ID. The heading of each property carries its P-ID and R-ID. Shared generators live in `tests/app/generators.ts`.

### Shared Generators

- **Stem tempo**: a number from 40 to 240 BPM, including non-integers.
- **Session tempo**: a whole number from 60 to 180 BPM.
- **Bars**: a whole number from 1 to 64.
- **Boundary tempo pair**: a Stem_Tempo and a whole Session_Tempo whose ratio is exactly √2 or 1/√2 times a power of 2 up to floating-point error, plus exact ratios of 1, 2 and 1/2, to exercise the Fold tie-break.
- **Phrase_Selection**: a start of 0 or more seconds and an end later than the start by at least 80 ms, up to 600 seconds, including non-integer values.
- **Export name parts**: artist, title and kind strings, each from arbitrary unicode (including emoji, combining marks and right-to-left text), strings made of the reserved characters `< > : " / \ | ? *` and control characters, the Windows reserved device names (CON, PRN, AUX, NUL, COM1 to COM9, LPT1 to LPT9, in mixed case and with trailing dots or spaces), empty strings, whitespace-only strings, strings of only dots, and very long strings (up to 1000 characters); a year as any string or number; and a Stem kind from `voice`, `band` and `instrument-<name>` where the name part is arbitrary. The generators hold no slur or offensive string.
- **Record answer**: a Catalog_API answer for a record, either a record with status `cleared` or `arriving`, or a refusal, each generated with and without a Stem list. A refused or arriving answer is generated with a Stem list in some cases, to catch an export offered because stems happen to be present.

### Property Tests

#### P10 — n Bars of scheduled playback last n × 4 × 60 ÷ Session_Tempo seconds (R4.4)

For any Stem_Tempo, any Session_Tempo from 60 to 180 BPM and any whole number of Bars n, the scheduled playback of n Bars of a locked Stem, computed as the Stem's n-Bar length at its Stem_Tempo divided by the Stretch_Rate, lasts n × 4 × 60 ÷ Session_Tempo seconds, within 1 ms. The Stretch_Rate in this computation is Session_Tempo ÷ Folded_Tempo, and the result does not depend on the Fold, because the bar length follows the Session_Tempo: the n-Bar length at the Folded_Tempo is n × 4 × 60 ÷ Folded_Tempo seconds, and dividing by the Stretch_Rate gives n × 4 × 60 ÷ Session_Tempo. Test file: `tests/app/P10-tempo-lock-bar-duration.property.test.ts`.

#### P13 — The folded rate is within [1/√2, √2] and no other Fold is closer to 1 (R4.4)

For any Stem_Tempo from 40 to 240 BPM and any whole Session_Tempo from 60 to 180 BPM, the folded rate Session_Tempo ÷ Folded_Tempo is within [1/√2, √2]. In addition, the Folded_Tempo equals Stem_Tempo × 2^k for a whole number k, and no other whole k' gives a rate with a smaller |log2(rate)|. At an exact tie between two Folds, the lower k is chosen. Test file: `tests/app/P13-tempo-fold-rate-range.property.test.ts`.

#### P20 — The 8 Slices tile the selection, in order, each on its own key (R4.5)

For any Phrase_Selection, the 8 Slices are in order, do not overlap, cover the selection exactly (the first Slice starts at the selection's start, each Slice starts where the previous one ends, and the last Slice ends at the selection's end), and each Slice maps to its own Pad_Key from `A S D F J K L ;` in order, with no key used twice. Test file: `tests/app/P20-chop-slices-tile-selection.property.test.ts`.

#### P21 — A locked or arriving record offers no download on the Export_Sheet (R5.2)

For any record the Catalog_API reports as locked (a refusal) or arriving, the export sheet's offer is empty and its export control is disabled, whether or not the generated answer carries a Stem list. Test file: `tests/app/P21-export-offers-nothing-when-locked.property.test.ts`.

#### P22 — Export file names are safe on Windows, macOS and Linux (R5.1)

For any artist, title, year and kind strings, including arbitrary unicode, reserved characters, reserved device names, empty strings and very long strings, the file name returned by the pure file-name function (no I/O, in a module under `src/app/audio/` or `src/app/lib/`) is non-empty, is at most 120 characters, contains none of `< > : " / \ |  ? *` or any control character, has no trailing dot or space, is not a Windows reserved device name, ends with the extension `.wav`, and is the same for the same input on every call. Test file: `tests/app/P22-export-file-name-safe.property.test.ts`.
