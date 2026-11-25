// Hear_It_Built starts the page's AudioContext inside the click, before the screen changes (first-visit R1.4).
// Screens call this wrapper; only the Engine touches the context.
import { ensure } from "./room.js";

/** Never throws. If the browser refuses, the séance table's own play path reports it (R1.9). */
export function unlockAudio(): void {
  try {
    ensure();
  } catch {
    /* the table's play() reports "could-not-start" if this did not take */
  }
}