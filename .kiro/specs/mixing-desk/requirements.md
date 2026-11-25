# Requirements Document

## Introduction

Today a song plays and bounces every Track at a fixed level. The only processing after the sources is the attenuate-only peak guard (`peakGuard` in `src/app/audio/level.ts`, used by `wavOf` in `src/app/engine/bounce.ts`). There is no level, pan or reverb per Track. Track_Mute exists, per Section, and stays as it is.

This spec adds the Mixing_Desk: a "Mix" panel in the Program view where a producer sets a level, a pan and a Room_Send on every Track of the Active_Song, mutes and solos Tracks, picks one Room for the whole song, and sets a master level. The same Mix drives the live graph and every Bounce, through the same pure functions, so what the producer hears is what the WAV holds.

Facts read from the code and the earlier specs:

- The Project_File is at schema version 3 (`PROJECT_SCHEMA_VERSION` in `src/app/audio/projectSchema.ts`). Its migrations live in `src/app/audio/projectMigrate.ts`. This spec makes it version 4.
- A Shelf_Song is one Project_File, and the Active_Song is the Shelf_Song the Seance_Table edits (song-shelf). The Mix is part of that Project_File, so every Shelf_Song has its own Mix.
- The full Bounce and every Stem_Bounce file are mono today (`getChannelData(0)` in `renderSamples`, then `wavOf` and `peakGuard` over one `Float32Array`). A pan needs two channels, so this spec makes a Bounce stereo only when the Mix needs it (Requirement 7).
- The full Bounce renders through the master chain. Each Stem_Bounce file is a plain sum with no master chain (`RenderOptions.chain`). The guest-spirits spec lists a Guest_Record in the Provenance_File only when at least one of its Pad hits is audible, and always lists the Host_Record first.
- The highest property number in use is P98 (song-shelf). This spec numbers its properties from P99.
- The pan of a mono source through the Web Audio `StereoPannerNode` gives each side a gain of about 0.707 at the centre. Today's live graph has no panner, so a centred Track plays at a gain of 1 on both sides. The Pan_Law below keeps that.

Out of scope: any change to `src/rights/`, `tests/rights/`, the Worker, the Gate, or what is cleared, refused or exported; per-Section automation of level, pan or send; send effects other than the three Rooms; EQ, compression or limiting per Track; a master limiter beyond the existing master chain and the peak guard; sharing of Mixes between Shelf_Songs; new runtime dependencies; audio files for the Rooms.

This is our reading of US law, not legal advice. The Mixing_Desk adds no rights logic.

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Seance_Table**, **Program_View**, **Mode**, **Live_Region**, **Mini_Player**, **Transport_Bar**, **Bounce**, **Provenance_File**, **Export_Offer**, **Scene**, **Section**, **Song**, **Pad_Bank**, **Synth_Part**, **Lane**, **Reference_Lane**, **Greyed_Lane**, **Viewport_Sizes**, **Dev_Server**, **Check_Record**, **Project**, **Project_File**, **Store**: As defined in the song-builder, the-program, guest-spirits, song-shelf and first-visit specs.
- **Track**, **Track_Id**, **Track_Mute**, **Stem_Bounce**, **Bounce_Track**, **Zip_Writer**, **Knob**, **Design_Tokens**: As defined in the-program spec.
- **Guest_Record**, **Guest_Entry**, **Audible_Record**, **Host_Record**, **Unavailable_Guest**: As defined in the guest-spirits spec.
- **Active_Song**, **Shelf_Song**, **Song_Shelf**, **Legacy_Starter**, **Entry_Budget**, **Seance_Chunk**: As defined in the song-shelf spec.
- **Engine**: The code under `src/app/engine/`. It is the only place that touches `AudioContext`.
- **Audio_Modules**: The pure TypeScript modules under `src/app/audio/`: no `AudioContext`, no DOM, no I/O, no clock.
- **Mixing_Desk**: The whole feature: the Mix, its pure functions, its Engine nodes and the Mix_Panel.
- **Mix**: The stored value that holds the Mix_Strips, the Master_Strip and the Room_Choice of one Active_Song.
- **Mix_Track_Id**: A Track_Id, or `guest:<record id>` for a Guest_Record's Pads. A Guest_Pad's hits go through its Guest_Record's strip only, and a host Pad's hits go through its Pad_Bank's strip.
- **Mix_Strip**: The settings of one Mix_Track_Id: Level, Pan, Room_Send, Strip_Mute and Strip_Solo.
- **Default_Strip**: A Mix_Strip with Level 0 dB, Pan 0, Room_Send 0, Strip_Mute off and Strip_Solo off.
- **Default_Mix**: A Mix whose every Mix_Strip is a Default_Strip, whose Master_Level is 0 dB and whose Room_Choice is `off`.
- **Level**: A Mix_Strip's gain in dB, from minus infinity to +6 dB, 0 dB by default. The stored form is JSON-safe and is fixed in the design.
- **Level_Floor**: The lowest finite Level on the fader, -60 dB. One step below it is minus infinity (silence), shown as "-inf".
- **Pan**: A whole number from -100 (full left) to 100 (full right), 0 by default.
- **Room_Send**: A whole percent from 0 to 100, 0 by default: how much of the strip, after its Level, goes to the Room.
- **Strip_Mute**: A Mix_Strip flag that silences the Track for the whole Song. It is separate from the per-Section Track_Mute.
- **Strip_Solo**: A Mix_Strip flag. WHILE any Mix_Strip has Strip_Solo on, every Track with Strip_Solo off is silent.
- **Silent_Strip**: A Mix_Strip that makes no sound: Strip_Mute on, or Level minus infinity, or Strip_Solo off while another Mix_Strip has Strip_Solo on.
- **Master_Strip**: The strip that holds the Master_Level and the Room_Choice.
- **Master_Level**: The gain in dB of the sum of all strips and the Room return, from minus infinity to +6 dB, 0 dB by default. It is applied before the existing master chain.
- **Room**: One of three reverbs: `parlour` (small, short), `dance-hall` (medium) and `picture-palace` (large). Shown as "Parlour", "Dance hall" and "Picture palace".
- **Room_Choice**: `off`, `parlour`, `dance-hall` or `picture-palace`. One for the whole Mix. `off` is the default.
- **Room_Impulse**: The stereo impulse response of a Room, generated in code from a seeded PRNG by a pure function.
- **Pan_Law**: The pure function from Pan to the left and right gains.
- **Mix_Params**: The pure result of resolving a Mix for a list of Mix_Track_Ids: for each, the linear gain, the left and right pan gains and the Room_Send gain; plus the Master_Level gain, the Room_Choice and the set of Silent_Strips. Both the Engine's live graph and the offline render read it.
- **Mix_Panel**: The "Mix" panel of the Program_View.
- **Peak_Meter**: The level indicator on a strip that reads an `AnalyserNode` while the Song plays.
- **Dry_Stems**: The Stem_Bounce option that renders each file without Level, Pan and Room_Send.
- **Frozen_Reference**: A test-only copy of the Bounce and Stem_Bounce path as it is before this spec, kept under `tests/` and never edited, used to check the Default_Mix.
- **Checks_Folder**: `.kiro/specs/mixing-desk/checks/`.

## Requirements

### Requirement 1: The Mix panel and its strips

**User Story:** As a producer, I want one strip for every Track of my song on a desk, so that I can balance the whole song in one place.

#### Acceptance Criteria

1. WHILE the Mode is Arrange, THE Program_View SHALL show the Mix_Panel, titled "Mix", at a position in the Program_View's order that the design fixes, below the Song_Shelf.
2. WHILE the Mode is not Arrange, THE Program_View SHALL not show the Mix_Panel.
3. THE Mix_Panel SHALL show one Mix_Strip for each Track the Program shows for the Active_Song (each spirit Lane, the Reference_Lane, the drums, each Pad_Bank and each Synth_Part slot in use) and one Mix_Strip for each Guest_Entry of the Active_Song, in the Program's row order with the guest strips after the Pad_Banks, and SHALL show no strip for the Transitions_Track.
4. THE Mix_Panel SHALL name each strip with the same text the Program uses for that Track, and SHALL name a guest strip with the Guest_Record's short title as text, with no artist photo and no label logo.
5. THE Mix_Panel SHALL show on each strip its Level, Pan, Room_Send, Strip_Mute, Strip_Solo and Peak_Meter, and SHALL show the Master_Strip after the last strip.
6. WHEN the Active_Song gains or loses a Track (a Pad_Bank added or deleted, a Synth_Part slot used or cleared, a Guest_Entry added or removed), THE Mix_Panel SHALL add or remove that strip within the same render as the Program's row change, and SHALL keep the settings of every other strip.
7. WHEN the existing Undo restores a removed Track, THE Mix_Panel SHALL show its strip with the settings it had when the Track was removed.
8. WHEN the user switches the Active_Song, THE Mix_Panel SHALL show the Mix of the new Active_Song within the same render as the switch, and SHALL show no setting of the previous Active_Song.
9. IF a Track is a Greyed_Lane, THEN THE Mix_Panel SHALL show its strip as a greyed hatched strip with no controls that states "didn't come through cleanly" in text, and SHALL show no review note.
10. WHEN the user completes a gesture on a strip or the Master_Strip (a drag release, a key run that ends under Requirement 13 criterion 8, a typed value confirmed with Enter, or a toggle press), THE Mix_Panel SHALL state the change in the Live_Region within 1000 ms (for example "Voice level minus 3.5 decibels"), and SHALL make no Live_Region statement for the steps within a drag.
11. IF the Active_Song has no Track to mix, THEN THE Mix_Panel SHALL show only the Master_Strip and a line of text saying there are no tracks to mix yet.

### Requirement 2: Level, pan, room send, mute and solo

**User Story:** As a producer, I want a fader, a pan, a room send, a mute and a solo on every strip, so that I can set each Track's place in the song.

#### Acceptance Criteria

1. THE Mix_Strip SHALL hold a Level from minus infinity to +6 dB, with 0 dB as the default, shown in dB with one decimal place (for example "-3.5 dB") and shown as "-inf" at minus infinity.
2. THE Level fader SHALL move in steps of 0.5 dB from the Level_Floor (-60 dB) to +6 dB, with one further stop below the Level_Floor at minus infinity, so that the fader has 134 stops in total (133 finite stops and minus infinity).
3. THE Mix_Strip SHALL hold a Pan, a whole number from -100 to 100 with 0 as the default, shown as "C" at 0, as "L" followed by the absolute value below 0 and as "R" followed by the number above 0 (for example "L 40", "R 100").
4. THE Mix_Strip SHALL hold a Room_Send, a whole percent from 0 to 100 with 0 as the default, shown as the number followed by "%" (for example "30%").
5. THE Mix_Strip SHALL hold Strip_Mute and Strip_Solo as two toggle buttons that each report their pressed state, both off by default.
6. WHEN the user sets a numeric value outside a control's range, THE Mixing_Desk SHALL clamp it to the nearest end of the range, and WHEN a typed value is not a number (empty, text, NaN or infinity typed as a numeral), THE Mixing_Desk SHALL leave the stored value unchanged and show the control's current value again.
7. WHEN the user types a value into a control's number field and confirms it, THE Mixing_Desk SHALL round it to the nearest step of that control (0.5 dB for Level, 1 for Pan and for Room_Send), with a tie rounding away from zero, and SHALL store and show the rounded value.
8. WHEN the user types "-inf" or "-infinity" (in any letter case) into a Level or Master_Level number field, THE Mixing_Desk SHALL set that Level to minus infinity.
9. THE Mixing_Desk SHALL apply the Room_Send after the Level, so that a Room_Send's wet signal follows the fader and a strip at minus infinity sends nothing to the Room.
10. WHILE the Room_Choice is `off`, THE Mix_Panel SHALL keep each strip's Room_Send editable and stored, SHALL show "Room is off" as text beside the sends, and THE Mix_Params SHALL give every Room_Send no effect on the output.
11. WHILE any Mix_Strip has Strip_Solo on, THE Mix_Panel SHALL mark every strip that has Strip_Solo off as silenced by solo with the words "silenced by solo" in text, and not by colour alone.
12. WHILE no Mix_Strip has Strip_Solo on, THE Mixing_Desk SHALL silence no strip by solo.
13. THE Mixing_Desk SHALL treat a Silent_Strip as producing no sound in the live graph and in every Bounce, whatever its Level, Pan and Room_Send, and SHALL keep those stored settings unchanged.
14. WHEN the user presses "Reset strip" on a strip, THE Mixing_Desk SHALL set that strip's Level, Pan, Room_Send, Strip_Mute and Strip_Solo to the Default_Strip values and SHALL leave every other strip and the Master_Strip unchanged.
15. WHEN the user presses "Reset the desk" and confirms through the existing confirmation pattern, THE Mixing_Desk SHALL set the Mix to the Default_Mix, and IF the user cancels the confirmation, THEN THE Mixing_Desk SHALL leave the Mix unchanged.
16. WHEN a Reset strip or Reset the desk completes, THE Mixing_Desk SHALL count it as one completed gesture for the save and for the single-level Undo of Requirement 9.

### Requirement 3: The master strip

**User Story:** As a producer, I want a master level and a room choice for the whole song, so that I can set the overall volume and the space everything sits in.

#### Acceptance Criteria

1. THE Master_Strip SHALL hold a Master_Level from minus infinity to +6 dB, 0 dB by default, shown in dB with one decimal place (for example "-3.5 dB") and shown as "-inf" at minus infinity, and SHALL move in steps of 0.5 dB from the Level_Floor to +6 dB with one further stop below the Level_Floor at minus infinity.
2. WHEN the user sets a Master_Level outside its range or types a value into its number field, THE Mixing_Desk SHALL clamp and round the value as Requirement 2, criteria 6 and 7 state for a strip's Level.
3. THE Master_Strip SHALL hold the Room_Choice as one control that offers, in this order, "Off", "Parlour", "Dance hall" and "Picture palace", with "Off" as the default, and SHALL show the chosen Room's name as text.
4. THE Mixing_Desk SHALL apply the Master_Level gain from the Mix_Params to the sum of every strip's dry signal and the Room return, before the existing master chain and the peak guard, in the live graph and in every Bounce.
5. IF the Master_Level is minus infinity, THEN THE Mixing_Desk SHALL make the live output and every full Bounce sample equal to 0, and SHALL leave each Stem_Bounce file unchanged, because a Stem_Bounce applies no Master_Level (Requirement 8, criterion 5).
6. THE Mixing_Desk SHALL keep the Transport_Bar's volume control and the Master_Level independent: changing one SHALL change neither the other's stored value nor its displayed value, and the Transport_Bar's volume SHALL keep its current range, display and effect.
7. WHEN the Room_Choice changes while the Song plays, THE Engine SHALL crossfade the outgoing Room return to silence and the incoming Room return up from silence over 50 ms, SHALL leave the dry signal and the transport position unchanged, and SHALL keep the Song playing with no gap in playback.
8. WHEN the Room_Choice changes to `off` while the Song plays, THE Engine SHALL remove the Room return after the 50 ms crossfade has ended.
9. WHEN the user changes the Master_Level while the Song plays, THE Engine SHALL move the master gain to the new Mix_Params value within 30 ms, as Requirement 5, criterion 7 states.
10. THE Master_Strip SHALL show a Peak_Meter of the master sum after the Master_Level and before the master chain, with the bar, the value in dB as text and the "over" mark of Requirement 11, criterion 9, and SHALL follow the frame and stop rules of Requirement 11, criteria 2 to 6.

### Requirement 4: The three rooms

**User Story:** As a producer, I want three rooms that suit 1920s records, so that I can put a track in a small parlour or a big picture palace.

#### Acceptance Criteria

1. THE Audio_Modules SHALL provide a pure function `roomImpulse(room, sampleRate)` that returns a stereo Room_Impulse for `parlour`, `dance-hall` and `picture-palace`, generated from a seeded PRNG with a seed fixed per Room and per channel, for each sample rate in the supported set of 44100 Hz and 48000 Hz.
2. THE Room_Impulse SHALL be identical, sample for sample, on every call with the same Room and sample rate, in the live graph and in the offline render.
3. THE Mixing_Desk SHALL use no audio file, no download and no new dependency to make a Room_Impulse.
4. THE Room_Impulse SHALL be finite in every sample, SHALL have an energy in its last 5 percent of length that is at least 60 dB below its total energy, and SHALL have left and right channels that differ in at least one sample.
5. THE Room_Impulse of `parlour`, `dance-hall` and `picture-palace` SHALL have strictly increasing lengths and strictly increasing decay times (the time for the energy to fall by 60 dB), with the design fixing the numbers (a Parlour tail under 1 second and a Picture palace tail over 2 seconds, and a length of at most 6 seconds for every Room) and the reason for each.
6. THE Room_Impulse SHALL be normalised so that its total energy, summed over both channels, is the same for the three Rooms within 1e-6 relative difference, so that changing the Room changes the space and not the volume.
7. WHEN a Room_Impulse is first needed for a Room and sample rate, THE Engine SHALL generate it once and SHALL reuse it for every later switch to that Room at that sample rate, without generating it again.
8. WHEN a Room_Impulse is generated for 48000 Hz, THE Audio_Modules SHALL finish within 250 ms for the longest Room on the reference machine the Check_Record names.
9. WHERE the Room_Choice is not `off`, THE Room SHALL be a convolution reverb whose input is the sum of every strip's Room_Send signal and whose output is added to the mix as the Room return at a gain of 1.
10. WHERE the Room_Choice is `off`, THE Engine SHALL create no convolver node and THE offline render SHALL add no Room return.
11. IF `roomImpulse` is called with a Room outside `parlour`, `dance-hall` and `picture-palace`, or with a sample rate outside the supported set, THEN THE Audio_Modules SHALL throw an error that names the invalid argument, and THE Engine SHALL keep the previous Room_Choice and SHALL keep the Song playing.

### Requirement 5: One mix, two paths

**User Story:** As a producer, I want the live sound and the bounce to come from the same mix, so that the file sounds like what I heard.

#### Acceptance Criteria

1. THE Audio_Modules SHALL provide a pure function that resolves a Mix and a list of Mix_Track_Ids into Mix_Params, and THE Engine's live graph and the offline render SHALL both read their gains, pans, Room_Send gains, Master_Level gain, Room_Choice and Silent_Strips only from the Mix_Params.
2. THE Audio_Modules SHALL provide the Pan_Law as one pure function from Pan to a left gain and a right gain, and THE live graph and the offline render SHALL both use it, so that no node's built-in pan law is used.
3. THE Pan_Law SHALL be equal-power: the left gain squared plus the right gain squared SHALL be the same for every Pan, with the gains following a quarter sine and cosine over the Pan range from -100 to 100.
4. THE Pan_Law SHALL give a left and right gain of exactly 1 at Pan 0, so that a centred Track plays as it does today, and SHALL give a left gain of 0 at Pan 100 and a right gain of 0 at Pan -100.
5. THE design SHALL give the reason for the equal-power law: a Track swept from left to right keeps the same loudness, where a linear law dips by 3 dB at the centre, and the centre gain of 1 keeps the Default_Mix unchanged.
6. THE Audio_Modules SHALL provide the gain from a Level (dB to linear, with minus infinity giving 0 and +6 dB giving a gain within 1e-9 of 10^(6/20)) and the inverse for the fader (linear to dB, with a gain of 0 giving minus infinity) as pure functions, used by the Mixing_Desk's controls, the live graph and the offline render.
7. WHEN the user changes a Mix value while the Song plays, THE Engine SHALL move the matching node parameter by a ramp of at least 5 ms, so that the parameter equals the Mix_Params value no later than 30 ms after the change, and so that no parameter jumps in a single sample.
8. WHEN a Bounce starts, THE App SHALL read the Mix of the Active_Song once and render the whole Bounce from that value, so that a change made during the render affects no sample of it.
9. IF the Mix holds no strip for a Mix_Track_Id in the list (a Track that was never edited), THEN THE Mix_Params function SHALL return the Default_Strip values for that Mix_Track_Id, and SHALL return no error.
10. IF the Pan_Law or the Level gain function receives a value outside its range, THEN THE function SHALL clamp it to the nearest end of the range, and IF it receives NaN, THEN THE function SHALL return the value for the default (Pan 0, Level 0 dB), and SHALL not throw.
11. FOR ALL Mixes and lists of Mix_Track_Ids, the node parameter values that the live graph sets SHALL equal the parameter values that the offline render sets, exactly and not within a tolerance, for every Track and the master (property P99).
12. FOR ALL integer Pans from -100 to 100, THE Pan_Law SHALL give gains from 0 to the square root of 2, SHALL keep the sum of their squares equal to 2 within 1e-9, SHALL give a left gain that never rises as Pan rises and a right gain that never falls, and SHALL give mirrored gains for Pan and -Pan, with the left gain of one equal to the right gain of the other within 1e-9 (property P100).
13. FOR ALL Rooms and for the sample rates 44100 Hz and 48000 Hz, THE Room_Impulse SHALL be equal on two calls, finite, of the length the design fixes, of equal total energy across Rooms within 1e-6 relative, and strictly ordered by length and decay time across the three Rooms (property P101).
14. FOR ALL Levels from the Level_Floor to +6 dB in steps of 0.5 dB, THE gain function followed by its inverse SHALL return the Level within 0.01 dB, and SHALL map minus infinity to a gain of 0 (property P102).

### Requirement 6: Nothing changes by default

**User Story:** As a producer with songs I already made, I want a song with the default mix to bounce exactly as it does today, so that the desk costs me nothing until I use it.

#### Acceptance Criteria

1. WHEN the Mix is the Default_Mix, THE Bounce of the Song SHALL equal, byte for byte, the output of the Frozen_Reference for the same Project and inputs, including the WAV header, the INFO chunk fields, the sample rate, the bit depth, the channel count (mono) and the length in samples.
2. WHEN the Mix is the Default_Mix, THE Stem_Bounce SHALL equal, byte for byte, the Frozen_Reference's file for each Bounce_Track, with the "Dry stems" option on and with it off, and SHALL list the same skipped Tracks as the Frozen_Reference.
3. WHEN the Mix is the Default_Mix, THE Bounce of each Scene SHALL equal, byte for byte, the Frozen_Reference's Bounce of that Scene.
4. WHEN the Mix is the Default_Mix, THE Provenance_File of each Bounce and Stem_Bounce SHALL equal, byte for byte, the Frozen_Reference's Provenance_File for the same Project and inputs.
5. WHEN the Mix is the Default_Mix, THE Engine SHALL add no gain, panner, convolver or analyser node to the offline render, and SHALL add no node to the live graph that changes a sample.
6. WHEN a Project of an earlier schema version (1, 2 or 3) loads, THE App SHALL give it the Default_Mix, so that each of its Bounces, Stem_Bounce files and Scene Bounces equals the Frozen_Reference's byte for byte.
7. WHEN a Mix is set back to the Default_Mix by Undo, by "Reset the desk" or by editing every changed value back to its default, THE Bounce, each Stem_Bounce file and each Scene Bounce SHALL equal the Frozen_Reference's byte for byte.
8. THE Frozen_Reference SHALL be a copy of the Bounce and Stem_Bounce path as it is before this spec, kept in `tests/` with its fixtures, and SHALL never be edited after it is made. IF a change to the Frozen_Reference or its fixtures is proposed, THEN THE spec's work SHALL refuse the change and SHALL ask the owner.
9. IF a Bounce or Stem_Bounce output with the Default_Mix differs from the Frozen_Reference by one byte, THEN THE test SHALL fail and SHALL report the file, the first differing byte offset and the Project it ran on.
10. FOR ALL generated Projects and Songs on the fixtures, a Bounce, each Stem_Bounce file and each Scene Bounce with the Default_Mix SHALL equal the Frozen_Reference's byte for byte (property P103).
11. FOR ALL generated Mixes that differ from the Default_Mix in at least one audible Level, Pan, Room_Send, mute, solo or Master_Level, THE Bounce SHALL differ from the Default_Mix Bounce of the same Song, except where the change cannot be heard (a Silent_Strip's other settings, a Room_Send while the Room_Choice is `off`, a Level change of a Track that the Song never plays) (property P104).

### Requirement 7: The output format follows the mix

**User Story:** As a producer, I want a panned or roomy bounce to keep its stereo picture, and a plain bounce to stay the mono file I get today.

#### Acceptance Criteria

1. IF the resolved Mix has no audible Pan other than 0 and no audible Room_Send above 0 with a Room_Choice other than `off`, THEN THE Bounce SHALL be rendered and written as a mono WAV with the same sample rate, bit depth and length as the Frozen_Reference's Bounce of the same Song.
2. IF the resolved Mix has an audible Pan other than 0, or an audible Room_Send above 0 with a Room_Choice other than `off`, THEN THE Bounce SHALL be rendered and written as a two-channel WAV with the same sample rate and bit depth as the mono Bounce of the same Song.
3. THE peak guard SHALL scale both channels of a two-channel Bounce by one common gain, so that the ratio of left to right samples is unchanged by the guard.
4. WHEN the Bounce dialog opens, THE Bounce dialog SHALL state in text whether the file is mono or stereo, and for a stereo file SHALL state the cause as "pan", "a room", or "pan and a room" (for example "Stereo, because the mix uses pan and a room").
5. THE two-channel WAV SHALL carry the same INFO chunk fields, with the same values, as the mono WAV of the same Song.
6. IF the Room_Choice is not `off` and the Mix has an audible Room_Send above 0, THEN THE Bounce SHALL extend its render by the Room_Impulse's length in seconds, as fixed by the design for that Room, so that the tail is not cut, and THE Bounce dialog SHALL state the added seconds rounded to one decimal place.
7. IF the Mix has no audible Room_Send above 0, or the Room_Choice is `off`, THEN THE Bounce SHALL add no tail, so that its length in samples equals the Song's length in samples.
8. IF the Song's length plus the added tail is more than 600 seconds, THEN THE App SHALL refuse the Bounce with the existing too-long message, SHALL write and offer no file, and SHALL leave the Mix and the Project unchanged.
9. WHEN a Bounce of one Scene is made, THE Bounce SHALL follow criteria 1 to 8 for that Scene's length.
10. FOR ALL Mixes and Songs, a Bounce SHALL have two channels if and only if the Mix has an audible Pan other than 0 or an audible Room_Send above 0 with a Room_Choice other than `off`, SHALL have a length in samples equal to the Song's length plus the tail only when criterion 6 applies, and SHALL have equal channel counts in the written WAV header and the dialog's statement (property P111).

### Requirement 8: Stems

**User Story:** As a producer, I want to choose whether my stems carry the balance I set, so that I can take the mix into another tool or take the raw parts.

#### Acceptance Criteria

1. WHEN a Stem_Bounce starts with the "Dry stems" option off, THE Stem_Bounce SHALL render each file with its strip's Level, Pan and Room_Send, so that the files add up to the mix a producer heard, and the design SHALL record this choice and the reason.
2. THE Stem_Bounce SHALL offer a "Dry stems" option, off by default at the start of every visit, that renders each file without Level, Pan and Room_Send (the file is then what the Stem_Bounce makes today).
3. WHEN a Stem_Bounce starts, THE App SHALL read the Mix and the "Dry stems" option once and render every file from those values, so that a change made during the render affects no sample of any file.
4. WHERE a Track is a Silent_Strip, THE Stem_Bounce SHALL apply Strip_Mute and Strip_Solo in both the mixed and the dry mode, SHALL write no file for that Track, and SHALL list it by name among the skipped Tracks in the dialog with the text reason "muted", "solo on another strip" or "level at minus infinity".
5. THE Stem_Bounce SHALL apply neither the Master_Level nor the master chain to any file, as today, and SHALL state this in the dialog in text.
6. WHILE the "Dry stems" option is off, WHEN a Track has a Pan other than 0, or an audible Room_Send above 0 with a Room_Choice other than `off`, THE Stem_Bounce SHALL write that Track's file as a two-channel WAV under Requirement 7, and SHALL write every other file as a mono WAV.
7. WHILE the "Dry stems" option is on, THE Stem_Bounce SHALL write every file as a mono WAV, as today.
8. WHILE the "Dry stems" option is off and the Room_Choice is not `off`, WHEN a Track has an audible Room_Send above 0, THE Stem_Bounce SHALL render that Track's own Room return in its file and SHALL extend that file by the Room_Impulse's tail, within the existing limit of 600 seconds per Track, so that the sum of the files equals the full Bounce's sum of strips and Room return before the Master_Level.
9. IF a Stem_Bounce file's length plus the Room_Impulse's tail would pass the 600-second limit, THEN THE App SHALL refuse the Stem_Bounce with the existing too-long message and ship no file and no Zip_Writer archive.
10. THE Stem_Bounce SHALL render each Bounce_Track of a Guest_Record through that Guest_Record's strip (the Level, Pan, Room_Send, Strip_Mute and Strip_Solo of its `guest:<record id>` Mix_Track_Id), and SHALL render the Transitions_Track unchanged by any strip.
11. THE Stem_Bounce SHALL attenuate each file by its own gain, only down, so that no sample of the file exceeds -1 dBFS, SHALL scale both channels of a two-channel file by one common gain, and SHALL list each file's gain in dB with one decimal place in the dialog, as today.
12. THE Bounce dialog SHALL state in text whether the stems are "mixed" or "dry", and WHEN the Stem_Bounce starts, THE App SHALL announce that choice in the Live_Region within 1 second.
13. THE Bounce dialog SHALL keep the "Dry stems" choice for the visit, SHALL reset it to off on the next page load, and SHALL not store it in the Project_File.
14. THE "Dry stems" option SHALL be a toggle button or checkbox that reports its pressed or checked state, is reachable by keyboard, has a visible brass focus outline and a touch target of at least 44 by 44 px.
15. IF a Stem_Bounce fails while rendering any file, THEN THE App SHALL show an error message in the dialog naming the Track that failed, SHALL ship no partial archive, and SHALL leave the Mix, the "Dry stems" choice and the Project unchanged.
16. FOR ALL Songs and Mixes with the "Dry stems" option off, the Stem_Bounce files before their own attenuation SHALL add up, per channel (a mono file counting on both channels), to the full Bounce's signal before its Master_Level, master chain and attenuation, within 1 / 2^23 of full scale per sample (property P105).
17. FOR ALL Songs and Mixes with the "Dry stems" option on, the Stem_Bounce files SHALL equal, byte for byte, the Dry_Stems files of the Default_Mix with the same Strip_Mute and Strip_Solo settings, whatever the Level, Pan, Room_Send, Master_Level and Room_Choice (property P106).

### Requirement 9: Storage and migration

**User Story:** As a producer, I want my mix saved with the song, so that I find it as I left it, and my older projects still open.

#### Acceptance Criteria

1. THE Project_File SHALL carry `schemaVersion` 4 and a `mix` field that holds the Mix of the Active_Song, in a JSON-safe form with no infinity or NaN, with minus infinity for a Level or Master_Level stored in a fixed form that the design names and that round-trips to minus infinity.
2. THE serializer SHALL write only the Mix_Strips that differ from the Default_Strip, in sorted Mix_Track_Id order, and SHALL write a Default_Mix as a `mix` field of the same shape with no strips, so that the same Mix always serializes to the same text.
3. IF a `mix` field has a Level or Master_Level that is finite and outside -60 dB to +6 dB, a Pan outside -100 to 100, a Room_Send outside 0 to 100, a non-integer Pan or Room_Send, an unknown Room_Choice, a duplicate or malformed Mix_Track_Id, a non-boolean flag, or more than 64 strips, THEN THE Project validator SHALL refuse the Project with the reason `field-out-of-range` and a message naming the field, and SHALL leave the stored Project and the Mix in memory unchanged.
4. IF a Mix_Strip names a Track that the Project lacks (a deleted Pad_Bank or Guest_Entry), THEN THE Project validator SHALL ignore that Mix_Strip, as it does a Track_Mute, and SHALL keep every other strip.
5. IF the input to the Project validator is damaged (not JSON, not an object, a missing field, a wrong type, or a `mix` of the wrong type), THEN THE Project validator SHALL return a refusal with a reason and SHALL not throw.
6. IF a Project_File is larger than 1 MiB (1,048,576 bytes), THEN THE Project validator SHALL refuse it, as it does today, and SHALL leave the Mix unchanged.
7. WHEN a version 3 Project_File is loaded, THE Project validator SHALL migrate it to version 4 with the Default_Mix and every other field equal to the version 3 value.
8. WHEN a version 1 or version 2 Project_File is loaded, THE Project validator SHALL migrate it through the existing migrations to version 3 and then to version 4.
9. IF a Project_File has a `schemaVersion` above 4 or a non-integer `schemaVersion`, THEN THE Project validator SHALL refuse it with a reason that names the version and SHALL leave the Mix unchanged.
10. WHEN a version 4 Project_File is imported, THE App SHALL load its Mix, and WHEN the Project is exported, THE App SHALL write its Mix, using the same file as the Store.
11. IF an imported file's `recordId` differs from the open record, THEN THE App SHALL refuse it, as it does today, and SHALL leave the Mix unchanged.
12. WHEN the user completes a gesture that changes a Mix value (a drag released, a key run ended under Requirement 13 criterion 8, or a typed value confirmed), THE App SHALL save the Project once through the existing Store path, and SHALL not save on each intermediate step of the gesture.
13. IF the save of a Mix change fails, THEN THE App SHALL show the existing quiet save-failed text within 1 second and SHALL keep the changed Mix in memory and in the live graph.
14. WHEN the page is reloaded, THE App SHALL show each Mix_Strip, the Master_Strip and the Room_Choice with the values saved before the reload.
15. WHEN the user completes a gesture that changes a Mix value, THE App SHALL record the gesture as one step of the existing single-level Undo, and WHEN the user undoes it, THE App SHALL restore the whole previous Mix, save it through the Store path and update the live graph.
16. THE Audio_Modules SHALL provide the Mix validation, the migration and the serializer as pure functions with no I/O, no clock and no DOM.
17. FOR ALL valid version 1, 2 and 3 Projects, migrating SHALL give a valid version 4 Project with the Default_Mix and every other field equal, migrating a version 4 Project SHALL return it unchanged, FOR ALL valid version 4 Projects, parsing the serialized Project SHALL give an equal Project and serializing twice SHALL give the same text, and the validator SHALL never throw on damaged input (property P107).

### Requirement 10: Safety, rights and the provenance file

**User Story:** As the owner, I want the desk to change how a song sounds and never what it is allowed to use, so that no mix can hide or add a record's rights.

#### Acceptance Criteria

1. THE Mixing_Desk SHALL make no request to the Worker, SHALL read no rights data, and SHALL import nothing from the rights folder (`src/rights/`).
2. WHEN the user mutes, solos, pans, raises or lowers any strip or the Master_Strip, THE App SHALL leave every Gate answer, every re-check of a Guest_Record and every refusal unchanged, and THE set of cleared records SHALL be the same for every Mix.
3. THE Provenance_File SHALL list the Host_Record first, whatever the Mix, including a Mix whose Host_Record strips are all Silent_Strips, as guest-spirits Requirement 12 states.
4. THE Provenance_File SHALL list a Guest_Record if and only if at least one of its Pad hits is audible in the Bounce, where a hit through a Silent_Strip is not audible, so that a Guest_Record whose strip is a Silent_Strip is not listed, by the rule of guest-spirits Requirement 12, criterion 3.
5. WHEN a Guest_Record's strip is not a Silent_Strip and at least one of its hits is audible under the existing rules, THE Provenance_File SHALL list that Guest_Record exactly once, whatever its Level above minus infinity, Pan and Room_Send.
6. THE Provenance_File of a Bounce SHALL keep the text and order that guest-spirits Requirement 12 gives, and a Mix SHALL change only which Guest_Records are listed under criteria 4 and 5.
7. IF a Guest_Record is an Unavailable_Guest, THEN THE Mixing_Desk SHALL render silence for it and THE Provenance_File SHALL not list it, whatever its strip's settings.
8. WHEN a Strip_Solo change or a Strip_Mute change turns a Guest_Record's strip into a Silent_Strip or back, THE Bounce dialog SHALL show the Guest_Records that the Provenance_File will list, computed from the Mix read at the start of the Bounce, so that the listed set matches the Bounce.
9. THE peak guard SHALL run last on every Bounce and every Stem_Bounce file, after the Master_Level, the master chain, the Room return and the pan, SHALL attenuate only and never boost, and SHALL leave no sample above -1 dBFS.
10. IF the Bounce or a Stem_Bounce file cannot be rendered (render error, or the 600-second limit passed), THEN THE App SHALL ship no audio file and no Provenance_File, SHALL show an error message that names the cause, and SHALL leave the Mix and the Project unchanged.
11. FOR ALL Mixes, Songs and Projects, no sample of any Bounce or Stem_Bounce file SHALL exceed -1 dBFS, including a Mix with every Level at +6 dB, every Pan at full left or right and a Master_Level of +6 dB (property P108).
12. FOR ALL Mixes, Songs and Projects, THE set of Guest_Records in the Provenance_File SHALL equal the Guest_Records that have at least one audible Pad hit after the Silent_Strips of the Mix are applied, with the Host_Record first and each Guest_Record once, and the set of cleared records SHALL be the same for every Mix (property P109).

### Requirement 11: Peak meters

**User Story:** As a producer, I want to see each track's level while the song plays, so that I can set the faders by eye as well as by ear.

#### Acceptance Criteria

1. WHILE the Song plays and the Mix_Panel is shown, THE Peak_Meter of each strip SHALL show the peak of that strip's signal after its Level and Pan, read from an `AnalyserNode` that the Engine owns, and THE Master_Strip's Peak_Meter SHALL show the peak of the master sum before the existing master chain.
2. WHILE the Song plays and the Mix_Panel is shown, THE Engine SHALL read all meters in one frame callback, SHALL read each `AnalyserNode` at most once per animation frame, and THE Peak_Meter SHALL show a new value within 100 ms of the signal changing.
3. WHILE the Song is stopped, THE Engine SHALL run no meter frame callback, SHALL hold no pending animation frame for the meters, and THE Peak_Meter SHALL show silence ("-inf" dB and an empty bar).
4. WHILE the Mix_Panel is not shown (the Mode is not Arrange) or the page is hidden, THE Engine SHALL run no meter frame callback and SHALL hold no pending animation frame for the meters.
5. WHEN the Mix_Panel becomes shown and visible again while the Song plays, THE Engine SHALL resume the meter frame callback within one animation frame.
6. WHEN the Song stops or the Seance_Table unmounts, THE Engine SHALL cancel the pending animation frame within the same task and SHALL disconnect every analyser it created for the Mixing_Desk.
7. WHEN a strip is added or removed while the Song plays, THE Engine SHALL create or disconnect only that strip's analyser and SHALL keep every other strip's meter running.
8. THE Peak_Meter SHALL show its value as a bar with a text value in dB, shown to one decimal place and as "-inf" for silence, beside it, and SHALL clamp the bar to the range from the Level_Floor (-60 dB) to +6 dBFS.
9. WHILE a strip's signal peak is above 0 dBFS, THE Peak_Meter SHALL show a clip mark that reads "over" in text, and SHALL keep it shown for at least 1 second after the peak last passed 0 dBFS, and SHALL clear it when the Song stops or when the user presses the meter's "Clear over" control.
10. THE Peak_Meter SHALL have the role `meter` with `aria-valuemin`, `aria-valuemax` and `aria-valuenow`, and an accessible name that names the Track (for example "Voice peak"), and SHALL not update `aria-valuenow` text or use a Live_Region more than once per second, so that a screen reader is not interrupted on each frame.
11. WHILE the user prefers reduced motion, THE Peak_Meter SHALL set its value without a transition or an animation, and SHALL keep updating at the same rate.
12. WHILE the Mix is the Default_Mix and has not been edited in the visit, THE Engine SHALL have created no analyser node for the Mixing_Desk, and THE Peak_Meter of each strip SHALL show silence while the Song plays.
13. IF the Engine cannot create or read an analyser for a strip, THEN THE Peak_Meter of that strip SHALL show silence with the text "Meter unavailable", and THE Song SHALL keep playing with its sound unchanged.
14. THE Peak_Meter's analyser SHALL be a tap only: it SHALL change no sample of the live graph or of any Bounce, and a Bounce SHALL create no analyser node.
15. A test SHALL check, with a stand-in frame clock and a stand-in analyser, that no analyser is read more than once in one frame, that no frame callback runs while stopped or while the Mix_Panel is not shown, that the frame callback is cancelled and every analyser disconnected on stop, that the "over" mark holds for 1 second, and that an analyser failure shows "Meter unavailable" and leaves the sound unchanged.

### Requirement 12: Look

**User Story:** As the owner, I want the desk to look like the rest of the shop, so that it feels like one room.

#### Acceptance Criteria

1. THE Mix_Panel SHALL follow the look-v2 design language and the Program mockup in `.kiro/specs/shop-redesign/look-v2/` as a visual reference only, and SHALL import and copy nothing from the mockups' runtime.
2. THE Mix_Panel SHALL take every colour, size, space, radius, shadow, texture and duration from the Design_Tokens, and SHALL hold no colour literal (hex, `rgb()`, `hsl()`, other colour function or named colour, other than `transparent`, `currentColor` and `inherit`) in any stylesheet or component, and the existing colour-literal test SHALL pass with zero violations.
3. IF the desk needs a colour or texture that `src/app/styles/tokens.css` does not define (the fader groove, the fader cap, the meter bar, the clip mark, the Room selector), THEN THE spec's work SHALL add that token to `src/app/styles/tokens.css` before any stylesheet or component uses it, and the existing token tests, including the contrast and colour-literal tests, SHALL still pass.
4. THE Mix_Panel SHALL draw each strip with its Track's glow colour set as `--track-glow` from the Track's glow token, using `--glow-reference` for the Reference_Lane, `--amber` for the drums, the first filled Pad's lane glow for a Pad_Bank, the engine accent for a Synth_Part, and the Guest_Record's own glow token for a guest strip, and SHALL show the Track's name as text on every strip.
5. THE Mix_Panel SHALL draw its surfaces from `--surface-1` and `--surface-2` with `--line-brass` and `--line-control` edges, its primary controls with `--amber` and `--amber-ink`, its text with `--parchment`, and its warnings, silenced-by-solo notes and clip notes with `--oxblood-text`.
6. THE Mix_Panel SHALL give every token pair it uses a contrast of at least 4.5:1 for normal text and at least 3:1 for large text, icons, focus indicators and control boundaries, and the existing contrast test SHALL cover every new desk token pair.
7. THE Mix_Panel SHALL set its title in `--font-display`, its captions in `--font-label` capitals, its dB, pan and percent values in `--font-mono`, and its other text in `--font-plain`, using only the named sizes of the type scale, so that body text computes to 16 to 18 px at 1280 x 800, 768 x 1024 and 360 x 780.
8. THE Mix_Panel SHALL take every margin, padding, gap, width and height from the `--space-*` tokens (multiples of 8 px, with borders and outlines of 1 to 3 px exempt), and SHALL size every touch control, including each fader, toggle, number field and the Room_Choice control, at 44 x 44 px or larger.
9. THE Mix_Panel's copy SHALL name the Rooms "Parlour", "Dance hall" and "Picture palace", SHALL be dry and warm, and SHALL place the spooky in the room and the sounds and never in the musicians.
10. THE Mix_Panel SHALL show no artist photo, no label logo and no label name on any drawn control, and SHALL name a record only as plain text of its short title.
11. THE Mixing_Desk SHALL write no slur in any interface text, data, code, test, commit or note of this feature, and SHALL describe any such word instead.
12. THE Mix_Panel SHALL add no rights text of its own.
13. WHILE the Mix_Panel is shown, THE Mix_Panel SHALL render each state that uses colour (focused, pressed, silenced by solo, Greyed_Lane, clip) with a text or shape cue in addition to colour, so that a viewer with protanopia, deuteranopia or tritanopia gets the same information.
14. THE Mix_Panel SHALL draw each durable motion (fader, meter, Room change) with only the duration tokens `--dur-flash`, `--dur-fade`, `--dur-sheet`, `--dur-rise` and `--dur-flicker`, and SHALL hold no duration literal in any stylesheet or component.

### Requirement 13: Keyboard and screen readers

**User Story:** As a producer who uses the keyboard or a screen reader, I want every control of the desk to work and to say what it is, so that I can mix without a pointer.

#### Acceptance Criteria

1. THE Level fader of each Mix_Strip and the Master_Strip SHALL be an element with the role `slider` that takes focus from the keyboard in one Tab stop, with a visible brass focus outline of at least 2 px, and THE Mix_Panel's Tab order SHALL follow the strip order of Requirement 1, criterion 3, with the Master_Strip last.
2. WHEN a Level fader has focus and the user presses Arrow Up or Arrow Right, THE Mixing_Desk SHALL raise the Level by 0.5 dB, and WHEN the user presses Arrow Down or Arrow Left, THE Mixing_Desk SHALL lower it by 0.5 dB, where the stop at minus infinity counts as -60.5 dB for this arithmetic, so that Arrow Up from minus infinity gives -60 dB and Arrow Down from -60 dB gives minus infinity.
3. WHEN a Level fader has focus and the user presses Page Up, THE Mixing_Desk SHALL raise the Level by 6 dB, and WHEN the user presses Page Down, THE Mixing_Desk SHALL lower it by 6 dB, with the result clamped to +6 dB at the top, and with any result below the Level_Floor of -60 dB set to minus infinity.
4. WHEN a Level fader has focus and the user presses Home, THE Mixing_Desk SHALL set the Level to 0 dB, and WHEN the user presses End, THE Mixing_Desk SHALL set the Level to minus infinity.
5. WHEN a Pan or Room_Send control has focus, THE Mixing_Desk SHALL step it by 1 on Arrow Up and Arrow Right (up) and Arrow Down and Arrow Left (down), by 10 on Page Up and Page Down, and SHALL set it to its default (0) on Home, with every result clamped to the control's range (-100 to 100 for Pan, 0 to 100 for Room_Send).
6. WHEN a Master_Level fader has focus, THE Mixing_Desk SHALL follow criteria 2 to 4.
7. WHILE a Level, Pan, Room_Send or Master_Level control has focus and Ctrl, Alt or Meta is held, THE Mixing_Desk SHALL leave the value unchanged and SHALL leave the browser's own shortcut alone.
8. THE Mixing_Desk SHALL end each run of Arrow, Page or End key presses on one control as one completed gesture (one save and one Undo step under Requirement 9) when the control loses focus or 600 ms pass with no key on that control, and SHALL make each Home press its own completed gesture.
9. THE Level fader SHALL carry `aria-valuemin` of -60.5, `aria-valuemax` of 6, `aria-valuenow` as its stop value in dB (-60.5 at minus infinity), and `aria-valuetext` in words, and THE Pan and Room_Send controls SHALL carry `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-valuetext` of their ranges, each with an accessible name of the Track and the control, for example "Voice level, minus 3.5 decibels", "Voice level, minus infinity decibels", "Voice pan, 40 left", "Voice pan, 40 right", "Voice pan, centre" and "Voice room send, 30 percent", and "Master level, 0 decibels" for the Master_Strip.
10. THE Strip_Mute and Strip_Solo buttons SHALL be operable by Space and Enter, SHALL report `aria-pressed`, and SHALL carry the Track name in their accessible name (for example "Mute Voice" and "Solo Voice").
11. THE Room_Choice control SHALL be reachable by Tab, SHALL change its choice with the Arrow keys across "Off", "Parlour", "Dance hall" and "Picture palace" without wrapping past the first or last, and SHALL name the chosen Room in text.
12. THE Mixing_Desk SHALL keep the keyboard focus on a control while the user changes it, and SHALL not move focus when a strip is added or removed, and IF the focused strip is removed, THEN THE Mixing_Desk SHALL move focus to the Mix_Panel's title.
13. WHEN the user types in a control's number field and presses Enter, THE Mixing_Desk SHALL commit the value under Requirement 2, criteria 6 and 7, as one completed gesture, and WHEN the user presses Escape, THE Mixing_Desk SHALL restore the previous value and make no save.
14. A control that Requirement 14, criterion 10 shows as disabled SHALL report `aria-disabled` or `disabled`, SHALL state its reason in text that its accessible description names, and SHALL ignore every key of this requirement.
15. FOR ALL Level, Pan and Room_Send values and key sequences, the control's value after the keys SHALL equal the value that the pure step function computes from the range, the steps, the clamping and the minus-infinity stop, and Home SHALL return the default (property P110).

### Requirement 14: Layout and motion

**User Story:** As a producer on a phone or a desktop, I want the desk to fit my screen and stay still while I load it, so that I can mix on any of them.

#### Acceptance Criteria

1. WHEN the Mix_Panel is shown at each of the Viewport_Sizes (360 x 780, 768 x 1024 and 1280 x 800), THE Mix_Panel SHALL fit the page with a document scroll width no greater than the viewport width, and no control SHALL be cut off or overlapped by another control.
2. IF the Mix_Panel's strips need more width than the viewport offers, THEN THE Mix_Panel SHALL scroll its strips sideways inside itself or stack them as rows, SHALL keep the Master_Strip in view in both cases, and SHALL keep each strip's name and every control reachable from the keyboard.
3. WHILE the Mix_Panel's data has not arrived, THE Mix_Panel SHALL reserve the height of its title, its strips and the Master_Strip, so that the cumulative layout shift caused by the panel loading is 0.
4. WHEN the first-load check runs, THE first-load check SHALL report a cumulative layout shift no higher than the value it reported before this spec, with 0.001 as the tolerance.
5. THE Mix_Panel SHALL keep the Mini_Player's reserved height (`--miniplayer-h`) free at the bottom, so that the last control of the Mix_Panel ends at least 8 px above the Mini_Player at each of the Viewport_Sizes.
6. WHEN a control of the Mix_Panel takes focus or is scrolled to, THE Mix_Panel SHALL keep the whole control at least 0 px below the bottom edge of the sticky plate, using the `scroll-padding-top` the table keeps.
7. WHILE the user prefers reduced motion, THE Mix_Panel SHALL show every change of a fader, a meter or a Room as a fade of at most 300 ms (`--dur-fade`) or as no movement, SHALL set the Peak_Meter's bar and text value on each update without easing or transition, and SHALL keep updating the Peak_Meter at the rate of Requirement 11.
8. THE Mix_Panel SHALL take every transition and animation duration from the duration tokens of the Design_Tokens, each between 100 and 1200 ms, and SHALL use no duration literal.
9. THE Mixing_Desk SHALL play no interface sound on any control, and SHALL create no `AudioContext` before the user presses play, drops the needle or presses a Preview button.
10. IF a strip has no sound to mix (a Greyed_Lane, or a Track the Song never plays), THEN THE Mix_Panel SHALL show that strip's controls as disabled, SHALL state the reason in text beside them, SHALL keep each disabled control in the keyboard order with `aria-disabled` set, and SHALL make no change to the Mix when the user operates it.
11. THE Mix_Panel SHALL keep every touch control at least 44 x 44 px at each of the Viewport_Sizes, including a fader's grab area, a Pan and Room_Send control, Strip_Mute, Strip_Solo and the Room_Choice control.

### Requirement 15: Performance and loading

**User Story:** As a producer, I want the desk to cost nothing to the first page load, so that the shop stays fast.

#### Acceptance Criteria

1. THE Mixing_Desk's component and Engine code SHALL load with the Seance_Chunk, and the entry chunk SHALL import no Mixing_Desk module.
2. THE entry chunk SHALL stay within the Entry_Budget, and the entry chunk's size, as reported by `npm run check:bundle` and by the first-load check labelled "after", SHALL be no larger in bytes than the size reported before this spec.
3. THE Audio_Modules of the Mixing_Desk SHALL be pure and SHALL import nothing outside `src/app/audio/` and the standard library.
4. THE Mixing_Desk SHALL add no runtime dependency, no font and no audio file, and `npm run check:licenses` SHALL pass with the same result as before this spec.
5. WHILE the Mix is the Default_Mix and has not been edited in the visit, THE Engine SHALL create no convolver node, no analyser node and no panner node for the Mixing_Desk.
6. WHEN the Seance_Table first needs a Room's convolver, a strip's analyser or a strip's panner (the user edits a Mix value, the Room_Choice is not `off`, or the Mix is not the Default_Mix on load), THE Engine SHALL create that node once and reuse it until the Seance_Table unmounts.
7. WHEN a Mix value changes, THE Engine SHALL set a node parameter only for the strips whose Mix_Params changed and for the master if its Mix_Params changed, and SHALL set no parameter of an unchanged strip.
8. WHEN the user changes one strip's Level, Pan or Room_Send, THE Engine SHALL finish resolving the Mix_Params and setting the changed node parameters within 5 ms on the reference machine the Check_Record names, for a Mix of 64 strips.
9. THE Check_Record SHALL record, for the first-load check "before" and "after", the entry chunk size in bytes, the Seance_Chunk size in bytes, and the Seance_Chunk's growth, and SHALL state the reference machine.
10. IF the Seance_Chunk's growth from the Mixing_Desk exceeds 40 KiB gzipped, THEN THE spec's work SHALL report the figure in the Check_Record and in `notes.md` and SHALL not merge the change until the owner approves it.

### Requirement 16: Scope guards

**User Story:** As the owner, I want the desk kept in its lane, so that the rights code and the dependencies stay untouched.

#### Acceptance Criteria

1. THE Mixing_Desk's code (every file under `src/app/audio/`, `src/app/engine/` and `src/app/screens/` that this spec adds or edits) SHALL contain no import, require or dynamic import whose path resolves into the rights folder (`src/rights/`), and a test SHALL scan those files and fail on any such path.
2. THE spec's work SHALL make no change to any file under the rights source folder or the rights tests folder, and a check against the Git diff of the spec's work SHALL report zero changed paths under those two folders.
3. THE spec's work SHALL make no change to any file under `src/worker/`, and a check against the Git diff of the spec's work SHALL report zero changed paths there, so that the Worker, its Gate, its Policy and its audio route behave as before.
4. THE Mixing_Desk SHALL make zero network requests of its own, and a component test with a stand-in `fetch` SHALL record zero calls from the Mix_Panel, the Mix functions and the Engine's desk nodes during a full edit, play and Bounce of a Song.
5. THE spec's work SHALL leave the `dependencies` and `devDependencies` entries of `package.json` equal to their values before the spec, and a check SHALL compare the two lists and fail on any added, removed or version-changed entry.
6. THE Mixing_Desk's tests SHALL all live under `tests/`, mirroring `src/`, and each property test SHALL be named `P<N>-<slug>.property.test.ts` with N from P99 upward and no number used twice.
7. IF the spec's work finds a defect in existing code that blocks a requirement of this spec, THEN THE spec's work SHALL fix it only in files outside the rights source folder, the rights tests folder and `src/worker/`, SHALL add a test that fails before the fix and passes after it, and SHALL record the file, the defect and the fix in `notes.md` in the spec's folder.
8. IF a blocking defect can be fixed only inside the rights source folder, the rights tests folder or `src/worker/`, THEN THE spec's work SHALL make no edit there, SHALL stop work on the affected requirement and SHALL record the defect and the blocked requirement in `notes.md` for the owner to decide.

### Requirement 17: Property and example tests

**User Story:** As the owner, I want tests that prove the desk's promises, so that a later change cannot break the default sound or the mix.

#### Acceptance Criteria

1. THE spec's work SHALL write one property test for each of the 13 properties P99 to P111, each in its own file `tests/app/P<N>-<slug>.property.test.ts`, with these numbers: P99 live and offline parameters equal (Requirement 5), P100 Pan_Law (5), P101 Room_Impulse (5), P102 Level gain round trip (5), P103 Default_Mix equals Frozen_Reference (6), P104 audible change differs (6), P105 stems sum to the Bounce (8), P106 Dry_Stems unchanged by the Mix (8), P107 storage and migration (9), P108 -1 dBFS ceiling (10), P109 Provenance_File set (10), P110 keyboard steps (13), P111 output format (7). The design and tasks phases MAY choose the slugs but SHALL NOT change the numbers.
2. THE property tests SHALL use fast-check, SHALL run at least 100 generated cases each, and WHEN a case fails, THE test SHALL report the seed and the shrunk counterexample.
3. THE shared generators for Mixes, Mix_Track_Ids, Levels, Pans, Room_Sends and Projects SHALL live in one file under `tests/app/`, and SHALL generate only values inside the ranges of Requirements 2, 3 and 9, plus a separate generator of out-of-range and damaged values for P107.
4. THE tests SHALL include example tests that check, with exact expected strings, the display text of Level (including "-3.5 dB" and "-inf"), Pan (including "C", "L 40" and "R 100") and Room_Send, the `aria-valuetext` words of Requirement 13 criterion 9, the four Room_Choice labels, the default stored shape of the Mix (a `mix` field with no strips), and each refusal reason of the validator in Requirement 9 criterion 3, with the reason `field-out-of-range` and a message naming the field.
5. THE tests SHALL include a component test of the Mix_Panel at 360 x 780, 768 x 1024 and 1280 x 800 that checks, at each size, the strip count and the strip names, the accessible name of every control, the no-horizontal-page-scroll rule, and the 44 by 44 px minimum on every touch control, and that checks the keyboard steps of Requirement 13 and the Peak_Meter with reduced motion set (value shown, no transition).
6. THE tests SHALL include example tests of the Peak_Meter frame clock under Requirement 11 criterion 15, with a stand-in frame clock and a stand-in analyser: no analyser read more than once in one frame, no frame callback while the Song is stopped or the Mix_Panel is not shown, and the pending frame cancelled and the analysers disconnected on stop and on unmount.
7. THE tests SHALL check by a static scan that no module of the Mixing_Desk imports the rights folder, that no stylesheet or component outside `src/app/styles/tokens.css` holds a colour literal, that no Audio_Module of the Mixing_Desk imports outside `src/app/audio/`, and that the entry chunk imports no Mixing_Desk module, and each scan SHALL fail with the offending file path.
8. THE tests of P99 SHALL run against the real Mix_Params function and the stand-in contexts that the existing Engine tests use, with no real `AudioContext`.
9. THE test of P103 SHALL run against the Frozen_Reference and its fixtures, SHALL compare bytes, and SHALL finish within the time of the existing Bounce tests plus 50 percent, measured on the machine the Check_Record names.
10. IF a test of this spec needs a file in the rights tests folder, THEN THE spec's work SHALL stop and ask the owner, and SHALL leave that folder unchanged.
11. THE tests SHALL write no slur, no artist photo reference and no label logo reference in any fixture, name, comment or message.
12. WHEN `npm test` runs from the repo root in PowerShell, THE suite SHALL run every test of this spec, and SHALL pass with no test skipped and no test marked as expected to fail.
