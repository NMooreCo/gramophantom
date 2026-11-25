// P51: Bank operations keep their invariants (the-program).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  MAX_BANKS,
  PADS_PER_BANK,
  addBank,
  deleteBank,
  duplicateBank,
  renameBank,
  reorderBanks,
  restoreBank,
} from "../../src/app/audio/padBank.js";
import type { BankUndo, PadBank } from "../../src/app/audio/padBank.js";
import { padBank } from "./generators.js";

type Op =
  | { op: "add" }
  | { op: "rename"; at: number; name: string }
  | { op: "duplicate"; at: number }
  | { op: "delete"; at: number; undo: boolean }
  | { op: "reorder"; from: number; to: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.constant({ op: "add" as const }),
  fc.record({ op: fc.constant("rename" as const), at: fc.nat(30), name: fc.string({ maxLength: 30 }) }),
  fc.record({ op: fc.constant("duplicate" as const), at: fc.nat(30) }),
  fc.record({ op: fc.constant("delete" as const), at: fc.nat(30), undo: fc.boolean() }),
  fc.record({ op: fc.constant("reorder" as const), from: fc.nat(30), to: fc.nat(30) }),
);

function check(banks: readonly PadBank[]): void {
  expect(banks.length).toBeGreaterThanOrEqual(1);
  expect(banks.length).toBeLessThanOrEqual(MAX_BANKS);
  expect(new Set(banks.map((b) => b.id)).size).toBe(banks.length);
  for (const b of banks) {
    expect(b.pads).toHaveLength(PADS_PER_BANK);
    expect(b.name).toBe(b.name.trim());
    expect(b.name.length).toBeGreaterThanOrEqual(1);
    expect(b.name.length).toBeLessThanOrEqual(24);
  }
}

describe("P51 bank operations", () => {
  it("P51: any sequence of operations keeps 1..26 banks, unique ids, 16 pads and good names; delete then Undo restores", () => {
    // **Validates: Requirements 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15**
    fc.assert(
      fc.property(padBank("b1"), fc.array(opArb, { maxLength: 40 }), (first, ops) => {
        let banks: readonly PadBank[] = [first];
        let pending: BankUndo | null = null;
        for (const o of ops) {
          const reserved = pending === null ? [] : [pending.bank.id];
          const id = banks[("at" in o ? o.at : 0) % banks.length]?.id ?? "";
          if (o.op === "add") {
            const r = addBank(banks, reserved);
            if (banks.length >= MAX_BANKS) expect(r.ok).toBe(false);
            if (r.ok) banks = r.banks;
          } else if (o.op === "rename") {
            const r = renameBank(banks, id, o.name);
            const t = o.name.trim();
            expect(r.ok).toBe(t.length >= 1 && t.length <= 24);
            if (r.ok) {
              expect(r.banks.find((b) => b.id === id)?.name).toBe(t);
              banks = r.banks;
            }
          } else if (o.op === "duplicate") {
            const r = duplicateBank(banks, id, reserved);
            if (r.ok) {
              const src = banks.find((b) => b.id === id) as PadBank;
              const at = r.banks.findIndex((b) => b.id === r.id);
              expect(r.banks[at - 1]?.id).toBe(id);
              expect(r.banks[at]?.pads).toEqual(src.pads);
              banks = r.banks;
            } else expect(banks.length).toBe(MAX_BANKS);
          } else if (o.op === "delete") {
            const before = banks;
            const r = deleteBank(banks, id, reserved);
            expect(r.undo).not.toBeNull();
            banks = r.banks;
            check(banks);
            if (o.undo && r.undo !== null) {
              banks = restoreBank(banks, r.undo);
              expect(banks).toEqual(before);
              pending = null;
            } else pending = r.undo;
          } else {
            banks = reorderBanks(banks, o.from % banks.length, o.to % banks.length);
          }
          check(banks);
        }
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
