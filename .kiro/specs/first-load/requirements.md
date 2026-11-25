# Requirements Document

## Introduction

The shop floor is the first thing every visitor loads, and today it pays for the whole app. The built entry chunk (`assets/index-*.js`) is 584,771 bytes raw (571 KiB) and 183.47 kB gzip, because `App.tsx` imports the Turntable, the Seance_Table and the Export_Sheet statically. A source-map breakdown of that chunk shows about 158 KB of Seance_Table screen code, 73 KB of `src/app/audio/`, 41 KB of `src/app/engine/`, 18 KB of Turntable code and 9 KB of Export_Sheet code, none of which the Shop_Floor runs at first load. React DOM (207 KB) is the largest single part. Only the séance table engine (Tone, the stretcher, `engine/table.ts`) and the Guest_Picker are split out today.

This spec splits the App by route, shows a styled fallback while a route chunk loads, prefetches the record page's chunk when a record card is hovered or focused, puts a gzip budget on the entry chunk in `check:bundle`, preloads only the webfont files the Shop_Floor's first viewport uses, removes the `.pb` class collision between the Patch bar and the pad bank panel, and adds a repeatable first-load measurement.

Baseline measured with `scripts/first-load-check.ts` before any change (built output, Fast 3G-like network, 4x CPU slowdown, medians of 3 runs): at 1280 x 800, First Contentful Paint 1740 ms, Largest Contentful Paint 1740 ms, CLS 0.1347, 181,497 bytes of JS transferred before idle; at 360 x 780, 1760 ms, 1760 ms, 0.1367 and 181,497 bytes.

Out of scope: any change to `src/rights/` or `tests/rights/`, the Worker, the catalog, the audio pipeline, a deploy, anything run with `--remote`, new runtime dependencies, and visual changes to any screen. The shop floor's own data-driven layout shifts (crates and the featured record arriving after first paint) are measured and reported, not redesigned.

Property tests of this spec are numbered from P86 (P85 is the highest number reserved, in guest-spirits).

## Glossary

- **App**: The React and Vite single-page app that the Worker serves as static assets.
- **Shop_Floor**, **Turntable**, **Seance_Table**, **Export_Sheet**, **Mini_Player**, **Patch_Bar**, **Pad_Bank_Panel**, **Design_Tokens**, **Dev_Server**: As defined in the record-shop, shop-redesign, song-builder and the-program specs. The Dev_Server answers at `http://localhost:5173`.
- **Entry_Chunk**: The JavaScript file that `index.html` loads with its module script, plus every chunk it imports statically.
- **Route_Chunk**: A JavaScript chunk that the App loads by dynamic import when a route needs it: the Record_Page_Chunk, the Seance_Chunk or the Export_Chunk.
- **Record_Page_Chunk**: The Route_Chunk that holds the Turntable screen and the modules only it uses.
- **Seance_Chunk**: The Route_Chunk that holds the Seance_Table screen and the modules only it uses (the séance table engine, Tone and the stretcher stay in their own lazy chunks).
- **Export_Chunk**: The Route_Chunk that holds the Export_Sheet.
- **Route_Fallback**: What the App shows in place of a screen while its Route_Chunk loads.
- **Screen_Frame**: The outer markup of the Turntable and the Seance_Table that their own loading state already shows: the page ground, the header with its back link, the `main` area and the footer.
- **Record_Card**: A sleeve card on the Shop_Floor (`li.card-item`) with its title link to the record page, and the Hero's "Tonight" title link.
- **Prefetch**: Starting the dynamic import of a Route_Chunk before the user opens its route.
- **Entry_Budget**: The largest gzip size, in bytes, that `check:bundle` allows for the Entry_Chunk (the entry file plus every chunk it imports statically).
- **First_Viewport_Faces**: The font files whose faces draw text inside the first viewport of the Shop_Floor at 1280 x 800 or 360 x 780, as measured by the First_Load_Check.
- **Preloaded_Fonts**: The font files the built `index.html` preloads: Bodoni Moda Latin normal and italic.
- **First_Load_Check**: `scripts/first-load-check.ts`, which loads the Shop_Floor from the built output in Edge with throttling and records the measurements of Requirement 7.
- **Throttle_Profile**: About 1.6 Mbps down, 750 kbps up, 150 ms round trip, and a 4x CPU slowdown.
- **Needle_Drop_Time**: The time from the click on the Turntable's Play control to the audio element's `playing` event, once the original has loaded.

## Requirements

### Requirement 1: Split the App by route

**User Story:** As a producer opening the shop for the first time, I want the shop floor to download only what it needs, so that it paints sooner on a slow connection.

#### Acceptance Criteria

1. THE App SHALL load the Turntable screen through `React.lazy` and a dynamic import, so that the Turntable screen and every module only it uses are in the Record_Page_Chunk and not in the Entry_Chunk.
2. THE App SHALL load the Seance_Table screen through `React.lazy` and a dynamic import, so that the Seance_Table screen and every module only it uses are in the Seance_Chunk and not in the Entry_Chunk.
3. THE App SHALL load the Export_Sheet through `React.lazy` and a dynamic import, so that it is in the Export_Chunk and not in the Entry_Chunk.
4. THE Entry_Chunk SHALL contain no module that the Shop_Floor does not run before user input, other than the App shell, the route table and the Route_Fallback; the notes SHALL list what was moved out and what stays, with sizes from a source-map breakdown of the build.
5. WHEN the App opens at the Shop_Floor AND the user has neither hovered nor focused a Record_Card nor opened another route, THE App SHALL request no Route_Chunk.
6. WHEN the App opens directly at a record, séance or export address, THE App SHALL load the needed Route_Chunk and show that screen as it does today.
7. THE App SHALL keep every current route behaviour: the Shop_Floor stays mounted and hidden while another screen shows, the Export_Sheet opens over the screen it came from, focus moves to the new screen after a change of screen, and focus returns to the opener when the Export_Sheet closes.
8. THE App SHALL keep the séance table engine, Tone, the stretcher and the Guest_Picker in their own lazy chunks, separate from the Seance_Chunk's screen code, as today.

### Requirement 2: Route fallback

**User Story:** As a producer clicking a record, I want a calm placeholder while the page arrives, so that nothing flashes or jumps.

#### Acceptance Criteria

1. WHILE the Record_Page_Chunk or the Seance_Chunk is loading, THE App SHALL show a Route_Fallback that renders the same Screen_Frame as that screen's own loading state, with the same loading sentence in a `role="status"` element.
2. THE Route_Fallback SHALL be styled only with Design_Tokens and the existing shop styles, SHALL be part of the Entry_Chunk with its styles, and SHALL hold no colour literal.
3. WHEN the screen replaces its Route_Fallback, THE header and the top edge of `main` SHALL stay at the same position and size, to the pixel, at 1280 x 800 and 360 x 780.
4. WHILE the Export_Chunk is loading, THE App SHALL keep showing the screen underneath and SHALL show no Route_Fallback for the sheet.
5. IF a Route_Chunk fails to load, THEN THE App SHALL show, inside the Screen_Frame, the message "The shop could not be reached." with a "Try again" button that reloads the page, and SHALL leave the Shop_Floor usable after Back.
6. THE Route_Fallback SHALL have no animation of its own.

### Requirement 3: Prefetch the record page

**User Story:** As a producer, I want the record page to open at once when I click a sleeve, so that splitting the app costs me nothing.

#### Acceptance Criteria

1. WHEN a pointer enters a Record_Card, or keyboard focus moves into one, THE Shop_Floor SHALL Prefetch the Record_Page_Chunk.
2. WHEN a pointer enters, or focus moves onto, the Hero's "Hear it built" or "Summon tonight's spirits" control, THE Shop_Floor SHALL Prefetch the Route_Chunk that control opens.
3. THE App SHALL start each Route_Chunk's dynamic import at most once while it is loading or loaded, and SHALL use that same import for the Prefetch and for the screen.
4. IF a Prefetch fails, THEN THE App SHALL not show an error for it, and the next Prefetch or route open SHALL try the import again.
5. THE Prefetch SHALL create no audio context, make no audio request and change no visible state.
6. WHEN the user clicks a Record_Card after its Record_Page_Chunk has loaded, THE App SHALL show the Turntable without the Route_Fallback, and its title SHALL show within 400 ms of the click on an unthrottled connection (124 ms at baseline).
7. THE Needle_Drop_Time SHALL stay about 40 ms: its median over 5 drops SHALL be at most 50 ms, measured by the First_Load_Check.

### Requirement 4: Entry budget in check:bundle

**User Story:** As the owner, I want the build check to fail when the entry chunk grows past a budget, so that the shop floor stays light.

#### Acceptance Criteria

1. `npm run check:bundle` SHALL print, for every JavaScript chunk in the build output, its file name, raw size in bytes and gzip size in bytes, and SHALL mark the Entry_Chunk.
2. IF the gzip size of the Entry_Chunk, summed over the entry file and every chunk it imports statically, exceeds the Entry_Budget, THEN `check:bundle` SHALL fail and name the size and the budget.
3. THE Entry_Budget SHALL be set from the measured gzip size after this spec's changes plus about 10 percent, rounded up to a whole KiB, and the notes SHALL record both numbers.
4. THE gzip size SHALL be computed with Node's `zlib.gzipSync` at its default level, so that the check gives the same answer on every machine for the same build.
5. `check:bundle` SHALL fail IF a Route_Chunk's marker is found in the Entry_Chunk or in a chunk it imports statically.
6. `check:bundle` SHALL keep every existing rule: the forbidden strings, the Tone, stretcher, table and guest markers and their eager-chunk rule, and the review-tool rules.

### Requirement 5: Webfonts on the shop floor

**User Story:** As a producer on a slow connection, I want the shop's lettering to arrive with the page and nothing extra to download, so that the floor looks right sooner.

#### Acceptance Criteria

1. THE built `index.html` SHALL preload, with `rel="preload"`, `as="font"`, `type="font/woff2"` and `crossorigin`, the Preloaded_Fonts, and no other font file. The Preloaded_Fonts are the two Bodoni Moda files (normal and italic) of the First_Viewport_Faces, which draw the hero heading, the Largest Contentful Paint element. The owner chose these two after the measured trade-off in `notes.md`: preloading all five First_Viewport_Faces files delayed first paint on the Throttle_Profile.
2. THE preload links SHALL point at the same hashed files that the stylesheet's `@font-face` rules use, so that each file is fetched once.
3. EVERY `@font-face` rule the App ships SHALL have `font-display: swap`.
4. WHEN the Shop_Floor loads AND the user has not opened another route, THE App SHALL fetch no font file whose face draws no text on the Shop_Floor.
5. THE App SHALL request no font from any host other than its own origin.

### Requirement 6: Patch bar class names

**User Story:** As a developer, I want the Patch bar and the pad bank panel to own their class names, so that a style change to one cannot restyle the other.

#### Acceptance Criteria

1. THE Patch_Bar SHALL use only class names that start with `patchbar` for its own elements, and `patchbar.css` SHALL style only selectors that start with `.patchbar`.
2. `padbank.css` SHALL style no selector that starts with `.patchbar`, and no element of the Patch_Bar SHALL carry a class that starts with `pb`.
3. THE computed style of every Patch_Bar element and every Pad_Bank_Panel element SHALL stay as it is today, including the properties each one currently receives from the other file.
4. THE unit tests and the browser check selectors that name Patch_Bar elements SHALL be updated to the new names, without weakening any assertion.

### Requirement 7: First-load measurement

**User Story:** As the owner, I want before and after numbers measured the same way, so that I can see what this spec bought.

#### Acceptance Criteria

1. THE First_Load_Check SHALL load the Shop_Floor from the built output in the installed Edge through playwright-core, at 1280 x 800 and 360 x 780, with the Throttle_Profile and the browser cache disabled.
2. THE First_Load_Check SHALL serve the built output from an in-process server on `127.0.0.1` that compresses text files with gzip, and SHALL pass `/api/`, `/audio/` and `/mcp` requests to the Dev_Server.
3. THE First_Load_Check SHALL record, per viewport, First Contentful Paint, Largest Contentful Paint and its element, CLS, the JavaScript bytes transferred before the page is idle, the font files fetched and preloaded, and the faces used in the first viewport, as medians of at least 3 runs with every run kept.
4. THE First_Load_Check SHALL record the Prefetch on hover and on focus, the click-to-title time after a hover, the Needle_Drop_Time and the Route_Fallback positions of Requirement 2.3, and SHALL save screenshots of the Shop_Floor, the Route_Fallback and the record page.
5. THE First_Load_Check SHALL write `results.json` with one entry per label (`baseline`, `after`), keeping the other label's entry, and SHALL rebuild `summary.md` from it, both in `.kiro/specs/first-load/checks/`.
6. IF the Dev_Server is not reachable, THEN THE First_Load_Check SHALL start no Dev_Server, SHALL say so and SHALL exit with code 2.
7. THE First_Load_Check SHALL abort every request to an origin other than its own server and list any it aborted.
8. THE baseline SHALL be measured before any change of this spec and the `after` entry after all of them, with the same script.

### Requirement 8: Verification

**User Story:** As the owner, I want every existing check to pass after the change, so that nothing else broke.

#### Acceptance Criteria

1. THE final task SHALL run `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, `npx tsx scripts/check-browser.ts`, `npx tsx scripts/look-v2-shots.ts` with `GRAMOPHANTOM_CHECKS_DIR` unset, the first-visit checks and the guest-scenario check, one at a time in the foreground, and SHALL record each result in `notes.md`.
2. THE work SHALL not loosen, skip or delete any existing assertion.
3. THE work SHALL change nothing under `src/rights/` or `tests/rights/`.
4. `notes.md` SHALL record the before and after numbers, the Entry_Budget, the font decision and every deviation from this document.
