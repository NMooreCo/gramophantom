# Look v2: "shellac and ectoplasm" (design reference)

These four files are the owner-approved mockup (Nov 23, 2026), drawn in a design canvas. They are a visual reference, not code to ship: don't import them, and don't copy their runtime (`support.js`, `<x-dc>`, `<sc-for>`, `DCLogic`).

How to read them:
- Every visual value is an inline `style`, written plainly: colours, sizes, radii, shadows, gradients and fonts. The `<helmet><style>` block at the top of each file holds the shared textures: `.grooves`, `.sheen`, `.paper`, `.ecto`, `.lamp`, `.hatch`, `.bakelite` and `.roll`.
- `<sc-for list="{{x}}">` repeats its contents for each item. `{{item.field}}` fills in a value, and `<sc-if>` shows a block conditionally.
- The `renderVals()` script at the bottom holds example data. Waveform bars are made up, and so are the countdown, the phrase times and the stem lists on the shelf. Take records, stems, dates and evidence from the app's real data instead.

| File | Screen | Frame |
|---|---|---|
| Main.dc.html | Shop floor | 1440 wide, fluid |
| Record.dc.html | Record page (turntable) | 1440 wide, fluid |
| Seance.dc.html | Séance table | 1440 wide, fluid |
| SeancePhone.dc.html | Séance table on a phone | 390 x 844 |

## The look in one breath
1925 record-shop objects with glowing spirits coming out of them:
- Shellac 78s in paper sleeves, each label showing through the sleeve's centre hole.
- A brass transport plate.
- Spirits as glowing lanes, each in its own colour.
- Bakelite pads.
- A player-piano roll for the drum steps: cream paper, where an active step is a punched hole.

## Tokens
| Role | Value |
|---|---|
| Ground (shellac) | #0E0B09 |
| Surface | #15110E, #17120E; hairline #3A2F25; stronger line #4A3D30, #5A4A3A, #6B5840 |
| Text | #F2E6CF; secondary #E9DCC2, #D8CAB0; muted #C9B999, #BBA98A |
| Brass (primary actions, accent) | #E2BE76; hover/light #F3D9A2; ink on brass #1A120C |
| Oxblood (record labels, mute) | #7A2320; seal #8E2B2B |
| Crate label colours | blues #7A2320, hot jazz #1F4E4A, dance band #22325C, old-time #2E4A2B, stage and parlor #4D2549; label text #F0D592 with a brass inner ring |
| Spirit glows | voice #9EF0E6, band #F0B24A, cornet #F2876A, piano #B49CFF, guitar #F49AC1. Other instruments: pick from the same lightness and chroma, colour-blind safe. Original (reference) #D9C7A5. |
| Withheld spirit | dashed #5A4D40 border, hatched fill, text #A8977C or #C9B999 |
| Piano roll | paper #E9DABC, ink #2A1E14, holes #1F150D, playhead column rgba(226,170,80,.28) |

## Type (all SIL Open Font License; self-host them, no font CDN)
| Role | Font |
|---|---|
| Display | Bodoni Moda (italic for names and headings) |
| Labels | Big Shoulders Display 600/800, caps, letter-spaced |
| Body | Atkinson Hyperlegible |
| Numbers (BPM, times) | IBM Plex Mono 500 |
