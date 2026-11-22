# Pipeline licences

Checked from `importlib.metadata` over every package installed in `pipeline\.venv` (see `requirements.txt`). Everything else is MIT, BSD, Apache-2.0, ISC, PSF or similar.

| Package | Licence | Status |
| --- | --- | --- |
| lameenc 1.9.0 | LGPL-3.0-or-later | Accepted. Used unmodified as a separately installed library. |
| soxr 1.1.0 | LGPL-2.1-or-later | Accepted. Used unmodified as a separately installed library. |
| diffq-fixed 0.2.4 | CC BY-NC 4.0 | Accepted for the demo, under the same note as the non-commercial models (see `.kiro/steering/audio-standards.md`). |
| sphn | No licence on PyPI | Unresolved. Not installed (see below). |
| certifi 2026.11.20 | MPL-2.0 | Fine. |
| tqdm 4.70.1 | MPL-2.0 AND MIT | Fine. |
| hypothesis 6.170.17 | MPL-2.0 | Fine (test-time only). |

No other GPL-family or non-commercial licence was found.

## Owner decision

The pipeline is a back-end tool that runs only on this PC and is never distributed. lameenc and soxr are used unmodified as separately installed libraries, which the LGPL allows. The no-GPL-family rule in `tech.md` is about code we ship or link into the browser bundle and the Worker, and nothing from `pipeline/` ships. diffq-fixed (CC BY-NC) is accepted for the demo under the same note as the non-commercial models. MPL-2.0 is fine.

## sphn (unresolved)

`demucs` declares `sphn` as a dependency, but it has no licence on PyPI. It was installed, then removed with `pip uninstall sphn -y` in `pipeline\.venv` only. `audio_separator`, `audio_separator.separator.Separator(...)` and `demucs.pretrained` all work without it. Only `demucs.api` imports it, and the pipeline does not use that module. As a result `pip check` reports "demucs 4.1.0 requires sphn, which is not installed". Do not reinstall it without an owner decision.

## pipeline\.venv-sam

Checked from `importlib.metadata` over every package in `pipeline\.venv-sam`. Everything else is permissive.

| Package | Licence | Status |
| --- | --- | --- |
| soxr 1.1.0 | LGPL-2.1-or-later | Accepted. Same decision as above: unmodified, separately installed. |
| perception_models 1.0.0 | FAIR Noncommercial Research License | Accepted for the demo, under the same note as the non-commercial models (see `.kiro/steering/audio-standards.md`). Back-end only, never distributed. |
| sam_audio 0.1.0 | SAM License (Meta) | Accepted. Royalty-free, derivative works allowed, publications must acknowledge SAM, no ITAR or military uses. The `sam-audio-large` weights come under the same licence. It applies, and nothing is redistributed. |
| dacvae 1.0.0 | No licence field in metadata | The repo `LICENSE` at the pinned commit is Apache-2.0. Fine. |
| certifi, tqdm | MPL-2.0 | Fine. |
| regex | Apache-2.0 AND CNRI-Python | Permissive. Fine. |
| llvmlite | BSD-2-Clause AND Apache-2.0 WITH LLVM-exception | Permissive. Fine. |

Note: `import perception_models` does not exist. The package installs a top-level module called `core`.
