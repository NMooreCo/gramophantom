// The Program (the-program R12, R13, R15): a grid of the Song's Sections (columns, as wide as their
// Bars) by Tracks (rows). A view on the Dance_Card's model: every change goes out through onSongChange.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, ReactNode } from "react";
import { SCENE_LETTERS, isEmptyScene } from "../../audio/sceneModel";
import { moveSection } from "../../audio/songTimeline";
import type { Song } from "../../audio/songTimeline";
import { cellState, setTrackMute } from "../../audio/trackPlan";
import type { CellState, ProgramContext, TrackRow } from "../../audio/trackPlan";
import { sceneLabel } from "../../lib/sceneLabel";
import { shortName } from "../../lib/shortName";
import type { SongPlayerState } from "../../engine/songPlayer.js";
import { fineBar } from "./LiveDanceCard.js";
import "./program.css";

export const PROGRAM_EMPTY = "Add a section: pick a scene and how many bars.";

export interface ProgramProps {
  song: Song;
  ctx: ProgramContext;
  tracks: readonly TrackRow[];
  /** Glow token name of each Track, by id. */
  glowOf(track: TrackRow): string;
  selected: number;
  onSelect(index: number): void;
  onSongChange(song: Song): void;
  announce(text: string): void;
  playerState: SongPlayerState;
  beatPosition(): number;
  /** Omitted inside the Arrange Shape panel, where the Simple_Arrange primary button is the only starter control. */
  onSummonStarter?(): void;
  onAddSection(): void;
  /** Header actions beside "Summon a starter" (play, stop, bounce). */
  headerSlot?: ReactNode;
  /** A cell of the chord row for a Section (Requirement 16), aligned to its column. */
  chordCell?: (index: number) => ReactNode;
  /** A cell of the transitions row for a Section (Requirement 19), aligned to its column. */
  transitionCell?: (index: number) => ReactNode;
  message?: string;
}

export function sceneTitle(ctx: ProgramContext, sceneIndex: number): { label: string; name: string; empty: boolean } {
  const s = ctx.scenes[sceneIndex] ?? null;
  const letter = SCENE_LETTERS[sceneIndex] ?? "?";
  const empty = s === null || isEmptyScene(s);
  return { label: `Scene ${letter}`, name: s === null ? sceneLabel(letter, letter).text : sceneLabel(s.name, letter).text, empty };
}

export function cellName(track: TrackRow, index: number, sceneLabelText: string, state: CellState): string {
  return `${track.name}, section ${index + 1}, ${sceneLabelText}${state === "empty" ? ", silent in this scene" : ""}`;
}

/** The label a Track shows when two lines are not enough: its name plus its bank letter, so banks stay apart. */
export function distinctLabel(track: Pick<TrackRow, "name" | "kind" | "kindText">): string {
  const letter = track.kind === "bank" ? /pad bank ([A-Z])$/.exec(track.kindText)?.[1] : undefined;
  return letter === undefined ? track.name : `${track.name} ${letter}`;
}

/**
 * first-visit R4: the full name on up to two lines. Only when it still does not fit does the short name
 * replace it, with the full name kept in the tooltip and the accessible name.
 */
function TrackName({ track }: { track: TrackRow }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [short, setShort] = useState(false);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (short || el === null) return;
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) setShort(true);
  }, [short, width, track.name]);
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (box === null || box === undefined || typeof ResizeObserver === "undefined") return undefined;
    let last = box.clientWidth;
    const ro = new ResizeObserver(() => {
      if (box.clientWidth === last) return;
      last = box.clientWidth;
      setShort(false);
      setWidth(last);
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return (
    <span className="pg-name" ref={ref} data-short={short ? "true" : undefined} title={short ? track.name : undefined}>
      <span aria-hidden={short ? "true" : undefined}>{short ? shortName(distinctLabel(track)) : track.name}</span>
      {short ? <span className="st-sr-only">{track.name}</span> : null}
    </span>
  );
}

const STATE_TEXT: Record<CellState, string> = { on: "on", off: "off", empty: "silent" };

export function Program(props: ProgramProps) {
  const { song, ctx, tracks, selected, playerState } = props;
  const toggleRows = tracks.filter((t) => !t.greyed);
  const [cursor, setCursor] = useState({ row: 0, col: 0 });
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const scroller = useRef<HTMLDivElement | null>(null);
  const userScrolled = useRef(0);
  const [beats, setBeats] = useState(0);
  const playing = playerState.playing;

  useEffect(() => {
    if (!playing || typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    const tick = (): void => {
      setBeats(props.beatPosition());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const totalBars = song.reduce((n, s) => n + s.bars, 0);
  const before = song.slice(0, playerState.sectionIndex).reduce((n, s) => n + s.bars, 0);
  const headBar = playing ? before + fineBar(playerState.barInSection, beats) : 0;
  const headPct = totalBars > 0 ? Math.min(100, (headBar / totalBars) * 100) : 0;

  // Keep the playing Section in view unless the user scrolled the grid in the last 2 seconds (R15.5).
  useEffect(() => {
    if (!playing) return;
    const el = scroller.current;
    if (el === null || Date.now() - userScrolled.current < 2000) return;
    const head = el.querySelector<HTMLElement>(`[data-col="${playerState.sectionIndex}"]`);
    if (head === null || typeof head.scrollIntoView !== "function") return;
    const box = el.getBoundingClientRect();
    const r = head.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right) head.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [playing, playerState.sectionIndex]);

  const focusCell = (row: number, col: number): void => {
    const r = Math.min(Math.max(row, 0), toggleRows.length - 1);
    const c = Math.min(Math.max(col, 0), song.length - 1);
    setCursor({ row: r, col: c });
    const track = toggleRows[r];
    const el = track === undefined ? undefined : cells.current.get(`${track.id}|${c}`);
    el?.focus();
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  const toggle = (track: TrackRow, index: number): void => {
    const section = song[index];
    if (section === undefined) return;
    const was = cellState(ctx, section, track.id);
    const next = setTrackMute(song, index, track.id, was !== "off");
    props.onSongChange(next);
    const title = sceneTitle(ctx, section.sceneIndex);
    const now = cellState(ctx, next[index] ?? section, track.id);
    if (now === "empty") props.announce(`${track.name} is silent in scene ${title.label.slice(6)}: change the scene to bring it in`);
    else props.announce(`${track.name}, section ${index + 1}, ${title.label}: ${now === "off" ? "off" : "on"}`);
  };

  const onCellKey = (e: KeyboardEvent<HTMLButtonElement>, row: number, col: number, track: TrackRow): void => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      Home: [row, 0],
      End: [row, song.length - 1],
      PageUp: [0, col],
      PageDown: [toggleRows.length - 1, col],
    };
    const to = moves[e.key];
    if (to !== undefined) {
      e.preventDefault();
      focusCell(to[0], to[1]);
      return;
    }
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggle(track, col);
    }
  };

  const onHeadDrop = (e: DragEvent<HTMLButtonElement>, to: number): void => {
    e.preventDefault();
    const from = dragFrom;
    setDragFrom(null);
    if (from === null || from === to) return;
    const next = moveSection(song, from, to);
    if (next === song) return;
    props.onSongChange(next);
    props.onSelect(to);
    props.announce(`Moved section ${from + 1} to position ${to + 1} of ${song.length}`);
  };

  const cols = (render: (i: number) => ReactNode) =>
    song.map((s, i) => (
      <div key={i} className="pg-col" style={{ flexGrow: s.bars, ["--bars" as string]: String(s.bars) }} data-selected={i === selected ? "true" : undefined}>
        {render(i)}
      </div>
    ));

  return (
    <section className="pg" aria-labelledby="pg-title">
      <div className="pg-head">
        <h2 className="st-heading" id="pg-title">
          The Program
        </h2>
        <span className="st-sub">Each column is a section, each row a spirit. Light a cell to bring it in. Pick a column to edit it below.</span>
        <div className="pg-actions">
          {props.headerSlot}
          {props.onSummonStarter !== undefined ? (
          <button type="button" className="pb-btn" onClick={props.onSummonStarter} data-dc-starter>
            Summon a starter
          </button>
          ) : null}
          <button type="button" className="pb-btn" onClick={props.onAddSection}>
            Add section
          </button>
        </div>
      </div>
      {props.message ? (
        <p className="pb-message" role="status">
          {props.message}
        </p>
      ) : null}
      {song.length === 0 ? (
        <p className="pg-empty">{PROGRAM_EMPTY}</p>
      ) : (
        <div
          className="pg-card"
          ref={scroller}
          onScroll={() => {
            userScrolled.current = Date.now();
          }}
        >
          <div className="pg-grid" role="group" aria-label="The Program grid" style={{ ["--cols" as string]: String(song.length), ["--total-bars" as string]: String(totalBars) }}>
            <div className="pg-row pg-row-head">
              <div className="pg-label knob-group-title">Section</div>
              <div className="pg-cols">
                {cols((i) => {
                  const s = song[i]!;
                  const t = sceneTitle(ctx, s.sceneIndex);
                  const isPlaying = playing && playerState.sectionIndex === i;
                  return (
                    <button
                      type="button"
                      className="pg-colhead"
                      data-col={i}
                      data-empty={t.empty ? "true" : undefined}
                      data-playing={isPlaying ? "true" : undefined}
                      aria-pressed={i === selected}
                      aria-current={isPlaying ? "step" : undefined}
                      aria-label={`Section ${i + 1}: ${t.empty ? "empty scene" : t.name}, ${s.bars} ${s.bars === 1 ? "bar" : "bars"}, ${t.label}`}
                      draggable
                      onDragStart={(e) => {
                        setDragFrom(i);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(i));
                      }}
                      onDragOver={(e) => {
                        if (dragFrom === null) return;
                        e.preventDefault();
                      }}
                      onDrop={(e) => onHeadDrop(e, i)}
                      onClick={() => props.onSelect(i)}
                    >
                      <span className="pg-colname" title={t.empty ? "empty scene" : t.name}>
                        {t.empty ? "empty scene" : t.name}
                      </span>
                      <span className="pg-colmeta">
                        <span className="pg-bars">
                          {s.bars} {s.bars === 1 ? "bar" : "bars"}
                        </span>
                        <span className="pg-scene">{t.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {props.chordCell !== undefined ? (
              <div className="pg-row pg-row-chords">
                <div className="pg-label knob-group-title">Chords</div>
                <div className="pg-cols">{cols((i) => props.chordCell?.(i))}</div>
              </div>
            ) : null}
            {tracks.map((track) => {
              const r = toggleRows.indexOf(track);
              const glow = { ["--track-glow" as string]: `var(--${props.glowOf(track)})` };
              return (
                <div key={track.id} className="pg-row" data-greyed={track.greyed ? "true" : undefined} style={glow}>
                  <div className="pg-label">
                    <span className="pg-dot" aria-hidden="true" />
                    <span className="pg-labeltext">
                      <TrackName track={track} />
                      <span className="pg-kind">{track.kindText}</span>
                    </span>
                  </div>
                  {track.greyed ? (
                    <div className="pg-cols pg-withheld">
                      <span>didn&rsquo;t come through cleanly</span>
                    </div>
                  ) : (
                    <div className="pg-cols">
                      {cols((i) => {
                        const s = song[i]!;
                        const state = cellState(ctx, s, track.id);
                        const t = sceneTitle(ctx, s.sceneIndex);
                        const here = cursor.row === r && cursor.col === i;
                        return (
                          <button
                            type="button"
                            className="pg-cell"
                            data-state={state}
                            aria-pressed={state !== "off"}
                            aria-label={cellName(track, i, t.label, state)}
                            tabIndex={here ? 0 : -1}
                            ref={(el) => {
                              const key = `${track.id}|${i}`;
                              if (el === null) cells.current.delete(key);
                              else cells.current.set(key, el);
                            }}
                            onFocus={() => {
                              if (!here) setCursor({ row: r, col: i });
                            }}
                            onKeyDown={(e) => onCellKey(e, r, i, track)}
                            onClick={() => toggle(track, i)}
                          >
                            <svg className="pg-mark" viewBox="0 0 24 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                              {state === "on" ? <path d="M0 4 Q3 0 6 4 T12 4 T18 4 T24 4" /> : <path d="M0 4 L24 4" />}
                            </svg>
                            <span className="st-sr-only">{STATE_TEXT[state]}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {props.transitionCell !== undefined ? (
              <div className="pg-row pg-row-transitions">
                <div className="pg-label knob-group-title">Transitions</div>
                <div className="pg-cols">{cols((i) => props.transitionCell?.(i))}</div>
              </div>
            ) : null}
            {playing ? (
              <div className="pg-playhead-track" aria-hidden="true">
                <span className="pg-playhead" style={{ left: `${headPct.toFixed(3)}%` }} />
              </div>
            ) : null}
          </div>
        </div>
      )}
      <p className="pb-help">Arrow keys move between cells, Space or Enter turns a cell on or off, Home and End go to the row&rsquo;s ends, Page Up and Page Down to the first and last row.</p>
    </section>
  );
}
