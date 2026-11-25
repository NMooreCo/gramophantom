# Guest spirits: implementation notes

## Results

| Command | Result |
| --- | --- |
| `npm run typecheck` | passed |
| `npm test` | 251 files, 2279 tests passed, 1 todo (no assertion weakened) |
| `npm run build` | passed; the picker is its own chunk (`GuestPicker-*.js`, about 7 kB) |
| `npm run check:bundle` | passed; the guest chunk marker is outside the entry chunk |
| `npm run check:licenses` | passed; no new dependency |
| `npx tsx scripts/check-guest-scenario.ts` (Dev_Server, 1280x800, 768x1024, 360x780) | 103 of 103 checks passed |

Screenshots and `guest-results.json` are in `checks/`. The rights gate module and its protected tests were not touched (git status shows no change there).

Scenario at all three widths: on Down Home Blues, "Borrow from another record" opened by keyboard, searched, picked
Fletcher Henderson's Money Blues (Hot Jazz) and its band, filled a new bank, played the pad from its key, recorded it
into the step row, ran Bounce stems. The zip holds `Fletcher Henderson's Orchestra - Money Blues - 1925 - song-bank-b.wav`
(peak above 0), no host WAV carries the guest, and `provenance.txt` names Down Home Blues first, Money Blues second,
each with rule and transfer credit, with one closing sentence. The only guest audio request is the one for the chosen spirit.
A saved v3 project whose guest is sealed (Paddlin' Madelin' Home, 1926) loads, shows "unavailable" on the pad and requests no audio.

## Tests added

- P71 picker offers only cleared records; P72 provenance names exactly the audible records; P73 migration lossless and total;
  P74 unavailable guest renders silence (real `bounce()` on the stand-in renderer).
- `tests/app/screens/guestBounce.test.ts`: reviewer case. A guest whose provenance fetch rejects is absent from the audio,
  absent from the provenance and reported as silent, for Bounce song and Bounce stems. Also: records named in the provenance
  equal records with audio across six failure modes; host failure ships nothing; host-only bounce unchanged; guest track naming and skipping.
- `tests/worker/guest-listing.test.ts`: sealed, withheld, hidden, pending and serious records never listed as cleared; hidden and missing records share one refusal.
- `tests/app/engine/guestCache.test.ts`, `tests/app/audio/guestEntry.test.ts`: cache contract, validation, fills, accessible names.

## Existing tests updated (schema 2 to 3)

`generators.ts` (`projectFile` is now version 3 with `guests: []`; added guest generators and `projectFileV2`),
`P50-migration-lossless` (v1 now goes through `migrateV2`), `projectSchema.test`, `projectMigrate.test`, `projectFile.test`
(the refused version is now 4), and the fixtures in `song-builder` a11y, `ProjectFileBar`, `announcements` and `section-options` tests.

## Deviations from the spec

- **Provenance before render.** `guestBounce.ts` re-checks each guest, fetches every provenance, loads audio, and builds the
  file from the guests whose audio survived. Any guest that fails a step is silent and unnamed (reviewer note).
- **Short title.** Not `shortName` (12 characters turns "Down Home Blues" into "Down H."). `guestShortTitle` keeps up to 24 characters at a word boundary.
- **Chunk split.** Only the picker is lazy. `guestCache.ts`, `useGuests.ts` and the label code sit in the table chunk, which is itself lazy.
- **Browser checks.** One new script, `scripts/check-guest-scenario.ts`, covers 9.1 to 9.3 instead of extending the 1455-line `check-browser.ts` and `look-v2-shots.ts`.
- **Hot Jazz record.** The scenario uses `columbia-383-d-money-blues`; the design named an OKeh blues record.
- **Requirement 13.** One Track per bank, named from the guest only when every filled pad shares one guest; mixed banks keep the bank's name.
- **Optional tests not written:** P75 to P85 and the component tests of 7.19 (spirit listing, fill undo, voice-plan independence, live-engine silence while loading). Covered in part by the unit tests above.
- **Requirement detailing and `tasks.md` statuses.** The per-requirement detailing pass was skipped, and task checkboxes in `tasks.md` were not updated.
- Undo after a borrowed fill restores the banks; the unused guest entry drops at the next save (pruned by `pruneUnusedGuests`).
- The Dev_Server log shows many "AudioContext was not allowed to start" messages from Tone before the first click. Not investigated; not caused by guest audio, which decodes on an offline context.

## Open items

- Regression run of the existing browser checks (superseded by "Regression cleanup" below), written to `checks/regression/` (both scripts now take `GRAMOPHANTOM_CHECKS_DIR`, which redirects every output; earlier specs' folders are untouched):
  - `check-browser.ts`: 82 passed, 32 failed (shop-redesign 23 of 43, song-builder 59 of 71).
  - `look-v2-shots.ts`: 30 screenshots written, 9 `MISS` lines (`.pad not found`).
  - The same runs on the committed code (this change stashed) gave the identical 32 failures and 9 misses, with no difference in names. So none comes from the schema change. The causes are stale checks from earlier specs: they look for the old eight-pad `.pad` component, which no screen mounts now; they expect one "Bounce song" button where the screen has two; and they expect a 20-bar starter where the starter is now 28 bars. Not fixed here: that means editing earlier specs' checks, or the UI, outside this feature.
  - Because the old pad checks fail before they reach the Project, they do not exercise saving. Saving, reloading and loading a v3 file are covered by `check-guest-scenario.ts` and the unit and property tests; v2 and v1 files loading in a browser is covered only by those unit and property tests.
- Guest key and tempo come from the first stem entry that lists them; a record whose stems disagree shows the first.

## Regression cleanup

The 32 failures and 9 misses found in the regression run were stale checks from earlier specs (the same on the committed code). Fixed, without loosening any assertion:

- **Old eight-pad `.pad` component** (`check-browser.ts`, `look-v2-shots.ts`). No screen mounts it now. The ready selector is `.pb-pad` (16 pads). The pad bank starts empty, so the checks first fill pads 9 to 16 with the phrase's 8 equal slices through the Chop panel (Equal 8, first pad 9, "Fill bank A from 9"). That puts the old eight slices on the keys A S D F J K L ; as before. New check `chop-fills-pads-9-to-16` (and `pads-filled-from-phrase` in the song-builder section) verifies the fill. Kept as they were: pads ready before input; each pad by click and by key with a flash within 50 ms and an audible peak, now expecting meter index 8 to 15; a pad-1 hit landing on its step (label now `Bank A pad 9 (A), step N, on`); drag replaces the selection; no sideways scroll; sizes.
- **Two buttons named "Bounce song".** One is the dance card's, the other is the séance guide's step button, which only moves focus to the real control, so they do different things. The guide's step buttons now carry `aria-label="Go to: <step>"` (the visible words stay inside the name). The checks target the real button by `button[data-bounce-song]`. New check `bounce-song-accessible-name-is-unique` asserts exactly one button named "Bounce song"; new unit test in `first-visit.test.tsx` covers the guide's names. The guide's "Summon a starter" and "Play song" steps had the same problem and are fixed the same way. The guide's "Got it" is unchanged.
- **Starter length.** The check reads the record's crate from the API and expects `starterSections(starterFormOf(crate))` bars (28 for blues, 20 otherwise), not a fixed 20.
- **Two stale selectors in the `--only` modes of `look-v2-shots.ts`**, found by running them: the bounce shot clicked the first button whose name contains "Bounce song" (now `button[data-bounce-song]`), and the synths shot named the Patch bar `.pb`, which is now also the pad bank panel's class, so on a phone it found the panel on another tab (now `.pb[aria-label='Patch']`).
- **Not fixed, noted:** `.pb`, `.pb-field` and `.pb-label` are class names shared by the Patch bar (`patchbar.css`) and the pad bank panel (`padbank.css`). Both are flex columns, so nothing looks wrong, but a later style change to one would change the other. Renaming is a UI-wide change, outside this cleanup.

Results with `GRAMOPHANTOM_CHECKS_DIR` unset (earlier specs' folders refreshed):

| Run | Result |
| --- | --- |
| `check-browser.ts` | "All checks passed": shop-redesign 44 of 44, song-builder 77 of 77 |
| `look-v2-shots.ts` | 30 screenshots, 0 MISS |
| `look-v2-shots.ts --only song-builder` | ALL PASS |
| `look-v2-shots.ts --only song-builder-starter` | ALL PASS |
| `check-browser.ts --only first-visit` (output to a temp folder) | 53 pass, 0 fail |

Final commands: `npm run typecheck`, `npm test` (251 files, 2280 tests, 1 todo), `npm run build`, `npm run check:bundle`, `npm run check:licenses` all pass.