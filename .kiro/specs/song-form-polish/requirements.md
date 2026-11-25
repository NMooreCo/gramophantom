# Requirements Document

## Introduction

The owner's review of first-visit found four gaps in how a built song sounds. This spec fixes them: blues and AABA starters that play whole cycles, a transition in the first bar of the Song that sounds live, transitions inside the live-equals-bounce parity render, and a riser made from the band stem when the record has one.

Facts read from the code:

- `STARTER_SECTIONS` in the starter module is Intro 2, Verse 4, Chorus 4, Break 2, Verse 4, Chorus 4 for every form. `starterChords` runs one 12-bar blues across Verse and Chorus, so the Break cuts the cycle and the Song ends mid-cycle.
- `songPlayer.ts` schedules risers and tape stops only from the Bar boundary callback (`onBar`), which never fires for Bar 1 of the Song. `playSong` applies Bar 1's plan but never schedules Bar 1's effects.
- `bounce.ts` already renders risers and tape stops for a Song target, but `bounce-parity.test.ts` only renders Scene targets, so no test compares live and bounce for transitions.
- `playRiser` in `transitionNodes.ts` always plays seeded noise.

Out of scope: any change to the rights-gate folders and their tests, new Forms, new runtime dependencies, a deploy, and anything run with `--remote`.

Property tests of this spec are numbered from P68 (P67 is the highest used).

## Glossary

- **Starter**: The pure result of `buildStarter`: Scenes, Song, Patches and banks.
- **Starter_Form**: `blues`, `aaba` or `verse-chorus`, chosen from the record's crate key by `starterFormOf`.
- **Pair**: A Verse Section followed directly by a Chorus Section in the Starter's Song.
- **Run**: The Form's chord list for the Pair: the 12-bar blues list for `blues`, the 8-bar A phrase for `aaba`.
- **Phrase_Bars**: 8, the length of one AABA phrase.
- **Transition**: A fill, riser, drop or tape stop stored on a Section (`overrides`).
- **Song_Player**: `createSongPlayer` in `songPlayer.ts`.
- **Live_Render**: The test render that drives the same node builders the live table uses, on the stand-in audio context.
- **Bounce_Render**: The output of `bounce()` for a Song target.
- **Band_Stem**: The record's stem of kind `band`.
- **Band_Swell**: A riser built from the Band_Stem: reversed, high-passed, rising to the boundary.
- **Noise_Riser**: The existing riser built from seeded noise.
- **Check_Script**: A browser check script under `scripts/`, run on the Dev_Server only.

## Requirements

### Requirement 1: Starters play whole cycles

**User Story:** As a producer who hears the starter song, I want a blues to play whole 12-bar cycles and an AABA song whole phrases, so that nothing stops half way through a cycle.

#### Acceptance Criteria

1. WHEN `buildStarter` runs with a Starter_Form of `blues`, THE Starter SHALL make each Pair cover exactly 12 Bars, with the Verse 4 Bars and the Chorus 8 Bars.
2. WHEN `buildStarter` runs with a Starter_Form of `blues`, THE Starter SHALL give each Pair the chords of bars 1 to 12 of the twelve-bar blues list, so that the Pair ends on the V7 of bar 12.
3. WHEN `buildStarter` runs with a Starter_Form of `aaba`, THE Starter SHALL make each Pair cover a whole number of Phrase_Bars Bars and SHALL give it the chords of the A phrase from its bar 1, repeated for each phrase.
4. WHEN `buildStarter` runs with a Starter_Form of `verse-chorus`, THE Starter SHALL keep today's Sections (Intro 2, Verse 4, Chorus 4, Break 2, Verse 4, Chorus 4) and today's chords.
5. THE Starter SHALL start the chords of every Pair at bar 1 of the Run, including the second Pair after the Break.
6. THE Starter SHALL keep the Intro and the Break on the tonic chord in every Starter_Form.
7. THE Starter SHALL keep its Scenes, Patches and banks independent of the Starter_Form.
8. THE Starter SHALL stay within `MAX_SECTIONS` and `MAX_TOTAL_BARS`, and a bounce of it SHALL stay under the bounce limit at tempos from 60 to 180.
9. THE Starter SHALL be a pure, deterministic function of its input, with no clock and no random call.
10. THE first-visit Check_Script SHALL expect the blues starter's exact chord row, section by section, as: Intro Cm Cm; Verse Cm Cm Cm Cm; Chorus Fm Fm Cm Cm G7 Fm Cm G7; Break Cm Cm; then the same Verse and Chorus again.

### Requirement 2: A transition in Bar 1 plays live

**User Story:** As a producer who puts a riser or a tape stop in the first bar of a song, I want to hear it when I play from the top, so that the live play and the bounce sound the same.

#### Acceptance Criteria

1. WHEN the Song_Player starts a Song with `playSong` and a riser or tape stop starts in the first Bar of the starting Section, THE Song_Player SHALL schedule that effect at the audio start time of that Bar.
2. WHEN `playSong` starts from a Section other than the first, THE Song_Player SHALL schedule the effects of that Section's first Bar at that Bar's start time, with the same origin as the later Bars.
3. THE Song_Player SHALL schedule each effect of the Song exactly once per pass, so that the first Bar's effect is not scheduled a second time by a later Bar callback.
4. WHEN a Drop sits in the Section before the starting Section, THE Song_Player SHALL play only the voice Lane in the starting Section's first Bar, as the bounce does.
5. WHEN a fill sits in a Section of one Bar that opens the Song, THE Song_Player SHALL play the fill in that Bar.
6. IF the table did not start (the audio context could not start), THEN THE Song_Player SHALL schedule no effect.
7. THE table SHALL tell the Song_Player the audio start time of the transport once it has started.

### Requirement 3: Transitions in the parity render

**User Story:** As the owner, I want the live-equals-bounce test to cover transitions, so that a transition cannot drift between live and bounce without a test failing.

#### Acceptance Criteria

1. THE Live_Render SHALL be able to render a Song with transitions, through the same `playRiser` and `createTapeStage` builders and the same `scheduleTransitions` data the live table uses.
2. THE parity test SHALL compare the Live_Render with the Bounce_Render of a Song that holds a riser and a tape stop, and SHALL require a difference under -60 dBFS RMS after one master-gain fit.
3. THE parity test SHALL include a riser in the first Bar of the Song, and SHALL fail if the Live_Render leaves that Bar's riser out.
4. THE parity test SHALL include a case with a Band_Stem, and a case without one.
5. THE parity test SHALL show that the measure can fail: a Live_Render with its transitions left out SHALL differ from the Bounce_Render by more than -60 dBFS.
6. THE parity test SHALL require the rendered transitions to be audible (peak above 0.001).

### Requirement 4: A riser from the band

**User Story:** As a producer, I want the riser to be made from the record's own band when there is a band stem, so that it sounds like the record and not like a hiss.

#### Acceptance Criteria

1. WHILE the record has a Band_Stem, THE schedule SHALL make each riser a Band_Swell.
2. WHILE the record has no Band_Stem, THE schedule SHALL make each riser a Noise_Riser, with the seed and curves it has today.
3. THE Band_Swell SHALL read the Band_Stem backwards, ending at the stem position where the Bar before the riser's Bar ends, and wrapping inside the Scene's playing window of the stem.
4. THE Band_Swell SHALL run through a high-pass filter whose cutoff rises over the riser, and SHALL follow the same gain curve as the Noise_Riser, from silence to its peak and back to silence at the boundary.
5. THE Band_Swell SHALL peak at `RISER_LEVEL_DB` below the loudest Track, as the Noise_Riser does.
6. THE reversed samples and the stem position SHALL come from pure functions with no I/O, no clock and no `Math.random`.
7. THE live table and the bounce SHALL build the Band_Swell with the same function, `playRiser`.
8. WHEN the Band_Stem buffer is not available at play time, THE live table SHALL fall back to the Noise_Riser instead of failing.
9. THE Band_Swell SHALL be deterministic: the same input gives the same samples.
10. THE per-stem bounce SHALL still list the `transitions` Track as sounding whenever the Song holds a riser.

### Requirement 5: Checks and look

**User Story:** As the owner, I want the full checks and browser screenshots, so that I can trust the fix.

#### Acceptance Criteria

1. THE work SHALL pass `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`.
2. THE Check_Script SHALL save screenshots at 1280, 768 and 360 px wide into `.kiro/specs/song-form-polish/checks/`.
3. THE work SHALL add no colour literal outside the token file and SHALL change no Look v2 token.
4. THE work SHALL change nothing in the rights-gate folders or their tests.
5. THE work SHALL list every deviation in `notes.md`.
