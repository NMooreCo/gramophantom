// The Pad_Bank panel (the-program R1, R2, R4): bank tabs, 16 bakelite pads of the Current_Bank and
// the pad editor. Presentational apart from the Pad_Key listener, which is on only while mounted
// (so Listen mode, which shows no panel, plays nothing).
import { useEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, ReactNode, RefObject } from "react";
import { guestShortTitle } from "../../audio/guestEntry";
import type { GuestEntry } from "../../audio/guestEntry";
import { isTextEntry } from "../../audio/chop";
import { PADS_PER_BANK, bankLetter } from "../../audio/padBank";
import type { PadBank } from "../../audio/padBank";
import { PAD_KEY_LABELS, padKeyAction16, padKeyLabel } from "../../audio/padKeys";
import type { PadResult } from "../../engine/tableCore.js";
import { glowToken } from "../../lib/glow.js";
import { wavePoints } from "./Pads.js";
import "./padbank.css";

/** The drag type a Lane selection carries onto a pad: JSON { lane, start, end }. */
export const SLICE_DRAG_TYPE = "application/x-gramophantom-slice";
export const PAD_EMPTY_HINT = "Pick a stretch of a lane first.";

export interface LaneSelection {
  lane: string;
  start: number;
  end: number;
}

export interface PadBankPanelProps {
  banks: readonly PadBank[];
  current: number;
  /** True while the table is ready: the key listener is on. */
  mapped: boolean;
  onSelectBank(index: number): void;
  onAddBank(): void;
  onRenameBank(id: string, name: string): string | null;
  onDuplicateBank(id: string): void;
  onDeleteBank(id: string): void;
  canUndo: boolean;
  undoLabel?: string | undefined;
  onUndo(): void;
  onPadDown(pad: number): PadResult | void;
  onPadUp(pad: number): void;
  /** Peaks (0..1) of each filled Pad of the Current_Bank, by index. */
  peaks?: readonly (readonly number[] | null)[] | undefined;
  /** The Pad the editor shows. */
  editing: number;
  onEdit(pad: number): void;
  /** Writes a dropped Lane selection to a Pad. */
  onDropSlice(pad: number, sel: LaneSelection): void;
  /** Lane names, by kind, for the pads' accessible names. */
  laneName(kind: string): string;
  message: string;
  /** The pad editor, rendered under the pads. */
  editor?: ReactNode;
  /** The Chop_Panel, rendered beside the pads. */
  chop?: ReactNode;
  /** first-visit R5: a lane selection is being carried over the pads with a pointer. */
  carrying?: boolean;
  /** guest-spirits R1: the Borrow_Button. Absent: no button. */
  onBorrow?: (() => void) | undefined;
  borrowRef?: RefObject<HTMLButtonElement | null> | undefined;
  /** guest-spirits R5: the Project's guest of a Guest_Ref, and how its spirit stands. */
  guestOf?: ((id: string) => GuestEntry | undefined) | undefined;
  guestStatus?: ((id: string, kind: string) => GuestPadStatus) | undefined;
  /** guest-spirits R7: the host's key and tempo text, and one line per borrowed record in the Current_Bank. */
  hostHint?: string | undefined;
  guestHints?: readonly string[] | undefined;
}

export type GuestPadStatus = "ok" | "loading" | "unavailable";

export function padName(
  bank: PadBank,
  i: number,
  laneName: (kind: string) => string,
  guestOf?: (id: string) => GuestEntry | undefined,
  guestStatus?: (id: string, kind: string) => GuestPadStatus,
): string {
  const pad = bank.pads[i] ?? null;
  const key = padKeyLabel(i);
  if (pad === null) return `Pad ${i + 1} (${key}): empty`;
  const rec = pad.slice.record;
  if (rec !== undefined) {
    const g = guestOf?.(rec);
    const state = guestStatus?.(rec, pad.slice.lane) ?? "ok";
    const from = g === undefined ? "a borrowed record" : `${g.title} by ${g.artist}`;
    const tail = state === "unavailable" ? ", unavailable, silent" : state === "loading" ? ", loading" : "";
    return `Pad ${i + 1} (${key}): ${pad.label}, ${laneName(pad.slice.lane)} of ${from}, ${pad.settings.mode}${tail}`;
  }
  return `Pad ${i + 1} (${key}): ${pad.label}, ${laneName(pad.slice.lane)}, ${pad.settings.mode}`;
}

function parseDrop(e: DragEvent<HTMLElement>): LaneSelection | null {
  try {
    const raw = e.dataTransfer.getData(SLICE_DRAG_TYPE);
    const v = JSON.parse(raw) as unknown;
    if (typeof v !== "object" || v === null) return null;
    const { lane, start, end } = v as Record<string, unknown>;
    if (typeof lane !== "string" || typeof start !== "number" || typeof end !== "number") return null;
    return { lane, start, end };
  } catch {
    return null;
  }
}

export function PadBankPanel(props: PadBankPanelProps) {
  const { banks, current, mapped, peaks, editing, laneName, message } = props;
  const bank = banks[current] ?? banks[0];
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const pads = useRef<(HTMLButtonElement | null)[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameError, setRenameError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [artistPad, setArtistPad] = useState<number | null>(null);
  const [artistOver, setArtistOver] = useState(false);
  const [artistDismissed, setArtistDismissed] = useState<number | null>(null);
  const live = useRef(props);
  live.current = props;

  const flash = (i: number): void => {
    const el = pads.current[i];
    if (!el) return;
    el.dataset.flash = "true";
    setTimeout(() => {
      delete el.dataset.flash;
    }, 120);
  };
  const down = (i: number): void => {
    const r = live.current.onPadDown(i);
    if (r === undefined || r.ok) flash(i);
  };

  useEffect(() => {
    if (!mapped) return undefined;
    const held = new Set<number>();
    const keyPad = (e: globalThis.KeyboardEvent): number => {
      const m = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (m !== null) return Number(m[1]) - 1;
      return PAD_KEY_LABELS.indexOf(e.key.toUpperCase() as (typeof PAD_KEY_LABELS)[number], 8);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      const typing = t !== null && typeof t.tagName === "string" && isTextEntry(t);
      const inStepRow = t !== null && typeof t.closest === "function" && t.closest(".psr") !== null;
      const a = padKeyAction16({
        key: e.key,
        code: e.code,
        shiftKey: e.shiftKey,
        repeat: e.repeat,
        typing,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
        inStepRow,
      });
      if (a.type === "bank") {
        e.preventDefault();
        live.current.onSelectBank(a.position);
      } else if (a.type === "play" && !held.has(a.pad)) {
        held.add(a.pad);
        down(a.pad);
      }
    };
    const onKeyUp = (e: globalThis.KeyboardEvent): void => {
      const pad = keyPad(e);
      if (pad >= 0 && held.delete(pad)) live.current.onPadUp(pad);
    };
    const clear = (): void => {
      for (const p of held) live.current.onPadUp(p);
      held.clear();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [mapped]);

  if (bank === undefined) return null;

  const tabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    let to = -1;
    if (e.key === "ArrowRight") to = (i + 1) % banks.length;
    else if (e.key === "ArrowLeft") to = (i - 1 + banks.length) % banks.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = banks.length - 1;
    if (to < 0) return;
    e.preventDefault();
    props.onSelectBank(to);
    tabs.current[to]?.focus();
  };

  const padKey = (e: KeyboardEvent<HTMLButtonElement>, i: number, up: boolean): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (up) props.onPadUp(i);
    else if (!e.repeat) down(i);
  };

  const accent = (kind: string | undefined): string | undefined =>
    kind === undefined ? undefined : `var(--${glowToken(kind)})`;
  const firstLane = bank.pads.find((p) => p !== null)?.slice.lane;
  const guestAt = (i: number): GuestEntry | undefined => {
    const r = bank.pads[i]?.slice.record;
    return r === undefined ? undefined : props.guestOf?.(r);
  };
  const artistFor = artistPad !== null && artistDismissed !== artistPad ? guestAt(artistPad) : undefined;

  return (
    <section
      className="pb"
      aria-labelledby="pb-title"
      onKeyDown={(e) => {
        if (e.key === "Escape") setArtistDismissed(artistPad ?? -1);
      }}
      onPointerLeave={() => {
        setArtistPad(null);
        setArtistDismissed(null);
      }}
    >
      <div className="pb-head">
        <h2 className="st-heading" id="pb-title">
          Pad banks
        </h2>
        <span className="st-sub">
          {banks.length} {banks.length === 1 ? "bank" : "banks"} of 16
        </span>
      </div>
      <div className="pb-tabs" role="tablist" aria-label="Pad bank">
        {banks.map((b, i) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            className="pb-tab"
            aria-selected={i === current}
            tabIndex={i === current ? 0 : -1}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            style={{ ["--pb-accent" as string]: accent(b.pads.find((p) => p !== null)?.slice.lane) ?? "var(--amber)" }}
            onClick={() => props.onSelectBank(i)}
            onKeyDown={(e) => tabKey(e, i)}
          >
            <span className="pb-tab-letter" aria-hidden="true">
              {bankLetter(i)}
            </span>
            <span className="st-sr-only">Bank {bankLetter(i)}, </span>
            {b.name}
          </button>
        ))}
        <button type="button" className="pb-btn pb-new" onClick={props.onAddBank}>
          + New bank
        </button>
        {props.onBorrow !== undefined ? (
          <button type="button" className="pb-btn pb-borrow" ref={props.borrowRef} onClick={props.onBorrow}>
            Borrow from another record
          </button>
        ) : null}
      </div>
      <div className="pb-bank-actions">
        {renaming === bank.id ? (
          <form
            className="pb-rename"
            onSubmit={(e) => {
              e.preventDefault();
              const input = (e.currentTarget.elements.namedItem("bankName") as HTMLInputElement | null)?.value ?? "";
              const err = props.onRenameBank(bank.id, input);
              if (err === null) {
                setRenaming(null);
                setRenameError("");
              } else setRenameError(err);
            }}
          >
            <label className="pb-field">
              <span>Name of bank {bankLetter(current)}</span>
              <input name="bankName" defaultValue={bank.name} maxLength={40} aria-describedby={renameError ? "pb-rename-err" : undefined} />
            </label>
            <button type="submit" className="pb-btn">
              Save name
            </button>
            <button type="button" className="pb-btn" onClick={() => setRenaming(null)}>
              Cancel
            </button>
            {renameError ? (
              <span className="pb-error" id="pb-rename-err">
                {renameError}
              </span>
            ) : null}
          </form>
        ) : (
          <button type="button" className="pb-btn" onClick={() => setRenaming(bank.id)}>
            Rename bank {bankLetter(current)}
          </button>
        )}
        <button type="button" className="pb-btn" onClick={() => props.onDuplicateBank(bank.id)}>
          Duplicate bank {bankLetter(current)}
        </button>
        <button type="button" className="pb-btn" onClick={() => props.onDeleteBank(bank.id)}>
          Delete bank {bankLetter(current)}
        </button>
        {props.canUndo ? (
          <button type="button" className="pb-btn" onClick={props.onUndo}>
            Undo{props.undoLabel ? ` (${props.undoLabel})` : ""}
          </button>
        ) : null}
      </div>
      <div className="pb-body">
        <div className="pb-pads-col">
          <div
            className="pb-grid"
            role="group"
            aria-label={`Bank ${bankLetter(current)} pads`}
            data-dragging={dragging || props.carrying === true ? "true" : undefined}
            style={{ ["--pad-glow" as string]: accent(firstLane) ?? "var(--glow-voice)" }}
            onDragEnter={(e) => {
              if (e.dataTransfer.types.includes(SLICE_DRAG_TYPE)) setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
          >
            {Array.from({ length: PADS_PER_BANK }, (_, i) => {
              const pad = bank.pads[i] ?? null;
              const pk = peaks?.[i] ?? null;
              return (
                <button
                  key={i}
                  type="button"
                  className="pb-pad"
                  data-pad-index={i}
                  data-empty={pad === null ? "true" : undefined}
                  data-editing={editing === i ? "true" : undefined}
                  aria-label={padName(bank, i, laneName, props.guestOf, props.guestStatus)}
                  data-guest={pad?.slice.record === undefined ? undefined : "true"}
                  data-unavailable={pad?.slice.record !== undefined && props.guestStatus?.(pad.slice.record, pad.slice.lane) === "unavailable" ? "true" : undefined}
                  onPointerEnter={() => setArtistPad(i)}
                  onFocusCapture={() => setArtistPad(i)}
                  ref={(el) => {
                    pads.current[i] = el;
                  }}
                  style={pad === null ? undefined : { ["--pad-glow" as string]: accent(pad.slice.lane) }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === "mouse") return;
                    props.onEdit(i);
                    down(i);
                  }}
                  onPointerUp={() => props.onPadUp(i)}
                  onPointerLeave={() => props.onPadUp(i)}
                  onKeyDown={(e) => padKey(e, i, false)}
                  onKeyUp={(e) => padKey(e, i, true)}
                  onFocus={() => props.onEdit(i)}
                  onClick={(e) => e.preventDefault()}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(SLICE_DRAG_TYPE)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                  }}
                  onDrop={(e) => {
                    const sel = parseDrop(e);
                    setDragging(false);
                    if (sel === null) return;
                    e.preventDefault();
                    props.onDropSlice(i, sel);
                  }}
                >
                  <span className="pb-pad-top" aria-hidden="true">
                    <span className="pb-pad-key">{padKeyLabel(i)}</span>
                    <span className="pb-pad-mode">{pad === null ? "" : pad.settings.mode}</span>
                  </span>
                  <svg className="pb-pad-wave" viewBox="0 0 11 16" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                    {pk !== null && pk.length > 0 ? <polyline points={wavePoints(pk)} /> : null}
                  </svg>
                  <span className="pb-pad-label" aria-hidden="true">
                    {pad === null ? "empty" : pad.label}
                  </span>
                  {pad?.slice.record !== undefined ? (
                    <span className="pb-pad-guest" aria-hidden="true">
                      {(() => {
                        const g = props.guestOf?.(pad.slice.record);
                        const st = props.guestStatus?.(pad.slice.record, pad.slice.lane) ?? "ok";
                        if (st === "unavailable") return "unavailable";
                        if (st === "loading") return "loading";
                        return g === undefined ? "borrowed" : guestShortTitle(g.title);
                      })()}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {props.hostHint !== undefined || (props.guestHints?.length ?? 0) > 0 ? (
            <div className="pb-hint" role="group" aria-label="Key and tempo to match">
              {props.hostHint !== undefined ? <p className="pb-hint-line">{props.hostHint}</p> : null}
              {props.guestHints?.map((h) => (
                <p key={h} className="pb-hint-line">
                  {h}
                </p>
              ))}
            </div>
          ) : null}
          <p
            className="pb-artist"
            id="pb-guest-artist"
            data-visible={artistFor !== undefined || (artistOver && artistDismissed === null) ? "true" : undefined}
            onPointerEnter={() => setArtistOver(true)}
            onPointerLeave={() => setArtistOver(false)}
          >
            {artistFor !== undefined ? `${guestShortTitle(artistFor.title)} by ${artistFor.artist}` : "\u00a0"}
          </p>
          <p className="pb-help">
            Keys: top row 1 to 8, home row A S D F J K L ;. Shift and 1 to 8 switches bank. Drag a selection from any lane onto a pad to fill it.
          </p>
          <p className="pb-message" role="status">
            {message}
          </p>
          {props.editor}
        </div>
        {props.chop !== undefined ? <div className="pb-chop-col">{props.chop}</div> : null}
      </div>
    </section>
  );
}
