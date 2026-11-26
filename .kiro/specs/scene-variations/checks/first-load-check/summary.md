# first-load-check: measurements

Built output served locally with gzip, API and audio from the Dev_Server. Network 1.6 Mbps down, 750 kbps up, 150 ms RTT; CPU 4x slower. Edge (headless). Medians of the runs.

| Viewport | Measure | after | before |
| --- | --- | --- | --- |
| 1280x800 | First Contentful Paint | 1552 ms | 1524 ms |
| 1280x800 | Largest Contentful Paint | 1552 ms | 1524 ms |
| 1280x800 | CLS | 0 | 0 |
| 1280x800 | JS transferred before idle | 83.3 KiB | 83.3 KiB |
| 1280x800 | All bytes before idle | 254.9 KiB | 254.9 KiB |
| 1280x800 | Fonts fetched | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 1280x800 | Fonts preloaded | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 1280x800 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |
| 360x780 | First Contentful Paint | 1504 ms | 1492 ms |
| 360x780 | Largest Contentful Paint | 1504 ms | 1492 ms |
| 360x780 | CLS | 0.0001 | 0.0001 |
| 360x780 | JS transferred before idle | 83.3 KiB | 83.3 KiB |
| 360x780 | All bytes before idle | 254.9 KiB | 254.9 KiB |
| 360x780 | Fonts fetched | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 360x780 | Fonts preloaded | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 360x780 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |

## Record page

| Measure | after | before |
| --- | --- | --- |
| Scripts fetched on hover | Turntable-BOzr3WjU.js, tokens-w9oToNvv.js | Turntable-DTQaZeML.js, tokens-w9oToNvv.js |
| Scripts fetched on focus | Turntable-BOzr3WjU.js, tokens-w9oToNvv.js | Turntable-DTQaZeML.js, tokens-w9oToNvv.js |
| Click to record title (after hover, unthrottled) | 86 ms | 73 ms |
| Needle drop, median of 5 | 6 ms | 6 ms |
| Needle drop, first of 5 (starts the audio context) | 33 ms | 31 ms |

## Layout shifts

Every shift above 0.001 in the first run of each viewport: time after navigation, value, and each moved element with its box before and after (x, y, width, height).

### after, 1280x800 (CLS 0)

- none above 0.001

### after, 360x780 (CLS 0.0001)

- none above 0.001

### before, 1280x800 (CLS 0)

- none above 0.001

### before, 360x780 (CLS 0.0001)

- none above 0.001

## Checks: after (2026-11-26T01:12:27.508Z)

13 of 13 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the shop floor's CLS is under 0.05 in every run [1280x800]. runs 0, 0, 0; worst 0
- pass: the page went idle in every run [360x780]. yes
- pass: the shop floor's CLS is under 0.05 in every run [360x780]. runs 0.0001, 0.0001, 0.0001; worst 0.0001
- pass: hovering a record card fetches a new script chunk before any click [1280x800]. Turntable-BOzr3WjU.js, tokens-w9oToNvv.js
- pass: after the hover, the record page shows its title within 400 ms of the click [1280x800]. 86 ms from the click to the title
- pass: after the hover, the click shows no fallback [1280x800]. no fallback
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 32.9, 6.3, 6.3, 6.4, 6.4 ms; median 6.4 ms
- pass: focusing a record card's link fetches a new script chunk [1280x800]. Turntable-BOzr3WjU.js, tokens-w9oToNvv.js
- pass: a styled fallback shows while the record page's chunk loads [1280x800]. seen
- pass: the header and main do not move when the record page replaces the fallback [1280x800]. {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77} -> {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77}
- pass: a styled fallback shows while the record page's chunk loads [360x780]. seen
- pass: the header and main do not move when the record page replaces the fallback [360x780]. {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137} -> {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137}

## Checks: before (2026-11-25T23:36:24.673Z)

11 of 11 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the page went idle in every run [360x780]. yes
- pass: hovering a record card fetches a new script chunk before any click [1280x800]. Turntable-DTQaZeML.js, tokens-w9oToNvv.js
- pass: after the hover, the record page shows its title within 400 ms of the click [1280x800]. 73 ms from the click to the title
- pass: after the hover, the click shows no fallback [1280x800]. no fallback
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 31.3, 6.2, 5.7, 7.1, 4.1 ms; median 6.2 ms
- pass: focusing a record card's link fetches a new script chunk [1280x800]. Turntable-DTQaZeML.js, tokens-w9oToNvv.js
- pass: a styled fallback shows while the record page's chunk loads [1280x800]. seen
- pass: the header and main do not move when the record page replaces the fallback [1280x800]. {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77} -> {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77}
- pass: a styled fallback shows while the record page's chunk loads [360x780]. seen
- pass: the header and main do not move when the record page replaces the fallback [360x780]. {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137} -> {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137}
