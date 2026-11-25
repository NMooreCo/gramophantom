# Requirements Document

## Introduction

Today a Project belongs to one record, and every Pad_Slice points at a Lane of that record. Guest spirits let a song borrow from other records: a producer picks another cleared record, picks one of its spirits (voice, band or an instrument that came through), chooses a stretch with the same Chop_Panel and selection tools, and fills a Pad_Bank or an empty Pad with it. For example, Ethel Waters' voice from "Down Home Blues" can sit over a Fletcher Henderson band break.

The feature touches the Pad_Bank area and Chop_Panel, the Project file (schema version 3), the Bounce and Stem_Bounce, and the Provenance_File. It adds no rights logic. The Worker's existing gate and Policy decide which records are cleared today; the App only reads their answers. The Guest_Spirits code does not edit `src/rights/` or `tests/rights/`, and does not import `src/rights/`.

Property tests of this spec are numbered from P71 (P70 is the highest used, in song-form-polish). The design and tasks phases pick the exact numbers; the numbers below are the proposal.

This is our reading of US law, not legal advice.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Worker**: The Cloudflare Worker that serves the API at `/api/*` and the audio at `/audio/*`.
- **Gate**: The existing rights gate and Policy in the Worker. The App never evaluates rights itself.
- **Seance_Table**, **Lane**, **Reference_Lane**, **Greyed_Lane**, **Phrase_Selection**, **Scene**, **Song**, **Section**, **Bounce**, **Project**, **Project_File**, **Live_Region**, **Export_Offer**, **Provenance_File**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**, **Bar**, **Step**: As defined in the song-builder spec.
- **Pad_Bank**, **Pad**, **Pad_Slice**, **Pad_Settings**, **Choke_Group**, **Pad_Ref**, **Pad_Keys**, **Chop_Panel**, **Stretch**, **Track**, **Track_Id**, **Track_Mute**, **Stem_Bounce**, **Bounce_Track**, **Zip_Writer**, **Knob**, **Design_Tokens**: As defined in the-program spec.
- **Pad_Step_Row**: The strip of punched steps under the pads that records and plays Pad_Refs, as defined in the song-builder and the-program specs.
- **Host_Record**: The record the Project belongs to, named by the Project's `recordId`.
- **Guest_Record**: Any record other than the Host_Record whose spirit a Pad_Slice uses.
- **Guest_Spirit**: One stem of a Guest_Record: `voice`, `band` or `instrument-<name>`, listed in the record detail as having come through.
- **Cleared_Today**: The state of a record whose API status is `cleared` on the Worker's date today, as answered by the Gate. A record that is `arriving` (sealed), withheld, rated `serious`, rated `pending`, or unknown to the API is not Cleared_Today.
- **Cleared_Listing**: The records the Worker's listing endpoints return with status `cleared`.
- **Borrow_Button**: The control labelled "Borrow from another record" in the Pad_Bank area.
- **Guest_Picker**: The dialog opened by the Borrow_Button, with three steps: record, spirit, stretch.
- **Guest_Ref**: The optional `record` field of a Pad_Slice. Absent means the Host_Record. Present holds a Guest_Record id.
- **Guest_Entry**: One item of the Project's `guests` list: the Guest_Record's id, title, artist and the Guest_Spirit kinds the Project uses.
- **Guest_Pad**: A Pad whose Pad_Slice has a Guest_Ref.
- **Guest_Label**: The small text label on a Guest_Pad that names the Guest_Record's short title.
- **Guest_Hint**: The line next to the Host_Record's key and tempo that shows the Guest_Record's key and tempo.
- **Unavailable_Guest**: A Guest_Record that is not Cleared_Today when checked, or whose Guest_Spirit no longer came through, or whose audio could not be loaded.
- **Guest_Cache**: The Engine's per-record store of decoded Guest_Spirit audio.
- **Audible_Record**: A record for which the Bounce schedule holds at least one Pad event that is not muted, not silent, and whose source resolves to a loaded Guest_Spirit of that record (or, for the Host_Record, always the Host_Record).
- **Engine**: The code under `src/app/engine/`. It is the only place that touches `AudioContext`.
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/`.

## Requirements

### Requirement 1: Borrowing from another record

**User Story:** As a producer, I want a clear way to borrow from another record while I work on pads, so that I can mix voices and bands from different records.

#### Acceptance Criteria

1. THE Pad_Bank area SHALL show the Borrow_Button, labelled "Borrow from another record", WHILE the Seance_Table is in Play mode and the Host_Record's Export_Offer lists at least one WAV stem.
2. WHEN the user activates the Borrow_Button by pointer, Enter or Space, THE Seance_Table SHALL open the Guest_Picker as a modal dialog and move focus to its search field.
3. WHEN the user presses Escape or activates "Close" in the Guest_Picker, THE Seance_Table SHALL close the Guest_Picker, change no Pad_Bank, and return focus to the Borrow_Button.
4. WHILE the Guest_Picker is open, THE Guest_Picker SHALL keep keyboard focus inside the dialog.
5. THE Guest_Picker SHALL present its steps in order: record, spirit, stretch, with a "Back" control on the second and third steps that keeps the earlier choice.
6. WHILE the Project holds 8 Guest_Entries, THE Borrow_Button SHALL still open the Guest_Picker, and the Guest_Picker SHALL offer only the Guest_Records already in the Project, with the message "A song can borrow from 8 records".
7. THE Seance_Table SHALL announce each change the Guest_Picker makes to the Project in the Live_Region within 1 second.

### Requirement 2: The picker lists only records cleared today

**User Story:** As a producer, I want the picker to show only records I can legally sample today, so that no borrowed sound can lock my song.

#### Acceptance Criteria

1. WHEN the Guest_Picker opens, THE Guest_Picker SHALL read the crate listings from the Worker's existing listing endpoints and SHALL offer exactly the records of the Cleared_Listing, except the Host_Record.
2. THE Guest_Picker SHALL never offer a record whose listing status is `arriving`, so a sealed record of 1926 never appears.
3. THE Guest_Picker SHALL never offer a withheld record, a hidden record, a record rated `serious` or `pending`, or a record the Worker's listing does not return.
4. THE Guest_Picker SHALL group the offered records by crate, in the shop floor's crate order, with the crate name as a heading and records in the listing's order within each crate.
5. WHEN the user types in the search field, THE Guest_Picker SHALL show only the offered records whose title, artist or style contains the typed text, ignoring case, and SHALL keep the crate grouping.
6. WHEN no offered record matches the search text, THE Guest_Picker SHALL show the message "No cleared record matches" and the typed text as text.
7. IF the listing request fails, THEN THE Guest_Picker SHALL show the message "The shop did not answer. Nothing was borrowed." with a "Try again" control and SHALL offer no record.
8. WHERE an offered record has a content note rated `mild`, THE Guest_Picker SHALL show the note beside the record's row.
9. THE Guest_Picker SHALL show each offered record's artist, title and year as text, with no artist photo and no label logo.
10. THE Guest_Picker SHALL render every title, artist and search text as text and never as markup.
11. THE Guest_Picker SHALL make no request for any audio file while the user is choosing a record.

### Requirement 3: Choosing a spirit

**User Story:** As a producer, I want to pick which spirit of the other record to borrow, so that I can take the voice or one instrument.

#### Acceptance Criteria

1. WHEN the user picks a record, THE Guest_Picker SHALL request the record's detail from the Worker and SHALL list its Guest_Spirits: `voice`, `band` and each instrument stem the detail lists as having come through.
2. THE Guest_Picker SHALL never list the original, the clean mix, the dust track, or a stem the record detail lists as withheld.
3. THE Guest_Picker SHALL name each Guest_Spirit by the same text the Lanes use, and SHALL mark each with its glow colour and its text name.
4. IF the detail request is refused or fails, THEN THE Guest_Picker SHALL show the message "That record is not on the table. Nothing was borrowed." and SHALL return to the record step.
5. IF the record has no Guest_Spirit that came through, THEN THE Guest_Picker SHALL show the message "No spirit of this record came through cleanly" and SHALL offer no spirit.
6. WHEN the user picks a Guest_Spirit, THE Seance_Table SHALL request that spirit's audio once, through Requirement 8, and SHALL show a Guest_Lane in the stretch step when the audio is decoded.
7. WHILE the audio is loading, THE Guest_Picker SHALL show a progress line in text and SHALL let the user press "Cancel", which aborts the request and keeps the Project unchanged.

### Requirement 4: Choosing a stretch and filling pads

**User Story:** As a producer, I want to choose a stretch of the guest spirit with the same tools I use on my own record, so that a borrowed phrase is chopped the way I already chop.

#### Acceptance Criteria

1. THE Guest_Picker's stretch step SHALL show the Guest_Spirit's waveform and SHALL provide the Chop_Panel's selection and Chop_Method tools (`equal-8`, `equal-16`, `transients`, `beats`, `by-hand`), Slice_Markers and Zero_Crossing_Snap, with the same limits (a Stretch of 80 ms or longer, slices of 10 ms or longer, at most 16 slices).
2. THE stretch step SHALL let the user audition the Stretch before filling, and nothing SHALL sound until the user presses a play control.
3. WHEN the user chooses "Fill a new bank", THE Seance_Table SHALL add a Pad_Bank named from the Guest_Record's short title (1 to 24 characters), write the slices to its Pads in order, and make it the Current_Bank.
4. WHEN the user chooses "Fill from this pad" with an empty Pad selected, THE Seance_Table SHALL write the slices to that Pad and the following empty Pads of the Current_Bank, and SHALL leave every filled Pad unchanged.
5. IF the Project already holds 26 Pad_Banks, THEN THE Seance_Table SHALL refuse "Fill a new bank" with the message the-program uses for the bank limit and SHALL change nothing.
6. IF the Current_Bank has no empty Pad, THEN THE Guest_Picker SHALL disable "Fill from this pad" and SHALL state "No empty pad in this bank" as text.
7. WHEN slices do not all fit the empty Pads, THE Seance_Table SHALL write those that fit and announce how many were left out, as the-program's fill does.
8. WHEN a fill succeeds, THE Seance_Table SHALL add or update the Guest_Entry for the Guest_Record in the Project, record the Guest_Spirit kind in its `stems`, and offer the-program's Undo, which SHALL remove the written Pads and a Guest_Entry that no Pad uses any more.
9. THE Seance_Table SHALL give each Pad written from a guest a label of 1 to 24 characters derived from the Guest_Spirit name and the slice number, containing no performer name.

### Requirement 5: A guest pad shows where it came from

**User Story:** As a producer, I want to see at a glance which pads are borrowed and from whom, so that I never lose track of whose sound I am playing.

#### Acceptance Criteria

1. THE Pad_Bank panel SHALL show on every Guest_Pad a Guest_Label holding the Guest_Record's short title as text.
2. WHEN the pointer hovers over a Guest_Pad or the Guest_Pad receives keyboard focus, THE Pad_Bank panel SHALL show the Guest_Record's artist as text.
3. THE artist text of criterion 2 SHALL stay visible while the pointer is over it, SHALL be dismissible with Escape without moving focus, and SHALL not hide any Pad key letter.
4. THE accessible name of a Guest_Pad SHALL include the Pad number, key, label, the Guest_Spirit name, the Guest_Record's title and artist, and the Pad_Mode.
5. THE Guest_Label SHALL cut a title that does not fit with an ellipsis, and the full title and artist SHALL stay in the accessible name.
6. WHILE a Pad's Guest_Record is an Unavailable_Guest, THE Pad_Bank panel SHALL draw the Pad as a withheld Pad, SHALL show the word "unavailable" as text, and SHALL state in the accessible name that the Pad is silent.
7. THE Pad_Bank panel SHALL draw a Guest_Pad and a host Pad so that the difference is carried by text (the Guest_Label) and not by colour alone.
8. THE Pad_Bank panel SHALL show the Guest_Label from the Project's Guest_Entry when the Guest_Record's detail has not loaded, so a saved Project shows its guests with no network request.

### Requirement 6: Guest pads play like any pad

**User Story:** As a producer, I want a borrowed pad to behave exactly like my own, so that I can chop, choke and sequence it without special cases.

#### Acceptance Criteria

1. WHEN the user presses a Pad_Key of a Guest_Pad whose audio is loaded, THE Engine SHALL play the pad with the Pad_Mode, attack, release, cutoff, warble, gain, reverse and Choke_Group of its Pad_Settings, through the same voice plan as a host Pad.
2. THE Engine SHALL apply each Guest_Pad's own pitch Knob setting (-24 to 24 semitones) to that Pad alone, and SHALL not retune a Guest_Pad to the Host_Record's key.
3. WHEN a Pad of a Choke_Group starts, THE Engine SHALL release every sounding Pad of the same group in any bank, whether host or guest, within 10 ms.
4. WHILE the table records into the Pad_Step_Row, THE Seance_Table SHALL write a Guest_Pad hit as a Pad_Ref, as it does for a host Pad.
5. WHEN the Song plays a Pad_Step_Row Step that holds the Pad_Ref of a Guest_Pad, THE Engine SHALL play that Pad with the same timing as a host Pad.
6. THE Seance_Table SHALL let the user drag a Lane selection onto a Guest_Pad or use the Pad editor on it as on a host Pad, and replacing a Guest_Pad's slice with a host slice SHALL remove the Guest_Ref.
7. THE Seance_Table SHALL let at most 16 Pad voices sound at once, counting host and guest Pads together.
8. IF a Guest_Pad is pressed while its audio is still loading, THEN THE Seance_Table SHALL play nothing for that press and SHALL show the text "loading" on the Pad.

### Requirement 7: The key and tempo hint

**User Story:** As a producer, I want to see the guest record's key and tempo next to mine, so that I can set the pitch knob and the session tempo by ear and by number.

#### Acceptance Criteria

1. WHILE the Current_Bank holds a Guest_Pad, THE Pad_Bank area SHALL show a Guest_Hint next to the Host_Record's key and tempo, naming the Guest_Record's short title.
2. THE Guest_Hint SHALL show the Guest_Record's key (for example "C major +12c") and tempo in BPM, read from the Guest_Spirit's stem data in the Guest_Record's detail.
3. WHERE the stem data has no key or no tempo, THE Guest_Hint SHALL show "key unknown" or "tempo unknown" for the missing part.
4. WHEN the Current_Bank holds Guest_Pads of more than one Guest_Record, THE Guest_Hint SHALL list each Guest_Record on its own line.
5. THE Guest_Hint SHALL change no pitch, tempo or key setting.

### Requirement 8: Loading audio on demand

**User Story:** As a producer, I want borrowed audio to load only when I need it, so that opening a record stays fast and no record's audio is fetched without a reason.

#### Acceptance Criteria

1. THE App SHALL request no audio file of a Guest_Record until the user has chosen a Guest_Spirit in the Guest_Picker, or until a loaded Project's Guest_Pad is first needed (its bank becomes the Current_Bank, the Song plays a Step that uses it, or a Bounce starts).
2. THE App SHALL load a Guest_Spirit only from the same-origin `/audio/` URL the Guest_Record's detail lists, through the existing gated audio endpoint, and SHALL accept no other URL.
3. THE Guest_Cache SHALL hold decoded audio keyed by record id and spirit kind, and SHALL issue at most one request for the same key at one time, sharing the result among all waiting callers.
4. WHEN a Guest_Spirit is already in the Guest_Cache, THE App SHALL make no second request for it in the same session.
5. IF the audio endpoint refuses a request or the request fails, THEN THE Guest_Cache SHALL not keep the failure, THE App SHALL mark the Guest_Record's pads as an Unavailable_Guest, and THE Live_Region SHALL announce "A borrowed spirit did not load".
6. THE Guest_Cache SHALL be created by the Engine and SHALL be the only code that decodes Guest_Spirit audio.
7. THE Guest_Picker and every guest-only module SHALL load as a separate chunk through a dynamic import that runs when the Borrow_Button is first used or a Project with guests is loaded, so that the entry bundle for a Project with no guests is unchanged.
8. WHEN the Project is closed or another record is opened, THE Engine SHALL abort pending Guest_Spirit requests and release the Guest_Cache.

### Requirement 9: Project schema version 3

**User Story:** As a producer, I want my saved song to remember which records it borrows from, so that I can reopen it and see where every pad came from.

#### Acceptance Criteria

1. THE Project_File SHALL carry `schemaVersion` 3 and a `guests` list of at most 8 Guest_Entries, each holding `id`, `title`, `artist` and `stems` (1 to 12 Guest_Spirit kinds, unique).
2. THE Pad_Slice SHALL accept an optional `record` field (the Guest_Ref) that holds the id of a Guest_Entry in the same Project.
3. IF a Pad_Slice holds a Guest_Ref that no Guest_Entry names, THEN THE Project validator SHALL refuse the file with the reason `field-out-of-range` and a message naming the field.
4. THE Project validator SHALL accept a Guest_Entry whose `id` matches the record id pattern the Worker accepts, whose `title` and `artist` are 1 to 120 characters, and whose `stems` match the Lane kind pattern, and SHALL refuse any other.
5. THE Project validator SHALL refuse a Guest_Entry whose `id` equals the Project's `recordId`.
6. THE Project validator SHALL keep the 1 MiB limit and SHALL never throw for any input.
7. THE serializer SHALL write a Guest_Entry only for a record that at least one Pad uses, and SHALL write the `guests` list in the order of first use.
8. THE Audio_Modules SHALL provide the Guest_Entry validation, the migration and the serialiser as pure functions with no I/O, no clock and no DOM.
9. THE Project validator SHALL accept a version 3 file with an empty `guests` list.
10. FOR ALL valid version 3 Projects, parsing the serialised Project SHALL produce an equal Project (round-trip).

### Requirement 10: Migration and loading

**User Story:** As a producer with saved work, I want my older projects to open as they were and my newer ones to open even when a guest has gone, so that nothing I saved is lost.

#### Acceptance Criteria

1. WHEN a version 2 Project_File is loaded, THE Project validator SHALL migrate it to version 3 with `guests` set to an empty list and every other field equal to the version 2 value.
2. WHEN a version 1 Project_File is loaded, THE Project validator SHALL migrate it through version 2 to version 3 by the existing migration followed by Criterion 1.
3. FOR ALL valid version 2 Projects, THE migration SHALL give a Project whose banks, scenes, song, patches, tempo and recordId equal the originals, so that the Pads, Pad_Step_Row Steps, Track_Mutes and playback events are unchanged.
4. WHEN a version 3 Project is loaded, THE App SHALL ask the Worker for each Guest_Entry's record detail, without any audio request, and SHALL mark each record that is not Cleared_Today, or whose Guest_Spirit kinds no longer all came through, as an Unavailable_Guest.
5. IF a Guest_Record is an Unavailable_Guest, THEN THE App SHALL load the Project, keep every Pad and Pad_Step_Row Step, mark that record's Pads unavailable and silent, and SHALL not fail the load.
6. IF the Worker does not answer for a Guest_Entry's detail, THEN THE App SHALL treat that record as an Unavailable_Guest for this session and SHALL check it again when the user presses "Check again" or reopens the Project.
7. WHEN a record becomes Cleared_Today again, THE App SHALL restore its Pads to playable on the next check, with no change to the saved Project.
8. THE App SHALL keep an unavailable Guest_Entry in the Project when the Project is saved, so that saving never loses a guest.
9. WHEN a Project has any Unavailable_Guest, THE App SHALL say so once in the Live_Region, naming the count and each record's short title, with no review notes or private reasons.
10. IF the Project's `recordId` differs from the open record, THEN THE App SHALL refuse the file as it does today.

### Requirement 11: Bounce rendering

**User Story:** As a producer, I want the bounce to include my borrowed pads and never an uncleared record's sound, so that what I take away is both what I heard and legal to use.

#### Acceptance Criteria

1. WHEN the user starts a Bounce, THE App SHALL re-check each Guest_Record that a Pad event of the Bounce uses, with the Worker, before rendering.
2. THE Bounce schedule SHALL render each Guest_Pad hit of a Guest_Record that is Cleared_Today with its audio loaded, with the same voice plan as the room.
3. IF a Guest_Pad's Guest_Record is an Unavailable_Guest at Bounce time, THEN THE Bounce SHALL render silence for that Pad's hits, SHALL not load that record's audio, and SHALL count the hits.
4. WHEN a Bounce renders silence for an Unavailable_Guest, THE dialog SHALL say "N pad hits from <short title> were silent because the record is not available" for each such record.
5. THE Bounce SHALL render a host-only Project (no Guest_Entry) with schedule events identical to the schedule before this spec.
6. THE Bounce SHALL still attenuate its output so that no sample exceeds -1 dBFS, with Guest_Pads counted in the peak.
7. THE Bounce SHALL render a guest pad hit even where its Guest_Record's bank is a bank the-program lists as a Bounce_Track.

### Requirement 12: The Provenance_File lists every record used

**User Story:** As a producer, I want one provenance file that proves every record in my bounce is free, so that I can show where each sound came from.

#### Acceptance Criteria

1. THE Provenance_File of a Bounce SHALL hold one section for each Audible_Record, the Host_Record first and then each Guest_Record in the order of first use in the Project's `guests` list.
2. THE Provenance_File SHALL hold, in each record's section, the text the Worker's provenance endpoint returns for that record, unchanged: title, artist, source link, catalog number, dates, the recording rule and the song rule that made it free, the date evaluated, any content note, the archive credit to UCSB Library's Discography of American Historical Recordings with its link, and the artist credit.
3. THE Provenance_File SHALL list a Guest_Record if and only if at least one of its Pad hits is audible in the Bounce, and SHALL not list a Guest_Entry whose Pads are unused, muted in every Section, or silent.
4. THE Provenance_File SHALL not list an Unavailable_Guest.
5. THE Provenance_File SHALL begin with a line stating how many records the Bounce uses and, for each record after the host, the stems of it that were used.
6. FOR a host-only Bounce, THE Provenance_File SHALL equal the file the Worker's provenance endpoint returns for the Host_Record, byte for byte, as today.
7. THE Provenance_File SHALL end with the sentence "This is our reading of US law, not legal advice." once, after the last section.
8. THE App SHALL fetch each record's provenance only after the user has confirmed US use (Requirement 14) and SHALL send the confirmation the Worker requires with each request.
9. IF a Guest_Record's provenance request is refused with 404, THEN THE App SHALL treat that record as an Unavailable_Guest under Requirement 11, criterion 3, before the audio is rendered.
10. IF a request for the Host_Record's provenance fails, THEN THE App SHALL ship nothing, as bounceDeliver does today.
11. THE Provenance_File SHALL contain no image link, no artist photo and no label logo.

### Requirement 13: The Stem_Bounce credits guest tracks

**User Story:** As a producer, I want each stem file to carry the record it came from, so that my session folder always shows whose sound is on each track.

#### Acceptance Criteria

1. THE Stem_Bounce SHALL render the hits of each Guest_Record on each bank as their own Bounce_Track, separate from the host hits of the same bank, so that no WAV mixes two records.
2. THE Stem_Bounce SHALL name a guest Bounce_Track with the bank letter and the Guest_Record's short title (for example "bank B, guest Down Home Blues").
3. THE file name of a guest Bounce_Track SHALL carry the Guest_Record's artist, title and year, built by the existing file-name rules, and SHALL never carry a slur or a character the file-name rules refuse.
4. THE Stem_Bounce SHALL give every file of the Stem_Bounce a unique name, with the Zip_Writer's naming rules unchanged.
5. THE Stem_Bounce partition SHALL keep every event in exactly one Bounce_Track, with the union of the Bounce_Tracks' events equal to the full Bounce's events.
6. THE Stem_Bounce SHALL skip a guest Bounce_Track with no audible event as silent and SHALL list it among the skipped Tracks.
7. WHERE a Track_Mute of `bank:<id>` is set in a Section, THE Stem_Bounce SHALL mute the host and guest Bounce_Tracks of that bank in that Section.
8. THE Stem_Bounce SHALL ship the combined Provenance_File of Requirement 12 with the stems, in the zip or as a separate download as today.

### Requirement 14: US use and delivery

**User Story:** As a producer, I want the same US-use confirmation and the same delivery rules as every other export, so that borrowing does not weaken any promise.

#### Acceptance Criteria

1. WHEN the user opens a Bounce or Stem_Bounce, THE App SHALL show the existing US-use confirmation before any provenance request, any guest re-check that sends the confirmation, or any render.
2. THE US-use confirmation SHALL be asked once for the whole Bounce, covering the Host_Record and every Guest_Record.
3. WHEN the user declines, THE App SHALL close the dialog and ship nothing.
4. THE App SHALL deliver the combined Provenance_File before it saves any WAV, and SHALL save no WAV if the Provenance_File cannot be built.
5. WHEN the Host_Record is not Cleared_Today at Bounce time, THE App SHALL show the existing refusal and ship nothing.

### Requirement 15: Rights, respect and the content screen

**User Story:** As the owner, I want borrowing to keep every promise of the shop, so that a guest record is as safe and as well credited as the host.

#### Acceptance Criteria

1. THE Guest_Spirits code SHALL take every rights decision from the Worker's responses (listing status, record detail, audio and provenance endpoints) and SHALL contain no date, year or term cutoff of its own.
2. THE Guest_Spirits code SHALL not import `src/rights/`, SHALL not edit `src/rights/` or `tests/rights/`, and SHALL not change the Worker's Gate, Policy or audio route.
3. THE App SHALL show a Guest_Record's artist, players and title as text credits only, with no artist photo, no label logo and no label name on any drawn Pad or sleeve.
4. THE App SHALL not show a record's review notes, rating reasons or a record rated `serious` or `pending` anywhere in the Guest_Picker.
5. THE App SHALL write no slur in any interface text, data, code, test, commit or note of this feature, and SHALL describe one where needed (for example "an anti-Italian slur at 0:46").
6. THE copy of the feature SHALL keep the spooky in the room and the sounds ("the spirit rose out of the record") and SHALL never describe a musician as a ghost.
7. THE App SHALL show the sentence "Public domain in the US, our reading of US law, not legal advice." in the Guest_Picker's record step.
8. THE Worker SHALL return the same refusal for a record that does not exist and for one that is not cleared, so that the picker's checks reveal nothing about hidden records, as today.

### Requirement 16: Property and example tests

**User Story:** As the owner, I want tests that prove the borrowing rules, so that a later change cannot let an uncleared record into a song.

#### Acceptance Criteria

1. A property test (P71) in `tests/app/P71-guest-picker-cleared-only.property.test.ts` SHALL check, over generated listings that mix `cleared` and `arriving` records, withheld, hidden, `serious` and `pending` records and any search text, that the Guest_Picker's offered set contains only Cleared_Listing records, never the Host_Record, equals the Cleared_Listing filtered by the search text, and is the same on a second call.
2. A Worker-level test in `tests/worker/` SHALL check, against a fixture catalog that holds a 1926 (sealed) record, a withheld record, a hidden record, and a `pending` and a `serious` record, that none appears in the listing the picker reads as `cleared`.
3. A property test (P72) in `tests/app/P72-guest-provenance-set.property.test.ts` SHALL check, over generated Projects, Songs, Track_Mutes and availability maps, that the set of records listed in the combined Provenance_File equals the Host_Record plus exactly the Guest_Records with at least one audible Pad event in the Bounce schedule, with the host first and each guest once.
4. A property test (P73) in `tests/app/P73-guest-migration-lossless.property.test.ts` SHALL check, over generated valid version 1 and version 2 Projects, that migration gives a valid version 3 Project with an empty `guests` list and every other field equal, that migrating a version 3 Project returns it unchanged, that a version 3 Project round-trips through the serialiser, and that the validator never throws on damaged input.
5. A property test (P74) in `tests/app/P74-unavailable-guest-silent.property.test.ts` SHALL check, over generated Projects and availability maps, that every Pad event whose Guest_Record is an Unavailable_Guest renders silence (no sample above 0 in its Bounce_Track), that the events of available records are equal to those with no Unavailable_Guest, and that the load of such a Project never fails.
6. THE tests SHALL use synthetic tones and noise only, and SHALL contain no real record audio, and no test SHALL reach the network.
7. THE tests SHALL use at least 100 cases per property and shared generators in `tests/app/generators.ts`.
8. THE test suite SHALL include component tests of the Borrow_Button, the Guest_Picker steps, the Guest_Pad and its Guest_Label and artist text, the Guest_Hint and the unavailable Pad, each passing the scanner of the-program Requirement 26, and SHALL leave `tests/rights/` unchanged.
9. THE test suite SHALL include unit tests that a Pad with no Guest_Ref and a Project with no guests produce Pad events, Bounce events and a Provenance_File identical to those before this spec, that a second request for a cached Guest_Spirit makes no fetch, and that no audio request is made before a Guest_Spirit is chosen.

### Requirement 17: Look v2 and accessibility

**User Story:** As a producer on any screen, I want the borrowing tools to look and work like the rest of the table, so that nothing feels bolted on.

#### Acceptance Criteria

1. THE Guest_Picker, the Borrow_Button, the Guest_Label, the Guest_Hint and the unavailable Pad SHALL read every colour, shadow, texture, type size, spacing and radius from the Design_Tokens, with no colour literal (hex, `rgb()`, `hsl()` or other function, or a named colour) in any new stylesheet or component.
2. WHERE a colour is needed that `src/app/styles/tokens.css` does not define, THE feature SHALL add the token to `tokens.css` first, and the existing scanner test SHALL pass.
3. THE Guest_Picker SHALL sit on `--surface-2` with `--line-strong` over `--ink`, use `--parchment` text, `--amber` with `--amber-ink` for primary actions and `--oxblood-text` for errors, and use `--surface-1` and `--line-brass` for the record and spirit rows.
4. THE Guest_Label SHALL use `--font-label` in capitals with `--parchment-3` on the bakelite Pad, and an unavailable Pad SHALL use `--withheld-edge`, `--withheld-text`, `--withheld-ground` and the `--tx-hatch` hatch.
5. THE feature SHALL space every margin, padding, gap, width and height as a multiple of 8 px from `--space-*`, except borders of 1 to 3 px and the 44 px touch minimum.
6. THE feature SHALL give every touch control (the Borrow_Button, search field, record rows, spirit rows, Back, Cancel, Close, Fill buttons, Slice_Markers' touch strips and Try again) a target of at least 44 x 44 px at every Viewport_Size.
7. THE feature SHALL reach every control from the keyboard in reading order, with a visible brass focus outline of 3:1 contrast, and SHALL give every icon button and every row an accessible name.
8. THE Guest_Picker SHALL report the chosen record and spirit with `aria-pressed` or `aria-selected` as fits the control, and SHALL give each crate group a heading.
9. THE feature SHALL keep every text pair at 4.5:1 contrast (3:1 for large text, icons and control boundaries) on the surface behind it, as the token tests compute.
10. WHEN `prefers-reduced-motion: reduce` is set, THE feature SHALL replace every decorative movement by a fade of at most 300 ms or no movement.
11. THE feature SHALL use only the duration tokens of the Design_Tokens and SHALL start no sound before a user action.
12. AT 360 x 780 THE Guest_Picker SHALL fit the viewport without sideways scrolling, with its lists scrolling inside the dialog, and the Mini_Player SHALL not cover any control.
13. THE copy SHALL be dry and warm, with the rights sentence of Requirement 15, criterion 7 in the plain rights voice.

### Requirement 18: Browser checks and screenshots

**User Story:** As the owner, I want the borrowing flow checked in a real browser at the three screen sizes, so that layout and keyboard faults are caught before launch.

#### Acceptance Criteria

1. `scripts/check-browser.ts` SHALL be extended to open the Check_Record on the Dev_Server at each of the Viewport_Sizes (1280 x 800, 768 x 1024, 360 x 780) with a starter loaded and check that: the Borrow_Button is visible and at least 44 x 44 px; the Guest_Picker opens by pointer and by keyboard with focus on the search field; the list shows at least one crate heading and one record; a record not Cleared_Today (a sealed record of the Dev_Server's catalog) is absent; searching narrows the list; picking a record then a spirit shows a waveform; "Fill a new bank" adds a bank whose first Pad shows its Guest_Label; the artist text shows on focus; and Escape closes the picker with focus on the Borrow_Button.
2. THE browser check SHALL record the network requests and SHALL check that no `/audio/` request for the Guest_Record is made before a spirit is chosen, and that exactly one is made after.
3. THE browser check SHALL check that a Guest_Pad plays from its Pad_Key (the Pad shows its flash state) and that the document's scroll width equals its client width at every Viewport_Size.
4. THE browser check SHALL save a Project with a guest, reload the page and check that the Guest_Label is back, and SHALL then load a version 3 fixture file whose guest is not cleared and check that the Pads read "unavailable" and the table stays usable.
5. THE browser check SHALL open the Bounce dialog, check that the US-use confirmation shows first, confirm, and check that the delivered Provenance_File names the Host_Record first and the Guest_Record after it.
6. THE browser check SHALL apply the earlier pass rules: every control in the new panels at least 44 x 44 px, no colour literal in computed inline styles, and focus visible on each control reached by Tab.
7. `scripts/look-v2-shots.ts` SHALL be extended to save, at each of the Viewport_Sizes, a screenshot of the Guest_Picker record step, the spirit step, the stretch step, a bank with Guest_Pads and the Guest_Hint, and an unavailable Pad, with the measurements and pass or fail, into `.kiro/specs/guest-spirits/checks/`.
8. THE checks SHALL leave the earlier specs' check folders unchanged and SHALL make no request to any host other than the Dev_Server's origin.
9. IF the Dev_Server is not reachable on `localhost:5173`, THEN THE task notes SHALL state that the checks did not run and why, no server SHALL be started, and the task SHALL stay open.
10. IF a single check fails, THEN THE task notes SHALL name it and the failing measurement and the task SHALL stay open.

### Requirement 19: Build, bundle and scope

**User Story:** As the owner, I want borrowing to add no weight to the first load and no new risk to the build, so that the shop stays fast and safe.

#### Acceptance Criteria

1. THE feature SHALL pass `npm run check:bundle` with the entry bundle's size unchanged for a Project with no guests, and SHALL keep the guest chunk out of the entry chunk's static imports.
2. THE feature SHALL add no npm dependency, and `npm run check:licenses` SHALL pass.
3. THE feature SHALL pass `npm run typecheck` and `npm test` with TypeScript in strict mode.
4. THE feature SHALL run every command and script in PowerShell with no bash-only syntax.
5. THE feature SHALL keep `AudioContext`, Tone, wavesurfer and the stretcher inside `src/app/engine/` and every new pure rule inside `src/app/audio/`.
6. THE feature SHALL change nothing in the audio pipeline, `pipeline/`, the Night Shift Crew app, or the D1 migrations.
7. THE feature SHALL keep every earlier test passing and SHALL update an existing test only WHERE its subject changes by this spec (the accepted `schemaVersion` values, the Pad_Slice shape and the Provenance_File of a Bounce), listing each such test in the task notes.
