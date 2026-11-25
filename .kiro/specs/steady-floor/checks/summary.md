# first-load-check: measurements

Built output served locally with gzip, API and audio from the Dev_Server. Network 1.6 Mbps down, 750 kbps up, 150 ms RTT; CPU 4x slower. Edge (headless). Medians of the runs.

| Viewport | Measure | baseline | after |
| --- | --- | --- | --- |
| 1280x800 | First Contentful Paint | 1444 ms | 1496 ms |
| 1280x800 | Largest Contentful Paint | 1444 ms | 1496 ms |
| 1280x800 | CLS | 0.1268 | 0 |
| 1280x800 | JS transferred before idle | 82.7 KiB | 83.3 KiB |
| 1280x800 | All bytes before idle | 254.0 KiB | 254.8 KiB |
| 1280x800 | Fonts fetched | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 1280x800 | Fonts preloaded | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 1280x800 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 400 italic, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |
| 360x780 | First Contentful Paint | 1452 ms | 1484 ms |
| 360x780 | Largest Contentful Paint | 1452 ms | 1484 ms |
| 360x780 | CLS | 0.1334 | 0.0001 |
| 360x780 | JS transferred before idle | 82.7 KiB | 83.3 KiB |
| 360x780 | All bytes before idle | 254.0 KiB | 254.8 KiB |
| 360x780 | Fonts fetched | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic, atkinson-hyperlegible-latin-400-normal, big-shoulders-display-latin-800-normal, atkinson-hyperlegible-latin-700-normal, big-shoulders-display-latin-600-normal |
| 360x780 | Fonts preloaded | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic | bodoni-moda-latin-wght-normal, bodoni-moda-latin-wght-italic |
| 360x780 | Faces in the first viewport | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic | Atkinson Hyperlegible 400 normal, Atkinson Hyperlegible 700 normal, Big Shoulders Display 800 normal, Bodoni Moda Variable 500 italic, Bodoni Moda Variable 500 normal, Bodoni Moda Variable 600 italic |

## Record page

| Measure | baseline | after |
| --- | --- | --- |
| Scripts fetched on hover | Turntable-CXHUv3cB.js, tokens-w9oToNvv.js | Turntable-DNKPcE6N.js, tokens-w9oToNvv.js |
| Scripts fetched on focus | Turntable-CXHUv3cB.js, tokens-w9oToNvv.js | Turntable-DNKPcE6N.js, tokens-w9oToNvv.js |
| Click to record title (after hover, unthrottled) | 173 ms | 73 ms |
| Needle drop, median of 5 | 7 ms | 7 ms |
| Needle drop, first of 5 (starts the audio context) | 26 ms | 39 ms |

## Layout shifts

Every shift above 0.001 in the first run of each viewport: time after navigation, value, and each moved element with its box before and after (x, y, width, height).

### baseline, 1280x800 (CLS 0.1268)

- 1774 ms, 0.0294: section.crates 0,738 1280x62 -> 0,0 0x0; button.nav-link 423,16 89x44 -> 573,16 89x44
- 2512 ms, 0.0969: div.hero-disc 625,86 655x715 -> 625,207 655x593; div.hero-ecto.glow-pulse 783,108 403x298 -> 783,230 403x298; section.arriving 0,738 1280x62 -> 0,0 0x0; button.btn.btn-ghost 48,634 199x56 -> 48,706 199x56

### baseline, 360x780 (CLS 0.1334)

- 1758 ms, 0.1030: main.floor 0,197 360x583 -> 0,241 360x539; form.search 16,136 328x44 -> 16,180 328x44; button.nav-link 111,76 89x44 -> 15,120 89x44
- 1850 ms, 0.0189: #text 16,304 328x22 -> 15,275 329x22; #text 16,276 328x22 -> 15,275 329x22; #text 16,304 328x22 -> 15,303 329x22
- 2357 ms, 0.0116: div.hero-disc 0,761 360x19 -> 0,0 0x0

### after, 1280x800 (CLS 0)

- none above 0.001

### after, 360x780 (CLS 0.0001)

- none above 0.001

## Checks: baseline (2026-11-25T13:56:59.465Z)

11 of 11 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the page went idle in every run [360x780]. yes
- pass: hovering a record card fetches a new script chunk before any click [1280x800]. Turntable-CXHUv3cB.js, tokens-w9oToNvv.js
- pass: after the hover, the record page shows its title within 400 ms of the click [1280x800]. 173 ms from the click to the title
- pass: after the hover, the click shows no fallback [1280x800]. no fallback
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 26, 6.8, 6.5, 6.2, 6.8 ms; median 6.8 ms
- pass: focusing a record card's link fetches a new script chunk [1280x800]. Turntable-CXHUv3cB.js, tokens-w9oToNvv.js
- pass: a styled fallback shows while the record page's chunk loads [1280x800]. seen
- pass: the header and main do not move when the record page replaces the fallback [1280x800]. {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77} -> {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77}
- pass: a styled fallback shows while the record page's chunk loads [360x780]. seen
- pass: the header and main do not move when the record page replaces the fallback [360x780]. {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137} -> {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137}

## Checks: after (2026-11-25T14:24:13.055Z)

13 of 13 passed.

- pass: the page went idle in every run [1280x800]. yes
- pass: the shop floor's CLS is under 0.05 in every run [1280x800]. runs 0, 0, 0; worst 0
- pass: the page went idle in every run [360x780]. yes
- pass: the shop floor's CLS is under 0.05 in every run [360x780]. runs 0.0001, 0.0001, 0.0001; worst 0.0001
- pass: hovering a record card fetches a new script chunk before any click [1280x800]. Turntable-DNKPcE6N.js, tokens-w9oToNvv.js
- pass: after the hover, the record page shows its title within 400 ms of the click [1280x800]. 73 ms from the click to the title
- pass: after the hover, the click shows no fallback [1280x800]. no fallback
- pass: the needle drop stays about 40 ms (median of 5 at most 50 ms) [1280x800]. 39.4, 6.8, 6.5, 7, 6.6 ms; median 6.8 ms
- pass: focusing a record card's link fetches a new script chunk [1280x800]. Turntable-DNKPcE6N.js, tokens-w9oToNvv.js
- pass: a styled fallback shows while the record page's chunk loads [1280x800]. seen
- pass: the header and main do not move when the record page replaces the fallback [1280x800]. {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77} -> {"header":{"x":0,"y":0,"w":1280,"h":77},"mainTop":77}
- pass: a styled fallback shows while the record page's chunk loads [360x780]. seen
- pass: the header and main do not move when the record page replaces the fallback [360x780]. {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137} -> {"header":{"x":0,"y":0,"w":360,"h":137},"mainTop":137}
