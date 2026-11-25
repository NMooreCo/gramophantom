import { useSyncExternalStore } from "react";
import { nowPlaying } from "../lib/nowPlaying.js";
import type { NowPlayingState } from "../lib/nowPlaying.js";
import { recordHash } from "../lib/route.js";
import { prefetchRoute } from "../lib/routeChunks.js";
import "./components.css";

const prefetchRecord = (): void => prefetchRoute("record");

// The persistent bar at the bottom of the App. It shows only while a preview or a turntable
// original is playing or paused, and names what it is playing.

/** The current now-playing state, re-read when it changes. */
export function useNowPlaying(): NowPlayingState {
  return useSyncExternalStore(nowPlaying.subscribe, nowPlaying.getState, nowPlaying.getState);
}

/** True while the bar is on screen. */
export function miniPlayerShowing(state: NowPlayingState): boolean {
  return state.owner !== null;
}

/** The bar for a given state. Presentational, so it can be rendered statically. */
export function MiniPlayerView({ state, onToggle }: { state: NowPlayingState; onToggle: () => void }) {
  if (state.owner === null || state.recordId === null) return null;
  const playing = state.state === "playing";
  const title = state.title === "" ? "this record" : state.title;
  return (
    <aside className="mini-player" aria-label="Now playing">
      <p className="mini-title">{state.title === "" ? "Now playing" : state.title}</p>
      <button
        type="button"
        className="mini-button"
        aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        aria-pressed={playing}
        onClick={onToggle}
      >
        <span aria-hidden="true">{playing ? "Pause" : "Play"}</span>
      </button>
      <a className="mini-open" href={recordHash(state.recordId)} aria-label={`Open record ${title}`} onPointerEnter={prefetchRecord} onFocus={prefetchRecord}>
        Open record
      </a>
    </aside>
  );
}

export function MiniPlayer() {
  const state = useNowPlaying();
  return <MiniPlayerView state={state} onToggle={() => nowPlaying.toggle()} />;
}
