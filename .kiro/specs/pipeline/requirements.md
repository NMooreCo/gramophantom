# Requirements Document

## Introduction

The pipeline is the overnight audio job of Gramophantom. Each night it takes the work list that the catalog writes, splits every cleared record into voice, band and instrument stems, scores each stem, adds a tempo map, key and loop points, and hands the finished files to the catalog's publisher through a manifest. It also transcribes vocal records that still wait for a content rating, so a person can review the screened terms. It is Python 3.13 in `pipeline/.venv`, runs on this PC's RTX 5090, is started as `python -m pipeline.night [--remote]` from the repo root, and is never in the request path. The Night Shift app, which lives in another repo, starts it with `--remote`. Without that flag every catalog command runs against the local D1 and R2.

The rules for the audio come from `.kiro/steering/audio-standards.md`. The rules for who may be published come from the catalog, never from the pipeline: the pipeline never decides rights, never imports `src/rights/`, and never changes a content rating.

The formats of `pipeline/queue.json`, the manifest, `pipeline/review/decisions.json`, `pipeline/review/screen.json`, `pipeline/runs/<date>/report.json` and `pipeline/run.lock` are written into `design.md`, because the Night Shift builds against them. This document names each format and states what it must carry.

**Requirement tags.** R2.1, R2.5, R3.1, R3.2, R3.3, R3.4 and R6.1 are the record-shop requirement IDs this spec implements. Each stays in the text of its criterion and in the heading of the property that tests it. R3.5 (model, version and settings recorded with every stem) is referenced where the manifest carries them.

**Property tags and renumbering.** The record-shop spec already uses P13 (the tempo fold) and P22 (export file names). The pipeline's two properties that were drafted as P13 and P22 are therefore renumbered to the next free IDs: the pipeline's "same output when processed twice" property is **P26** (was P13), and its "silent chunk redraw" property is **P27** (was P22). P8, P9 and P23 are free in every existing spec (rights-gate P1 to P5, P14 to P17 and P24; catalog-api P11, P18, P19 and P25; record-shop P10, P12, P13, P20, P21 and P22) and keep their numbers. The record-shop design says its next new property takes the next free ID from P26; the owner should move that note to P28 so the IDs stay unique.

**Assumptions.**

- The "with dust" version of a stem is that stem played together with the `dust` track, as `audio-standards.md` defines it. The pipeline writes the `dust` file and the shop does the mixing. R3.1's "with dust" mix is met by the `dust` file plus the stems.
- The `original` file of each side was published earlier from the originals manifest. The pipeline checks the original and reads it, and publishes only files it makes.
- The queue lists no vocal flag and no personnel. The pipeline reads the `vocal` flag and the `personnel` list of each side from the launch catalog file (`data/catalog/launch-catalog.json`, read-only, path set in Settings). The Pipeline takes nothing about rights from that file.
- The pipeline publishes the tempo map and does not time-stretch any stem. The app's stretcher locks stems to the session tempo using the tempo map.

**Amendment to catalog-api.** Requirement 6, criterion 1 of the catalog-api spec says each manifest file lists exactly 13 fields. Requirement 16 below adds four optional fields (`tempoMap`, `musicalKey`, `loopPoints`, `durationSec`) and amends that criterion. The change lives in `src/catalog/` (`manifest.ts`, `publisher.ts`) with tests under `tests/catalog/`, and never in `src/rights/` or `tests/rights/`.

**Out of scope.** The Night Shift app, deploying anything (no `cf deploy`), running any command with `--remote` during development, editing rights code, Whisper or model training, and git commits (the owner commits after review). Real record audio never appears in tests.

## Glossary

- **Pipeline**: The Python package `pipeline/`, run as `python -m pipeline.night`.
- **Night_Run**: One execution of the Pipeline, from the lock being taken to the lock being released.
- **Remote_Flag**: The `--remote` command-line option of a Night_Run.
- **Settings_File**: The one JSON file, outside git, that holds the Pipeline's Settings. Its default path is `C:\Nick\Kiroween\pipeline-settings\settings.json`.
- **Settings**: The values read from the Settings_File: the model weights folder, the Originals_Manifest path, the Term_List path, the thresholds, the Catalog_File path, the full path to `npm.cmd`, the paths of the ffmpeg program and of the SAM Python interpreter, and the retry limit.
- **Term_List**: A JSON file in `C:\Nick\Kiroween\pipeline-settings\` that lists the screened terms, each with its category. It lives outside the repo.
- **Catalog_Runner**: The Pipeline component that starts `npm run catalog:queue` and `npm run catalog:publish` as child processes, using the full npm path from Settings and an argument list, never a shell string.
- **Queue_File**: `pipeline/queue.json`, in the `gramophantom-queue/1` format that the catalog's Queue_Writer writes.
- **Side**: One side of a disc, identified by its side id.
- **Pending_Vocal_Side**: A Side listed in the `transcripts` list of the Queue_File.
- **Separation_Side**: A Side listed in the `separate` list of the Queue_File.
- **Catalog_File**: `data/catalog/launch-catalog.json`, read only for each Side's `vocal` flag and `personnel` list.
- **Originals_Manifest**: The JSON file, in the `gramophantom-manifest/1` format, that maps each Side to its original MP3 on this PC with its SHA-256 and source URL.
- **Original**: The unedited MP3 file for a Side, found through the Originals_Manifest.
- **Stem**: A file of kind `clean`, `dust`, `voice`, `band` or `instrument-<name>`, in WAV or MP3 format.
- **Instrument_Stem**: A Stem of kind `instrument-<name>`, where `<name>` is the instrument's lowercase hyphenated name from the Side's personnel list.
- **Separator**: The Python interface that splits audio, with methods for voice, band and instrument. The real implementation runs the models; the Fake_Separator runs on synthetic audio.
- **Fake_Separator**: A test implementation of the Separator interface that returns known parts of synthetic audio and can be told to return near-silent chunks.
- **Sam_Worker**: A subprocess started from `pipeline/.venv-sam` that runs SAM Audio. It reads one JSON request on standard input and writes one JSON reply on standard output.
- **Chunk**: A 20-second slice of a generated Stem, with 2-second crossfades between neighbours.
- **Near_Silent_Chunk**: A Chunk whose level is below the silence floor in Settings while the same time span of its input is above the activity floor in Settings.
- **Redraw**: A new generation of one Chunk by SAM Audio.
- **Retry_Limit**: The most Redraws allowed for one Chunk. The Settings default is 4.
- **Quality_Scorer**: The Pipeline component that measures each Stem with three listeners (Demucs htdemucs_ft, htdemucs_6s and Kim's Mel-Band RoFormer) and takes the median of the three.
- **Leak_Score**: For a Stem, how many decibels below the Stem the other parts sit. A larger value is better.
- **Kept_Score**: For a Stem, the fraction of its own part that the Stem keeps, from 0 to 1. A larger value is better.
- **Threshold**: The minimum Leak_Score or Kept_Score that a Stem kind needs to publish, from Settings. The starting values are in Requirement 9.
- **Withheld_Stem**: A Stem that the Pipeline did not mark for publishing, with a reason. It is written to the manifest with status `withheld` and its file is kept in the Review_Folder.
- **Review_Folder**: `pipeline/review/`.
- **Screen_File**: `pipeline/review/screen.json`, where the Content_Screen writes its results.
- **Decisions_File**: `pipeline/review/decisions.json`, which a person writes to approve or reject Withheld_Stems.
- **Content_Screen**: The Pipeline step that transcribes a Pending_Vocal_Side and records which screened terms occur and when.
- **Tempo_Map**: A record-level list with one marker per beat, in seconds, plus `medianBpm`.
- **Loop**: A pair of loop points on beat markers of the Tempo_Map that spans whole bars.
- **Shared_Gain**: The single gain, in decibels, applied to every file of one Side so the loudest peak of the gained original is -1 dBFS.
- **Gained_Original**: The Original decoded to 48 kHz mono 32-bit float and multiplied by the Shared_Gain.
- **Pipeline_Manifest**: A file in the `gramophantom-manifest/1` format that the Pipeline writes and gives to `npm run catalog:publish`.
- **Publisher**: The catalog's `catalog:publish` script.
- **Work_Folder**: `pipeline/work/`, where the Pipeline keeps per-Side state and files between runs.
- **Side_State**: The record in the Work_Folder of how far one Side has got and which files it has, written atomically.
- **Report_File**: `pipeline/runs/<date>/report.json`, where `<date>` is the UTC calendar date on which the Night_Run started.
- **Lock_File**: `pipeline/run.lock`, a JSON file holding `{pid, started}`.
- **Stale_Lock**: A Lock_File whose `pid` is not a running process, or that is empty, is not valid JSON, or holds no positive integer `pid` (Requirement 3, criterion 4).

## Requirements

### Requirement 1: Night run entry point and step order

**User Story:** As the Night Shift, I want to start one command and read one report, so that I can run the pipeline unattended each night.

#### Acceptance Criteria

1. (R6.1) WHEN `python -m pipeline.night` is started from the repo root, THE Pipeline SHALL run one Night_Run that executes these steps in order: take the Lock_File, read the Settings, check the GPU, refresh the Queue_File, run the Content_Screen on each Pending_Vocal_Side, process each Separation_Side, apply the Decisions_File, write the Pipeline_Manifest and run the Publisher, write the Report_File, release the Lock_File.
2. WHEN the Remote_Flag is given, THE Catalog_Runner SHALL add `--remote` to both the queue command and the publish command of that Night_Run.
3. WHILE the Remote_Flag is absent, THE Catalog_Runner SHALL pass no `--remote` argument to any command.
4. THE Pipeline SHALL read the Remote_Flag only from the command line of the Night_Run, and SHALL NOT add `--remote` from Settings, an environment variable or any default.
5. WHEN the Settings have been read, THE Pipeline SHALL confirm that `torch.cuda.is_available()` is true before loading any model, and IF it is false, THEN THE Pipeline SHALL stop with exit code 3 and a message that names the GPU check.
6. IF a live Lock_File blocks the Night_Run (Requirement 3, criterion 2), THEN THE Pipeline SHALL exit with code 2, write no Report_File, and leave the Lock_File untouched.
7. IF the Lock_File is a Stale_Lock (Requirement 3, criterion 4), THEN THE Pipeline SHALL replace it, continue the Night_Run, and record the replaced `pid` in the Report_File.
8. WHEN a Night_Run ends after it took the lock, THE Pipeline SHALL delete the Lock_File only if the Lock_File holds this process's `pid`.
9. IF the Settings_File is missing, is not valid JSON, or holds an invalid value (Requirement 2, criteria 3 to 6), THEN THE Pipeline SHALL stop before any work with exit code 3.
10. IF the Queue_File lists no Pending_Vocal_Side and no Separation_Side and the Decisions_File holds no decision to apply, THEN THE Pipeline SHALL write a Report_File with empty lists and exit with code 0.
11. IF one Side fails during a Night_Run, THEN THE Pipeline SHALL record the Side and its error in the Report_File and continue with the next Side.
12. WHEN a Night_Run reaches its end, THE Pipeline SHALL exit with code 0 only if the Publisher exited with code 0 or was skipped under Requirement 13, criterion 12, and refused no file, and SHALL exit with code 1 in every other case.

### Requirement 2: Settings

**User Story:** As the owner, I want the machine-specific values in one file outside git, so that no path, term or threshold is hard-coded in the repo.

#### Acceptance Criteria

1. WHEN a Night_Run starts, THE Pipeline SHALL read the Settings_File from the first of these that is set: the path given by `--settings <path>`, the path in the environment variable `GRAMOPHANTOM_PIPELINE_SETTINGS`, the path `C:\Nick\Kiroween\pipeline-settings\settings.json`.
2. IF the Settings_File at the chosen path cannot be read, THEN THE Pipeline SHALL stop with exit code 3 and SHALL NOT fall back to a later path in the list of criterion 1.
3. THE Settings_File SHALL hold the weights folder, the Originals_Manifest path, the Term_List path, the Catalog_File path, the full path to `npm.cmd`, the ffmpeg path, the path to the SAM Python interpreter, the Retry_Limit, the queue timeout in seconds, the Sam_Worker timeout in seconds, the beats per bar, the near-silence floors (silence floor and activity floor), the Chunk length and crossfade length, the correlation limit for Instrument_Stems, and every Threshold.
4. IF a Settings value is missing or has the wrong type, or a path value points to a path that does not exist, THEN THE Pipeline SHALL stop before any work with exit code 3.
5. THE Pipeline SHALL accept only these ranges: Retry_Limit an integer from 0 to 20; Chunk length from 5 to 60 seconds; crossfade length greater than 0 and less than half the Chunk length; correlation limit greater than 0 and at most 1; each Kept_Score Threshold greater than 0 and at most 1; each Leak_Score Threshold from 0 to 120 dB; the silence floor and the activity floor each at most 0 dB; queue timeout and Sam_Worker timeout each a positive number of seconds; beats per bar an integer of at least 1.
6. IF one or more Settings keys are invalid under criterion 4 or 5, THEN THE Pipeline SHALL write one message per invalid key to standard error, each naming the key and never the value, and SHALL exit with code 3.
7. THE Settings_File SHALL be created with these starting values: Retry_Limit 4, Chunk length 20 seconds, crossfade length 2 seconds, correlation limit 0.8, Leak_Score Thresholds of 40 dB for `voice` and 30 dB for `band` and Instrument_Stems, Kept_Score Threshold 0.90 for `voice`, queue timeout 600 seconds, beats per bar 4, and a Sam_Worker timeout that `design.md` sets.
8. THE Pipeline SHALL be given the path to npm only through the Settings_File, so that `python -m pipeline.night` needs no `PATH` entry for npm.
9. THE Pipeline SHALL write no Term_List entry and no Settings value into any file under `pipeline/runs/` or `pipeline/review/`.
10. WHERE the Settings_File does not yet exist, THE implementation tasks SHALL create it at `C:\Nick\Kiroween\pipeline-settings\settings.json` with this machine's values, and SHALL leave it out of git.

### Requirement 3: Run lock

**User Story:** As the owner, I want two runs never to work at once, so that a missed run caught up by Crew cannot collide with a running one.

#### Acceptance Criteria

1. WHEN a Night_Run starts, THE Pipeline SHALL create the Lock_File with an exclusive create, before it reads the Settings, and SHALL write `{pid, started}`, where `pid` is the process id and `started` is the UTC start time in ISO 8601.
2. IF the Lock_File exists and its `pid` is a running process, THEN THE Pipeline SHALL exit with code 2 without changing the Lock_File and without touching any other file.
3. IF the Lock_File exists and is a Stale_Lock, THEN THE Pipeline SHALL replace it and continue.
4. THE Pipeline SHALL treat a Lock_File as a Stale_Lock when its `pid` is not a running process, or when the file is empty, is not valid JSON, or holds no positive integer `pid`.
5. THE Pipeline SHALL decide whether a `pid` is running without sending any signal to that process, because on Windows `os.kill(pid, 0)` ends the target process.
6. WHEN a Night_Run ends for any reason, including an exception, THE Pipeline SHALL delete the Lock_File only if it still holds this process's `pid`.
7. WHEN two Night_Runs start at the same moment, THE Pipeline SHALL let exactly one of them take the lock, and the other SHALL exit with code 2.
8. IF reading, creating, replacing or deleting the Lock_File fails with a filesystem error other than the exclusive-create conflict, THEN THE Pipeline SHALL exit with code 3.

### Requirement 4: Work list and catalog commands

**User Story:** As the shop owner, I want the pipeline to process only what the catalog queues, so that the pipeline never decides rights.

#### Acceptance Criteria

1. WHEN the Night_Run reaches its refresh step, THE Catalog_Runner SHALL run `<npm path> run catalog:queue` with the repo root as working directory, and SHALL wait for it to finish. The place of `--remote` in the argument list is settled in `design.md`.
2. IF `catalog:queue` runs longer than the queue timeout in Settings (600 seconds at the starting value), THEN THE Catalog_Runner SHALL kill the child process and THE Pipeline SHALL count the run as a queue failure.
3. IF `catalog:queue` fails (a non-zero exit code, a timeout, or an npm path that cannot be started), THEN THE Pipeline SHALL stop the Night_Run, write a Report_File that records the failure, leave the Queue_File untouched, and exit with code 1.
4. IF the Queue_File is missing, is not valid JSON, or has a `format` other than `gramophantom-queue/1`, THEN THE Pipeline SHALL stop the Night_Run, write a Report_File that records the problem, and exit with code 1.
5. THE Pipeline SHALL process only the Sides listed in the Queue_File, plus the Sides that already hold Side_State awaiting a decision or a publish.
6. WHEN a side id appears more than once in one list of the Queue_File, THE Pipeline SHALL process that Side once for that list.
7. THE Pipeline SHALL start npm only through the full path from Settings, with an argument list and no shell, so that the `.cmd` file runs on Windows.
8. THE Pipeline SHALL import nothing from `src/rights/`, and SHALL contain no rights rule, no year cutoff and no gate result.
9. IF a Separation_Side is absent from the Catalog_File, THEN THE Pipeline SHALL record that Side as failed with the error `side-not-in-catalog`.
10. THE Pipeline tests SHALL use a fake Catalog_Runner and SHALL start no real npm process.

### Requirement 5: Original check

**User Story:** As the shop owner, I want every record processed from an untouched original, so that the provenance holds up.

#### Acceptance Criteria

1. (R2.1) WHEN the Pipeline processes a Side, THE Pipeline SHALL look up the Original in the Originals_Manifest by the Side's id.
2. (R2.1) WHEN the Original is found, THE Pipeline SHALL compute the SHA-256 of the file and compare it with the SHA-256 in the Originals_Manifest, ignoring letter case, before any decoding.
3. (R2.1) IF the computed SHA-256 differs from the Originals_Manifest, THEN THE Pipeline SHALL record the Side as failed with the error `original-checksum-mismatch`.
4. (R2.1) IF the Original file is missing, THEN THE Pipeline SHALL record the Side as failed with the error `original-missing`.
5. (R2.1) IF the Originals_Manifest has no entry or more than one entry for the Side's id, THEN THE Pipeline SHALL record the Side as failed with the error `original-not-listed`.
6. (R2.1) WHEN a Side fails under criterion 3, 4 or 5, THE Pipeline SHALL write no output file and no Side_State for that Side.
7. (R2.1) THE Pipeline SHALL open the Original read-only, and SHALL leave it unchanged: no write, rename, re-encode or move.
8. (R2.1) WHEN the Pipeline writes the Side's Side_State, THE Pipeline SHALL record the Original's SHA-256 and source URL from the Originals_Manifest.
9. (R2.1) WHEN a Stem enters the Pipeline_Manifest, THE Pipeline SHALL set its `sourceUrl` to the source URL recorded for the Original.
10. WHEN the Original's SHA-256 in the Originals_Manifest differs from the one in an existing Side_State, THE Pipeline SHALL discard that Side's work files and process the Side again, and SHALL NOT delete the Original or any file already confirmed published.

### Requirement 6: Content screen

**User Story:** As the shop owner, I want vocal records screened for terms a person must hear, so that nothing goes live unrated.

#### Acceptance Criteria

1. (R2.5) WHEN a Pending_Vocal_Side has no entry in the Screen_File for its current Original SHA-256, THE Content_Screen SHALL isolate the singing as a voice track and transcribe it with Whisper large-v3.
2. (R2.5) WHEN the voice track has been transcribed, THE Content_Screen SHALL also transcribe the whole record with Whisper large-v3.
3. (R2.5) WHEN a transcript contains a term from the Term_List as a whole word, matched ignoring letter case, THE Content_Screen SHALL add one Screen_File entry carrying the Side's id, the term's category, the start and end time in seconds rounded to 0.1 s, and the `source` (`voice` or `record`).
4. THE Content_Screen SHALL write no matched term, no transcript text and no slur into the Screen_File, the Report_File, a log line or any test.
5. WHEN no term matches in a Side, THE Content_Screen SHALL write an entry for that Side with an empty list of terms, so that the Side is not transcribed again.
6. THE Content_Screen SHALL NOT change, propose to the catalog, or write any content rating, and SHALL NOT write to `data/catalog/`.
7. WHEN Whisper large-v3 is loaded, THE Content_Screen SHALL load it from the Hugging Face cache on this PC, offline.
8. IF the Whisper large-v3 files are not in the Hugging Face cache, THEN THE Content_Screen SHALL record each Pending_Vocal_Side as failed with the error `whisper-model-missing`, SHALL write no Screen_File entry for it, and SHALL download nothing.
9. IF transcription or matching fails for a Side, THEN THE Content_Screen SHALL record that Side as failed with the error `screen-failed` and SHALL write no Screen_File entry for it.
10. IF the Term_List is missing, is not valid JSON, or does not match its format, THEN THE Content_Screen SHALL record each Pending_Vocal_Side as failed with the error `term-list-invalid` and SHALL write no Screen_File entry for it.
11. WHEN the Original SHA-256 of a Side differs from the one in its Screen_File entry, THE Content_Screen SHALL replace that entry with a new one.
12. WHEN the Content_Screen runs a second time on the same Pending_Vocal_Side and Original, THE Content_Screen SHALL run no transcription and SHALL leave the Screen_File with the same entries as after the first run.
13. THE Content_Screen SHALL write the Screen_File atomically, by writing a temporary file in the same folder and renaming it.
14. THE tests SHALL use a fake transcriber and placeholder terms such as `term-a` with categories such as `category-x`, and SHALL contain no real screened term.
15. WHEN the Content_Screen transcribes a clip (the voice track or the whole record), THE Content_Screen SHALL run Whisper large-v3 as one sequential long-form pass over the whole clip with `return_timestamps=True`, and SHALL NOT set `chunk_length_s`, so that the transcript keeps its accuracy and the segment times of criterion 3 come from that one pass.

### Requirement 7: Voice and band separation

**User Story:** As a producer, I want clean voice and band stems, so that I can sample them.

#### Acceptance Criteria

1. WHEN a Separation_Side has a verified Original, THE Pipeline SHALL decode it with ffmpeg to 48 kHz mono 32-bit float and compute one Shared_Gain that puts the loudest peak of the Gained_Original at -1.0 dBFS, plus or minus 0.1 dB.
2. IF ffmpeg cannot decode the Original, THEN THE Pipeline SHALL record the Side as failed with the error `decode-failed`.
3. WHERE the Catalog_File marks a Separation_Side as vocal, THE Separator SHALL produce the voice track by running the four RoFormer voice models listed in `pipeline/models.json` through audio-separator and keeping, in each time-frequency cell, the quietest of the four.
4. WHERE the Catalog_File marks a Separation_Side as vocal and, in a time-frequency cell, one model's magnitude is at least 20 dB below the median of the other three, THE Separator SHALL keep the second quietest of the four in that cell.
5. WHERE the Catalog_File marks a Separation_Side as not vocal, THE Pipeline SHALL produce no `voice` Stem, and the band SHALL be the whole restored record (the `clean` mix), which is not scored (Requirement 9, criterion 8) and is published with the note `band-is-clean-record`.
6. WHERE the Catalog_File marks a Separation_Side as vocal, THE Separator SHALL produce the band by scoring the candidate bands that `design.md` lists (RoFormer instrumental models, the original minus the voice, Demucs, and combinations) and keeping the candidate with the highest Leak_Score, breaking a tie by the higher Kept_Score.
7. IF a separation step raises an error, THEN THE Pipeline SHALL record the Side as failed with the error `separation-failed`.
8. WHEN a model weight file is needed, THE Pipeline SHALL check its SHA-256 against `pipeline/models.json` before use, and IF it differs, THEN THE Pipeline SHALL fail the Side with the error `model-checksum-mismatch`.
9. IF a model weight file is missing from the weights folder, THEN THE Pipeline SHALL fail the Side with the error `model-missing`.
10. THE Pipeline SHALL read model weights only from the weights folder in Settings.
11. (R3.5) THE Pipeline SHALL record, for every Stem, the model name, version and settings used to make it, and SHALL carry them into the `model`, `version` and `settings` fields of the Pipeline_Manifest.
12. THE Pipeline SHALL install its packages only into `pipeline/.venv` and `pipeline/.venv-sam`, and SHALL stub `torchcodec`, `xformers` and `onnxruntime` on import where the models import them without needing them.

### Requirement 8: Instrument stems and SAM Audio

**User Story:** As a producer, I want a stem per instrument in the personnel list, so that I can sample a single player.

#### Acceptance Criteria

1. (R3.1) WHEN a Side's `personnel` list in the Catalog_File names one or more instrumentalists, THE Pipeline SHALL send SAM Audio (`sam-audio-large`) one request per distinct instrument, with the instrument name as the prompt and the band as the input, and SHALL NOT use the Original as input.
2. THE Pipeline SHALL read the instrument names from personnel entries of the form `<name> (instrumentalist : <instrument>)`, SHALL ignore entries that name no instrument (for example `(vocalist)`), SHALL merge duplicate instruments into one request, and SHALL form each Stem kind as `instrument-` plus the instrument name in lowercase with hyphens between words.
3. WHEN a Side's personnel list names no instrumentalist, THE Pipeline SHALL send no SAM Audio request for that Side.
4. THE Pipeline SHALL run SAM Audio in a Sam_Worker started from `pipeline/.venv-sam`, with a request on standard input and a reply on standard output that are each one JSON document, whether or not the packages could share `pipeline/.venv`.
5. IF the Sam_Worker exits with a non-zero code, writes a reply that is not valid JSON, or runs longer than the Sam_Worker timeout in Settings, THEN THE Pipeline SHALL record the Side's instrument requests as failed with the exit code (or `timeout`) and the first line of its error, SHALL withhold the Side's Instrument_Stems with the reason `sam-worker-failed`, SHALL leave the Side's instrument step not done and its Instrument_Stems not confirmed so that the next Night_Run retries them, and SHALL still publish the Side's voice, band, clean and dust Stems.
6. THE Pipeline SHALL generate each instrument in Chunks of the length in Settings with crossfades of the length in Settings.
7. THE Pipeline SHALL decide that a Chunk is a Near_Silent_Chunk only when the level of the Chunk is below the silence floor in Settings and the level of its input span is above the activity floor in Settings.
8. (R3.4) IF a Chunk is a Near_Silent_Chunk, THEN THE Pipeline SHALL Redraw that Chunk, up to the Retry_Limit, and the Redraw SHALL replace only that Chunk and no other Chunk.
9. (R3.4) IF a Chunk is still a Near_Silent_Chunk after the Retry_Limit Redraws, THEN THE Pipeline SHALL mark the Instrument_Stem as a Withheld_Stem with the reason `silent-chunk` and SHALL queue it for review.
10. (R3.4) FOR ALL Instrument_Stems with Near_Silent_Chunks, each such Chunk SHALL be redrawn at most Retry_Limit times, a Chunk that comes back good SHALL NOT be redrawn again, and a Stem with a Chunk still near-silent after the limit SHALL be withheld and never published (property P27).
11. THE Pipeline SHALL NOT use the residual of SAM Audio as a band stem.
12. IF an Instrument_Stem correlates above the correlation limit in Settings with any other Stem of the same Side, THEN THE Pipeline SHALL mark it as a Withheld_Stem with the reason `correlated-with-<stem kind>`, where `<stem kind>` is the first match in this order: `voice`, `band`, then the other Instrument_Stems in alphabetical order of kind.
13. THE Pipeline SHALL seed every SAM Audio draw from a hash of the Side id, the Stem kind, the Chunk index and the try number (try 1 is the first draw, try 2 the first Redraw, and so on), and SHALL use no other source of randomness, so that a re-run of the same Side with the same Settings makes the same draws and gives the same result.

### Requirement 9: Quality score and withholding

**User Story:** As the shop owner, I want only clean stems published, so that producers hear good samples.

#### Acceptance Criteria

1. (R3.2) WHEN a Stem has been made, THE Quality_Scorer SHALL compute its Leak_Score and its Kept_Score as the median of the three listeners.
2. IF any of the three listeners fails for a Stem, THEN THE Pipeline SHALL mark the Stem as a Withheld_Stem with the reason `score-unavailable` and SHALL NOT compute a median of fewer than three values.
3. (R3.2) IF a Stem's Leak_Score is below its Leak_Score Threshold, THEN THE Pipeline SHALL mark the Stem as a Withheld_Stem with the reason `leak-below-threshold` and SHALL queue it for review.
4. (R3.2) IF a Stem's Kept_Score is below its Kept_Score Threshold, THEN THE Pipeline SHALL mark the Stem as a Withheld_Stem with the reason `kept-below-threshold` and SHALL queue it for review.
5. WHEN a score equals its Threshold, THE Pipeline SHALL treat that score as passing.
6. WHERE a Stem kind has no Threshold defined for a score, THE Pipeline SHALL NOT check that score for that Stem.
7. THE Pipeline SHALL use these starting Thresholds from Settings: a `voice` Stem needs a Leak_Score of at least 40 dB and a Kept_Score of at least 0.90; a `band` Stem of a vocal Side needs a Leak_Score of at least 30 dB; an Instrument_Stem needs a Leak_Score of at least 30 dB.
8. THE Pipeline SHALL treat `clean`, `dust` and the `band` of a Side that is not vocal as the unscored kinds, which have no Threshold, are not scored, and are published with `quality.scored = false` (the band of a non-vocal Side is the restored record itself, and the Pipeline SHALL list the note `band-is-clean-record` for that Side in the Report_File), and SHALL mark every other Stem kind that has no Threshold in Settings as a Withheld_Stem with the reason `no-threshold`.
9. IF both the Leak_Score and the Kept_Score of a Stem fail, THEN THE Pipeline SHALL record both reasons, with `leak-below-threshold` first.
10. WHEN a Stem is a Withheld_Stem, THE Pipeline SHALL copy its files into the Review_Folder under the Side's id and SHALL record its Leak_Score, Kept_Score and reasons, and IF the copy fails, THEN THE Pipeline SHALL record the Stem as failed with the error `review-copy-failed` and SHALL NOT list it as `published`.
11. THE Pipeline SHALL write both scores, the three listener values and the Thresholds used into the `quality` object of each Stem in the Pipeline_Manifest, including for a Withheld_Stem.
12. THE Quality_Scorer SHALL use the same listeners, the same Thresholds and no random input on every run, so that the same audio gets the same scores and the same decision.
13. THE tests SHALL check each Threshold at the Threshold, just below it and just above it.
14. (R3.2) FOR ALL Stems whose Leak_Score or Kept_Score is below its Threshold, in either direction and whatever the other score is, the Pipeline SHALL mark the Stem `withheld` and SHALL NOT list it as `published` (property P23).

### Requirement 10: Mixes and files

**User Story:** As a producer, I want a clean mix, a dust track and stems that add back up to the record, so that every stem is honest to the original.

#### Acceptance Criteria

1. (R3.1) WHEN a Separation_Side is processed, THE Pipeline SHALL produce a `clean` mix, a `dust` track, a `band` Stem, a `voice` Stem where the Side is vocal, and one Instrument_Stem for each instrument in the personnel list that the Pipeline did not fail or withhold.
2. THE Pipeline SHALL make the `clean` mix by a conservative restoration of the Gained_Original using only numpy and scipy: a declick that detects impulses against a running median of the high-passed signal and repairs each by short interpolation, then a gentle spectral denoise with a noise profile taken from the quietest frames, a soft gate or over-subtraction capped at about 10 dB, and smoothing over time and frequency so the result does not warble. THE Pipeline SHALL record every setting used (algorithm names, window sizes, detection threshold, noise-profile choice, the reduction cap and the smoothing) in the `settings` object of the `clean` file.
3. THE Pipeline SHALL compute the `dust` track as the Gained_Original minus the `voice` and `band` files as read back from disk, or minus the `band` file alone where the Side is not vocal, so that the quantization error of the 24-bit files lands in `dust`.
4. THE Pipeline SHALL apply the Shared_Gain to every file of a Side, and SHALL NOT normalize any Stem on its own.
5. THE Pipeline SHALL write each Stem as a WAV file at 48 kHz, 24-bit, mono, and as a 160 kbps mono MP3, and the duration of the MP3 SHALL differ from the duration of the WAV by at most 50 ms.
6. THE Pipeline SHALL name each file `<side id>/<kind>.<ext>` in the Work_Folder, where `<kind>` is `clean`, `dust`, `voice`, `band` or `instrument-<name>`, and `<ext>` is `wav` or `mp3`.
7. THE Pipeline SHALL write no `original` file and list no `original` kind in the Pipeline_Manifest.
8. WHEN a file is written, THE Pipeline SHALL write it to a temporary name in the same folder and rename it, so that no half-written file carries a final name.
9. IF a file cannot be written, THEN THE Pipeline SHALL record the Side as failed with the error `file-write-failed` and SHALL leave no file with a final name for the failed write.
10. THE Pipeline SHALL write the artist, title, date and a credit to UCSB Library's Discography of American Historical Recordings (DAHR) into the metadata of every WAV and MP3 file.
11. (R3.1) FOR ALL synthetic Sides, the `voice`, `band` and `dust` files as written, summed, SHALL equal the Gained_Original within -90 dB, measured as the RMS of the difference in dBFS (property P8).

### Requirement 11: Tempo map, key and loop points

**User Story:** As a producer, I want a tempo map, a key and loop points on every stem, so that I can drop a stem on the grid and loop it cleanly.

#### Acceptance Criteria

1. (R3.3) WHEN a Side's Stems are ready, THE Pipeline SHALL estimate one Tempo_Map for the Side whose `beats` are in seconds, in ascending order and within the Side's duration, and whose `medianBpm` is the median of the beat-to-beat tempos rounded to 0.01.
2. (R3.3) THE Pipeline SHALL estimate the key as a tonic, a mode and a cents offset from A440 in the range -50 to +50, and SHALL write the three as one text value.
3. (R3.3) THE Pipeline SHALL choose loop points that fall on markers of the Tempo_Map and span from 1 to 8 whole bars, where a bar is the number of beats per bar in Settings (4 by default).
4. (R3.3) WHEN a Stem is written to the Pipeline_Manifest, THE Pipeline SHALL attach the Side's Tempo_Map, key estimate and loop points to every file of that Stem, the WAV and the MP3 carrying the same data, together with the Stem's duration in seconds.
5. IF the Pipeline finds fewer than two beats, THEN THE Pipeline SHALL attach no Tempo_Map and no loop points, SHALL still attach the key estimate and the duration, and SHALL list the Side in the Report_File with the note `no-tempo-map`.
6. IF the Pipeline finds a Tempo_Map but no loop points that satisfy criterion 3, THEN THE Pipeline SHALL attach no loop points and SHALL list the Side in the Report_File with the note `no-loop-points`.
7. IF the Pipeline cannot estimate a key, THEN THE Pipeline SHALL attach no key and SHALL list the Side in the Report_File with the note `no-key`.
8. WHEN a note of criterion 5, 6 or 7 applies, THE Pipeline SHALL NOT fail the Side.
9. THE Pipeline SHALL use only libraries whose licenses are not GPL, LGPL or AGPL, and SHALL run Rubber Band, if it is ever used, only as a separate command-line program.
10. (R3.3) FOR ALL published Loops, the Loop's length SHALL be a whole number of beats under the Side's Tempo_Map (property P9).

### Requirement 12: Decisions

**User Story:** As the owner, I want to approve or reject a withheld stem by editing one file, so that I decide which borderline stems go live.

#### Acceptance Criteria

1. WHEN a Night_Run reaches its decisions step, THE Pipeline SHALL read the Decisions_File, and IF the file is missing, THEN THE Pipeline SHALL treat it as no decisions and report no problem.
2. WHEN the Decisions_File marks a Withheld_Stem as approved, THE Pipeline SHALL list that Stem's files in the Pipeline_Manifest with status `published`, keeping the Stem's `quality` data, and SHALL remove the Stem's files from the Review_Folder only after the Pipeline_Manifest has been written.
3. WHEN the Decisions_File marks a Withheld_Stem as rejected, THE Pipeline SHALL drop that Stem, SHALL NOT list it in any later Pipeline_Manifest as `published`, SHALL remember the rejection in the Side_State so that the Stem is not queued for review again, and SHALL delete the Stem's files from the Review_Folder.
4. WHILE a Withheld_Stem has no decision, THE Pipeline SHALL keep it withheld and keep its files in the Review_Folder.
5. IF a decision names a side id the Pipeline does not hold, THEN THE Pipeline SHALL ignore that decision and list it in the Report_File with the reason `unknown-side`.
6. IF a decision names a Stem the Pipeline does not hold for a known Side, THEN THE Pipeline SHALL ignore that decision and list it in the Report_File with the reason `unknown-stem`.
7. IF a decision names a Stem that is not a Withheld_Stem, THEN THE Pipeline SHALL ignore that decision and list it in the Report_File with the reason `not-withheld`.
8. IF the Decisions_File holds two or more decisions for the same Side and Stem that disagree, THEN THE Pipeline SHALL apply none of them and list them in the Report_File with the reason `conflicting-decisions`.
9. IF the Decisions_File is not valid JSON or does not match its format, THEN THE Pipeline SHALL apply no decision, record the problem in the Report_File, and continue the Night_Run.
10. THE Pipeline SHALL write nothing to the Decisions_File.
11. WHEN the same Decisions_File is applied twice, THE Pipeline SHALL leave the Side_State, the Review_Folder and the Pipeline_Manifest unchanged by the second application.

### Requirement 13: Pipeline manifest and publish

**User Story:** As the shop owner, I want finished files handed to the publisher in one manifest, so that the catalog decides what goes live.

#### Acceptance Criteria

1. WHEN a Night_Run reaches its publish step, THE Pipeline SHALL write one Pipeline_Manifest in the `gramophantom-manifest/1` format into `pipeline/runs/<date>/`, built from the Side_State on disk and not from the memory of this run.
2. THE Pipeline SHALL list in the Pipeline_Manifest every file of every Side whose Side_State is finished and not yet confirmed published.
3. THE Pipeline SHALL give each manifest file the fields `side`, `kind`, `format`, `path`, `sha256`, `bytes`, `kbps`, `sourceUrl`, `model`, `version`, `settings`, `quality` and `status` (R3.5), and the optional fields of Requirement 16 (`tempoMap`, `musicalKey`, `loopPoints`, `durationSec`) where the Pipeline has them.
4. THE Pipeline SHALL set `status` to `published` for a Stem that passed the quality check or was approved, and to `withheld` for a Withheld_Stem.
5. THE Pipeline SHALL compute `sha256`, as lowercase hexadecimal, and `bytes` from the file on disk as written.
6. THE Pipeline SHALL set `kbps` to 160 for an MP3 and to `null` for a WAV.
7. WHEN the Pipeline_Manifest is complete, THE Catalog_Runner SHALL run `<npm path> run catalog:publish -- <manifest path>`, adding `--remote` only if the Night_Run has the Remote_Flag.
8. WHEN the Publisher exits with code 0, THE Pipeline SHALL mark each listed Side's files as confirmed published in the Side_State.
9. IF the Publisher exits with a non-zero code, THEN THE Pipeline SHALL leave the listed Sides unconfirmed, record each refused file's Side and reason in the Report_File as a failed Side, and exit with code 1.
10. IF a listed file is missing when the Pipeline_Manifest is built, THEN THE Pipeline SHALL record its Side as failed with the error `manifest-file-missing` and SHALL list no file of that Side.
11. IF the SHA-256 of a listed file differs from the manifest value immediately before the publish command runs, THEN THE Pipeline SHALL record its Side as failed with the error `manifest-file-changed`, remove that Side's files from the Pipeline_Manifest, and rewrite it atomically.
12. WHEN the Pipeline_Manifest would list no file, THE Pipeline SHALL write no manifest, SHALL skip the Publisher, and SHALL note the skip in the Report_File.
13. THE Pipeline SHALL order the Pipeline_Manifest's files by side id, then kind, then format, so that a retry sends the same files in the same order.
14. THE Pipeline SHALL write the Pipeline_Manifest atomically and SHALL NOT delete any file from the Work_Folder until the Publisher has confirmed the Side.

### Requirement 14: Report

**User Story:** As the Night Shift, I want one report per night, so that I can tell the owner what happened.

#### Acceptance Criteria

1. WHEN a Night_Run ends after it took the lock, THE Pipeline SHALL write the Report_File before it releases the Lock_File, including when the Night_Run stopped early because of an error.
2. THE Report_File SHALL hold the start time and end time in UTC, the list of processed Sides, the list of Withheld_Stems each with `side`, `stem` and `reason`, and the list of failed Sides each with `side` and `error`.
3. THE Report_File SHALL hold the Remote_Flag value, the exit code, the number of files the Publisher accepted, the files it refused with their reasons, the notes of Requirement 11 and Requirement 13 criterion 12, the replaced stale `pid` if any, and the decision problems of Requirement 12.
4. THE Report_File SHALL always carry every list, written as an empty list when it has no entry, and SHALL NOT omit a list.
5. THE Report_File SHALL contain no screened term, no transcript text and no Settings value.
6. THE Pipeline SHALL write the Report_File atomically.
7. WHEN a second Night_Run starts on the same UTC date, THE Pipeline SHALL write its Report_File beside the first under a name that does not overwrite it, and `design.md` SHALL define the name so the Night Shift can find the latest.
8. THE Pipeline SHALL set the end time of the Report_File no earlier than its start time.
9. IF writing the Report_File fails, THEN THE Pipeline SHALL write the error to standard error and SHALL exit with code 1 when the exit code would otherwise have been 0.
10. WHEN a Night_Run is blocked by a live Lock_File (Requirement 1, criterion 6), THE Pipeline SHALL write no Report_File.

### Requirement 15: Safe to re-run

**User Story:** As the owner, I want a crash or a skipped night to cost nothing, so that Crew can start the pipeline again at any time.

#### Acceptance Criteria

1. (R6.1) WHILE the Queue_File lists any Separation_Side or Pending_Vocal_Side, THE Pipeline SHALL process every one of them in the scheduled Night_Run.
2. THE Pipeline SHALL write the Side_State, every output file, the Screen_File, the Pipeline_Manifest and the Report_File atomically, by writing a temporary file in the same folder and renaming it.
3. WHEN a Night_Run starts, THE Pipeline SHALL delete the temporary files that a crashed Night_Run left in the Work_Folder, the Review_Folder and `pipeline/runs/`.
4. WHEN a Night_Run restarts after a crash, THE Pipeline SHALL reuse each Side's finished steps recorded in the Side_State, and SHALL redo a finished step whose output file is missing or whose SHA-256 differs from the Side_State.
5. IF a Side's files are not all present when the Pipeline_Manifest is built, THEN THE Pipeline SHALL send nothing for that Side to the Publisher and SHALL record it as failed with the error `files-incomplete`.
6. WHEN a Night_Run crashes after the Publisher succeeded and before the Side_State was updated, THE Pipeline SHALL include the same Sides in the next Pipeline_Manifest, and the Publisher's own idempotence SHALL leave R2 and D1 unchanged.
7. THE Pipeline SHALL skip a Side whose Side_State is confirmed published and whose Original SHA-256 has not changed.
8. (R6.1) FOR ALL synthetic records processed twice with the same Original and Settings, the Pipeline_Manifests SHALL list identical sides, kinds and file names (property P26).

### Requirement 16: Tempo, key and loop data in the manifest and publisher

**User Story:** As the record shop, I want the tempo map, key, loop points and duration stored with each stem, so that the app can read them from D1.

#### Acceptance Criteria

1. THE Catalog manifest parser in `src/catalog/manifest.ts` SHALL accept, besides the 13 required fields, the four optional fields `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`, and SHALL still refuse any other extra field.
2. WHERE `tempoMap` is present, THE manifest parser SHALL require an object with `medianBpm`, a finite number greater than 0 and at most 400, and `beats`, a list of 2 to 20,000 finite, non-negative numbers in strictly increasing order.
3. WHERE `musicalKey` is present, THE manifest parser SHALL require a string of 1 to 64 characters that is not only whitespace.
4. WHERE `loopPoints` is present, THE manifest parser SHALL require a list of 1 to 16 objects, each with `startSec` and `endSec` as finite numbers with `0 <= startSec < endSec`.
5. WHERE `durationSec` is present, THE manifest parser SHALL require a finite number greater than 0 and at most 3600.
6. IF an optional field is present as `null` or with an invalid value, THEN THE manifest parser SHALL refuse the file with the reason `bad-file-field`, THE Publisher SHALL skip that file, and THE Publisher SHALL continue with the other files.
7. WHEN the Publisher accepts a file with `tempoMap`, `musicalKey`, `loopPoints` or `durationSec`, THE Publisher SHALL write them to the columns `tempo_map_json`, `musical_key`, `loop_points_json` and `duration_sec` of the Stem row, with the tempo map stored as JSON that begins with `{"medianBpm": <number>` so the record shop's reader finds `medianBpm`.
8. WHERE a file lacks one or more of the four optional fields, THE Publisher SHALL leave the matching columns of an existing Stem row as stored, and SHALL leave them NULL on a new row.
9. WHEN the Publisher is run again with the same manifest, THE Publisher SHALL leave R2 and D1 unchanged, including the four columns.
10. WHEN the Publisher is run with a manifest whose optional values differ from the stored ones and whose audio SHA-256 matches the stored one, THE Publisher SHALL update the four columns and SHALL NOT write to R2.
11. THE change SHALL leave every existing test in `tests/catalog/` and `tests/rights/` passing, SHALL add tests under `tests/catalog/` for criteria 1 to 10, and SHALL edit no file in `src/rights/` or `tests/rights/`.
12. THE change SHALL write to the local D1 and local R2 only, and SHALL run no command with `--remote`.

### Requirement 17: Environments, tests and the real-model smoke test

**User Story:** As the developer, I want fast tests and an optional real-model check, so that CI stays quick and the real models still get exercised.

#### Acceptance Criteria

1. THE Pipeline SHALL be tested with pytest and Hypothesis from `tests/pipeline/`, run with `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline`, and every command SHALL run in PowerShell 7 without bash-only syntax.
2. THE unit and property tests SHALL use the Fake_Separator, a fake transcriber, a fake Catalog_Runner and synthetic audio made of tones and noise whose parts are known, SHALL use clips of at most 30 seconds, and SHALL load no model, start no npm process, make no network call and read no real record audio.
3. THE Fake_Separator SHALL expose the same interface as the real Separator.
4. THE smoke test SHALL be marked `slow`, SHALL be left out of CI, and SHALL run the real models on the first 10 seconds of the first Original in the Originals_Manifest.
5. IF the smoke test cannot find a model, the Originals_Manifest or an Original, THEN THE smoke test SHALL be skipped with a reason that names the missing item.
6. WHILE the pytest marker expression `not slow` is in effect, THE test run SHALL skip the smoke test and SHALL finish in under 120 seconds.
7. THE pytest and Hypothesis settings SHALL run each property at 100 examples at least, and each property test's name and docstring SHALL carry its P-ID and R-ID.
8. THE repository `.gitignore` SHALL list `pipeline/.venv-sam/` and `pipeline/run.lock`.
9. THE Pipeline SHALL pin PyTorch and torchaudio 2.8.0+cu128 from `https://download.pytorch.org/whl/cu128`, and SHALL keep the constraints in `pipeline/requirements.txt` (and `pipeline/requirements-sam.txt` for `pipeline/.venv-sam`).
10. WHEN a package is to be added to a virtual environment, THE implementer SHALL run `pip install --dry-run` first, and IF the dry run reports a conflict, THEN THE implementer SHALL stop and report the conflict instead of installing.
11. THE tests SHALL touch nothing under `src/rights/` or `tests/rights/`.

### Requirement 18: Formats written to design.md

**User Story:** As the Night Shift author, I want every file format written down, so that I can build against it without reading the Python.

#### Acceptance Criteria

1. THE design document SHALL define each of these formats: the Queue_File, the Pipeline_Manifest (including the four optional fields of Requirement 16), the Decisions_File, the Screen_File, the Report_File, the Lock_File, the Sam_Worker request and reply on standard input and output, the Settings_File and the Term_List.
2. THE design document SHALL give, for each format, the format name where it has one, every field with its type and whether it is required, one example, the component that writes it and the component that reads it.
3. THE design document SHALL state, for each format that the Pipeline reads, what the reader does when the file is missing, when the file is not valid JSON, when the format name is unknown, and when a required field is missing.
4. THE design document SHALL define the Lock_File content as `{pid, started}` and state that a Lock_File is stale under Requirement 3, criterion 4.
5. THE design document SHALL define the name of a second Report_File on the same date (Requirement 14, criterion 7) and how the Night Shift finds the latest Report_File.
6. THE design document SHALL define the Settings keys of Requirement 2, criterion 3 with their allowed ranges (Requirement 2, criterion 5) and starting values (Requirement 2, criterion 7).
7. THE design document's examples SHALL use placeholders only, such as `term-a` and `category-x`, and SHALL contain no real screened term, no slur, no real path and no real audio.

## Correctness Properties

Each property is a Hypothesis test in `tests/pipeline/`, named with its ID. The pipeline's properties are P8, P9, P23, P26 and P27. P26 was drafted as P13 and P27 as P22; both were renumbered because the record-shop spec already uses P13 and P22.

#### P8 — Voice, band and dust add back up to the gained original (R3.1, Requirement 10 criterion 11)

For any synthetic record built from known tones and noise, and with or without a voice part, the `voice`, `band` and `dust` files as written (after the Shared_Gain and the 24-bit export, read back from disk) sum to the Gained_Original within -90 dB. The error is the RMS of the sum minus the Gained_Original, measured in dBFS.

#### P9 — A published loop is a whole number of beats (R3.3, Requirement 11 criterion 10)

For any Tempo_Map, including maps whose beat spacing drifts, and any published Loop on it, both loop points fall on markers of the Tempo_Map, the number of beats between them is a whole number, and that number is a multiple of the beats per bar.

#### P26 — Processing a recording twice gives the same manifest names (R6.1, Requirement 15 criterion 8) (was P13)

For any synthetic record processed twice, once into a fresh Work_Folder and once again over the state left by the first run, the Pipeline_Manifests list identical sides, kinds and file names.

#### P27 — Near-silent chunks are redrawn up to the limit, then withheld (R3.4, Requirement 8 criterion 10) (was P22)

For any stem whose Chunks come back near-silent while the input plays, each such Chunk is redrawn up to the Retry_Limit and no more. A Chunk that comes back good before the limit stops being redrawn. A stem with any Chunk still near-silent after the limit is a Withheld_Stem with status `withheld` in the manifest, and is never published.

#### P23 — A stem below its threshold is withheld (R3.2, Requirement 9 criterion 14)

For any stem whose Leak_Score or Kept_Score is below its Threshold, in either direction, the Pipeline marks the Stem `withheld`, copies it to the Review_Folder, and never lists it as `published`, whatever the other score is.
