# Gramophantom — Design Language

The single source of every value is `src/app/styles/tokens.css`. This file names tokens and never copies a colour value. If a colour is needed that the token file does not define, add the token there first (a test fails on any colour literal outside it).

## Mood and style

- **Mood:** a record shop at midnight. Warm candlelight on near-black, dust in the light, hand-lettered crate cards, worn paper and shellac. Dark by design; no light theme. `color-scheme` is `dark`, and no `prefers-color-scheme: light` rule exists anywhere.
- **Style:** 2D and illustrated, with a little parallax. Not 3D.
- **One system:** every screen reads the same tokens. No stylesheet or component style holds a colour literal (hex, `rgb()`, `hsl()` or other colour function, or named colour). `transparent`, `currentColor` and `inherit` are allowed. Canvas and engine code read colours through `engine/tokens.ts`.

## Colour tokens

- **Surfaces:** `--ink` (shellac black, the page background), `--surface-1` (warm charcoal), `--surface-2`, `--surface-3`.
- **Text:** `--parchment` (main text), `--parchment-dim` (secondary text).
- **Accent:** `--amber` (candle amber, primary actions), `--amber-ink` (text on amber).
- **Warning:** `--oxblood` (fill for labels and warnings, with parchment text on it), `--oxblood-text` (warning text on dark surfaces).
- **Waveform and selection:** `--wave`, `--wave-progress`, `--region`.
- **Shadows:** `--shadow-1`, `--shadow-2`.
- **Crates:** `--crate-blues`, `--crate-hot-jazz`, `--crate-dance-band`, `--crate-old-time`, `--crate-stage-and-parlor`, and `--crate-default` for any crate with no defined colour.

## Glow_Colours

Each Stem_Kind has one Glow_Colour, used for its lane accents, waveform, pads, buttons and Spirit_Badge.

- `--glow-voice` (pale cyan), `--glow-band` (candle amber), `--glow-reference` (the muted original in the Reference_Lane).
- Fixed instruments: `--glow-instrument-piano`, `-cornet`, `-tuba`, `-guitar`, `-banjo`, `-clarinet`, `-violin`, `-bass-saxophone`.
- Fallback set for any other instrument name: `--glow-fallback-0` to `--glow-fallback-7`, chosen by a pure function of the name (`glowToken` in `src/app/lib/glow.ts`). The same name always gets the same colour. Voice and band are never in the fallback set.
- No two fixed Glow_Colours may look alike under protanopia, deuteranopia or tritanopia (a test checks a colour difference of at least 10 for every pair).
- Each Glow_Colour keeps a contrast of at least 3:1 against `--surface-1` and `--surface-2`.
- Colour never stands alone: every Glow_Colour is paired with a text label that names the Stem_Kind.

## Typefaces

- **Display:** `--font-display`, a serif (Fraunces Variable), for the wordmark, crate cards, titles and sleeve lettering.
- **Plain:** `--font-plain`, a readable sans (Atkinson Hyperlegible), for everything else.
- Both are SIL OFL, served from the App's own build output. No request goes to a font host outside the App's origin. Each licence is listed in `npm run check:licenses`.
- Each stack ends in a generic serif or sans, with `font-display: swap`, so text stays visible if a font file fails.

## Type scale

Named sizes only: `--text-small`, `--text-body`, `--text-lead`, `--text-h3`, `--text-h2`, `--text-h1`. Body text computes to 16 to 18 px at 1280 x 800, 768 x 1024 and 360 x 780. Body line height is `--line-body` (at least 1.5).

## Spacing grid

- Every margin, padding, gap, width and height is a multiple of 8 px, taken from `--space-1`, `--space-2`, `--space-3`, `--space-4`, `--space-6`, `--space-8`. Radii are `--radius-1` and `--radius-2`.
- Borders and outlines of 1 to 3 px are exempt.
- Every touch control is at least 44 x 44 px. The 44 px minimum is exempt from the multiple-of-8 rule.
- Content is never covered by the Mini_Player (`--miniplayer-h` is reserved at the bottom).

## Motion

- **Feel:** slow and weighty. Summon makes each stem rise out of the record as a glowing track.
- **Durations:** only `--dur-flash` (pad flash), `--dur-playhead` (Playhead jump to a clicked or stopped position), `--dur-fade`, `--dur-sheet` (sheet slide), `--dur-rise` (ribbon rise) and `--dur-flicker` (lamp flicker). Every one is 100 to 1200 ms. Continuous Playhead movement during playback follows the transport, not a duration token.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, every decorative movement (lamp flicker, ribbon rise, pad flash, parallax, sheet slide) becomes a fade of at most 300 ms (`--dur-fade`), the flicker stops, and the Playhead still shows the transport position without easing.

## Sleeves

- We draw every sleeve, in the browser. A plain paper sleeve with a pattern, tinted by the crate's colour token, with the title, artist and year lettered on in type.
- The pattern and colour are a pure function of the record's id and crate (`sleeveSpec` in `src/app/lib/sleeve.ts`), so the same record always draws the same sleeve.
- Text that does not fit is cut with an ellipsis. The full title, artist and year stay in the sleeve's accessible name.
- A record with an unknown crate, or a missing artist or year, still gets a sleeve: the default pattern, `--crate-default`, and only the lettering that exists. No error is shown.
- No photos of people. No label logos or label artwork. Label names appear only as plain text in a record's details.

## Sound

Nothing plays until the user acts: drops the needle, presses play, or presses a Preview button. No audio context runs before then. The crackle belongs to the records, not the interface. Interface sounds are rare and quiet.

## Copy voice

Dry and warm, a little eerie about the room, never about the people on the records. Rights text is plain and exact: "public domain in the US", the date, the rule applied, and "our reading of US law, not legal advice".

## Names in the interface

Shop floor, crates, turntable, Summon, séance table, pads, and "Leave an offering" for export.

## Accessibility

- WCAG 2.2 AA: at least 4.5:1 for normal text and 3:1 for large text, icons, focus indicators and control boundaries, for every token pair the App uses (a test computes them from the token values).
- Every control works from the keyboard with a visible focus. Icon buttons have labels. Pressed state is reported on toggles such as filter chips.
- Browsing and the turntable work at phone width; the séance table can be desktop-first.
