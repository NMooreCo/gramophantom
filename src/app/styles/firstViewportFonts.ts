// first-load R5: the webfont files that vite.config.ts preloads from the built index.html. Five files draw
// text in the shop floor's first viewport (Bodoni Moda normal and italic, Atkinson Hyperlegible 400 and 700,
// Big Shoulders Display 800), but preloading all five delayed first paint on a slow link (see
// .kiro/specs/first-load/notes.md). The owner chose to preload only the two Bodoni Moda files, which draw the
// hero heading (the Largest Contentful Paint). The other faces load from the stylesheet with font-display: swap.
export const FIRST_VIEWPORT_FONTS: readonly string[] = ["bodoni-moda-latin-wght-normal.woff2", "bodoni-moda-latin-wght-italic.woff2"];
