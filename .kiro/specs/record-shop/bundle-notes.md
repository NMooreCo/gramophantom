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
