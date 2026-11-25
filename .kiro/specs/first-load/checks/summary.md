# first-load: measurements

Built output served locally with gzip, API and audio from the Dev_Server. Network 1.6 Mbps down, 750 kbps up, 150 ms RTT; CPU 4x slower. Edge (headless). Medians of the runs.

| Viewport | Measure | baseline | after |
| --- | --- | --- | --- |
| 1280x800 | First Contentful Paint | 1740 ms | 1436 ms |
| 1280x800 | Largest Contentful Paint | 1740 ms | 1436 ms |
| 1280x800 | CLS | 0.1347 | 0.1268 |
| 1280x800 | JS transferred before idle | 177.2 KiB | 82.7 KiB |
| 1280x800 | All bytes before idle | 359.5 KiB | 280.1 KiB |
| 1280x800 | Fonts fetched | bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, bodoni-moda-latin-wght-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 1280x800 | Fonts preloaded | none | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 1280x800 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |
| 360x780 | First Contentful Paint | 1760 ms | 1444 ms |
| 360x780 | Largest Contentful Paint | 1760 ms | 1444 ms |
| 360x780 | CLS | 0.1374 | 0.1334 |
| 360x780 | JS transferred before idle | 177.2 KiB | 82.7 KiB |
| 360x780 | All bytes before idle | 359.5 KiB | 254.0 KiB |
| 360x780 | Fonts fetched | bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, bodoni-moda-latin-wght-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 360x780 | Fonts preloaded | none | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 360x780 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |

## Record page

| Measure | baseline | after |
| --- | --- | --- |
| Scripts fetched on hover | none | Turntable-CXHUv3cB.js, tokens-w9oToNvv.js |
| Scripts fetched on focus | none | Turntable-CXHUv3cB.js, tokens-w9oToNvv.js |
| Click to record title (after hover, unthrottled) | 124 ms | 74 ms |
| Needle drop, median of 5 | 6 ms | 7 ms |
| Needle drop, first of 5 (starts the audio context) | 82 ms | 37 ms |

## Checks: baseline (2026-11-25T12:47:13.371Z)

4 of 8 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the page went idle in every run [360x780]. yes
- FAIL: hovering a record card fetches a new script chunk before any click [1280x800]. no new script
- pass: after the hover, the record page shows its title soon after the click [1280x800]. 124 ms from the click to the title
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 81.9, 9.1, 6.2, 5.9, 5.1 ms; median 6.2 ms
- FAIL: focusing a record card's link fetches a new script chunk [1280x800]. no new script
- FAIL: a styled fallback shows while the record page's chunk loads [1280x800]. no .route-wait element was seen before the record page
- FAIL: a styled fallback shows while the record page's chunk loads [360x780]. no .route-wait element was seen before the record page

## Checks: after (2026-11-25T13:46:22.974Z)

11 of 11 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the page went idle in every run [360x780]. yes
- pass: hovering a record card fetches a new script chunk before any click [1280x800]. Turntable-CXHUv3cB.js, tokens-w9oToNvv.js
- pass: after the hover, the record page shows its title within 400 ms of the click [1280x800]. 74 ms from the click to the title
- pass: after the hover, the click shows no fallback [1280x800]. no fallback
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 36.7, 7.1, 6.3, 5.1, 6.6 ms; median 6.6 ms
- pass: focusing a record card's link fetches a new script chunk [1280x800]. Turntable-CXHUv3cB.js, tokens-w9oToNvv.js
- pass: a styled fallback shows while the record page's chunk loads [1280x800]. seen
- pass: the header and main do not move when the record page replaces the fallback [1280x800]. {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77} -> {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77}
- pass: a styled fallback shows while the record page's chunk loads [360x780]. seen
- pass: the header and main do not move when the record page replaces the fallback [360x780]. {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137} -> {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137}
