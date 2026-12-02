# Better Songs: notes

## Baseline (task 1.1)

Run before any better-songs change.

- `npm run typecheck`: passed (exit 0). It runs `cf workers types`, then `tsc --noEmit` for the app, the worker, the CLI and the spike configs.
- `npm test` (`vitest --run`): passed. 352 test files passed, 3318 tests passed, 1 todo, 0 failed. Duration about 208 s.
- No baseline failures to report.

## Deviations from the requirements

- **D2: per-beat energies instead of per-Bar RMS.** The Loudness_Profile is stored as mean-square energy per beat interval. A Bar's RMS at any start beat is derived from four beat energies, because the downbeat phase of a record is not known. This restates Requirement 2.1's "RMS level of each Bar" (design Decision D2).
- **P153 numbering.** design.md numbers properties P129 to P151 for Part A. P152 is the Part C Shape_Flag read (Requirement 15.11). P153 ("every Section yields exactly one cell", Requirement 11.12) is a Part B property that design.md did not number. It is the next free number.
- **Requirement 9.3, "different lead Lane".** The new starter has no lead concept (no melody, no bass), so a "lead Lane" has no meaning. Takes above 1 vary only the Passages and the Light_Kit variant.

## Existing tests that change

- `tests/app/audio/starter.test.ts` (task 9.5), removed old-rule assertions:
  - "has six Sections of 20 Bars" (fixed `STARTER_SECTIONS`, total 20): Section bars now equal each Passage's length.
  - "raises drum hits from Intro to Verse to Chorus ... superset": Verse and Chorus kits are now Light_Kit variants; Intro/Break are empty. Replaced by a non-strict check.
  - "Intro plays the phrase pads on at least 2 steps" and `phrase.kind` voice: the starter no longer writes pad steps, and phrases are cut from the Beat_Lane.
  - "Verse unmutes the band and has one bass part; Chorus adds a melody": the starter writes no parts.
  - "Break mutes every stem, plays the original ... no pads": only the voice is muted in Intro and Break now.
  - "keeps bass and melody notes in their ranges" (`BASS_RANGE`, `MELODY_RANGE`, `patches.length` 2) and "uses snap mode scale": no notes or patches.
  - "with no key is chromatic, flags noKey": no `noKey`, no notes.
  - "with no voice / greyed voice puts the phrase on the band" and "no voice and no band puts the phrase on the reference": the phrase kind is the Beat_Lane's, so the cases were rewritten (greyed voice stays out of every Scene; reference-only record).
  - The whole "first-visit: the starter's chords" block (12-bar blues chord run, tonic Intro/Break, style progressions, bass `followChords`): the starter writes no chords or bass.
- `tests/app/audio/starterSongsShareable.test.ts` "covers embedded patches and guests" (task 9.6): asserted that a Starter with a user patch embeds `user-1`. The Starter now writes no synth part (R4.2), so better-songs superseded it: it asserts `patches` is empty and one guest is kept.
- `tests/app/P45-starter-arrangement.property.test.ts` (task 11.1): dropped the key, snap-mode, bass/melody range, fixed `STARTER_SECTIONS` (6 Sections, 20 Bars) and "phrase start equals the user's phrase" assertions. Kept determinism, four Scenes, non-empty Scenes, Song limits, the bounce limit, live-Lane and greyed-Lane rules and the empty Break; added empty `parts`, empty `patches`, no `chords`, and six Sections with a Passage per Scene on the planner path.
- `tests/app/P65-starter-chords.property.test.ts` (task 11.1): replaced the chord-plan, form-progression and tonic Intro/Break assertions with: no Section has `chords`, no Scene has a part, `patches` is empty, and a source-text check that `starter.ts` neither imports `starterChords` nor calls `bassPart` or `melodyPart`. The `starterFormOf` mapping test is kept.
- `tests/app/P68-starter-whole-cycles.property.test.ts` (task 11.1): replaced the Verse+Chorus cycle and chord-boundary assertions with `planForm` checks (Section Bars are a whole multiple of the Passage length, at most twice, within `MAX_SECTIONS` and `MAX_TOTAL_BARS`), literal forms, and Song limits through `buildStarter`.
- `tests/app/P55-starter-banks.property.test.ts`: unchanged, confirmed passing.

- `tests/app/P89-take-one-unchanged.property.test.ts` (task 11.2): deleted; replaced by P150 (determinism for every Take, including 1). `tests/app/audio/starterLegacy.ts` deleted (nothing imported it after P89 went).
- `tests/app/P90-take-deterministic.property.test.ts` (task 11.2): now builds from beat-map and no-beat-map inputs and compares scenes, song, patches, banks, mix, tempo and fallback.
- `tests/app/P91-takes-distinct.property.test.ts` (task 11.2): now checks Passage-choice distinctness (at least 6 of 8) and drum-variant variety on long records, instead of serialized-arrangement distinctness.
- `tests/app/P92-take-invariants.property.test.ts` (task 11.2): dropped chord, key, snap-mode and note-range checks; checks no parts/patches/chords, Light_Kit shape, whole Sections within Song limits, Lanes, Pads and Project validity.
- `tests/app/audio/starterGolden.test.ts` (task 11.2): now a pure regenerate-and-compare against whatever the golden file holds (the fixed "12 cases" count became "at least one"). It fails until task 11.3 replaces `starter-take1-golden.json`.
- `tests/app/audio/starterTake.test.ts` (task 11.4): removed the "take preset ids" test (every melody and bass Factory_Preset id a take plan names; the starter writes no synth part now). The "8 distinct Arrangements" test became "Takes differ": the golden inputs have no beat maps, so all 8 Takes fell back and were identical. It now adds a beat map and uneven beat energies to each lane, and still expects 8 distinct Takes when a non-greyed stem exists, and exactly 1 (the same Fallback_Starter) when every stem is greyed or there are none. The Variant_Table test is unchanged.
- `tests/app/components/Polish.test.tsx` (task 11.4): "shows at least one punched cell of the starter's Upright bass line" read `starter.scenes[1].parts[0]`, which is now empty. It uses a hand-built Upright bass `SynthPart` instead. The Melodic_Roll assertions (punched cell at the opened window, none at the old C4 window with the "notes below" hint) are unchanged.
- `tests/app/components/starter-wiring.test.tsx` (task 10.5), "applying it" block:
  - "replaces Scenes A to D and the Song ..." expected "4 scenes, 20 bars" and a fixed 6-Section Song. It now builds a beat-mapped starter (`starterFrom`) and expects `Starter summoned: 4 scenes, <totalBars> bars, <tempo> BPM` (no Undo hint on an empty project).
  - "adds the no-key form when no Record_Key is known": dropped. The starter has no key and the announcement has no key text. The no-key behaviour is gone, not replaced.
  - "a newer destructive action replaces the starter's Undo ...": the Song length `6` became `starterFrom().song.length`; the starters are beat-mapped (`starterFrom()`, `starterFrom(2)`), and the second one no longer uses a key.
  - "starts no playback ..." and "Undo restores every Scene and the Song ...": same assertions, now built with `starterFrom()`.
  - Added: tempo and Mix set once through `setTempo` and `setMix` (announcement plus Undo hint when there was a song); Undo restores both; beat-mapped starter leaves every Lane unlocked; a mustStretch Intro gets locked Lanes and Scenes B to D stay unlocked (the table is asked to lock the voice Lane). The mustStretch case wraps `planTempo` through `vi.mock` to set the Intro flag on the real plan, because no beat map tried (about 3,500 shapes) left a Role with no in-range Passage.
  - Fixture: the fake table's buffer is 121 s (was 10 s) so a beat-mapped starter's Passages fit.
  - "Scene's phrase was out of range" cause: the old starters were built with no Lane durations, so the Fallback_Starter planned Passages up to 64 beats in and the 10 s fake buffer rejected them. `applyScene` behaved correctly. In the app `starterInputFor` passes durations, so this does not arise there.
- `tests/app/fixtures/starter-take1-golden.json` and `tests/app/audio/starterGolden.test.ts` (task 11.3): the golden was re-captured with `scripts/capture-starter-golden.ts` against the planner. The script gained 5 cases (3 beat-mapped planner cases, a too-short beat map and a no-beats-with-durations fallback), so it holds 17 cases; the count assertion changed 12 to 17 and a test now requires both planner and fallback outputs.

## Check results

- Task 11.5: `npm run typecheck` passes. Full `npm test`: 381 files, 3445 tests (3444 run, 1 todo). Runs under full-suite load showed 1 to 2 different 5 s timeouts each time (P138, `patchFile.test.ts`, `stemBounceDesk.test.ts`); each passes alone, together with `purity.test.ts` (4 files, 168 tests). No assertion failures. `tests/app/audio/purity.test.ts` passes with the five new modules.
- Fixes: `scripts/capture-starter-golden.ts` line 32 (possibly-undefined index, typecheck); `P138` test timeout raised to 30 s (200 runs of up to 300 beats; assertions unchanged); `SeanceTable.tsx` `formOfTake` no longer calls `takePlan`/`starterFormOf` because the new starter only has blues or verse-chorus (the old planner could label a take `aaba`). `starterTake.ts` and `starterChords.ts` stay as files (D8).

- Task 13.1 (Checkpoint A): `npm run typecheck` passes (all four tsc projects). Full `npm test`: 381 files passed, 3444 tests passed, 1 todo, 190 s, no timeouts on the first run, so no test or timeout was changed. `git status` shows no change under `src/rights/`, `tests/rights/` or `tests/worker/config.test.ts`; `git diff package.json package-lock.json` is empty (no new dependency). The picks list is in the section below.

## Picks checked against the real beat maps

- Command: `npx tsx scripts/dev/better-songs-picks.ts > $env:TEMP\better-songs-picks.txt` (task 12.2).
- Date: 2026-12-02.
- Data: **real beat maps and real stems** for all 3 records. No fixtures.
- Records: columbia-14093-d-down-home-blues (DHB), columbia-425-d-cecilia (Cecilia), columbia-380-d-sweet-georgia-brown (SGB). Drift = loop period minus Bar length at the Session_Tempo; % is drift over Bar length x Bars.

| Record | Take | Role | start s | end s | Bars | own BPM | Session BPM | Stretch_Ratio | mustStretch | drift ms | drift % |
|---|---|---|---|---|---|---|---|---|---|---|---|
| DHB | 1 | Intro | 0.124 | 8.138 | 4 | 122.32 | 120 | 1.0194 | false | 14.0 | 0.17 |
| DHB | 1 | Verse | 10.911 | 27.060 | 8 | 120.12 | 120 | 1.0010 | false | 149.0 | 0.93 |
| DHB | 1 | Chorus | 50.152 | 58.259 | 4 | 118.69 | 120 | 0.9891 | false | 107.0 | 1.34 |
| DHB | 1 | Break | 1.597 | 9.770 | 4 | 120.60 | 120 | 1.0050 | false | 173.0 | 2.16 |
| DHB | 2 | Intro | 2.086 | 10.344 | 4 | 118.11 | 119 | 0.9925 | false | 190.8 | 2.36 |
| DHB | 2 | Verse | 10.344 | 26.447 | 8 | 120.12 | 119 | 1.0094 | false | -31.5 | -0.19 |
| DHB | 2 | Chorus | 51.146 | 59.241 | 4 | 118.69 | 119 | 0.9974 | false | 27.8 | 0.34 |
| DHB | 2 | Break | 1.107 | 9.197 | 4 | 121.95 | 119 | 1.0248 | false | 22.8 | 0.28 |
| Cecilia | 1 | Intro | 2.097 | 12.007 | 4 | 97.72 | 98 | 0.9971 | false | 114.1 | 1.16 |
| Cecilia | 1 | Verse | 10.785 | 30.907 | 8 | 95.31 | 98 | 0.9726 | false | 530.2 | 2.71 |
| Cecilia | 1 | Chorus | 117.814 | 137.437 | 8 | 98.12 | 98 | 1.0012 | false | 31.2 | 0.16 |
| Cecilia | 1 | Break | 2.753 | 12.609 | 4 | 98.36 | 98 | 1.0037 | false | 60.1 | 0.61 |
| Cecilia | 2 | Intro | 2.753 | 12.609 | 4 | 98.36 | 98 | 1.0037 | false | 60.1 | 0.61 |
| Cecilia | 2 | Verse | 10.175 | 30.259 | 8 | 95.54 | 98 | 0.9749 | false | 492.2 | 2.51 |
| Cecilia | 2 | Chorus | 117.814 | 137.437 | 8 | 98.12 | 98 | 1.0012 | false | 31.2 | 0.16 |
| Cecilia | 2 | Break | 2.097 | 12.007 | 4 | 97.72 | 98 | 0.9971 | false | 114.1 | 1.16 |
| SGB | 1 | Intro | 135.693 | 145.160 | 4 | 98.68 | 99 | 0.9968 | false | -230.0 | -2.37 |
| SGB | 1 | Verse | 113.829 | 132.449 | 8 | 99.50 | 99 | 1.0051 | false | -773.9 | -3.99 |
| SGB | 1 | Chorus | 130.906 | 149.444 | 8 | 99.01 | 99 | 1.0001 | false | -855.9 | -4.41 |
| SGB | 1 | Break | 135.065 | 144.553 | 4 | 98.20 | 99 | 0.9919 | false | -209.0 | -2.15 |
| SGB | 2 | Intro | 135.065 | 144.553 | 4 | 98.20 | 99 | 0.9919 | false | -209.0 | -2.15 |
| SGB | 2 | Verse | 102.858 | 121.948 | 8 | 98.85 | 99 | 0.9985 | false | -303.9 | -1.57 |
| SGB | 2 | Chorus | 38.589 | 47.874 | 4 | 101.69 | 99 | 1.0272 | false | -412.0 | -4.25 |
| SGB | 2 | Break | 136.905 | 146.384 | 4 | 98.52 | 99 | 0.9952 | false | -218.0 | -2.25 |

Session_Tempo per record (seed 1): DHB Take 1 120, Take 2 119; Cecilia 98 and 98; SGB 99 and 99. No Role needs mustStretch (all 24 false).

### Voice and drums measurements

- DHB voice Bar RMS: p90 0.11293, quietest 0.00001, loudest 0.15389; threshold at VOICE_PRESENT_FRACTION 0.35 = 0.03952; voiced bars 252/317 = 79.5%.
- Cecilia voice Bar RMS: p90 0.13168, quietest 0.00000, loudest 0.16922; threshold 0.04609; voiced bars 269/296 = 90.9%.
- SGB has no voice stem.
- STARTER_DRUMS_LEVEL -9 dB = gain ratio 0.3548.
- Measurement time (beat energies for every Lane of the record): DHB 30.2 ms (5 Lanes), Cecilia 23.2 ms (3 Lanes), SGB 5.5 ms (1 Lane). Planning a Take took 1.4 to 6.6 ms.
- Measurement is under 100 ms per record, so no eager-measure task is needed (design Risk 2).

### Observations for the owner

`VOICE_PRESENT_FRACTION` (0.35) and `STARTER_DRUMS_LEVEL` (-9 dB) are unchanged. Both need your decision if you want a change.

(a) At 0.35, voiced bars are 79.5% on Down Home Blues and 90.9% on Cecilia. So few bars count as quiet-voice that an Intro chosen for a quiet voice may be rare on records like these. Raising the fraction would mark more bars as quiet; lowering it would mark fewer.

(b) Loop drift reaches about -4.4% on Sweet Georgia Brown (Chorus, Take 1), so a loop played at rate 1 drifts against the drum grid by up to about 0.86 s (855.9 ms) over its Section. The own tempo is a median interval, the loop is the real beat span, and the Session_Tempo is rounded to a whole BPM, so the three do not agree. Roles above 1% drift (15 of 24):
- DHB Take 1: Chorus 1.34%, Break 2.16%.
- DHB Take 2: Intro 2.36%.
- Cecilia Take 1: Intro 1.16%, Verse 2.71%.
- Cecilia Take 2: Verse 2.51%, Break 1.16%.
- SGB Take 1: Intro -2.37%, Verse -3.99%, Chorus -4.41%, Break -2.15%.
- SGB Take 2: Intro -2.15%, Verse -1.57%, Chorus -4.25%, Break -2.25%.

Every SGB Role drifts, all in the same direction (the loop is shorter than the grid). The 9 Roles at or below 1% are DHB Take 1 Intro and Verse, DHB Take 2 Verse, Chorus and Break, Cecilia Take 1 Chorus and Break, Cecilia Take 2 Intro and Chorus.
