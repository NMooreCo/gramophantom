// Reads a design token's computed value from the document root, so canvas and wavesurfer
// colours come from styles/tokens.css and never from a literal in TypeScript.

/** `name` is the custom property, with or without the leading dashes ("wave" or "--wave"). */
export function token(name: string): string {
  const prop = name.startsWith("--") ? name : `--${name}`;
  return getComputedStyle(document.documentElement).getPropertyValue(prop).trim();
}
