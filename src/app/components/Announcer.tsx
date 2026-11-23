import { useSyncExternalStore } from "react";
import { announce, SILENT } from "../lib/announce.js";
import type { Announcement } from "../lib/announce.js";
import "./components.css";

// The page's one polite live region. Anything can call `say`; the region speaks each new message once.

let current: Announcement = SILENT;
const listeners = new Set<() => void>();

export function say(message: string): void {
  const next = announce(current, message);
  if (next === current) return;
  current = next;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function Announcer() {
  const state = useSyncExternalStore(subscribe, () => current, () => SILENT);
  return (
    <div role="status" aria-live="polite" className="visually-hidden">
      {state.message}
    </div>
  );
}
