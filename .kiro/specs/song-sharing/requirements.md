# Requirements Document

## Introduction

A song made at the Seance_Table lives only in its maker's browser, in the Song_Shelf (`localStorage`). Nobody else can hear it, and a first-time visitor to the shop has nothing to press play on. This spec lets a maker send a song as a link, lets anyone open that link and hear the song, and adds a small Listening_Room of songs made in the shop to the shop floor.

It has three parts:

1. **Share a song.** In Arrange, next to the Song_Shelf, a "Share this song" control sends the current Project (schema version 5) to a new route, `POST /api/songs`, and shows the link `https://gramophantom.com/#/song/<id>` with a Copy button.
2. **Listen to a shared song.** `#/song/<id>` loads the Project with `GET /api/songs/<id>` and plays it with the existing song playback, read-only. "Make your own from this" copies it to the visitor's own Song_Shelf.
3. **The Listening_Room.** A section on the shop floor lists a short, fixed list of featured shared-song ids kept in a data file in the repo, which starts empty.

Facts read from the code:

- `handleApi` in `src/worker/routes/api.ts` answers 405 with `Allow: GET` to every method but GET. Every GET loads discs, has `deps.policy` assess them for the US-wide date (`today(deps)`), and answers a refused request with `refusal()` from `src/worker/response.ts`: one fixed 404 body and header set. `tests/worker/api.test.ts` asserts that POST, PUT, PATCH, DELETE, HEAD and OPTIONS on `/api/crates`, `/api/records/...` and `/api/nothing` answer 405 with `Allow: GET`. Those tests stay valid: only `/api/songs` gains a method. `src/worker/index.ts` and `router.ts` send every `/api/*` path to `handleApi`, and `dispatch` turns a thrown error into the Refusal.
- The record route decides with `deps.policy.decideRecordPage(assessment)`, using `lookupSide` in `src/worker/routes/common.ts`. A record is shown as cleared when that decision allows it and its status is `cleared`.
- `cloudflare.config.ts` runs the Worker first for `/api/*`, so a new `/api/songs` route needs no change there. `tests/worker/config.test.ts` asserts exactly three bindings (`ASSETS`, `AUDIO`, `DB`), the run-first paths and the single cron trigger.
- `migrations/` holds only `0001_catalog.sql`. `tests/worker/apply-migrations.ts` applies every migration to the test database.
- `parseProjectText(text, expectedRecordId?)` in `src/app/audio/projectSchema.ts` is the one parser for project files. It refuses text over 1 MB (`MAX_PROJECT_BYTES`), validates schema versions 1 to 5 and returns a Project at version 5. `serializeProject` writes a fixed key order, so one Project gives one text. `src/app/audio/` is pure, so the Worker may import it.
- The Song_Shelf store is `createShelfStore` in `src/app/lib/shelfStore.ts`. `SHELF_CAP` is 12 and `SONG_NAME_MAX` is 40 (`src/app/audio/shelf.ts`). `addSong` refuses with `full` at the cap, and `createSong` writes the Song_Entry first and the Shelf_Index second.
- Song playback is `createSongPlayer` in `src/app/engine/songPlayer.ts`, driven from `SeanceTable.tsx`. The Song_Shelf panel is `SongShelf.tsx`, shown in Arrange mode.
- Routes are hash-based (`src/app/lib/route.ts`, `App.tsx`); only `#/record/<id>[/seance|/export]` exist today, and any other hash is the shop floor. Screens other than the shop floor load by dynamic import (`routeChunks`).
- The "Why it's free" card is `WhyFreeCard` on the Turntable (`#/record/<id>`), built from the record's stored evidence and the gate's rule text.
- `tests/worker/config.test.ts` fails if any file under `src/app` or `index.html` contains the text `data/catalog` or `launch-catalog`.

Free-text fields found in a Project (schema 5), checked against `validateProject`, `validateScene`, `validatePadBank`, `validatePatch`, `validateGuestEntry`, `validateSynthPart` and `validateMix`:

- Text a visitor types: the name of an embedded Patch (`patches[].patch.name`, 1 to 32 characters); the name of a Scene (`scenes[].name`, 1 to 24); the name of a Pad_Bank (`banks[].name`, 1 to 24); the label of a filled Pad (`banks[].pads[].label`, 1 to 24).
- Text copied into the file from a record: the title and artist of a Guest_Entry (`guests[].title` and `guests[].artist`, 1 to 120 each). The parser does not check them against the catalog, so a hand-made request can put any text there.
- Free-form identifier strings that the parser accepts with little or no shape check: `patches[].id` (1 to 64 characters, any text); the keys of `scenes[].lanes` (any text); `scenes[].phrase.kind` (any text); `banks[].pads[].slice.lane` (1 to 64, any text); `scenes[].parts[].patchId` (any non-empty text, must equal a factory or embedded patch id); `guests[].stems[]` (limited to `voice`, `band` or `instrument-<name>`).
- Strings that the parser already restricts to a fixed shape and so cannot carry prose: Pad_Bank ids (`b<n>`), track mute ids, Mix strip ids, the record and guest ids, and the `kind` of the intro and ending (a fixed list of kinds).
- Not part of the Project and never sent: the Shelf_Song name in the Shelf_Index and every other value in storage.

Out of scope: any change to `src/rights/` or `tests/rights/`; accounts, likes, comments, deleting or editing a shared song; sharing a record's audio or stems; reports of abuse; changes to the Project schema, to the Song_Shelf or to existing tables; changes to `cloudflare.config.ts` unless a requirement here cannot be met without it; any new runtime dependency.

Decisions, confirmed by the owner:

- The global daily cap is 200 new shared songs per UTC day (Requirement 5).
- The Featured_List holds at most 8 ids (Requirement 9).
- A shared song is withdrawn only through the Policy: when a Used_Record stops being a Cleared_Record, the song is refused. There is no separate "unpublish" (Requirement 7).

What the App generates for each Identifier_Field today, read from the code:

- Patch ids: a factory id is one of the `id` values in `FACTORY_PRESETS` (`src/app/audio/factoryPresets.ts`), all lower-case kebab-case such as `sampler-candle-stub`. A user patch id is `user-<n>`, made by `nextUserId` in `src/app/audio/patchLibrary.ts` (smallest unused positive integer `n`), also for patches that a patch-library import adds. `projectState.ts` embeds into `patches[]` whichever patch a part uses, under its own id, so an embedded id is a factory id or `user-<n>`.
- Scene lane keys: `lanesOfState` in `useScenes.ts` uses the `kind` of each table track, so a key is `voice`, `band`, `instrument-<name>` or `original`. The Reference_Lane's key is `original`, not `reference` (`reference` is only a glow-token name). The catalog's own stem-kind rule (`parseStemKind` in `src/catalog/types.ts`) limits `<name>` to 1 to 40 characters of `a-z 0-9` in hyphen-separated groups. `clean` and `dust` are Versions of the original, never table tracks.
- Phrase kinds: `scenes[].phrase.kind` is the `kind` of the lane that the phrase was chosen on (`usePhrase.ts`), so it has the same shape as a lane key.
- Pad slice lanes: `banks[].pads[].slice.lane` is the lane kind a slice was cut from (`fillBankFrom`, the chop panel and `starterBanks.ts`), so it has the same shape as a lane key. A borrowed pad's lane kind is `voice`, `band` or `instrument-<name>` (`validGuestKind`).
- Synth part `patchId`: a factory id or `user-<n>`, and the parser already requires it to match a factory or embedded patch.
- Finding: the parser accepts far more than the App generates (any text up to 64 characters for patch ids and slice lanes, any text for lane keys and phrase kinds). The allowed shapes in Requirement 4 are therefore narrower than the parser and are not the parser's checks. `guestEntry.ts` allows an instrument name of up to 52 characters; the catalog allows 40. Every real value meets the catalog shape, so Requirement 4 uses the catalog shape.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Worker**: The one Cloudflare Worker (`src/worker/`) that serves the App, the API and the audio.
- **Songs_API**: The two Worker routes added by this spec: `POST /api/songs` and `GET /api/songs/<id>`.
- **Policy**: The object passed as `deps.policy` that assesses discs and decides what may be shown, exactly as `src/worker/routes/api.ts` uses it. The Songs_API contains no rights rule of its own.
- **Refusal**: The single response built by `refusal()` in `src/worker/response.ts` (404, one fixed body and header set).
- **Cleared_Record**: A record whose Policy record-page decision, for the US-wide date given by `deps.now`, allows it and has status `cleared`.
- **Project**: A `ProjectFile` at schema version 5, as `parseProjectText` returns it.
- **Used_Records**: The Host_Record and every Guest_Record of a Project.
- **Host_Record**: The record named by `recordId` in a Project.
- **Guest_Record**: A record named by the `id` of a Guest_Entry of a Project.
- **Canonical_Text**: The text that `serializeProject` writes for a Project that `parseProjectText` accepted, after the Free_Text_Rule has been applied. It is what the Shared_Song_Store holds.
- **Song_Id**: The id of a shared song: the first 16 characters of the base64url form (alphabet `A-Z a-z 0-9 - _`) of the SHA-256 of the UTF-8 bytes of the Canonical_Text.
- **Shared_Song_Store**: The D1 tables added by migration `0002`, which hold shared songs and the counters the limits need.
- **Free_Text_Field**: A field in the first two groups of the free-text list in the Introduction: Patch names, Scene names, Pad_Bank names, Pad labels, and Guest_Entry titles and artists. The Worker always replaces its value with the Neutral_Default and never refuses a request because of it.
- **Identifier_Field**: A field in the third group of the free-text list in the Introduction: embedded and synth-part patch ids, Scene lane keys, Scene phrase kinds and Pad slice lanes. The Worker never replaces its value: it stores a value in the Identifier_Shape unchanged and refuses the request with 400 otherwise.
- **Identifier_Shape**: The allowed form of each Identifier_Field, as listed in Requirement 4 and taken from what the App generates (see the findings in the Introduction). Lane_Kind is the shape `original`, `voice`, `band` or `instrument-<name>`.
- **Neutral_Default**: A value for a Free_Text_Field that is a pure function of the Project's non-text content and, for a Guest_Entry, of the catalog. It never depends on any text a visitor typed. Examples: a Scene's letter, `Bank <letter>` for a Pad_Bank, a label derived from the Pad's slice (`sliceLabel`), an engine name and ordinal for a Patch, and the catalog's own title and performers for a Guest_Entry.
- **Free_Text_Rule**: The guarantee in Requirement 4: every Free_Text_Field of every Canonical_Text holds its Neutral_Default, computed by the one pure function that the App and the Worker share, and every Identifier_Field holds a value in its Identifier_Shape. No Canonical_Text holds any text that a visitor chose.
- **Share_Control**: The "Share this song" control in Arrange next to the Song_Shelf.
- **Song_Page**: The screen at `#/song/<id>`.
- **Listening_Room**: The section of the shop floor that lists featured shared songs.
- **Featured_List**: The data file in the repo that holds the Listening_Room's song ids.
- **Visitor_Key**: A salted hash of the client IP address, used only to count a visitor's shares. The IP address itself is never stored or logged.
- **Song_Shelf**, **Shelf_Song**, **Active_Song**, **Seance_Table**, **Mini_Player**, **Live_Region**: As defined in the song-shelf spec and the existing App.
- **Why_Free_Card**: The "Why it's free" card on the Turntable.
- **Tokens**: The values in `src/app/styles/tokens.css`, the single source of every colour, size and time in the App.

## Requirements

### Requirement 1: Share a song

**User Story:** As a maker, I want to send my current song as a link, so that someone else can hear it.

#### Acceptance Criteria

1. WHILE the Seance_Table is in Arrange mode, THE Share_Control SHALL appear next to the Song_Shelf with the visible name "Share this song".
2. WHEN the maker activates the Share_Control, THE App SHALL send one `POST /api/songs` request with `Content-Type: application/json` whose body is the serialized current Project and nothing else.
3. THE App SHALL send no audio, no Shelf_Song name, no Shelf_Index and no other value from storage in any Songs_API request.
4. WHILE a share request is in flight, THE Share_Control SHALL be disabled and SHALL tell the maker, in text, that it is sending.
5. WHEN the Songs_API answers with a Song_Id, THE App SHALL show the link `https://gramophantom.com/#/song/<Song_Id>` as selectable text next to a Copy button.
6. WHEN the maker activates the Copy button, THE App SHALL copy the link to the clipboard and announce "Link copied" in the Live_Region.
7. IF the clipboard cannot be written, THEN THE App SHALL leave the link selected and say "Copy the link by hand".
8. IF the Songs_API answers 429, THEN THE App SHALL say "Too many songs have been shared just now. Try again later."
9. IF the Songs_API answers with any other failure, or the request cannot be made, THEN THE App SHALL say "This song can't be shared right now." and keep the Share_Control available.

### Requirement 2: Accept a shared song (POST)

**User Story:** As the shop owner, I want the Worker to accept only well-formed songs that use free records, so that the shop publishes nothing it should not.

#### Acceptance Criteria

1. WHEN a `POST /api/songs` request is received, THE Worker SHALL accept it only if its `Content-Type` media type is `application/json`, and otherwise SHALL answer 415 with a short plain message.
2. WHEN a `POST /api/songs` request is received, THE Worker SHALL read the body without buffering more than 262144 bytes (256 KB) and SHALL answer 413 with a short plain message when the body is larger.
3. WHEN a body within the cap is read, THE Worker SHALL validate it with `parseProjectText`, the same parser the App uses for project files, and SHALL answer 400 with a short plain message when it refuses.
4. IF the Canonical_Text is larger than 262144 bytes, THEN THE Worker SHALL answer 413 with a short plain message.
5. WHEN the Project is valid, THE Worker SHALL check every Used_Record with `deps.policy`, using the lookup and the record-page decision that `src/worker/routes/api.ts` uses, for the US-wide date given by `deps.now`.
6. IF any Used_Record is not a Cleared_Record, THEN THE Worker SHALL answer with the Refusal and store nothing.
7. WHEN every Used_Record is a Cleared_Record, THE Worker SHALL store the Canonical_Text, not the raw request body, under the Song_Id.
8. WHEN a song is stored, THE Worker SHALL answer 201 with a JSON body that holds the Song_Id.
9. WHEN the Canonical_Text of a valid song is already stored, THE Worker SHALL answer 200 with the same Song_Id, SHALL add no row and SHALL leave the stored text unchanged.
10. THE Worker SHALL answer every method on `/api/songs` other than POST, and every method on `/api/songs/<id>` other than GET, with 405, an `Allow` header naming the allowed method and `Cache-Control: no-store`.
11. THE Worker SHALL keep every other path under `/api/` read-only, so that POST, PUT, PATCH, DELETE, HEAD and OPTIONS on those paths still answer 405 with `Allow: GET`.
12. THE Worker SHALL not write the request body, the client IP address, or any Project text to a log.
13. IF D1 or the Policy throws while handling a request, THEN THE Worker SHALL answer with the Refusal.

### Requirement 3: The song id

**User Story:** As a maker, I want sharing the same song twice to give the same link, so that links stay stable and the shop stores no duplicates.

#### Acceptance Criteria

1. THE Worker SHALL derive the Song_Id from the Canonical_Text alone: the first 16 characters of the base64url form of its SHA-256.
2. THE Worker SHALL give the same Song_Id to two requests whose Canonical_Texts are equal.
3. THE Worker SHALL give different Song_Ids to two Canonical_Texts that differ.
4. THE Worker SHALL produce Canonical_Text that `parseProjectText` accepts and that `serializeProject` writes back byte for byte (a round trip: parse, serialize, parse, serialize gives equal text).
5. THE Worker SHALL produce Song_Ids made only of the characters `A-Z a-z 0-9 - _`, so a Song_Id is safe in a URL path and a hash.

### Requirement 4: No text from one visitor reaches another

**User Story:** As a visitor, I want a shared song to carry no words typed by someone else, so that nothing offensive or private can reach me through the shop.

#### Acceptance Criteria

1. THE Worker SHALL store, in every Free_Text_Field of the Canonical_Text, the Neutral_Default for that field and no other text, whatever text the request carried in that field.
2. THE Worker SHALL store, in every Identifier_Field of the Canonical_Text, the value the request carried, and only when that value is in the Identifier_Shape of that field, so that no Identifier_Field can carry prose.
3. WHEN a request carries text in a Free_Text_Field, THE Worker SHALL replace the text with the Neutral_Default, using the same pure function as the App, and SHALL not answer 400 because of that text.
4. IF a request carries an Identifier_Field whose value is not in its Identifier_Shape, THEN THE Worker SHALL answer 400 with a short plain message that names no value, and SHALL store nothing.
5. THE Identifier_Shape of each Identifier_Field SHALL be the shape that the App generates today, so that the Worker refuses no song that a real user made. The shapes are:
   - patch id (`patches[].id` and `scenes[].parts[].patchId`): the `id` of an entry of `FACTORY_PRESETS`, or `user-<n>` where `<n>` is a positive integer written without leading zeros;
   - Scene lane key (the keys of `scenes[].lanes`): a Lane_Kind;
   - phrase kind (`scenes[].phrase.kind`): a Lane_Kind;
   - Pad slice lane (`banks[].pads[].slice.lane`): a Lane_Kind;
   - Lane_Kind: `original`, `voice`, `band`, or `instrument-<name>` where `<name>` is 1 to 40 characters of `a-z` and `0-9` in groups joined by single hyphens.
6. WHERE a synth part names a patch, THE Worker SHALL also keep the existing check that the part's `patchId` is a factory id or the id of an embedded patch, so that the Identifier_Shape never loosens that check.
7. WHEN the App prepares a share, THE App SHALL replace every Free_Text_Field of the Project it sends with its Neutral_Default, using one pure function that the Worker also uses, and SHALL leave every Identifier_Field unchanged.
8. THE Worker SHALL take the title and artist of every Guest_Entry from the catalog record, and SHALL not store the title or artist that the request carried.
9. THE Songs_API SHALL carry no name for a shared song.
10. THE Song_Page SHALL show a shared song only as "A song from <record title>", where the record title comes from the Host_Record's catalog entry.
11. WHEN the Neutral_Default of a field is computed twice for the same Project, THE Worker SHALL return equal values, whatever text the field held before.

### Requirement 5: Abuse limits

**User Story:** As the shop owner, I want the first write route to be hard to abuse, so that the shop's storage and budget are safe.

#### Acceptance Criteria

1. THE Worker SHALL derive the Visitor_Key as a salted hash of the client IP address and SHALL store, log and return no IP address.
2. THE Worker SHALL need no new Worker binding for the salt or the counters, so that the bindings in `cloudflare.config.ts` stay `ASSETS`, `AUDIO` and `DB`.
3. WHEN a `POST /api/songs` request with a JSON content type is received, THE Worker SHALL count it against its Visitor_Key for the current hour before reading the body.
4. IF a Visitor_Key has made 20 counted requests in the current hour, THEN THE Worker SHALL answer the 21st and later requests of that hour with 429, a `Retry-After` header and a short plain message.
5. WHEN a request would store a new song, THE Worker SHALL count it against the global daily cap of 200 new songs per UTC day.
6. IF the global daily cap is reached, THEN THE Worker SHALL answer a request that would store a new song with 429, a `Retry-After` header and a short plain message, and SHALL still answer a request for an already stored song with that song's Song_Id.
7. THE Worker SHALL delete limit counters older than the window they count, so that no Visitor_Key outlives its hour.
8. WHEN a request is over a limit, THE Worker SHALL read no more than the headers and SHALL not parse the body.
9. THE Worker SHALL make the limits a pure function of the counters and `deps.now`, so that a test with a fixed clock can reproduce each limit.

### Requirement 6: Storage

**User Story:** As the shop owner, I want shared songs in their own tables, so that the catalog stays untouched.

#### Acceptance Criteria

1. THE Shared_Song_Store SHALL be created by a new migration `migrations/0002_<name>.sql`, applied by the same migration runner as `0001_catalog.sql`.
2. THE migration SHALL create a table of shared songs that holds the Song_Id, the Canonical_Text and the UTC time of storage, with a CHECK that limits the Song_Id to the Song_Id alphabet and length and the Canonical_Text to 262144 bytes.
3. THE migration SHALL create the tables the limits need, which hold only Visitor_Keys, window starts and counts.
4. THE migration SHALL change no existing table, index or row.
5. WHEN `tests/worker/apply-migrations.ts` runs, THE Worker's test database SHALL contain the new tables.

### Requirement 7: Read a shared song (GET)

**User Story:** As a visitor, I want a shared song to load only while its records are free, so that a withdrawn record stops being heard everywhere.

#### Acceptance Criteria

1. WHEN a `GET /api/songs/<id>` request is received, THE Worker SHALL check that the id has the Song_Id shape and answer anything else with the Refusal.
2. WHEN the id has the Song_Id shape, THE Worker SHALL load the stored Canonical_Text and, on every request, check every Used_Record of it with `deps.policy` exactly as in Requirement 2.5, for the US-wide date given by `deps.now`.
3. IF the song is unknown, OR a Used_Record is not a Cleared_Record, OR the stored text no longer passes `parseProjectText`, THEN THE Worker SHALL answer with the Refusal, and the Refusal SHALL be byte-identical to the Refusal that the other routes send.
4. WHEN every Used_Record is a Cleared_Record, THE Worker SHALL answer 200 with a JSON body that holds the Song_Id and the Project parsed from the stored text.
5. WHEN the song is served, THE Worker SHALL send `Cache-Control: public` with a `max-age` of at most 60 seconds, and an `ETag` that is a function of the Song_Id.
6. WHEN a request carries an `If-None-Match` equal to the `ETag` and every Used_Record is still a Cleared_Record, THE Worker SHALL answer 304.
7. WHEN a Used_Record has been withdrawn since the song was stored, THE Worker SHALL answer the Refusal to the next request that reaches the Worker, whatever has been cached by the Worker itself.

### Requirement 8: Listen to a shared song

**User Story:** As a visitor, I want to open a link and hear the song, so that I can judge it without making an account or a song of my own.

#### Acceptance Criteria

1. THE App SHALL treat the hash `#/song/<id>` as the Song_Page route when `<id>` has the Song_Id shape, and SHALL treat any other hash that begins `#/song/` as the shop floor.
2. WHEN the Song_Page opens, THE App SHALL load the song with `GET /api/songs/<id>` and the Host_Record and each Guest_Record with the existing record route.
3. WHILE the song loads, THE Song_Page SHALL show a loading sentence in text.
4. IF the song or any of its records is refused or cannot be loaded, THEN THE Song_Page SHALL say "This song isn't available." with a link to the shop floor, and SHALL not say which record or why.
5. WHEN the song has loaded, THE Song_Page SHALL show the heading "A song from <Host_Record title>", the Host_Record's performers and year, and the archive credit and link that the Host_Record's response carries.
6. WHEN the song has loaded, THE Song_Page SHALL show, for the Host_Record and for every Guest_Record, a "Why it's free" link to that record's Turntable (`#/record/<id>`), where the Why_Free_Card is shown.
7. THE Song_Page SHALL play the shared Project with the existing song playback (`createSongPlayer`) and SHALL offer Play and Stop controls.
8. THE Song_Page SHALL start no audio and create no AudioContext, however it is built, until the visitor presses Play.
9. THE Song_Page SHALL be read-only: it SHALL show no control that edits the Project, and it SHALL write nothing to the visitor's storage before the visitor activates "Make your own from this".
10. WHERE the Song_Page reuses the Seance_Table's existing loading and playback (the stems, the guest stems, the patches, the mix, and the intro and ending) instead of a second copy, or shows a read-only listening mode of the existing Seance_Table screen, THE Song_Page SHALL meet criteria 8 and 9 and SHALL show no editing control of the Seance_Table.
11. WHEN the visitor activates "Make your own from this", THE App SHALL add the Project as a new Shelf_Song of the Host_Record through the existing shelf store, with a fixed neutral name, and SHALL make it the Active_Song.
12. WHEN "Make your own from this" has added the song, THE App SHALL open the Seance_Table for the Host_Record (`#/record/<Host_Record id>/seance`) on that song.
13. IF the visitor's Song_Shelf for the Host_Record is at its cap (`SHELF_CAP`), THEN THE App SHALL add nothing and say "The shelf is full. Delete a song to make room."
14. IF the shelf store cannot write, THEN THE App SHALL say "This browser would not save the song." and add nothing.

### Requirement 9: The Listening_Room

**User Story:** As a first-time visitor, I want a few finished songs on the shop floor, so that I have something to press play on.

#### Acceptance Criteria

1. THE Featured_List SHALL be a data file in the repo that holds an array of at most 8 Song_Ids and is empty at first, so Nick can add the ids.
2. THE Featured_List SHALL live outside `data/catalog` and outside any path or text that `tests/worker/config.test.ts` forbids in `src/app`.
3. THE App SHALL build the Listening_Room from the Featured_List and from nothing else, in the order of the list.
4. IF the Featured_List is empty, THEN THE shop floor SHALL not render the Listening_Room section, its heading or any space reserved for it.
5. WHEN the Featured_List is not empty, THE Listening_Room SHALL show one entry for each id whose song and Host_Record load, and no entry for any id that is refused or fails.
6. IF no entry of a non-empty Featured_List loads, THEN THE shop floor SHALL not render the Listening_Room section.
7. THE Listening_Room entry SHALL show the Host_Record's sleeve as the shop floor draws it, and the words "Made in the shop from <Host_Record title>".
8. THE Listening_Room entry SHALL be a link to `#/song/<Song_Id>`.
9. THE App SHALL not use the Listening_Room entry to add, edit or delete a song.

### Requirement 10: Look, phones and keyboard

**User Story:** As a visitor on any device, I want the new screens to look like the rest of the shop and work from a phone or the keyboard.

#### Acceptance Criteria

1. THE Share_Control, the link and Copy button, the Song_Page and the Listening_Room SHALL use only Tokens for colour, spacing, type and motion, and SHALL contain no colour literal.
2. THE Share_Control, Copy button, Play, Stop, "Make your own from this" and each "Why it's free" link SHALL be at least 44 by 44 px.
3. THE Song_Page and the Listening_Room SHALL show no horizontal scroll at 360, 768 and 1280 px viewport width, and SHALL leave `--miniplayer-h` free at the bottom.
4. THE Share_Control, Copy button, Song_Page controls and Listening_Room entries SHALL be reachable and operable from the keyboard alone, each with a visible focus.
5. WHEN the Song_Page opens, THE App SHALL move focus to the Song_Page, as it does for other screens.
6. THE Song_Page SHALL show every status or error as text in the Live_Region and not by colour alone.
7. THE Song_Page and the Listening_Room SHALL carry no photo of a person and no label name or logo, and SHALL name performers only as credits.
8. WHERE `prefers-reduced-motion: reduce` is set, THE Song_Page and the Listening_Room SHALL show no movement other than a fade of at most `--dur-fade`.

### Requirement 11: Tests

**User Story:** As the shop owner, I want the rules in this spec enforced by tests, so that a later change cannot break them unseen.

#### Acceptance Criteria

1. THE test suite SHALL include a property test (fast-check) that two Projects with equal Canonical_Text give equal Song_Ids, and that two with different Canonical_Text give different Song_Ids.
2. THE test suite SHALL include a property test that parse, serialize, parse, serialize of the Canonical_Text gives equal text.
3. THE test suite SHALL include a property test, with a stand-in Policy and a fixed clock, that for any set of Used_Records `POST /api/songs` stores a song if and only if every Used_Record is a Cleared_Record, and answers the Refusal otherwise.
4. THE test suite SHALL include a property test, with a stand-in Policy and a fixed clock, that for any stored song `GET /api/songs/<id>` answers 200 if and only if every Used_Record is a Cleared_Record, and that the refusal is byte-identical to `refusal()` (compared with `expectRefusal`).
5. THE test suite SHALL include a property test that for any Project, whatever its Free_Text_Fields hold, every Free_Text_Field of the Canonical_Text holds its Neutral_Default and no request is refused because of Free_Text_Field text, and that any Project with an Identifier_Field outside its Identifier_Shape is refused with 400 and stores nothing, while one whose Identifier_Fields are all in shape keeps them unchanged.
6. THE test suite SHALL include a test that songs built by the existing starters ("Summon a starter" and "Write another take") on a few records, with and without embedded user patches and guest stems, pass the Identifier_Field check unchanged and are accepted by the Worker.
7. THE test suite SHALL include property tests that any body over 262144 bytes is refused with 413 without reading more than the cap, and that the 21st request of one Visitor_Key in one hour, and the 201st new song of one UTC day, answer 429, each under a fixed clock.
8. THE test suite SHALL include Worker route tests in `tests/worker`, in the style of the existing ones, for a stored song, a repeated song, a wrong content type, a bad Project, an uncleared record, a withdrawn record, each limit, caching headers and 304, the 405 answers, and that the existing routes still answer 405 to POST.
9. THE test suite SHALL include a test that a request and a log line hold no IP address and no Project text, and that no table holds an IP address.
10. THE test suite SHALL include a test that the Listening_Room renders nothing when the Featured_List is empty.
11. THE test suite SHALL include a test of the Song_Page route parsing, "Make your own from this" at and below the shelf cap, and the Share_Control's request body (the Project only).
12. THE test suite SHALL include a test that every colour, spacing and touch-target rule in Requirement 10 holds for the new styles, using the existing token and layout checks.
13. WHEN `npm test` and `npm run typecheck` are run, THE project SHALL pass both, with `tests/worker/config.test.ts` unchanged and passing, and with no file changed under `src/rights/` or `tests/rights/`.
