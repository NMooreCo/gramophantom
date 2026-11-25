// The starter's Pad_Banks (the-program R7): "Voice phrases", "Band hits" and "<Instrument> licks".
// Pure: a function of its input only, no clock, no random source. Bank names come from the Lane
// and instrument names, never from a performer.
import { MAX_PAD_TIME, MIN_PAD_SLICE, PADS_PER_BANK, defaultPadSettings, emptyBank, sliceLabel } from "./padBank.js";
import type { Pad, PadBank, PadMode } from "./padBank.js";

export interface StarterLane {
  kind: string;
  greyed: boolean;
  /** Length of the decoded Lane in seconds, or null while unknown. */
  lengthSeconds: number | null;
  /** RMS level over the Lane, or 0 while unknown. */
  rms: number;
  /** Transient slices over the stretch, or null while the buffer is undecoded. Null or empty: 16 equal slices. */
  slices: readonly { start: number; end: number }[] | null;
}

export interface StarterBankInput {
  lanes: readonly StarterLane[];
  phrase: { start: number; end: number } | null;
}

export const STARTER_STRETCH_S = 10;

/** The stretch the starter slices: the Phrase_Selection, else the first 10 seconds of the Lane. */
export function starterStretch(phrase: { start: number; end: number } | null): { start: number; end: number } {
  if (phrase !== null && Number.isFinite(phrase.start) && Number.isFinite(phrase.end) && phrase.end > phrase.start) {
    return { start: Math.max(0, phrase.start), end: phrase.end };
  }
  return { start: 0, end: STARTER_STRETCH_S };
}

/** Up to 16 equal slices of the stretch, each at least 10 ms long (a short stretch gives fewer). */
export function equalSixteen(stretch: { start: number; end: number }): { start: number; end: number }[] {
  const len = stretch.end - stretch.start;
  const n = Math.max(1, Math.min(PADS_PER_BANK, Math.floor(len / MIN_PAD_SLICE + 1e-9)));
  return Array.from({ length: n }, (_, i) => ({
    start: stretch.start + (len * i) / n,
    end: i === n - 1 ? stretch.end : stretch.start + (len * (i + 1)) / n,
  }));
}

function instrumentName(kind: string): string {
  const raw = kind.startsWith("instrument-") ? kind.slice("instrument-".length) : kind;
  const words = raw.replace(/-/g, " ").trim();
  return words.length === 0 ? "Instrument" : words.charAt(0).toUpperCase() + words.slice(1);
}

function bankOf(id: string, name: string, lane: StarterLane, stretch: { start: number; end: number }, mode: (i: number, slices: readonly { start: number; end: number }[]) => PadMode): PadBank | null {
  const max = Math.min(MAX_PAD_TIME, lane.lengthSeconds ?? MAX_PAD_TIME);
  const inside = (list: readonly { start: number; end: number }[]) =>
    list
      .map((s) => ({ start: Math.max(0, Math.min(s.start, max)), end: Math.max(0, Math.min(s.end, max)) }))
      .filter((s) => s.end - s.start >= MIN_PAD_SLICE)
      .slice(0, PADS_PER_BANK);
  // No transient found (silence or a smooth stretch) falls back to equal slices, as an undecoded Lane does.
  const raw = lane.slices === null || lane.slices.length === 0 ? equalSixteen(stretch) : lane.slices;
  let slices = inside(raw);
  // A stretch past the end of a short Lane: slice the Lane's own start instead.
  if (slices.length === 0) slices = inside(equalSixteen({ start: 0, end: Math.min(STARTER_STRETCH_S, max) }));
  if (slices.length === 0) return null;
  const pads: Pad[] = [...emptyBank(id, name).pads];
  slices.forEach((s, i) => {
    const slice = { lane: lane.kind, start: s.start, end: s.end };
    pads[i] = { slice, settings: { ...defaultPadSettings(), mode: mode(i, slices) }, label: sliceLabel(slice) };
  });
  return { id, name: name.slice(0, 24).trim(), pads };
}

export function buildStarterBanks(input: StarterBankInput): { banks: readonly PadBank[]; sceneABank: string | null } {
  const stretch = starterStretch(input.phrase);
  const live = (kind: string): StarterLane | undefined => input.lanes.find((l) => l.kind === kind && !l.greyed);
  const banks: PadBank[] = [];
  const nextId = (): string => `b${banks.length + 1}`;

  const voice = live("voice");
  let voiceBank: string | null = null;
  if (voice !== undefined) {
    const longest = (slices: readonly { start: number; end: number }[]): number => {
      let at = 0;
      slices.forEach((s, i) => {
        const best = slices[at] as { start: number; end: number };
        if (s.end - s.start > best.end - best.start) at = i;
      });
      return at;
    };
    const id = nextId();
    const b = bankOf(id, "Voice phrases", voice, stretch, (i, all) => (i === longest(all) ? "hold" : "one-shot"));
    if (b !== null) {
      banks.push(b);
      voiceBank = id;
    }
  }
  const band = live("band");
  const bandBank = band === undefined ? null : bankOf(nextId(), "Band hits", band, stretch, () => "one-shot");
  if (bandBank !== null) banks.push(bandBank);

  const instruments = input.lanes
    .filter((l) => l.kind.startsWith("instrument-") && !l.greyed)
    .sort((a, b) => b.rms - a.rms || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  const top = instruments[0];
  const licks = top === undefined ? null : bankOf(nextId(), `${instrumentName(top.kind)} licks`, top, stretch, () => "one-shot");
  if (licks !== null) banks.push(licks);

  return { banks, sceneABank: voiceBank ?? banks[0]?.id ?? null };
}
