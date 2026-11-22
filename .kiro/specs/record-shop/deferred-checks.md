# Deferred checks (task 15.1)

Each row below is **DEFERRED**: it cannot be checked with a generated fixture, and no task in the
record-shop spec runs it. Real stems for two records (`columbia-425-d-cecilia`, `columbia-476-d-maple-leaf-rag`)
now exist locally, so some rows can start once an owner sits down with them; the rest need more records
or real devices. Fixtures (at most 10 s) check the math and the wiring only.

- [ ] **DEFERRED. Tempo-map accuracy.** The map comes from the pipeline's beat tracking on real, noisy 78s. A fixture only returns the number written into it.
- [ ] **DEFERRED. Fold musically right.** The fold picks the closest rate, not the right feel. Whether a slow blues folded to double time sounds right is a listening judgement on real tempos.
- [ ] **DEFERRED. Stretch artifacts on real vocals at 0.71 and 1.41.** Smearing and phasiness depend on real voices and surface noise. A sine or a click track does not show them.
- [ ] **DEFERRED. Pitch within 10 cents on real material.** A generated 440 Hz tone is measured in the spike page (1.36 to 1.73 cents on 2026-11-22). Pitch tracking on real voices is ambiguous, so this one is by ear and a tuner.
- [ ] **DEFERRED. Stem decode time and memory for full-length stems.** Fixtures are 10 s. A 3-minute stereo stem is about 63 MB decoded, and the worklet holds a second copy. Phones and many tabs may fail. (The current real stems are about 153 s each.)
- [ ] **DEFERRED. Real click-to-sound latency on target devices.** It depends on the device's output latency, Bluetooth, and whether the browser honours `preload="auto"` (iOS Safari does not prefetch audio). The dev readout measures it on the owner's devices only. The headless run on 2026-11-22 read 43 ms with no output device.
- [ ] **DEFERRED. Waveform appearance.** Quiet, noisy or clipped real audio changes how `peaksOf` and the normalising look.
- [ ] **DEFERRED. Chop feel.** Whether 80 ms to a few seconds of real vocal, sliced into eighths, plays musically, and whether the 3 ms fades click.
- [ ] **DEFERRED. Pad latency under 50 ms with a stretched phrase, and the render time of a long phrase at 0.71.** Pads play pre-rendered buffers, so this should hold, but it needs measuring on a device with a real, long phrase.
- [ ] **DEFERRED. Beat alignment to the grid.** The tempo map has no downbeat offset. Whether a real stem's beats fall on the steps needs real stems. If they do not, a downbeat or loop-point field may be needed from the pipeline.
- [ ] **DEFERRED. Drum kit level against real stems.** Levels are set by ear against real material.
- [ ] **DEFERRED. Long-run sync and drift over 5 minutes.** Tone's Transport and the worklet share one audio clock, so drift should be nil. Only a long listen with real stems confirms it.
- [ ] **DEFERRED. Export of full-length WAVs in sequence.** Browser prompts for several downloads, memory for a 30 MB blob, and mobile behaviour. (A two-WAV export of 27 MB files passed in headless Chrome on 2026-11-22; that is not a person on a real browser or phone.)
- [ ] **DEFERRED. Real artist and title strings in file names.** The catalog's real performers can be long or odd. The generator is broad, but the full real list is the final test.
- [ ] **DEFERRED. Streaming a real original under `Cache-Control: no-store`, per browser.** Whether each browser still streams and seeks smoothly under that header, and how fast R2 answers cold. Tracked by task 14.3 for the owner's browsers.

## Pipeline follow-up (recorded, not work in this spec)

The pipeline should compute waveform peaks overnight and publish them next to the stems, so the browser
no longer downloads and decodes the original a second time to draw its waveform. The pipeline spec owns
this. The pointer is in the design under "Open Decisions and Spikes", "Settled", item 5.
