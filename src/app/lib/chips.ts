// Filter chips on the shop floor: one crate at most, any mix of stem chips.

export type StemChip = "voice" | "band" | "instrumental";
export interface ChipState {
  crate: string | null;
  stems: readonly StemChip[];
}
/** `kinds` is the published kinds, or undefined while they are unknown. */
export interface ChipRecord {
  id: string;
  crate: string;
  kinds: readonly string[] | undefined;
}
export type ChipPress =
  | { type: "all" }
  | { type: "crate"; key: string }
  | { type: "stem"; chip: StemChip };

const STEM_ORDER: readonly StemChip[] = ["voice", "band", "instrumental"];

function hasStem(kinds: readonly string[], chip: StemChip): boolean {
  switch (chip) {
    case "voice":
      return kinds.includes("voice");
    case "band":
      return kinds.includes("band");
    case "instrumental":
      return (
        kinds.some((k) => k.startsWith("instrument-")) ||
        (kinds.includes("band") && !kinds.includes("voice"))
      );
  }
}

/** True when the crate matches (or none is pressed) and every pressed stem chip matches. */
export function matchesChips(r: ChipRecord, s: ChipState): boolean {
  if (s.crate !== null && r.crate !== s.crate) return false;
  if (s.stems.length === 0) return true;
  if (r.kinds === undefined || r.kinds.length === 0) return false;
  const kinds = r.kinds;
  return s.stems.every((chip) => hasStem(kinds, chip));
}

export function listRecords(rs: readonly ChipRecord[], s: ChipState): ChipRecord[] {
  return rs.filter((r) => matchesChips(r, s));
}

/** "All" is pressed exactly when no other chip is. */
export function allPressed(s: ChipState): boolean {
  return s.crate === null && s.stems.length === 0;
}

export function pressChip(s: ChipState, chip: ChipPress): ChipState {
  switch (chip.type) {
    case "all":
      return { crate: null, stems: [] };
    case "crate":
      return { crate: s.crate === chip.key ? null : chip.key, stems: s.stems };
    case "stem": {
      const next = s.stems.includes(chip.chip)
        ? s.stems.filter((c) => c !== chip.chip)
        : STEM_ORDER.filter((c) => c === chip.chip || s.stems.includes(c));
      return { crate: s.crate, stems: next };
    }
  }
}
