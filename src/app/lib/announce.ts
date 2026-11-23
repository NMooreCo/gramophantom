// What the page's one live region says. A reducer, so each message is spoken once per change.

export interface Announcement {
  seq: number;
  message: string;
}

export const SILENT: Announcement = { seq: 0, message: "" };

/** A new message bumps the sequence number; an empty message changes nothing. */
export function announce(state: Announcement, message: string): Announcement {
  if (typeof message !== "string" || message === "") return state;
  return { seq: state.seq + 1, message };
}

/** True when `next` holds a message that `prev` did not already speak. */
export function shouldSpeak(prev: Announcement, next: Announcement): boolean {
  return next.seq !== prev.seq && next.message !== "";
}
