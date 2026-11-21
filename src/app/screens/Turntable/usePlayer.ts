import { useEffect, useReducer, useRef } from "react";
import type WaveSurfer from "wavesurfer.js";
import { initialPlayback, playbackReducer } from "../../lib/playback.js";
import type { PlaybackAction, PlaybackState, Version } from "../../lib/playback.js";

// The glue between the playback state and wavesurfer. The state module decides what is happening;
// this hook only makes the audio agree with it. wavesurfer is imported on the first needle drop,
// so a record that is never played (or is sealed) requests no audio and loads no player code.

const WAVE_COLOR = "rgba(205, 185, 149, 0.45)";
const PROGRESS_COLOR = "#ffb347";

export interface Player {
  state: PlaybackState;
  dispatch: (action: PlaybackAction) => void;
}

export function usePlayer(
  container: React.RefObject<HTMLDivElement | null>,
  urlFor: (version: Version) => string | null,
  playable: boolean,
  versions: readonly Version[],
): Player {
  const [state, dispatch] = useReducer(playbackReducer, undefined, () => initialPlayback(playable, versions));
  const url = playable ? urlFor(state.version) : null;
  const stateRef = useRef(state);
  stateRef.current = state;
  const wave = useRef<WaveSurfer | null>(null);
  const loadedUrl = useRef<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      wave.current?.destroy();
      wave.current = null;
      loadedUrl.current = null;
    };
  }, []);

  useEffect(() => {
    if (!playable || url === null) return;

    async function start(target: string) {
      const { default: Wave } = await import("wavesurfer.js");
      const host = container.current;
      if (!alive.current || host === null) return;
      let ws = wave.current;
      if (ws === null) {
        ws = Wave.create({
          container: host,
          height: 88,
          waveColor: WAVE_COLOR,
          progressColor: PROGRESS_COLOR,
          cursorWidth: 0,
          barWidth: 2,
          barGap: 1,
          barRadius: 1,
          normalize: true,
          interact: false,
        });
        ws.on("ready", (duration) => dispatch({ type: "loaded", duration }));
        ws.on("timeupdate", (seconds) => dispatch({ type: "time", seconds }));
        ws.on("finish", () => dispatch({ type: "finished" }));
        ws.on("error", () => dispatch({ type: "failed" }));
        wave.current = ws;
      }
      if (loadedUrl.current === target) return;
      ws.pause();
      loadedUrl.current = target;
      try {
        await ws.load(target);
      } catch {
        if (alive.current && loadedUrl.current === target) {
          loadedUrl.current = null;
          dispatch({ type: "failed" });
        }
      }
    }

    const { phase } = state;
    if (phase === "loading") {
      void start(url);
    } else if (phase === "playing") {
      const ws = wave.current;
      if (ws !== null) {
        if (stateRef.current.progress === 0) ws.setTime(0);
        // A browser may refuse to start audio; the needle then lifts and the next press tries again.
        ws.play().catch(() => dispatch({ type: "lift" }));
      }
    } else if (phase === "paused" || phase === "ended" || phase === "idle" || phase === "error") {
      wave.current?.pause();
      // A new take or a failed load must be fetched afresh the next time.
      if (phase === "error" || phase === "idle") loadedUrl.current = null;
    }
  }, [state.phase, url, playable, container]);

  return { state, dispatch };
}
