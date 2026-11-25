/** Scene tab text and accessible name (pure; no DOM, I/O or clock). */

export interface SceneLabel {
  readonly text: string;
  readonly accessibleName: string;
}

/**
 * A Scene whose name equals its Scene_Letter (the default) reads "Scene A".
 * A renamed Scene shows its name, and its accessible name holds the letter once:
 * "Scene B, <name>". The stored name is never changed.
 */
export function sceneLabel(name: string, letter: string): SceneLabel {
  if (name === letter) {
    const text = `Scene ${letter}`;
    return { text, accessibleName: text };
  }
  return { text: name, accessibleName: `Scene ${letter}, ${name}` };
}
