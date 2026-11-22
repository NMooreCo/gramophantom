# Bundle notes

## Before the engine (task 5.4)

`tone` and `signalsmith-stretch` are installed but nothing in `src/` imports them yet. `wavesurfer.js` is already in its own chunk.

`npm run build` (`vite build`) and `cf build` (which delegates to `vite build`) produce the same tree, same file names and byte sizes. Vite hashes: `index-dKxOixpm.js`, `index-Cyfc1-wp.css`, `wavesurfer.esm-D1uE2yRn.js`.

Output root: `.cloudflare/output/v1`

| File | Bytes |
| --- | ---: |
| config.json | 125 |
| workers/default/worker.config.json | 426 |
| workers/default/assets/index.html | 445 |
| workers/default/assets/assets/index-Cyfc1-wp.css | 19696 |
| workers/default/assets/assets/index-dKxOixpm.js | 258566 |
| workers/default/assets/assets/wavesurfer.esm-D1uE2yRn.js | 51901 |
| workers/default/bundle/index.js (Worker) | 66695 |
| workers/default/bundle/index.js.map | 167152 |

Gzip (from Vite): main JS 80.60 kB, wavesurfer 14.95 kB, CSS 5.28 kB, Worker 17.26 kB.

`.cloudflare/` is git-ignored and untracked. The builds changed no tracked files.

## After the engine (task 12.3)

### First build (before the fix)

`npm run build` warned `[INEFFECTIVE_DYNAMIC_IMPORT] src/app/engine/waveform.ts is dynamically imported by usePlayer.ts but also statically imported by PhraseCard.tsx`. Finding: wavesurfer **did** move into the entry chunk. There was no separate wavesurfer chunk. The entry chunk was 347.08 kB (Vite) against the 258,566-byte baseline, about 88 kB more, which is larger than the engine code alone because wavesurfer (51,901 bytes in the baseline) was now eager. `check:bundle` still passed, since it only checks Tone and the stretcher.

### Fix

`PhraseCard.tsx` no longer imports `drawBuffer` statically. Its effect now does `Promise.all([import("../../engine/waveform.js"), loadRegions()])` and calls `drawBuffer` after both resolve (the `cancelled` check still guards it). The warning is gone, and wavesurfer is lazy again in its own chunk.

### After the fix (final)

Output root: `.cloudflare/output/v1/workers/default/assets`

| File | Bytes | Baseline (5.4) | Difference |
| --- | ---: | ---: | ---: |
| assets/index-CtWZ0KkX.js (entry) | 293456 | 258566 | +34890 |
| assets/index-DJeS_xo8.css | 27111 | 19696 | +7415 |
| assets/waveform-CpCNHRUJ.js (wavesurfer, lazy) | 53599 | 51901 (wavesurfer.esm) | +1698 |
| assets/table-2Fq1HMlH.js (séance table, lazy) | 353671 | none | +353671 |
| assets/SignalsmithStretch-DjTVxuJv.js (lazy) | 99173 | none | +99173 |
| assets/regions.esm-CtkA-P0K.js (lazy) | 21218 | none | +21218 |
| index.html | 445 | 445 | 0 |
| bundle/index.js (Worker) | 66695 | 66695 | 0 |

Gzip (from Vite): entry 91.83 kB (was 80.60), waveform 15.59 kB, table 84.20 kB, stretcher 44.38 kB, regions 6.88 kB, CSS 6.55 kB.

Where things landed (from `check:bundle`): Tone is in `table-2Fq1HMlH.js`. The stretcher is in `SignalsmithStretch-DjTVxuJv.js`. Both load only on demand; the only eager chunk is the entry. `check:bundle: ok`.

Checks after the fix: `npm run build` has no warnings, `npm run check:bundle` passes, `npx vitest --run tests/app` passes (31 files, 333 tests).
