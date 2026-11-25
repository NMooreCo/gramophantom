// The Pad_Bank panel's state: the Current_Bank and one single-level bank Undo (the-program R1.6 to
// R1.14), on top of the Project's banks in useProject. Bank deletes, fills and replacements share
// the Undo slot; the Scene Undo and the Take Undo are separate.
import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  MAX_BANKS,
  addBank,
  bankLetter,
  deleteBank,
  duplicateBank,
  renameBank,
  restoreBank,
} from "../../audio/padBank.js";
import type { BankRefusal, PadBank } from "../../audio/padBank.js";
import type { PadRef } from "../../audio/padStepRow.js";
import type { SceneSlot } from "../../audio/sceneModel.js";

export const BANK_LIMIT_MESSAGE = `A project holds ${MAX_BANKS} banks`;
export const BANK_REFUSALS: Record<BankRefusal, string> = {
  "too-many-banks": BANK_LIMIT_MESSAGE,
  "empty-name": "A bank needs a name.",
  "name-too-long": "A bank name can be at most 24 characters.",
  "unknown-bank": "That bank is gone.",
};

export type BankUndoSlot =
  | {
      kind: "delete";
      label: string;
      before: readonly PadBank[];
      cells: readonly { scene: number; step: number; ref: PadRef }[];
    }
  | { kind: "fill"; label: string; before: readonly PadBank[] };

export interface UseBanksInput {
  banks: readonly PadBank[];
  setBanks: Dispatch<SetStateAction<readonly PadBank[]>>;
  scenes: readonly SceneSlot[];
  setScenes: Dispatch<SetStateAction<readonly SceneSlot[]>>;
  announce: (text: string) => void;
}

export interface UseBanks {
  banks: readonly PadBank[];
  current: number;
  currentBank: PadBank;
  select(index: number): void;
  add(): void;
  rename(id: string, name: string): string | null;
  duplicate(id: string): void;
  remove(id: string): void;
  undo: BankUndoSlot | null;
  runUndo(): void;
  /** Replaces one bank and keeps the earlier banks in the Undo slot (fills and replacements). */
  replaceBank(next: PadBank, label: string): void;
  /** Adds a bank at the end and keeps the earlier banks in the Undo slot. Null when 26 exist. */
  appendBank(make: (id: string) => PadBank, label: string): string | null;
  message: string;
}

function bankName(banks: readonly PadBank[], i: number): string {
  const b = banks[i];
  return b === undefined ? "" : `bank ${bankLetter(i)}, ${b.name}`;
}

export function useBanks({ banks, setBanks, scenes, setScenes, announce }: UseBanksInput): UseBanks {
  const [currentRaw, setCurrent] = useState(0);
  const [undo, setUndo] = useState<BankUndoSlot | null>(null);
  const [message, setMessage] = useState("");
  const current = Math.min(Math.max(currentRaw, 0), Math.max(banks.length - 1, 0));
  const live = useRef({ banks, scenes });
  live.current = { banks, scenes };

  const say = useCallback(
    (text: string): void => {
      setMessage(text);
      announce(text);
    },
    [announce],
  );

  const select = useCallback(
    (index: number): void => {
      const b = live.current.banks;
      if (index < 0 || index >= b.length) {
        say(`No bank ${bankLetter(index)}`);
        return;
      }
      setCurrent(index);
      say(`Selected ${bankName(b, index)}`);
    },
    [say],
  );

  const reserved = (): string[] => {
    const u = undo;
    if (u === null) return [];
    return u.before.map((b) => b.id);
  };

  const add = (): void => {
    const r = addBank(live.current.banks, reserved());
    if (!r.ok) {
      say(BANK_REFUSALS[r.reason]);
      return;
    }
    setBanks(r.banks);
    setCurrent(r.banks.length - 1);
    say(`Added ${bankName(r.banks, r.banks.length - 1)}`);
  };

  const rename = (id: string, name: string): string | null => {
    const r = renameBank(live.current.banks, id, name);
    if (!r.ok) {
      say(BANK_REFUSALS[r.reason]);
      return BANK_REFUSALS[r.reason];
    }
    setBanks(r.banks);
    say(`Renamed ${bankName(r.banks, r.banks.findIndex((b) => b.id === id))}`);
    return null;
  };

  const duplicate = (id: string): void => {
    const r = duplicateBank(live.current.banks, id, reserved());
    if (!r.ok) {
      say(BANK_REFUSALS[r.reason]);
      return;
    }
    const at = r.banks.findIndex((b) => b.id === r.id);
    setBanks(r.banks);
    setCurrent(at);
    say(`Duplicated as ${bankName(r.banks, at)}`);
  };

  const remove = (id: string): void => {
    const before = live.current.banks;
    const at = before.findIndex((b) => b.id === id);
    if (at < 0) return;
    const r = deleteBank(before, id, reserved());
    if (r.undo === null) return;
    // The cells that pointed at the bank: they read as empty now and come back with the Undo.
    const cells: { scene: number; step: number; ref: PadRef }[] = [];
    live.current.scenes.forEach((s, si) => {
      s?.padSteps.forEach((c, step) => {
        if (c !== null && c.bank === id) cells.push({ scene: si, step, ref: c });
      });
    });
    setBanks(r.banks);
    setCurrent(Math.min(at, r.banks.length - 1));
    const label = bankName(before, at);
    setUndo({ kind: "delete", label, before, cells });
    say(`Deleted ${label}. Undo is available.`);
  };

  const runUndo = (): void => {
    const u = undo;
    if (u === null) return;
    setUndo(null);
    if (u.kind === "delete") {
      const removed = u.before.find((b) => !live.current.banks.some((x) => x.id === b.id));
      const position = removed === undefined ? 0 : u.before.indexOf(removed);
      const replacedLast = live.current.banks.length === 1 && removed !== undefined && u.before.length === 1 ? (live.current.banks[0]?.id ?? null) : null;
      const restored = removed === undefined ? u.before : restoreBank(live.current.banks, { bank: removed, position, replacedLast });
      setBanks(restored);
      setCurrent(Math.max(0, restored.findIndex((b) => b.id === removed?.id)));
      if (u.cells.length > 0) {
        setScenes((prev) =>
          prev.map((s, si) => {
            if (s === null) return s;
            const mine = u.cells.filter((c) => c.scene === si);
            if (mine.length === 0) return s;
            const row = [...s.padSteps];
            for (const c of mine) if (row[c.step] === null) row[c.step] = c.ref;
            return { ...s, padSteps: row };
          }),
        );
      }
      say(`Restored ${u.label}`);
      return;
    }
    setBanks(u.before);
    say(`Undid ${u.label}`);
  };

  const replaceBank = (next: PadBank, label: string): void => {
    const before = live.current.banks;
    setUndo({ kind: "fill", label, before });
    setBanks(before.map((b) => (b.id === next.id ? next : b)));
  };

  const appendBank = (make: (id: string) => PadBank, label: string): string | null => {
    const before = live.current.banks;
    const r = addBank(before, reserved());
    if (!r.ok) {
      say(BANK_REFUSALS[r.reason]);
      return null;
    }
    const made = make(r.id);
    const next = [...before, made];
    setUndo({ kind: "fill", label, before });
    setBanks(next);
    setCurrent(next.length - 1);
    return r.id;
  };

  const currentBank = banks[current] ?? (banks[0] as PadBank);
  return { banks, current, currentBank, select, add, rename, duplicate, remove, undo, runUndo, replaceBank, appendBank, message };
}
