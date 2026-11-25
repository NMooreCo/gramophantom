# Gramophantom — Design Language (Look v2, "shellac and ectoplasm")

The single source of every value is `src/app/styles/tokens.css`. This file names tokens and never copies a colour value. If a colour is needed that the token file does not define, add the token there first (a test fails on any colour literal outside it). The owner-approved reference mockups are in `.kiro/specs/shop-redesign/look-v2/`. They are a visual reference only: never import them or copy their runtime.

## Mood and style

- **Mood:** 1925 record-shop objects with glowing spirits coming out of them. Shellac 78s in paper sleeves, a brass transport plate, bakelite pads and a player-piano roll, lit by candlelight on near-black. Dark by design; no light theme. `color-scheme` is `dark`, and no `prefers-color-scheme: light` rule exists anywhere.
- **Style:** 2D and illustrated, drawn in CSS and inline SVG. Not 3D. The ghosts are the sounds rising out of a record, never the musicians.
- **One system:** every screen reads the same tokens. No stylesheet or component style holds a colour literal (hex, `rgb()`, `hsl()` or other colour function, or named colour). `transparent`, `currentColor` and `inherit` are allowed. Canvas and engine code read colours through `engine/tokens.ts`.

## Colour tokens

- **Surfaces:** `--ink` (shellac black, the page ground), `--surface-1` (warm charcoal, cards and plates), `--surface-2`, `--surface-3` (worn paper, pressed states).
- **Lines:** `--line` and `--line-strong` (decorative hairlines), `--line-brass`, and `--line-control` (the edge of an input, toggle or ghost button; at least 3:1 on every surface).
- **Text:** `--parchment` (main), `--parchment-2`, `--parchment-3` (secondary), `--parchment-dim`, `--parchment-faint` (muted; still 4.5:1 on every surface).
- **Brass:** `--amber` (primary actions, accent, focus ring), `--amber-hi` (hover, playhead), `--amber-ink` (text on brass), `--amber-wash` and `--amber-halo` (tints).
- **Oxblood:** `--oxblood` (record labels, mute, content note fill, with parchment text), `--oxblood-seal` and `--oxblood-seal-edge` (wax seal on a sealed sleeve), `--oxblood-text` (warning text on dark surfaces), `--label-text` (lettering on a label, in brass).
- **Waveform and selection:** `--wave`, `--wave-progress`, `--region`.
- **Crates (record label colours):** `--crate-blues`, `--crate-hot-jazz`, `--crate-dance-band`, `--crate-old-time`, `--crate-stage-and-parlor`, and `--crate-default` for any crate with no defined colour.
- **Withheld spirit:** `--withheld-edge` (dashed border), `--withheld-text`, `--withheld-ground`, and the hatch from `--tx-hatch`.
- **Piano roll:** `--roll-paper` (cream), `--roll-ink`, `--roll-hole` (punched step), `--roll-playhead` (the moving column), with `--roll-rule*` for the lines between steps and beats.
- **Textures** (gradients held as tokens so no colour is spelled elsewhere): `--tx-grooves`, `--tx-sheen`, `--tx-paper`, `--tx-ecto` (the glow above a record), `--tx-lamp`, `--tx-hatch`, `--tx-bakelite`, `--tx-lacquer`, `--tx-roll`.
- **Shadows:** `--shadow-1`, `--shadow-2`, and the named shadows for a record, sleeve, plinth, plate, key and roll.

## Glow colours

Each Stem_Kind has one glow colour, used for its lane accents, waveform, pads, buttons and badge.

- `--glow-voice` (pale cyan, the ectoplasm), `--glow-band` (candle amber), `--glow-reference` (the muted original in the reference lane).
- Fixed instruments: `--glow-instrument-piano` (lavender), `-cornet` (coral), `-guitar` (pink), and `-tuba`, `-banjo`, `-clarinet`, `-violin`, `-bass-saxophone`.
- Fallback set for any other instrument name: `--glow-fallback-0` to `--glow-fallback-7`, chosen by a pure function of the name (`glowToken` in `src/app/lib/glow.ts`). The same name always gets the same colour. Voice and band are never in the fallback set.
- No two fixed glow colours may look alike under protanopia, deuteranopia or tritanopia (a test checks a colour difference of at least 10 for every pair).
- Each glow keeps a contrast of at least 3:1 against `--surface-1` and `--surface-2`.
- Colour never stands alone: every glow is paired with a text label that names the Stem_Kind.

## Typefaces

All four are SIL OFL, self-hosted from Fontsource packages and served from the App's own build output. No request goes to a font host. Each licence is listed by `npm run check:licenses`.

- **Display:** `--font-display`, Bodoni Moda (italic for names and headings), for the wordmark, titles, lane names and sleeve lettering.
- **Labels:** `--font-label`, Big Shoulders Display 600 and 800, in capitals with wide letter spacing, for kickers, catalogue numbers, countdown numerals, key letters and the small caps on labels.
- **Plain:** `--font-plain`, Atkinson Hyperlegible, for everything else.
- **Numbers:** `--font-mono`, IBM Plex Mono 500, for BPM, times and step numbers.
- Each stack ends in a generic family, with `font-display: swap`, so text stays visible if a font file fails.

## Type scale

Named sizes only: `--text-small`, `--text-body`, `--text-lead`, `--text-h3`, `--text-h2`, `--text-h1`, and for the big display lettering `--text-hero`, `--text-title` and `--text-count`. Body text computes to 16 to 18 px at 1280 x 800, 768 x 1024 and 360 x 780. Body line height is `--line-body` (at least 1.5).

## Spacing grid

- Every margin, padding, gap, width and height is a multiple of 8 px, taken from `--space-1`, `--space-2`, `--space-3`, `--space-4`, `--space-6`, `--space-8`. Radii are `--radius-1`, `--radius-2` and `--pill`.
- Borders and outlines of 1 to 3 px are exempt. So are the proportions inside a drawn object (a record, a label, a sleeve), which scale with it.
- Every touch control is at least 44 x 44 px. The 44 px minimum is exempt from the multiple-of-8 rule.
- Content is never covered by the Mini_Player (`--miniplayer-h` is reserved at the bottom).

## Motifs

- **The 78:** a record is a disc of `--tx-grooves` with a `--tx-sheen` highlight and a label in the middle. The label is drawn by us: the crate's colour, a brass inner ring, and only the catalogue number, title and artist in `--label-text`. Never a label company's name or logo.
- **The paper sleeve:** `--paper` with `--tx-paper`, a hole in the middle that shows the label, the record peeking out behind it on the right, the crate name lettered at the lower left.
- **The wax seal:** a sealed (arriving) sleeve shows an oxblood seal with the date, no label and no record.
- **Ectoplasm:** a faint `--tx-ecto` glow above the featured record. Spirit dots glow in their own colour.
- **The brass plate:** the séance transport sits on a brass-edged plate (`--brass-plate-*`, `--line-strong`), sticky at the top.
- **Lanes:** each stem is a glowing lane in its glow colour, the chosen phrase highlighted in `--glow-voice` and one shared playhead across all lanes. A stem that did not come through is a greyed, hatched lane with a dashed edge that says it "didn't come through cleanly". The app never shows the owner's review notes.
- **Bakelite pads:** `--tx-bakelite` keys, with the key letter in brass and a mini waveform. A hit lights the key's edge in `--glow-voice`.
- **The roll:** the drum steps are a player-piano roll. Cream `--roll-paper`, an active step is a punched hole (`--roll-hole`), steps are grouped in beats of four with a stronger rule between beats, and the playing column is `--roll-playhead`.
- **The scene strip:** a row of scene tabs (A, B, C…) above the table, drawn as brass-edged tabs: `--surface-1` and `--surface-2` grounds, `--line-brass` and `--line-control` edges, `--parchment` lettering, `--amber` with `--amber-wash` for the chosen scene and `--amber-halo` on hover or while armed. Scene names are plain text. A missing or deleted scene reads in `--oxblood-text`.
- **The pad-step row:** a strip of punched steps on the cream roll, under the pads. It uses the roll tokens: `--roll-paper` with `--tx-roll` and `--shadow-roll`, `--roll-ink` lettering, `--roll-hole` for a punched step, `--roll-hole-lit` and `--roll-hole-off` for a lit and an empty hole, `--roll-rule`, `--roll-rule-soft` and `--roll-rule-beat` between steps and beats, and `--roll-playhead` for the playing column. Step numbers use `--roll-number`.
- **The melodic roll:** a pitched player-piano roll for a spirit synth's notes. Same cream paper and punched holes as the drum roll (`--roll-paper`, `--roll-ink`, `--roll-hole`, `--roll-hole-lit`, `--roll-hole-off`, `--roll-rule*`, `--roll-playhead`), with row and step numbers in `--roll-number` (`--roll-number-now` for the playing step) in `--font-mono`. Focus is a dark ink outline on the cream.
- **The spirit synth panel:** a bakelite and brass panel on `--surface-1`, with `--surface-2` wells, `--line-strong` and `--line-control` edges, `--parchment` labels, `--amber` for the active control and `--amber-ink` on brass. Each part carries its engine's accent as a left edge and a dot (`--sp-accent`, set from a glow token) and always the engine's name in text. Accents: Sampler `--glow-voice`, Theremin `--glow-instrument-piano`, Music box `--glow-instrument-guitar`, Parlour organ `--glow-band`, Ether pad `--glow-fallback-0`, Upright bass `--glow-instrument-bass-saxophone`. A part with no engine takes `--line`. The patch bar sits on the same panel: `--surface-1`, `--line-brass`, `--line-control`, with errors in `--oxblood-text`.
- **The dance card:** the song's running order, a paper-like card of numbered sections on `--surface-1`, `--surface-2` and `--surface-3`, with `--line-brass` rules and `--parchment` text. The playing section is lit in `--amber` with `--amber-halo`; a section whose scene was deleted shows a dashed `--withheld-edge` and the words "empty scene". Controls name the section and scene.
- **The Program grid:** sections as columns (each as wide as its bars, at least one 48 px chord cell per bar) and tracks as rows, in a card of `--surface-1` and `--surface-2` with `--line` rules that scrolls sideways inside itself. The label column (`--program-label-w`) stays in view. A track's colour is `--track-glow`, set from its glow token: a spirit's glow, `--glow-reference` for the original, `--amber` for the drums, the first filled pad's lane glow for a pad bank, and the engine accent for a synth part. An `on` cell is a wave over an opacity wash (`--cell-wash-opacity`, never a mixed colour), `off` is a flat line at `--cell-off-opacity`, `empty` is a dashed `--withheld-edge`, and a greyed spirit's row is the hatched "didn't come through cleanly" row. The selected column has a `--line-brass` edge on `--amber-wash`, and the playing one an `--amber` edge. The playhead is `--program-playhead`.
- **The chord row:** one `--line-brass` cell per bar under each column, chord name and degree in `--font-mono`.
- **The transitions row:** one select per boundary, with a dashed `--line-brass` chip in `--amber-hi` naming a set transition.
- **The pad bank and its tabs:** brass-edged tabs (`--line-control`, the bank's lane glow as `--pb-accent` when selected, on `--amber-wash`), the bank letter in `--font-label`. Sixteen `--tx-bakelite` pads in two rows of eight (four on a phone), key letter in brass, mode and label in `--parchment-3`; an empty pad is `--withheld-ground` with a `--withheld-edge`.
- **The chop panel and its slice markers:** the stretch's waveform in `--glow-voice` on `--ink`, markers as 2 px `--amber-hi` lines with a 44 px touch strip, numbered in `--font-mono`.
- **The knob:** a `--knob-disc` bakelite disc of 48 px with a `--knob-pointer` brass pointer, the caption in `--font-label` capitals, the value in a `--font-mono` field that takes typed entry; knobs sit in named groups (Slice, Tone, Envelope, Filter), four to a row on a phone.
- **The patch card:** `--surface-2` with a `--line-brass` edge and the engine accent as a 4 px left edge and dot, the name in `--font-display` italic, "Factory" or "Yours" and the engine named in text; cards fill a grid of at least `--card-min-w`, one column at 360 px.
- **The Mode bar:** a pill tablist on `--surface-1` with `--surface-3` and `--parchment` for the chosen mode.
- **The sticky plate:** `--transport-h` is the plate's one-row height; the table measures the plate and keeps it as the page's `scroll-padding-top`, so nothing focused or scrolled to lies under it.
- **Keyboard play, MIDI connect, project file bar and bounce dialog:** all use the same bakelite and brass controls. Keys use `--tx-bakelite` and light their edge in `--glow-voice` on a hit. Buttons use `--surface-2`, `--line-control`, `--parchment`; primary actions use `--amber` with `--amber-ink`. The dialog sits on `--surface-2` with `--line-strong` over `--ink`. Failures and warnings read in `--oxblood-text`.

## Motion

- **Feel:** slow and weighty. Summon makes each stem rise out of the record as a glowing track. A playing record turns slowly (`--spin-period`); a pad flashes on a hit; the lamp flickers.
- **Durations:** only `--dur-flash` (pad flash), `--dur-playhead` (Playhead jump to a clicked or stopped position), `--dur-fade`, `--dur-sheet` (sheet slide), `--dur-rise` (ribbon rise) and `--dur-flicker` (lamp flicker). Every one is 100 to 1200 ms. Continuous movement during playback (the Playhead, the record's turn) follows the transport, not a duration token.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, every decorative movement (record spin, glow pulse, lamp flicker, ribbon rise, pad flash, parallax, sheet slide) becomes a fade of at most 300 ms (`--dur-fade`) or stops, and the Playhead still shows the transport position without easing.

## Sleeves

- We draw every sleeve, in the browser, from the crate's colour token and the record's own catalogue number, title, artist and year. The pattern is a pure function of the record's id (`sleeveSpec` in `src/app/lib/sleeve.ts`), so the same record always draws the same sleeve.
- Text that does not fit is cut with an ellipsis. The full title, artist and year stay in the sleeve's accessible name.
- A record with an unknown crate, or a missing artist or year, still gets a sleeve: `--crate-default` and only the lettering that exists. No error is shown.
- No photos of people. No label logos or label artwork. Label names appear only as plain text in a record's details, never on a drawn label.

## Sound

Nothing plays until the user acts: drops the needle, presses play, or presses a Preview button. No audio context runs before then. The crackle belongs to the records, not the interface. Interface sounds are rare and quiet.

## Copy voice

Dry and warm, a little eerie about the room, never about the people on the records. Rights text is plain and exact: "public domain in the US", the date, the rule applied, and "our reading of US law, not legal advice". The "Why it's free" card is built only from the record's stored evidence and the gate's own rule text, never from per-record prose.

## Names in the interface

Shop floor, crates, turntable, Summon the spirits, séance table, pads, drum roll, "Spirits waiting", and "Leave an offering" for export. For the song builder: scenes and the scene strip, spirit synths, the melodic roll, the dance card, "Loop section", and "Bounce song". For the Program: Listen, Play and Arrange, the Program, pad banks, Chop, chords, forms, transitions, and "Bounce stems".

## Accessibility

- WCAG 2.2 AA: at least 4.5:1 for normal text and 3:1 for large text, icons, focus indicators and control boundaries, for every token pair the App uses (a test computes them from the token values).
- Every control works from the keyboard with a visible focus (brass outline; dark ink outline on the cream roll). Icon buttons have labels. Pressed state is reported on toggles such as filter chips and mute.
- Touch controls are at least 44 x 44 px at phone width. Browsing and the turntable work at phone width; the séance table follows the phone layout (compact transport, lanes with head rows, a Pads / Drum roll switch).
