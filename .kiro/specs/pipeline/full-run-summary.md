# Full local run summary (pipeline task 7)

Run: 22 November 2026, `pipeline/runs/2026-11-22/report_003.json`. Local D1 and R2 only, no `--remote`.

## Totals

| Item | Value |
| --- | --- |
| Exit code | 0 |
| Started / ended (UTC, from the report) | 09:58:22 / 13:21:09 |
| Total time | 3 h 22 min 47 s |
| Sides processed | 33 (plus Cecilia and Maple Leaf Rag from task 6, which are not in this manifest) |
| Files accepted by the publisher | 298 (`manifest_003.json`), none refused |
| Manifest status | 206 files `published`, 92 files `withheld` (each stem is a WAV and an MP3) |
| Withheld reasons in the report | 54 entries across 46 stems (a stem can have two reasons) |
| Failed | 8 sides, all `screen-failed` (see below) |
| Peak GPU memory | 26,784 MiB of 32,607 MiB, at 03:06:37 local time (`gpu.log`) |

The 12 vocal-less sides carry the note `band-is-clean-record`: their band is the restored record.

## Failures and fix

All 8 sides in the content screen failed with `screen-failed`, and `pipeline/review/screen.json` was never written.

- Cause: `_Night._screen_phase` called `separator.voice(...)` with a bare NumPy array. `RealSeparator.voice` reads `gained.samples`, so it raised `AttributeError`, which the guard turned into `screen-failed`. The fakes accepted any type, so the tests did not see it.
- Fix: `pipeline/night.py` wraps the record in `Audio(...)`. `tests/pipeline/fakes.py` `FakeSeparator.voice` now asserts it receives an `Audio`; the two content-screen tests in `test_night.py` fail without the fix and pass with it.
- Re-run: `pipeline/runs/screen-driver.py` (local only, publish is a no-op) re-ran only the screen for those 8 sides; `report_005.json` shows exit 0, 8 sides screened, no failures. `report_004.json` is the first attempt, made with `DIAG=1` to find the cause; it failed the same way.
- Result in `pipeline/review/screen.json` (categories and timestamps only):

| Side | Findings |
| --- | --- |
| columbia-14079-d-dixie-flyer-blues | minstrel-term, 169.5 to 176.0 s (voice) |
| columbia-387-d-take-em-to-the-door | ableist, 62.8 to 71.7 s (voice); ableist, 65.4 to 69.0 s (record) |
| okeh-8267-shake-that-thing | minstrel-term, 61.2 to 70.1 s (voice); minstrel-term, 67.9 to 71.1 s (record) |
| columbia-386-d-yes-sir-thats-my-baby, columbia-410-d-collegiate, columbia-415-d-row-row-rosie, columbia-501-d-that-certain-party, okeh-40321-cake-walking-babies-from-home | none found |

Ratings are not set. A person rates each side; these findings are only proposals for that.

## Published and withheld per side

Every side also published its `clean` and `dust` files. "Published" below lists the other stems. `i:` means an instrument stem.

| Side | Published stems | Withheld (reason) |
| --- | --- | --- |
| columbia-14093-d-down-home-blues | i:piano, voice | band (leak-below-threshold); i:cornet (silent-chunk, leak-below-threshold); i:tuba (silent-chunk) |
| columbia-14093-d-go-back-where-you-stayed-last-night | voice | band (leak-below-threshold); i:cornet (correlated-with-instrument-piano); i:piano (correlated-with-band); i:tuba (correlated-with-instrument-cornet) |
| columbia-14097-d-kitchen-mechanic-blues | none | band (leak-below-threshold); i:banjo (leak-below-threshold, correlated-with-instrument-clarinet); i:clarinet (leak-below-threshold, correlated-with-instrument-banjo); i:piano (leak-below-threshold, correlated-with-instrument-banjo); voice (leak-below-threshold) |
| columbia-14097-d-my-two-timing-papa | none | band (leak-below-threshold); i:banjo (correlated-with-instrument-clarinet); i:clarinet (leak-below-threshold, correlated-with-instrument-banjo); i:piano (leak-below-threshold, correlated-with-instrument-banjo); voice (kept-below-threshold) |
| columbia-14098-d-my-man-blues | band | i:piano (silent-chunk); voice (leak-below-threshold) |
| columbia-14098-d-nobodys-blues-but-mine | none | band (leak-below-threshold); i:clarinet (leak-below-threshold); voice (leak-below-threshold, kept-below-threshold) |
| columbia-15035-d-drunkards-dream | band, i:guitar, voice | none |
| columbia-15036-d-i-wish-i-was-single-again | band, voice | i:guitar (correlated-with-band) |
| columbia-15037-d-the-john-t-scopes-trial | band, voice | i:guitar (correlated-with-instrument-violin); i:violin (correlated-with-instrument-guitar) |
| columbia-380-d-sweet-georgia-brown | band | none |
| columbia-383-d-money-blues | band | none |
| columbia-395-d-sugar-foot-stomp | band | none |
| columbia-395-d-what-cha-call-em-blues | band | none |
| columbia-398-d-if-you-knew-susie-like-i-know-susie | band, i:piano | none |
| columbia-405-d-let-me-call-you-sweetheart | band, i:guitar, voice | none |
| columbia-405-d-silver-threads-among-the-gold | band, i:guitar, voice | none |
| columbia-413-d-ukulele-lady | band | none |
| columbia-417-d-is-my-name-written-there | voice | band (leak-below-threshold) |
| columbia-422-d-manhattan | band | none |
| columbia-433-d-brother-youve-got-me-wrong | none | band (leak-below-threshold); voice (kept-below-threshold) |
| columbia-437-d-the-girl-i-left-behind-me | band, voice | i:guitar (leak-below-threshold); i:violin (leak-below-threshold) |
| columbia-439-d-milenberg-joys | band | none |
| columbia-439-d-tin-roof-blues | band | none |
| columbia-456-d-brown-eyes-why-are-you-blue | band | none |
| columbia-463-d-kathleen-mavourneen | none | band (leak-below-threshold); voice (leak-below-threshold) |
| columbia-472-d-loud-speakin-papa-youd-better-speak-easy-to-me | i:piano | band (leak-below-threshold); i:bass-saxophone (leak-below-threshold); i:cornet (leak-below-threshold); voice (leak-below-threshold) |
| columbia-483-d-five-foot-two-eyes-of-blue-has-anybody-seen-my-girl | none | band (leak-below-threshold); voice (kept-below-threshold) |
| columbia-487-d-dinah | voice | band (leak-below-threshold) |
| columbia-487-d-sweet-man | none | band (leak-below-threshold); voice (kept-below-threshold) |
| columbia-489-d-stomp-off-lets-go | band | none |
| columbia-505-d-im-sitting-on-top-of-the-world | voice | band (leak-below-threshold); i:piano (leak-below-threshold, correlated-with-band) |
| okeh-8205-morning-dove-blues | voice | band (leak-below-threshold); i:cornet (correlated-with-instrument-piano); i:piano (correlated-with-instrument-cornet) |
| victor-19688-sweet-georgia-brown | band | none |

## Final checks (22 November 2026, after the fix)

- `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline`: 743 passed, 2 deselected.
- `npm run typecheck`: passed.
- `npm test`: 76 files, 780 tests passed.
- Nothing under `src/rights/` or `tests/rights/` was touched; no deploy, no `--remote`, no commits.

## Notes

- `night.log` is empty and `night.err.log` holds only progress bars, because the screen swallows exception text on purpose (a message could hold a transcript). The cause was found by running `screen-driver.py` with `DIAG=1`, which prints only file, line and function of each frame.
- The gpu.log timestamps are local time (UTC-7); the report's are UTC. `gpu.log` also holds the later screen re-runs, whose memory use was lower than the peak above.
- Many sides have a band or voice below the starting thresholds. Those are for review by ear, which the thresholds are meant to be retuned from.
