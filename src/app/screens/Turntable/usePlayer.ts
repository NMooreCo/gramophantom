import { useCallback, useEffect, useReducer, useRef } from "react";
import { createNeedle, absoluteUrl } from "../../engine/needle.js";
import type { Needle } from "../../engine/needle.js";
import * as room from "../../engine/room.js";
import { token } from "../../engine/tokens.js";
import type { WaveformHandle } from "../../engine/waveform.js";
import { nowPlaying } from "../../lib/nowPlaying.js";
import { initialPlayback, needleIsDown, playbackReducer } from "../../lib/playback.js";
import type { PlaybackAction, PlaybackState, Version } from "../../lib/playback.js";

// The glue between the playback state and the needle. The state module decides what is happening;
// this hook makes the audio agree with it. The audio start (dispatch, room.ensure, connect, play)
// runs synchronously in the click turn, before any await, so the browser counts it as the gesture.
// The waveform module (wavesurfer) loads at sleeve open, never in the click.

const WAVE_COLOR = (): string => token("wave");
const PROGRESS_COLOR = (): string => token("wave-progress");

export interface Player {
  state: PlaybackState;
  dispatch: (action: PlaybackAction) => void;
  /** Drop the needle. `at` is the click's `event.timeStamp`. */
  drop: (at?: number) => void;
  /** Lift the needle, keeping the position. */
  lift: () => void;
  /** Choose the clean or dust take: it starts at 0:00 if the needle is down, else it is only armed. */
  switchTake: (version: Version) => void;
}

export function usePlayer(
  container: React.RefObject<HTMLDivElement | null>,
  urlFor: (version: Version) => string | null,
  playable: boolean,
  versions: readonly Version[],
  owner?: { id: string; title: string },
): Player {
  const [state, dispatch] = useReducer(playbackReducer, undefined, () => initialPlayback(playable, versions));
  const stateRef = useRef(state);
  stateRef.current = state;
  const urlForRef = useRef(urlFor);
  urlForRef.current = urlFor;
  const needle = useRef<Needle | null>(null);
  const wave = useRef<WaveformHandle | null>(null);
  const waveToken = useRef(0);
  const alive = useRef(false);

  const attachWave = useCallback(
    (url: string) => {
      const token = ++waveToken.current;
      wave.current?.destroy();
      wave.current = null;
      void import("../../engine/waveform.js").then(({ attachWaveform }) => {
        const el = needle.current?.element;
        const host = container.current;
        if (!alive.current || token !== waveToken.current || !el || !host) return;
        wave.current = attachWaveform(el, host, absoluteUrl(url), {
          height: 64,
          waveColor: WAVE_COLOR(),
          progressColor: PROGRESS_COLOR(),
          bars: true,
        });
      });
    },
    [container],
  );

  // Arm on mount of a playable record; clean up on unmount.
  useEffect(() => {
    if (!playable) return;
    const url = urlForRef.current(stateRef.current.version);
    if (url === null) {
      dispatch({ type: "failed" });
      return;
    }
    alive.current = true;
    const n = createNeedle();
    needle.current = n;
    n.arm(url);
    const el = n.element;
    const offs = [
      n.on("canplay", () => {
        const d = n.element?.duration;
        dispatch(d !== undefined && Number.isFinite(d) ? { type: "canplay", duration: d } : { type: "canplay" });
      }),
      n.on("playing", () => dispatch({ type: "playing" })),
      n.on("waiting", () => dispatch({ type: "waiting" })),
      n.on("ended", () => dispatch({ type: "finished" })),
      n.on("error", () => {
        n.pause();
        dispatch({ type: "lift" });
        dispatch({ type: "failed" });
      }),
    ];
    const onTime = () => dispatch({ type: "time", seconds: n.position });
    el?.addEventListener("timeupdate", onTime);
    attachWave(url);

    return () => {
      alive.current = false;
      waveToken.current++;
      for (const off of offs) off();
      el?.removeEventListener("timeupdate", onTime);
      wave.current?.destroy();
      wave.current = null;
      n.dispose();
      needle.current = null;
      if (!room.isSeanceOpen()) void room.suspend();
    };
  }, [playable, attachWave]);

  const start = useCallback((at?: number) => {
    const n = needle.current;
    if (n === null) return;
    const fail = () => {
      n.pause();
      dispatch({ type: "lift" });
      dispatch({ type: "failed" });
    };
    try {
      room.ensure();
      n.connect();
      n.play(at).catch((e: unknown) => {
        // A lift before the sound began aborts play(); that is not a failure.
        if (e instanceof DOMException && e.name === "AbortError") return;
        fail();
      });
    } catch {
      fail();
    }
  }, []);

  const drop = useCallback(
    (at?: number) => {
      const s = stateRef.current;
      const n = needle.current;
      if (!s.playable || n === null || needleIsDown(s)) return;
      const el = n.element;
      if (s.phase === "error") {
        const url = urlForRef.current(s.version);
        if (url === null) return;
        n.setTake(url);
      } else if (s.phase === "ended" && el) {
        el.currentTime = 0;
      }
      dispatch({ type: "drop", canPlay: (el?.readyState ?? 0) >= 3 && s.phase !== "error" });
      start(at);
    },
    [start],
  );

  const lift = useCallback(() => {
    needle.current?.pause();
    dispatch({ type: "lift" });
  }, []);

  const switchTake = useCallback(
    (version: Version) => {
      const s = stateRef.current;
      const n = needle.current;
      if (n === null || !s.versions.includes(version) || version === s.version) return;
      const url = urlForRef.current(version);
      if (url === null) return;
      const down = needleIsDown(s);
      dispatch({ type: "version", version });
      n.setTake(url);
      attachWave(url);
      if (down) start();
    },
    [attachWave, start],
  );

  // Register as the now-playing owner while the needle is down or lifted mid-record. When
  // another owner claims the player, `stop` lifts the needle and this stays released until the
  // needle is dropped again.
  const dropRef = useRef(drop);
  dropRef.current = drop;
  const liftRef = useRef(lift);
  liftRef.current = lift;
  const releasedByClaim = useRef(false);
  const ownerId = owner?.id ?? null;
  const ownerTitle = owner?.title ?? "";
  const down = needleIsDown(state);
  const downRef = useRef(down);
  downRef.current = down;
  const paused = state.phase === "paused";
  useEffect(() => {
    if (ownerId === null) return;
    if (down || (paused && !releasedByClaim.current)) {
      if (down) releasedByClaim.current = false;
      const np = nowPlaying.getState();
      if (np.owner !== "turntable" || np.recordId !== ownerId) {
        nowPlaying.claim("turntable", ownerId, {
          title: ownerTitle,
          toggle: () => (downRef.current ? liftRef.current() : dropRef.current()),
          stop: () => {
            releasedByClaim.current = true;
            liftRef.current();
          },
        });
      }
      nowPlaying.setState("turntable", down ? "playing" : "paused");
    } else {
      const np = nowPlaying.getState();
      if (np.owner === "turntable" && np.recordId === ownerId) nowPlaying.release("turntable");
    }
  }, [ownerId, ownerTitle, down, paused]);

  // Leaving the screen (the séance table, the floor) unmounts the arm effect above, which stops
  // the needle; this also gives the player up so the bar disappears.
  useEffect(() => {
    if (ownerId === null) return;
    return () => {
      const np = nowPlaying.getState();
      if (np.owner === "turntable" && np.recordId === ownerId) nowPlaying.release("turntable");
    };
  }, [ownerId]);

  return { state, dispatch, drop, lift, switchTake };
}
