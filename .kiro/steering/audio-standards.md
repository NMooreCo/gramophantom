---
inclusion: fileMatch
fileMatchPattern: "pipeline/**"
---

# Gramophantom — Audio Standards

## Sources

- Originals are UCSB DAHR access copies: 320 kbps, 48 kHz MP3, a few at 128 kbps. DAHR blocks scripts, so originals are downloaded by hand and listed in the originals manifest (side, path, SHA-256, source URL). The manifest path is a pipeline setting. Never re-encode or edit an original.
- Never put real record audio in tests. Tests use synthetic mixes of tones and noise whose parts are known.

## Formats

- Work at 48 kHz mono, 32-bit float. Export WAV at 48 kHz, 24-bit, mono. Streaming copies are 160 kbps mono MP3.
- All files from one record share one gain, set so the loudest peak is -1 dBFS. Never normalize stems one by one: voice, band and dust must add back up to the original (P8).
- The shared gain fits the original only; a stem or the clean mix can peak higher. So no published file (WAV or MP3) may peak above -1 dBFS: a file that would is attenuated, never boosted, by its own gain (`pipeline/master.py`), recorded as `masterGainDb` in its settings. P8 holds on the unscaled signals, with the recorded gains undone.
- File names: `<side id>/<kind>.<ext>`, where kind is `original`, `clean`, `dust`, `voice`, `band` or `instrument-<name>`.

## What a record gets

- Vocal records get voice and band, plus instruments that pass the check. Instrumentals have no voice stem: the band is the whole restored record, plus instruments that pass the check.
- Dust = original minus voice and band. "With dust" means a stem plus the dust track. The clean mix is the original restored (declick, denoise), with the settings recorded.
- Because dust is whatever is left, check the files as written: voice + band + dust, after the shared gain and 24-bit export, must equal the gained original (P8).

## Splitting (from the November 1 and 2 stem test)

- **Voice:** four RoFormer voice tracks run through audio-separator, combined by keeping the quietest of the four in each time-frequency cell. Two come from vocal models; two are the original minus each of two instrumental models. Where one model drops the singing, use the second quietest. Model names, roles, licenses and SHA-256s are in `pipeline/models.json`.
- **Band:** score about a dozen candidates (RoFormer instrumental models, original minus voice, Demucs, and combinations) and keep the best per record.
- **Instruments:** SAM Audio (`sam-audio-large`), asked of the band, never the original, prompted from the personnel list. Use 20 s chunks with 2 s crossfades; redraw a near-silent chunk up to 4 times. Never use SAM Audio's residual as a band: it is generated and keeps the singer.
- Withhold an instrument stem that correlates above 0.8 with another stem. On small groups a typed instrument often brings back the whole band.

## Quality score

- Three listeners (Demucs htdemucs_ft, htdemucs_6s, and Kim's Mel-Band RoFormer) measure both directions: how much of the other parts is left in a stem, and how much of its own part it keeps. Use the median of the three, not the worst.
- Starting thresholds (settings, retuned by ear):
  - Voice publishes when the band sits at least 40 dB under it and it keeps at least 90% of the singing.
  - Band publishes when the voice sits at least 30 dB under it.
  - Instrument publishes when the voice sits at least 30 dB under it.
  - Everything else is withheld for review.

## Tempo, key and loops

- The tempo map has one marker per beat, not a single BPM. These records drift (76 to 155 BPM; only 9 of 68 hold steady).
- The record shop reads each stem's tempo from `tempo_map_json` as `{"medianBpm": number}` plus the beat markers. The pipeline must write the `medianBpm` key.
- Lock each stem to its record's median tempo, beat by beat. Link no GPL library. Rubber Band may run only as a separate command-line program.
- Estimate the key and the offset from A440 in cents (33 of 68 records sit more than 10 cents off).
- Loop points fall on beats and span whole bars of the tempo map.
- Planned follow-up: waveform peaks per stem, so the browser need not decode the original twice.

## Windows and models

- Use `pipeline/.venv` only. Never install into any other Python environment. Run `pip install --dry-run` before adding a package: one install in the stem test silently downgraded numpy and librosa.
- Install PyTorch first, from `https://download.pytorch.org/whl/cu128` (torch and torchaudio 2.8.0+cu128); PyPI's Windows build has no CUDA. Check `torch.cuda.is_available()` before anything else.
- In the stem test, `sam_audio`, `dacvae` and `perception_models` went in with `--no-deps` under a constraints file pinning torch, and audio-separator and SAM Audio lived in separate environments. If they can't share `pipeline/.venv`, stop and tell the owner rather than forcing it.
- SAM Audio imports torchcodec and xformers, and audio-separator imports onnxruntime. None is needed here, so stub them on import.
- Model weights live outside the repo, in a folder named in the pipeline settings, and are checked against their SHA-256 before use. On this machine the stem-test weights are in `C:\Nick\Kiroween\stem-test\models` (`roformer\` and `sam-audio-large\`).
- Record the model, version and settings with every stem (R3.5). Several models carry no license for commercial use. The demo uses them anyway; a paid version swaps in licensed models by re-running the pipeline.
