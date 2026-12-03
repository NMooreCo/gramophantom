# Gramophantom

## For judges

The shop is live at **https://gramophantom.com** — no login needed.

**One-minute tour.** Open [https://gramophantom.com/#/record/columbia-14093-d-down-home-blues/seance](https://gramophantom.com/#/record/columbia-14093-d-down-home-blues/seance). In Arrange, press **Summon a starter** to build a song, then in the Song Shelf press **Write another take** for a variation. To reach the Mix panel, the Program and the form buttons, open **Shape it yourself** in Arrange first. Switch to Play, open the Chop panel on a lane, pick **Transients** and press **Add as new bank**, then play the pads with `A S D F J K L ;`. When you're done, press **Leave an offering** on the turntable or in the export sheet. In Arrange, **Share this song** gives a link anyone can open, and the shop floor's Listening Room has six songs made in the shop; https://gramophantom.com/#/song/-MDaWgj7avPTC445 is an example link.

**MCP server** at https://gramophantom.com/mcp, four tools: `search_recordings`, `get_rights_evidence`, `list_newly_free`, `check_public_domain`.

**Where the Kiro work lives:** [`.kiro/specs`](.kiro/specs/) (18 specs), [`.kiro/steering`](.kiro/steering/) (7 files), [`.kiro/hooks`](.kiro/hooks/) (3 hooks, including the rights guard), [`.kiro/agents`](.kiro/agents/) (3 agents).

---

A haunted record shop on the web. Every record in it is a US recording that is in the US public domain, and it is split into voice, band and instrument stems that a producer can sample with no clearance and no royalties. Every record shows the evidence that it is free, and every export comes with a provenance file.

The shop opens on 1925. Every US recording published in 1925 entered the US public domain on January 1, 2026, and the class of 1926 unlocks on January 1, 2027. The catalog file holds 60 discs and 76 sides: 41 discs with a high-confidence 1925 issue year, 13 from 1926, and 6 with an unknown issue year. Of the sides, 58 are rated `none`, 16 are `pending` (kept out of the shop until a person rates them) and 2 are `serious` (hidden everywhere). Which sides are free on a given day is decided by the rights gate, not by this file.

**Our reading of US law, not legal advice.** Outside the US the song can still be protected.

The shop opened on 28 November 2026 at https://gramophantom.com. The MCP server is live at https://gramophantom.com/mcp. All 35 cleared records show spirits: Down Home Blues' were picked by ear; the rest passed the automatic quality check, or are a close-miss voice the owner allowed.

## What is in it

- **Shop floor.** Crates by style (Blues, Hot Jazz, Dance Band, Old-Time, Stage and Parlor), each sleeve showing artist, title, date and players. Search.
- **Turntable.** Dropping the needle plays the original transfer, crackle and all.
- **Séance table.** Summon splits a record into tracks with solo and mute. A track dragged onto the 16-step grid locks to the session tempo. A vocal phrase can be chopped across 8 pads played from `A S D F J K L ;`.
- **Export sheet ("Leave an offering").** WAV stems plus a provenance file with the source link, dates, the rule that made the record free and the artist credit. It asks the user to confirm US use first.
- **Pad banks and Chop** ([`.kiro/specs/the-program`](.kiro/specs/the-program/)). Any number of named banks of 16 pads, each with its own slice and settings. Chop slices a stretch of any lane into pads — equal 8, equal 16, on transients, on beats or by hand — and writes them to a new bank. The Program grid shows sections by tracks in Listen, Play and Arrange modes, with chords, era forms and transitions between sections.
- **Song Shelf** ([`.kiro/specs/song-shelf`](.kiro/specs/song-shelf/)). One record holds many saved songs. "Summon a starter" builds the next take into the active song. It cuts real passages of the record on their own beats: intro, verse, chorus and break, chosen by what is playing. The tempo comes from the record, the drums are light, and no melody or bass is generated; "Write another take" saves a variation as a new entry. Takes vary within what suits the record; Take 1 is always the same seed.
- **Scene variations** ([`.kiro/specs/scene-variations`](.kiro/specs/scene-variations/)). "Write a variation" on the scene strip produces a new scene related to the selected one. "Another" re-rolls it; "Vary the repeats" gives each repeated section of a song its own variation.
- **Mixing desk** ([`.kiro/specs/mixing-desk`](.kiro/specs/mixing-desk/)). A Mix panel in Arrange (inside "Shape it yourself") with level, pan and room send per track, mute and solo, a master level and one room for the whole song. The same mix drives live playback and every bounce, including multitrack stem bounces.
- **Guest spirits** ([`.kiro/specs/guest-spirits`](.kiro/specs/guest-spirits/)). A song can borrow a spirit from any other cleared record. "Borrow from another record" opens a picker; the chosen stretch fills a pad bank. The provenance file lists every record used.
- **Song sharing** ([`.kiro/specs/song-sharing`](.kiro/specs/song-sharing/)). A song becomes a link. The shared song carries no text anyone typed. It plays only while every record in it is still cleared, checked again on every load. "Make your own from this" copies it to your own shelf. The API limits abuse: 20 shares an hour per visitor, 200 new songs a day, and no IP address stored.
- **Better songs** ([`.kiro/specs/better-songs`](.kiro/specs/better-songs/)). A simpler Arrange: the song shelf, one main button and Share, with the form buttons, the Program and the mix desk tucked into a "Shape it yourself" panel. The shared song page shows the song's sections as a strip, with each scene's passage marked on the waveforms.

A stem normally ships only when it passes the automatic quality check; the owner can override that in the review tool, which is how the close-miss voices went out. Instrumentals have no voice stem. Nothing in the app assumes a record has instrument stems.

## The rights gate

A record is downloadable only when both the recording and the song are provably public domain in the US on the date asked. Anything unknown stays locked. The rules are in [`.kiro/steering/rights-rules.md`](.kiro/steering/rights-rules.md). The code is [`src/rights/`](src/rights/), a pure TypeScript module with no file I/O, no database and no HTTP. The Worker and the catalog importer import it; it imports nothing outside itself.

**Recording term** ([`recording.ts`](src/rights/recording.ts)), from the disc's issue year:

| Issue year | Free on |
| --- | --- |
| before 1923 | January 1 of year + 100, but not before January 1, 2022 |
| 1923 to 1946 | January 1 of year + 101 (so 1925 went free on January 1, 2026, and 1926 goes free on January 1, 2027) |
| after 1946 | never (locked as out of scope) |

**Song term** ([`song.ts`](src/rights/song.ts)):

- A song is free on January 1 of its rights year + 96.
- A traditional tune is free unless someone registered the version on the record. That registration starts its own term (registration year + 96), and a non-traditional song with a registered version takes the later of the two dates.
- Before 1978, selling records did not publish the song, so a song known only from records can still be protected. An unknown rights year locks the record.

**Issue date.** The issue year counts, not the recording year. A record needs a catalog number and an issue year shown by dated evidence: a release list, a dated ad, a dated catalogue or review. When dated evidence shows a record was on sale by some date, the year of the earliest such evidence is used at high confidence, because an earlier true issue year only frees the record sooner. Neighbouring catalogue numbers, the recording date, the other side's recording date and a vague "coming soon" are not evidence. Both sides of a disc share the disc's issue date (`evaluateDisc`).

**Confidence.** Every rights fact (issue year, US issue, source URL, song year, traditional status, version registration) carries `high`, `medium` or `low`. Only `high` counts. Anything else is uncertain, and uncertain means locked.

**Lock reasons.** [`gate.ts`](src/rights/gate.ts) checks in this order and returns the first that applies: `foreign` (not a US issue), `out-of-scope` (issue year after 1946), `missing` (a needed fact is absent, or an implausible year below 1800), `uncertain` (a fact is not high confidence), `recording-term-running`, `song-term-running`. If none applies the record is `cleared`, and the result carries the provenance facts. `evaluate` never throws: an unexpected error becomes a locked result.

**The date rule for January 1 unlocks.** No cutoff year is hard-coded; every term is computed from the formulas and the date asked. `usWideDate(utcTimestamp)` ([`date.ts`](src/rights/date.ts)) returns the UTC calendar date of the timestamp minus 12 hours. That is the latest date that has begun in every US time zone (UTC−12 to UTC−5), so January 1 counts from 12:00 UTC. A Cron Trigger on the Worker (`0 12 * * *`, in [`cloudflare.config.ts`](cloudflare.config.ts)) runs the unlock job ([`src/worker/cron/unlock.ts`](src/worker/cron/unlock.ts)) every day at 12:00 UTC. It re-evaluates every locked side for the date of that run, so the first run on January 1 is the one that clears a new class. Running it twice for the same date changes nothing (P19).

## How it is built

One Cloudflare Worker serves everything. Config is [`cloudflare.config.ts`](cloudflare.config.ts), deployed with the `cf` CLI. There are no Wrangler config files.

| Piece | What it does |
| --- | --- |
| Static app | The React app, built by Vite and served as static assets. Unknown paths fall back to the single-page app. |
| API | Read-only JSON under `/api`: `/api/crates`, `/api/crates/:crate`, `/api/records/:id`, `/api/records/:id/provenance`, `/api/search?q=`, `/api/arrivals`. |
| Gated audio | `GET` and `HEAD /audio/:id/:kind?format=` stream from R2 with Range support. A locked, hidden, pending, withdrawn or unknown record, and a withheld stem, all get the same refusal. |
| MCP | A read-only, stateless MCP server at `/mcp` with four tools (see below). |
| D1 | SQLite catalog, rights evidence, gate results, stems and unlock runs. Schema in [`migrations/0001_catalog.sql`](migrations/0001_catalog.sql). |
| R2 | Originals and stems, because static assets are capped at 25 MiB a file. |
| Cron | The daily 12:00 UTC unlock job above. |

The routes ask one `Policy` ([`src/catalog/policy.ts`](src/catalog/policy.ts)) what may be shown or streamed. No rights or visibility rule lives in a route file.

**MCP tools** ([`src/worker/routes/mcp.ts`](src/worker/routes/mcp.ts)): `search_recordings`, `get_rights_evidence` and `list_newly_free` read the catalog and show only records that are public domain in the US today. `check_public_domain` runs the gate on facts the caller supplies and a date.

**The React app** ([`src/app/`](src/app/)) has four screens under [`screens/`](src/app/screens/): `ShopFloor`, `Turntable`, `SeanceTable` and `ExportSheet`. Only [`engine/`](src/app/engine/) touches `AudioContext`, Tone.js, wavesurfer.js and the stretcher (signalsmith-stretch). [`audio/`](src/app/audio/) holds the pure tempo, bar, grid, chop and peaks math.

**Catalog scripts** ([`src/catalog/`](src/catalog/)): the importer runs the rights gate over [`data/catalog/launch-catalog.json`](data/catalog/launch-catalog.json) and stores the facts and results. The publisher takes a pipeline manifest, checks each file's SHA-256 and byte count, and writes stems to D1 and R2. The queue writer lists the sides the pipeline may process.

### The overnight pipeline

[`pipeline/`](pipeline/) is Python 3.13 on a Windows PC with an NVIDIA GPU. It runs overnight (`python -m pipeline.night`), never in the request path, and the web app only streams the finished files. It never decides rights: it processes only the sides that `pipeline/queue.json` lists, which the catalog already marks cleared, and it cannot import `src/rights/`. Standards are in [`.kiro/steering/audio-standards.md`](.kiro/steering/audio-standards.md).

1. **Original check.** Each original is checked against the SHA-256 in the originals manifest and never edited.
2. **Restoration** ([`restore.py`](pipeline/restore.py)). Declick, then a gentle denoise, with the settings recorded. Work is at 48 kHz mono float. All files from one record share one gain that puts the loudest peak at -1 dBFS.
3. **Voice** ([`voice_ensemble.py`](pipeline/voice_ensemble.py)). Four RoFormer voice tracks run through audio-separator (two vocal models, and the original minus each of two instrumental models). They are combined by keeping the quietest track in each time-frequency cell, or the second quietest where one track sits 20 dB under the median of the others.
4. **Band choice** ([`bands.py`](pipeline/bands.py)). Nine candidates (RoFormer instrumental models, original minus voice, Demucs and combinations) are scored, and the best one per record is kept. An instrumental record's band is the restored record.
5. **Instruments** ([`sam_client.py`](pipeline/sam_client.py), `sam_worker.py`). SAM Audio (`sam-audio-large`) is asked of the band, never the original, prompted from the personnel list, in 20 s chunks with 2 s crossfades. A near-silent chunk is redrawn up to 4 times. A stem that correlates above 0.8 with another stem is withheld.
6. **Three-listener quality score** ([`scorer.py`](pipeline/scorer.py)). Demucs `htdemucs_ft`, Demucs `htdemucs_6s` and Kim's Mel-Band RoFormer each measure how much of the other parts is left in a stem and how much of its own part it keeps. The median of the three is used. Starting thresholds, set in the settings file: voice needs the band at least 40 dB under it and at least 90% of the singing kept; band and instrument need the voice at least 30 dB under. Everything else is withheld to `pipeline/review/`, where a person approves or rejects it in a decisions file.
7. **Tempo map, key and loops** ([`tempo.py`](pipeline/tempo.py)). One marker per beat, not a single BPM, because these records drift. The map is written with a `medianBpm` key, which the record shop reads. The key and its offset from A440 in cents are estimated, and up to three loop points are placed on beats over whole bars.
8. **Mixes.** Voice, band and dust add back up to the gained original (P8). Dust is the original minus voice and band. "With dust" means a stem plus the dust track.
9. **Content screen** ([`screen.py`](pipeline/screen.py)). Whisper large-v3 transcribes vocal sides and flags categories and times for a person to hear. It records no term or transcript, and it does not set a rating.
10. **Manifest and publish.** Every published stem records the model, version and settings that made it. The pipeline writes a manifest and hands it to `npm run catalog:publish`.

A first local run on two records (one vocal, one instrumental) was accepted by the publisher: 16 files in all. It withheld one piano stem (a WAV and an MP3) because it correlated too closely with the band. The run over the whole queue (22 November 2026, local only, no `--remote`) processed 33 more sides in 3 h 23 min with exit code 0. The publisher accepted 298 files and refused none; 54 stem reasons were withheld across 46 stems, and 8 sides failed their content screen. Those 8 failed because the screen handed the separator a bare array instead of an `Audio`; that is fixed, and the screen was re-run for the 8 on its own. Peak GPU memory was about 26.2 GiB of 32 GiB. The per-side figures are in [`.kiro/specs/pipeline/full-run-summary.md`](.kiro/specs/pipeline/full-run-summary.md). Nothing has been deployed or published to the remote catalog.

The term list is a JSON file in the `gramophantom-terms/1` format (a `terms` array of `term` and `category`), kept outside the repo. The pipeline only ever writes categories and timestamps from it.

**Licences** ([`pipeline/LICENSES.md`](pipeline/LICENSES.md), [`pipeline/models.json`](pipeline/models.json)). The pipeline is a back-end tool that runs on one PC and is never distributed, and nothing from `pipeline/` ships in the browser bundle or the Worker. That matters for four reasons:

- The voice and band RoFormer models carry no licence for commercial use, or only informal permission. The demo uses them anyway, as the owner decided. A paid version would swap in licensed models and re-run the pipeline.
- Meta's SAM Audio licence has no non-commercial clause, but it says nothing about who owns the output. Read it before charging anyone. SAM Audio's `perception_models` dependency is under the FAIR Noncommercial Research License.
- `lameenc` (LGPL-3.0) and `soxr` (LGPL-2.1) are used unmodified as separately installed libraries. `diffq-fixed` is CC BY-NC 4.0, accepted for the demo.
- `sphn`, a Demucs dependency with no licence on PyPI, is deliberately not installed, so `pip check` reports it missing. Do not install it without an owner decision.

The web side has its own rule: `npm run check:licenses` fails on GPL, LGPL, AGPL or empty licences in the npm tree.

## How Kiro was used

The project was built in Kiro: steering files fix the rules, specs drive each feature, hooks guard the rights code, three agents do bounded jobs, and the gate is exposed through an MCP server and a Power.

### Steering ([`.kiro/steering/`](.kiro/steering/))

[`product.md`](.kiro/steering/product.md), [`tech.md`](.kiro/steering/tech.md), [`structure.md`](.kiro/steering/structure.md), [`design-language.md`](.kiro/steering/design-language.md), [`rights-rules.md`](.kiro/steering/rights-rules.md), [`respect.md`](.kiro/steering/respect.md) and [`audio-standards.md`](.kiro/steering/audio-standards.md). The rights rules were written first, and the gate's code and tests were built from them.

### Specs ([`.kiro/specs/`](.kiro/specs/))

| Spec | Requirements | Design | Tasks | Checklist items done |
| --- | --- | --- | --- | --- |
| rights-gate | [requirements](.kiro/specs/rights-gate/requirements.md) (7) | [design](.kiro/specs/rights-gate/design.md) | [tasks](.kiro/specs/rights-gate/tasks.md) | 42 of 42 |
| catalog-api | [requirements](.kiro/specs/catalog-api/requirements.md) (14) | [design](.kiro/specs/catalog-api/design.md) | [tasks](.kiro/specs/catalog-api/tasks.md) | 63 of 63 |
| record-shop | [requirements](.kiro/specs/record-shop/requirements.md) (9) | [design](.kiro/specs/record-shop/design.md) | [tasks](.kiro/specs/record-shop/tasks.md) | 85 of 97 (the open ones are manual browser checks, the deferred checklist and the final checkpoint) |
| pipeline | [requirements](.kiro/specs/pipeline/requirements.md) (18) | [design](.kiro/specs/pipeline/design.md) | [tasks](.kiro/specs/pipeline/tasks.md) | 79 of 85 (the open ones are the full local run and its report) |

Notes the specs produced: [catalog-api tooling notes](.kiro/specs/catalog-api/tooling-notes.md), [record-shop manual checks](.kiro/specs/record-shop/manual-checks.md), [spike notes](.kiro/specs/record-shop/spike-notes.md), [deferred checks](.kiro/specs/record-shop/deferred-checks.md), [bundle notes](.kiro/specs/record-shop/bundle-notes.md) and [licence notes](.kiro/specs/record-shop/license-notes.md).

### Property tests

There are 27 properties, P1 to P27, each numbered once across the four specs. TypeScript properties use fast-check and are named `P<N>-<slug>.property.test.ts`. Python properties use Hypothesis and are named `test_P<N>_<slug>.py`.

**Rights gate** ([`tests/rights/`](tests/rights/))

| ID | What it proves |
| --- | --- |
| [P1](tests/rights/P1-cleared-both-terms.property.test.ts) | If the gate says cleared, both the recording term and the song term have ended. |
| [P2](tests/rights/P2-missing-uncertain-locked.property.test.ts) | Any missing field, or any field below high confidence, gives locked. |
| [P3](tests/rights/P3-us-issue-locked.property.test.ts) | A non-US issue is locked, even when every other fact is valid. |
| [P4](tests/rights/P4-monotonicity.property.test.ts) | A record cleared on one date is still cleared on every later date. |
| [P5](tests/rights/P5-1923-1946-boundary.property.test.ts) | For issue years 1923 to 1946, locked on December 31 of year + 100 and cleared on January 1 of year + 101. |
| [P14](tests/rights/P14-disc-sides.property.test.ts) | Both sides of a disc share the same recording rule and date. |
| [P16](tests/rights/P16-us-wide-date.property.test.ts) | `usWideDate` is the UTC date of the timestamp minus 12 hours, so January 1 begins at 12:00 UTC. |
| [P17](tests/rights/P17-total-never-throws.property.test.ts) | The gate never throws, whatever it is given. |
| [P24](tests/rights/P24-song-term-boundary.property.test.ts) | The same boundary for the song term, for a plain song, a song with a later version registration and a traditional tune with one. |

**Catalog API** ([`tests/catalog/`](tests/catalog/))

| ID | What it proves |
| --- | --- |
| [P6](tests/catalog/P6-sha256-matches-bytes.property.test.ts) | The stored SHA-256 equals the hash of the file bytes and of the object read back from R2. A wrong hash or size stores nothing. |
| [P7](tests/catalog/P7-hidden-never-appear.property.test.ts) | Withdrawn, `serious`, `pending` and invalid-rating records never appear in a crate, count, search or arrivals list. |
| [P11](tests/catalog/P11-provenance-names-facts.property.test.ts) | A cleared record's provenance file names the artist, title, issue year, source link, both rules with end dates, the archive credit and the closing note, with every stored name exactly as stored. |
| [P12](tests/catalog/P12-refused-identical.property.test.ts) | Every refused audio or provenance request gets a byte-identical response, whether the record is locked, hidden, pending, withdrawn, withheld or unknown. |
| [P15](tests/catalog/P15-published-stem-names-model.property.test.ts) | A published stem row has a model, version and settings. A published file without them is refused. |
| [P18](tests/catalog/P18-import-twice-equals-once.property.test.ts) | Importing a catalog twice leaves the tables the same as importing it once. |
| [P19](tests/catalog/P19-unlock-twice-equals-once.property.test.ts) | Running the unlock job twice for a date equals running it once, and every locked side ends with a fresh evaluation. |
| [P25](tests/catalog/P25-stored-facts-round-trip.property.test.ts) | Facts stored in D1 read back exactly, and the gate gives the same result from stored facts as from the file. |

**Record shop** ([`tests/app/`](tests/app/))

| ID | What it proves |
| --- | --- |
| [P10](tests/app/P10-tempo-lock-bar-duration.property.test.ts) | n bars of locked playback last n × 4 × 60 ÷ session tempo seconds. |
| [P13](tests/app/P13-tempo-fold-rate-range.property.test.ts) | The tempo fold keeps the playback rate within 1/√2 to √2, and no other fold is closer to 1. |
| [P20](tests/app/P20-chop-slices-tile-selection.property.test.ts) | The 8 chop slices tile the selection in order, each on its own key. |
| [P21](tests/app/P21-export-offers-nothing-when-locked.property.test.ts) | A locked, refused or arriving record offers no download. |
| [P22](tests/app/P22-export-file-name-safe.property.test.ts) | Export file names are safe on Windows, macOS and Linux for any artist, title, year and kind. |

**Pipeline** ([`tests/pipeline/`](tests/pipeline/))

| ID | What it proves |
| --- | --- |
| [P8](tests/pipeline/test_P8_sum_to_original.py) | Voice, band and dust, as written to disk, sum back to the gained original within -90 dB. [A second test](tests/pipeline/test_P8_restore_nonvocal.py) covers the instrumental case. |
| [P9](tests/pipeline/test_P9_loop_whole_beats.py) | A published loop is a whole number of beats and a multiple of the beats per bar, even when the tempo drifts. |
| [P23](tests/pipeline/test_P23_below_threshold_withheld.py) | A stem below its threshold in either direction is withheld and never listed as published. |
| [P26](tests/pipeline/test_P26_same_manifest_names.py) | Processing a record twice gives the same manifest names. [A second test](tests/pipeline/test_P26_night_run_twice.py) covers a whole night run. |
| [P27](tests/pipeline/test_P27_silent_chunk_redraw.py) | A near-silent chunk is redrawn up to the retry limit and no further, and a stem still silent after that is withheld. |

### Hooks ([`.kiro/hooks/`](.kiro/hooks/))

- **Rights guard** ([`rights-guard.json`](.kiro/hooks/rights-guard.json), [`rights-guard.mjs`](.kiro/hooks/rights-guard.mjs)). A `PreToolUse` hook that blocks any agent edit under `src/rights/` or `tests/rights/`, by file tool or by shell command, so an agent cannot weaken a test to make the code pass. It also protects itself and the rights CI workflow. The owner approves one call at a time by creating `.kiro/approve-rights-edit` in their own terminal; the guard consumes the file. It guards the agent's tool calls, not a human editing outside the agent.
- **Bio check** ([`bio-check-on-save.json`](.kiro/hooks/bio-check-on-save.json)). A `PostFileSave` hook on `data/catalog/bios/`. It reads the saved bio against `respect.md` and reports a missing `approved:` field, a wrong sentence count, a sentence with no source link, speculation, promotional wording and slurs. It edits nothing.
- **Rights tests on save** ([`rights-tests-on-save.json`](.kiro/hooks/rights-tests-on-save.json)). Runs `npm run test:rights` when a file under `src/rights/` is saved.

CI runs the rights and catalog tests ([`rights-tests.yml`](.github/workflows/rights-tests.yml), [`catalog-tests.yml`](.github/workflows/catalog-tests.yml)).

### Agents ([`.kiro/agents/`](.kiro/agents/))

- [**archivist**](.kiro/agents/archivist.md) researches the rights facts for one side at a time, with a source link and a copied quote for each, and writes `data/catalog/research/<side id>.json`. It cannot edit the catalog or the rights code, has no shell, and can call the shop's MCP tools.
- [**curator**](.kiro/agents/curator.md) drafts bios (`approved: false`, two or three sourced sentences) and crate notes, and may propose a content rating. It writes only under `data/catalog/bios/` and `data/catalog/content/`. Only a person sets a rating or approves a bio.
- [**restorer**](.kiro/agents/restorer.md) runs the pipeline and reads its reports. Its shell is limited to `python -m pipeline`, `npm run catalog:queue` and `nvidia-smi`, and it writes only under `pipeline/runs/` and `pipeline/review/`.

### MCP server and Power

The Worker's `/mcp` endpoint is the project's MCP server. [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json) points Kiro at `http://localhost:5173/mcp` (the local dev server) and at Cloudflare's documentation server. The archivist and curator use the local one.

[`power/us-public-domain-audio/`](power/us-public-domain-audio/) packages the gate for other people. It holds a [`plugin.json`](power/us-public-domain-audio/plugin.json), an [`mcp.json`](power/us-public-domain-audio/mcp.json) that points at `https://gramophantom.com/mcp`, and two skills:

- [check-a-recording](power/us-public-domain-audio/skills/check-a-recording/SKILL.md) collects the facts the gate needs, with honest confidence levels, calls `check_public_domain` and reports the result.
- [guard-your-rules](power/us-public-domain-audio/skills/guard-your-rules/SKILL.md) copies the rights-guard hook into someone else's repo.

## Run it locally on Windows

You need Windows 11, PowerShell 7, Node 22 with npm, and Python 3.13 (Python only for the pipeline). Run every command from the repo root.

Everything here is local. **Never use `--remote` in development.** Nothing in this README deploys, and the `catalog:*` scripts default to local D1 and R2.

```powershell
npm ci
npm run typecheck
npm test
```

`npm run typecheck` runs `cf workers types` and four `tsc` projects. `npm test` is `vitest --run`. Other checks: `npm run test:rights`, `npm run test:catalog`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`.

Start the dev server in its own terminal. It serves the app, API, audio and `/mcp` on `http://localhost:5173`, with local D1 and R2 kept in `.cloudflare/state` (git-ignored):

```powershell
npx cf dev
```

In another terminal, load the catalog and write the pipeline queue. The local scripts create the schema themselves.

```powershell
npm run catalog:import                           # data/catalog/launch-catalog.json into local D1, through the rights gate
npm run catalog:queue                            # writes pipeline/queue.json: the cleared sides the pipeline may process
npm run catalog:publish -- path\to\manifest.json # publishes a pipeline manifest to local D1 and R2
```

The repo holds no audio. Originals come from UCSB's Discography of American Historical Recordings, which blocks scripts, so they are downloaded by hand and listed in an originals manifest. Without stems in local R2 the shop floor and the rights evidence work, but there is nothing to play. `npx tsx scripts/make-fixture-stems.ts` writes three short generated WAVs to `.cloudflare/fixtures/` for the manual checks.

### The pipeline

It needs an NVIDIA GPU, the model weights, the hand-downloaded originals and a settings file. A judge does not need it to read or test the rest.

1. **Two virtual environments, both inside the repo and git-ignored.** `pipeline\.venv` holds audio-separator, Demucs and the tests. `pipeline\.venv-sam` holds SAM Audio. Never install into any other Python environment. Install PyTorch first, from the CUDA 12.8 index, because PyPI's Windows build has no CUDA, and run `pip install --dry-run` before adding a package.

   ```powershell
   py -3.13 -m venv pipeline\.venv
   pipeline\.venv\Scripts\python.exe -m pip install torch==2.8.0+cu128 torchaudio==2.8.0+cu128 --index-url https://download.pytorch.org/whl/cu128
   pipeline\.venv\Scripts\python.exe -m pip install -r pipeline\requirements.txt
   pipeline\.venv\Scripts\python.exe -c "import torch; print(torch.cuda.is_available())"
   ```

   The SAM environment has a longer install order, including three packages added with `--no-deps` under a constraints file. The steps are in the header of [`pipeline/requirements-sam.txt`](pipeline/requirements-sam.txt).

2. **Weights** live outside the repo, in a folder named in the settings file, and are checked against the SHA-256 values in [`pipeline/models.json`](pipeline/models.json) before use.

3. **The settings file lives outside git.** The pipeline reads it from `--settings <path>`, then the `GRAMOPHANTOM_PIPELINE_SETTINGS` environment variable, then `C:\Nick\Kiroween\pipeline-settings\settings.json`. It must hold these keys, and a bad one stops the run with a message that names the key and never the value:

   ```json
   {
     "weightsFolder": "D:\\gramophantom\\models",
     "originalsManifest": "D:\\gramophantom\\originals-manifest.json",
     "termList": "D:\\gramophantom\\terms.json",
     "catalogFile": "data\\catalog\\launch-catalog.json",
     "npmPath": "C:\\Program Files\\nodejs\\npm.cmd",
     "ffmpegPath": "C:\\ffmpeg\\bin\\ffmpeg.exe",
     "samPython": "pipeline\\.venv-sam\\Scripts\\python.exe",
     "retryLimit": 4,
     "queueTimeoutSec": 600,
     "samTimeoutSec": 5400,
     "beatsPerBar": 4,
     "silenceFloorDb": -60,
     "activityFloorDb": -50,
     "chunkSec": 20,
     "crossfadeSec": 2,
     "correlationLimit": 0.8,
     "thresholds": {
       "voice": { "leakDb": 40, "keptScore": 0.9 },
       "band": { "leakDb": 30 },
       "instrument": { "leakDb": 30 }
     }
   }
   ```

   The paths above are examples. Replace them with your own.

4. **Run a night.** The command exits 0 only if the publisher accepted every file. A second run while one is live is blocked by a lock file. Re-running after a crash is safe.

   ```powershell
   npm run catalog:queue
   pipeline\.venv\Scripts\python.exe -m pipeline.night
   ```

   `python -m pipeline.night` also accepts `--settings <path>` and `--remote`. Do not pass `--remote`.

5. **Pipeline tests** (pytest and Hypothesis, no real audio and no models; the two `slow` tests that load real models are left out):

   ```powershell
   pipeline\.venv\Scripts\python.exe -m pytest
   ```

## Current numbers

Counted on 22 November 2026 by running the suites in this repo.

| Suite | Result |
| --- | --- |
| `npm test` (Vitest) | 780 tests in 76 files, all passing |
| of which `npm run test:rights` | 74 tests in 13 files, all passing |
| `pytest` (pipeline) | 743 passed, 2 slow tests deselected, in about 2 minutes |
| Property tests | 27 properties, P1 to P27, in 22 TypeScript files (fast-check) and 7 Python files (Hypothesis) |
| `npm run typecheck` | passes |

The property tests run at least 100 cases each (200 or 300 for most of the rights properties). Test files live under [`tests/`](tests/), mirroring `src/`. No real record audio is used in any test; the tests use synthetic mixes of tones and noise whose parts are known.

## Rights and respect

From [`.kiro/steering/respect.md`](.kiro/steering/respect.md):

- Every record is a real person's work. The artist, players, title and date are credited on the sleeve, in every stem's file name and metadata, and in the provenance file.
- Bios are two or three sentences, each with a source link, drafted by the curator agent and shown only after the owner approves them. They stick to the music and the documented career.
- No artist photos and no label logos. Sleeves are drawn for this project. Performers' names are factual credits only, never used in ads or promotional images.
- The spooky stays in the room. The ghosts are the sounds rising out of a record, never the musicians.
- Every record is rated `none`, `mild`, `serious` or `pending`. `serious` is hidden everywhere. `mild` shows its note on the sleeve and in the provenance file. `pending` stays out of the shop until a person rates it. Only a person sets or changes a rating; tools may only propose one.
- No slur is written anywhere in the project. A slur is described instead, for example "an anti-Italian slur at 0:46".
- Every record names UCSB Library's [Discography of American Historical Recordings](https://adp.library.ucsb.edu/) as the source of its transfer, with a link.

## Licence

[MIT](LICENSE). The pipeline's models and some Python packages have their own terms, described above.
