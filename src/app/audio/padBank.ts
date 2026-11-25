// Pad banks: named sets of 16 Pads that belong to the Project (the-program R1, R3, R4, R10).
// Pure: no I/O, no DOM, no clock, no Web Audio.

export type PadMode = "one-shot" | "hold" | "loop";
export type ChokeGroup = 1 | 2 | 3 | 4 | null;

export interface PadSettings {
  pitch: number; // -24..24 semitones
  gainDb: number; // -36..6
  attackMs: number; // 3..2000
  releaseMs: number; // 10..4000
  cutoffHz: number; // 100..18000
  warblePct: number; // 0..100
  mode: PadMode;
  reverse: boolean;
  choke: ChokeGroup;
}

/** A stretch of one Lane: end - start >= 0.010, end <= 3600. */
export interface PadSlice {
  lane: string;
  start: number;
  end: number;
  /** guest-spirits: the id of a Guest_Entry whose record the Lane belongs to. Absent means the Host_Record. */
  record?: string;
}

export interface FilledPad {
  slice: PadSlice;
  settings: PadSettings;
  label: string; // 1..24 characters
}

/** null is an empty Pad. */
export type Pad = FilledPad | null;

export interface PadBank {
  id: string;
  name: string;
  pads: readonly Pad[]; // exactly 16
}

export const PADS_PER_BANK = 16;
export const MAX_BANKS = 26;
export const MAX_BANK_NAME = 24;
export const MAX_PAD_LABEL = 24;
export const MIN_PAD_SLICE = 0.01;
export const MAX_PAD_TIME = 3600;
export const PAD_MODES: readonly PadMode[] = ["one-shot", "hold", "loop"];

export interface NumRange {
  min: number;
  max: number;
}
export const PAD_RANGES = {
  pitch: { min: -24, max: 24 },
  gainDb: { min: -36, max: 6 },
  attackMs: { min: 3, max: 2000 },
  releaseMs: { min: 10, max: 4000 },
  cutoffHz: { min: 100, max: 18000 },
  warblePct: { min: 0, max: 100 },
} as const satisfies Record<string, NumRange>;
export type PadNumberSetting = keyof typeof PAD_RANGES;

export const DEFAULT_PAD_SETTINGS: PadSettings = Object.freeze({
  pitch: 0,
  gainDb: 0,
  attackMs: 3,
  releaseMs: 10,
  cutoffHz: 18000,
  warblePct: 0,
  mode: "one-shot",
  reverse: false,
  choke: null,
});

export function defaultPadSettings(): PadSettings {
  return { ...DEFAULT_PAD_SETTINGS };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function validatePadSlice(v: unknown): PadSlice | null {
  if (!isRecord(v)) return null;
  const { lane, start, end } = v;
  if (typeof lane !== "string" || lane.length === 0 || lane.length > 64) return null;
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) return null;
  if (end - start < MIN_PAD_SLICE - 1e-9 || end > MAX_PAD_TIME) return null;
  const record = v["record"];
  if (record === undefined) return { lane, start, end };
  if (typeof record !== "string" || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(record)) return null;
  return { lane, start, end, record };
}

function inRange(v: unknown, r: NumRange): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= r.min && v <= r.max;
}

export function validatePadSettings(v: unknown): PadSettings | null {
  if (!isRecord(v)) return null;
  const out: Partial<PadSettings> = {};
  for (const k of Object.keys(PAD_RANGES) as PadNumberSetting[]) {
    const n = v[k];
    if (!inRange(n, PAD_RANGES[k])) return null;
    if (k === "pitch" && !Number.isInteger(n)) return null;
    out[k] = n;
  }
  const { mode, reverse, choke } = v;
  if (typeof mode !== "string" || !(PAD_MODES as readonly string[]).includes(mode)) return null;
  if (typeof reverse !== "boolean") return null;
  if (!(choke === null || choke === 1 || choke === 2 || choke === 3 || choke === 4)) return null;
  return { ...(out as Omit<PadSettings, "mode" | "reverse" | "choke">), mode: mode as PadMode, reverse, choke };
}

export function validLabel(label: unknown): label is string {
  return typeof label === "string" && label === label.trim() && label.length >= 1 && label.length <= MAX_PAD_LABEL;
}

export function validatePad(v: unknown): Pad | undefined {
  if (v === null) return null;
  if (!isRecord(v)) return undefined;
  const slice = validatePadSlice(v["slice"]);
  const settings = validatePadSettings(v["settings"]);
  const label = v["label"];
  if (slice === null || settings === null || !validLabel(label)) return undefined;
  return { slice, settings, label };
}

export function validBankName(name: unknown): name is string {
  return typeof name === "string" && name === name.trim() && name.length >= 1 && name.length <= MAX_BANK_NAME;
}

export function validatePadBank(v: unknown): PadBank | null {
  if (!isRecord(v)) return null;
  const { id, name, pads } = v;
  if (typeof id !== "string" || !/^b[0-9]{1,6}$/.test(id)) return null;
  if (!validBankName(name)) return null;
  if (!Array.isArray(pads) || pads.length !== PADS_PER_BANK) return null;
  const out: Pad[] = [];
  for (const p of pads as unknown[]) {
    const vp = validatePad(p);
    if (vp === undefined) return null;
    out.push(vp);
  }
  return { id, name, pads: out };
}

// ---------------------------------------------------------------------------
// Banks

export function bankLetter(index: number): string {
  return index >= 0 && index < MAX_BANKS ? String.fromCharCode(65 + index) : "?";
}

export function emptyBank(id: string, name: string): PadBank {
  return { id, name, pads: Array.from({ length: PADS_PER_BANK }, () => null) };
}

function idNumber(id: string): number {
  const m = /^b([0-9]+)$/.exec(id);
  return m === null ? 0 : Number(m[1]);
}

/** "b<n>" with n one more than every id in `banks` and `reserved`. */
export function nextBankId(banks: readonly PadBank[], reserved: readonly string[] = []): string {
  let max = 0;
  for (const b of banks) max = Math.max(max, idNumber(b.id));
  for (const r of reserved) max = Math.max(max, idNumber(r));
  return `b${max + 1}`;
}

export type BankRefusal = "too-many-banks" | "empty-name" | "name-too-long" | "unknown-bank";
export type BankResult =
  | { ok: true; banks: readonly PadBank[]; id: string }
  | { ok: false; reason: BankRefusal };

export function addBank(banks: readonly PadBank[], reserved: readonly string[] = []): BankResult {
  if (banks.length >= MAX_BANKS) return { ok: false, reason: "too-many-banks" };
  const id = nextBankId(banks, reserved);
  return { ok: true, banks: [...banks, emptyBank(id, `Bank ${bankLetter(banks.length)}`)], id };
}

export function renameBank(banks: readonly PadBank[], id: string, name: string): BankResult {
  const t = name.trim();
  if (t.length === 0) return { ok: false, reason: "empty-name" };
  if (t.length > MAX_BANK_NAME) return { ok: false, reason: "name-too-long" };
  if (!banks.some((b) => b.id === id)) return { ok: false, reason: "unknown-bank" };
  return { ok: true, banks: banks.map((b) => (b.id === id ? { ...b, name: t } : b)), id };
}

function copyPad(p: Pad): Pad {
  return p === null ? null : { slice: { ...p.slice }, settings: { ...p.settings }, label: p.label };
}

export function duplicateBank(banks: readonly PadBank[], id: string, reserved: readonly string[] = []): BankResult {
  const at = banks.findIndex((b) => b.id === id);
  if (at < 0) return { ok: false, reason: "unknown-bank" };
  if (banks.length >= MAX_BANKS) return { ok: false, reason: "too-many-banks" };
  const src = banks[at] as PadBank;
  const newId = nextBankId(banks, reserved);
  const name = `${src.name} copy`.slice(0, MAX_BANK_NAME).trim();
  const copy: PadBank = { id: newId, name, pads: src.pads.map(copyPad) };
  return { ok: true, banks: [...banks.slice(0, at + 1), copy, ...banks.slice(at + 1)], id: newId };
}

export interface BankUndo {
  bank: PadBank;
  position: number;
  /** True when the deleted bank was the last one and an empty "Bank A" took its place. */
  replacedLast: string | null;
}

/** Removes a bank. The last bank is replaced by an empty "Bank A" (R1.12). */
export function deleteBank(
  banks: readonly PadBank[],
  id: string,
  reserved: readonly string[] = [],
): { banks: readonly PadBank[]; undo: BankUndo | null } {
  const at = banks.findIndex((b) => b.id === id);
  if (at < 0) return { banks, undo: null };
  const bank = banks[at] as PadBank;
  const rest = banks.filter((_, i) => i !== at);
  if (rest.length === 0) {
    const freshId = nextBankId(banks, reserved);
    return { banks: [emptyBank(freshId, "Bank A")], undo: { bank, position: 0, replacedLast: freshId } };
  }
  return { banks: rest, undo: { bank, position: at, replacedLast: null } };
}

export function restoreBank(banks: readonly PadBank[], undo: BankUndo): readonly PadBank[] {
  let base = banks;
  if (undo.replacedLast !== null) base = base.filter((b) => b.id !== undo.replacedLast);
  if (base.some((b) => b.id === undo.bank.id) || base.length >= MAX_BANKS) return banks;
  const pos = Math.min(Math.max(0, undo.position), base.length);
  return [...base.slice(0, pos), undo.bank, ...base.slice(pos)];
}

export function reorderBanks(banks: readonly PadBank[], from: number, to: number): readonly PadBank[] {
  const n = banks.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n || from === to) {
    return banks;
  }
  const next = banks.slice();
  const [b] = next.splice(from, 1);
  if (b === undefined) return banks;
  next.splice(to, 0, b);
  return next;
}

// ---------------------------------------------------------------------------
// Pads

export function sliceLabel(slice: PadSlice): string {
  const lane = slice.lane.startsWith("instrument-") ? slice.lane.slice("instrument-".length) : slice.lane;
  return `${lane} ${slice.start.toFixed(2)} s`.slice(0, MAX_PAD_LABEL).trim();
}

function validIndex(i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < PADS_PER_BANK;
}

/** Puts a slice on a Pad. A filled Pad keeps its settings (R4.1); an empty one gets the defaults. */
export function setPadSlice(bank: PadBank, index: number, slice: PadSlice, label?: string): PadBank {
  if (!validIndex(index)) return bank;
  const cur = bank.pads[index] ?? null;
  const l = label !== undefined && validLabel(label.trim()) ? label.trim() : sliceLabel(slice);
  const pad: FilledPad = { slice: { ...slice }, settings: cur === null ? defaultPadSettings() : { ...cur.settings }, label: l };
  return { ...bank, pads: bank.pads.map((p, i) => (i === index ? pad : p)) };
}

export function setPad(bank: PadBank, index: number, pad: Pad): PadBank {
  if (!validIndex(index)) return bank;
  return { ...bank, pads: bank.pads.map((p, i) => (i === index ? pad : p)) };
}

export function clearPad(bank: PadBank, index: number): PadBank {
  return setPad(bank, index, null);
}

/** Changes one setting of a filled Pad, clamped to its range. An empty Pad is unchanged. */
export function setPadSetting<K extends keyof PadSettings>(
  bank: PadBank,
  index: number,
  key: K,
  value: PadSettings[K],
): PadBank {
  const cur = validIndex(index) ? (bank.pads[index] ?? null) : null;
  if (cur === null) return bank;
  let v = value;
  if (key in PAD_RANGES && typeof value === "number") {
    const r = PAD_RANGES[key as PadNumberSetting];
    const n = Math.min(r.max, Math.max(r.min, Number.isFinite(value) ? value : r.min));
    v = (key === "pitch" ? Math.round(n) : n) as PadSettings[K];
  }
  return setPad(bank, index, { ...cur, settings: { ...cur.settings, [key]: v } });
}

export interface FillResult {
  bank: PadBank;
  written: number;
  leftOut: number;
  replaced: number;
}

/** Writes slices to Pads `first`, `first + 1` and so on (R10.1 to R10.4). Kept settings on replaced Pads. */
export function fillFrom(
  bank: PadBank,
  first: number,
  slices: readonly { start: number; end: number }[],
  lane: string,
  /** guest-spirits: the Guest_Ref and a label for each written Pad (index counts from the first slice). */
  guest?: { record: string; label: (i: number) => string },
): FillResult {
  if (!validIndex(first)) return { bank, written: 0, leftOut: slices.length, replaced: 0 };
  let b = bank;
  let written = 0;
  let replaced = 0;
  for (let i = 0; i < slices.length; i++) {
    const at = first + i;
    if (at >= PADS_PER_BANK) break;
    const s = slices[i] as { start: number; end: number };
    if (b.pads[at] !== null) replaced++;
    const slice: PadSlice = guest === undefined ? { lane, start: s.start, end: s.end } : { lane, start: s.start, end: s.end, record: guest.record };
    b = setPadSlice(b, at, slice, guest?.label(i));
    written++;
  }
  return { bank: b, written, leftOut: slices.length - written, replaced };
}

export function filledCount(bank: PadBank): number {
  return bank.pads.filter((p) => p !== null).length;
}
