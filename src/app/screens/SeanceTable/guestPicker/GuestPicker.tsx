// The Guest_Picker (guest-spirits R1 to R4): record, spirit, stretch. Loaded on demand as its own chunk.
// The record list is the Worker's own cleared listing; the stretch step is the Chop_Panel pointed at the
// borrowed spirit. Nothing sounds, and no audio is requested, until the user chooses a spirit and presses play.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { api } from "../../../api/index.js";
import type { CrateContents, RecordDetail } from "../../../api/index.js";
import { MAX_GUESTS, guestShortTitle } from "../../../audio/guestEntry.js";
import type { GuestEntry } from "../../../audio/guestEntry.js";
import { emptyPadCount } from "../../../audio/guestFill.js";
import { defaultPadSettings } from "../../../audio/padBank.js";
import type { FilledPad, PadBank } from "../../../audio/padBank.js";
import type { ChopSlice } from "../../../audio/onsets.js";
import type { PadResult } from "../../../engine/tableCore.js";
import { glowToken } from "../../../lib/glow.js";
import { ChopPanel } from "../ChopPanel.js";
import { useChop } from "../useChop.js";
import type { UseGuests } from "../useGuests.js";
import { guestUrl } from "../useGuests.js";
import {
  DETAIL_FAILED,
  LISTING_FAILED,
  NO_MATCH,
  NO_SPIRIT,
  PUBLIC_DOMAIN_LINE,
  filterListings,
  listGuestSpirits,
} from "./guestFilter.js";
import type { CrateListing } from "./guestFilter.js";
import "./guestpicker.css";

/** Read by scripts/check-bundle.ts: proves the picker is its own lazy chunk. */
export const GUEST_CHUNK_MARKER = "__GRAMOPHANTOM_GUEST_CHUNK__";

export interface GuestFillRequest {
  detail: RecordDetail;
  kind: string;
  slices: readonly ChopSlice[];
  mode: "new-bank" | "from-pad";
  first: number;
}

export interface GuestPickerProps {
  hostId: string;
  guests: readonly GuestEntry[];
  banks: readonly PadBank[];
  currentBank: number;
  runtime: UseGuests;
  /** Writes the fill; returns the sentence to show, or null when nothing was written. */
  onFill(req: GuestFillRequest): string | null;
  previewPad(pad: FilledPad): PadResult;
  onClose(): void;
}

type Step = "record" | "spirit" | "stretch";
type Listing = { state: "loading" } | { state: "failed" } | { state: "ready"; crates: CrateListing[] };

const yearOf = (d: RecordDetail): string => String(d.year);

export function GuestPicker(props: GuestPickerProps) {
  const { hostId, guests, banks, currentBank, runtime } = props;
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<Step>("record");
  const [search, setSearch] = useState("");
  const [listing, setListing] = useState<Listing>({ state: "loading" });
  const [round, setRound] = useState(0);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [error, setError] = useState("");
  const [loadingText, setLoadingText] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const [chopFrom, setChopFrom] = useState(0);
  const [message, setMessage] = useState("");
  const [, bump] = useState(0);

  // Open as a modal: focus goes to the search field.
  useEffect(() => {
    const d = dialogRef.current;
    if (d !== null && !d.open && typeof d.showModal === "function") d.showModal();
    searchRef.current?.focus();
    return () => {
      loadAbort.current?.abort();
      if (d?.open === true) d.close();
    };
  }, []);

  // The crate listings: the same endpoints the shop floor reads. No audio is requested here (R2.11).
  useEffect(() => {
    const abort = new AbortController();
    setListing({ state: "loading" });
    (async () => {
      const crates = await api.crates(abort.signal);
      const full: CrateContents[] = await Promise.all(crates.map((c) => api.crate(c.crate, abort.signal)));
      return full.map((c): CrateListing => ({ crate: c.crate, name: c.name, records: c.records }));
    })().then(
      (crates) => setListing({ state: "ready", crates }),
      () => {
        if (!abort.signal.aborted) setListing({ state: "failed" });
      },
    );
    return () => abort.abort();
  }, [round]);

  const full = guests.length >= MAX_GUESTS;
  const only = useMemo(() => (full ? new Set(guests.map((g) => g.id)) : undefined), [full, guests]);
  const groups = useMemo(
    () => (listing.state === "ready" ? filterListings(listing.crates, hostId, search, only) : []),
    [listing, hostId, search, only],
  );

  const spirits = useMemo(() => (detail === null ? [] : listGuestSpirits(detail)), [detail]);
  const stem = detail?.stems?.find((s) => s.kind === kind);
  const buffer = detail !== null && kind !== null ? runtime.cache.get(detail.id, kind) : null;
  const chop = useChop({
    phrase: kind !== null && buffer !== null ? { lane: kind, start: 0, end: Math.min(8, buffer.duration) } : null,
    buffer: () => buffer ?? undefined,
    beats: () => stem?.beats ?? [],
  });
  const bank = banks[currentBank] ?? banks[0];
  const empties = bank === undefined ? 0 : emptyPadCount(bank);
  const firstEmpty = bank === undefined ? 0 : Math.max(0, bank.pads.findIndex((p) => p === null));
  useEffect(() => {
    setChopFrom(firstEmpty);
    // The start pad follows the bank only when the picker opens or the bank changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBank]);

  const pickRecord = (id: string): void => {
    setError("");
    setLoadingText("Asking the shop for this record.");
    api.record(id).then(
      (d) => {
        setLoadingText("");
        if (d.status !== "cleared") {
          setError(DETAIL_FAILED);
          return;
        }
        setDetail(d);
        setKind(null);
        setStep("spirit");
      },
      () => {
        setLoadingText("");
        setError(DETAIL_FAILED);
      },
    );
  };

  const pickSpirit = (k: string): void => {
    if (detail === null) return;
    const url = guestUrl(detail, k);
    if (url === null) {
      setError(NO_SPIRIT);
      return;
    }
    setError("");
    const abort = new AbortController();
    loadAbort.current = abort;
    setLoadingText("The spirit is rising out of the record.");
    runtime.cache.load(detail.id, k, url, abort.signal).then((r) => {
      if (abort.signal.aborted) return;
      setLoadingText("");
      if (!r.ok) {
        setError(DETAIL_FAILED);
        return;
      }
      runtime.remember(detail);
      setKind(k);
      setStep("stretch");
      bump((n) => n + 1);
    });
  };

  const cancelLoad = (): void => {
    loadAbort.current?.abort();
    setLoadingText("");
    setMessage("Nothing was borrowed.");
  };

  const onCancel = (e: SyntheticEvent<HTMLDialogElement>): void => {
    e.preventDefault();
    props.onClose();
  };

  const back = (): void => {
    setError("");
    setStep(step === "stretch" ? "spirit" : "record");
  };

  const fill = (mode: GuestFillRequest["mode"], slices: readonly ChopSlice[]): void => {
    if (detail === null || kind === null) return;
    const text = props.onFill({ detail, kind, slices, mode, first: chopFrom });
    if (text === null) return;
    setMessage(text);
    props.onClose();
  };

  const spiritName = (k: string): string => spirits.find((s) => s.kind === k)?.label ?? k;
  const fillOff = empties === 0 ? "No empty pad in this bank" : undefined;

  return (
    <dialog ref={dialogRef} className="gp" aria-labelledby={titleId} onCancel={onCancel}>
      <div className="gp-body">
        <div className="gp-head">
          <h2 id={titleId} className="gp-title">
            Borrow from another record
          </h2>
          <button type="button" className="pb-btn" onClick={props.onClose}>
            Close
          </button>
        </div>
        <p className="gp-steps" aria-live="off">
          Step {step === "record" ? 1 : step === "spirit" ? 2 : 3} of 3:{" "}
          {step === "record" ? "choose a record" : step === "spirit" ? "choose a spirit" : "choose a stretch"}
        </p>
        {step !== "record" ? (
          <button type="button" className="pb-btn gp-back" onClick={back}>
            Back
          </button>
        ) : null}
        {error !== "" ? (
          <p className="gp-error" role="alert">
            {error}
          </p>
        ) : null}
        {loadingText !== "" ? (
          <p className="gp-loading" role="status">
            {loadingText}{" "}
            {step === "spirit" ? (
              <button type="button" className="pb-btn" onClick={cancelLoad}>
                Cancel
              </button>
            ) : null}
          </p>
        ) : null}

        {step === "record" ? (
          <div className="gp-record">
            <label className="pb-field gp-search">
              <span>Search records</span>
              <input ref={searchRef} type="search" value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
            </label>
            <p className="gp-note">{PUBLIC_DOMAIN_LINE}</p>
            {full ? <p className="gp-note">A song can borrow from {MAX_GUESTS} records</p> : null}
            {listing.state === "loading" ? <p className="gp-note">Opening the crates.</p> : null}
            {listing.state === "failed" ? (
              <p className="gp-error" role="alert">
                {LISTING_FAILED}{" "}
                <button type="button" className="pb-btn" onClick={() => setRound((n) => n + 1)}>
                  Try again
                </button>
              </p>
            ) : null}
            {listing.state === "ready" && groups.length === 0 ? (
              <p className="gp-note" role="status">
                {NO_MATCH}
                {search.trim() !== "" ? `: ${search.trim()}` : ""}
              </p>
            ) : null}
            <div className="gp-list">
              {groups.map((g) => (
                <section key={g.crate} className="gp-crate" aria-labelledby={`gp-crate-${g.crate}`}>
                  <h3 className="gp-crate-name" id={`gp-crate-${g.crate}`}>
                    {g.name}
                  </h3>
                  <ul className="gp-records">
                    {g.records.map((r) => (
                      <li key={r.id}>
                        <button type="button" className="gp-row" onClick={() => pickRecord(r.id)}>
                          <span className="gp-row-title">{r.title}</span>
                          <span className="gp-row-meta">
                            {r.artist}, {r.year}
                          </span>
                          {r.contentNote !== undefined ? <span className="gp-row-note">{r.contentNote}</span> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        ) : null}

        {step === "spirit" && detail !== null ? (
          <div className="gp-spirit">
            <p className="gp-note">
              {detail.title}, {detail.artist}, {yearOf(detail)}
            </p>
            {spirits.length === 0 ? (
              <p className="gp-error" role="status">
                {NO_SPIRIT}
              </p>
            ) : (
              <ul className="gp-records">
                {spirits.map((s) => (
                  <li key={s.kind}>
                    <button type="button" className="gp-row gp-spirit-row" onClick={() => pickSpirit(s.kind)}>
                      <span className="gp-dot" aria-hidden="true" style={{ background: `var(--${glowToken(s.kind)})` }} />
                      <span className="gp-row-title">{s.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {step === "stretch" && detail !== null && kind !== null ? (
          <div className="gp-stretch">
            <p className="gp-note">
              {spiritName(kind)} of {guestShortTitle(detail.title)}, {detail.artist}
            </p>
            <div className="gp-audition">
              <button
                type="button"
                className="pb-btn"
                disabled={chop.stretch === null}
                onClick={() => {
                  const s = chop.stretch;
                  if (s !== null) props.previewPad({ slice: { lane: kind, start: s.start, end: s.end, record: detail.id }, settings: defaultPadSettings(), label: "stretch" });
                }}
              >
                Play the stretch
              </button>
            </div>
            <ChopPanel
              chop={chop}
              lanes={[{ kind, label: spiritName(kind), greyed: false }]}
              buffer={() => buffer ?? undefined}
              banks={banks}
              currentBank={currentBank}
              fillFrom={chopFrom}
              onFillFrom={setChopFrom}
              onFill={(slices) => fill("from-pad", slices)}
              onAddBank={(slices) => fill("new-bank", slices)}
              onPreview={(sl) => props.previewPad({ slice: { lane: kind, start: sl.start, end: sl.end, record: detail.id }, settings: defaultPadSettings(), label: "slice" })}
              message={message}
              idPrefix="gp-cp"
              fillLabel={`Fill from pad ${chopFrom + 1}`}
              newBankLabel="Fill a new bank"
              {...(fillOff === undefined ? {} : { fillOff })}
            />
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
