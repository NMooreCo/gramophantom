import { describe, expect, it } from "vitest";
import {
  readShapeFlag,
  shapeFlagKey,
  writeShapeFlag,
  type StorageLike,
} from "../../../src/app/lib/storageKeys";

function fakeStorage(overrides: Partial<StorageLike> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    ...overrides,
  };
}

const boom = () => {
  throw new Error("blocked");
};

describe("shape flag storage", () => {
  it("uses one fixed key with no record id", () => {
    expect(shapeFlagKey()).toBe("gramophantom.shape.open");
  });

  it("round-trips open and closed; open writes '1', closed removes the key", () => {
    const s = fakeStorage();
    expect(readShapeFlag(s)).toBe(false);
    writeShapeFlag(s, true);
    expect(s.data.get("gramophantom.shape.open")).toBe("1");
    expect(readShapeFlag(s)).toBe(true);
    writeShapeFlag(s, false);
    expect(s.data.has("gramophantom.shape.open")).toBe(false);
    expect(readShapeFlag(s)).toBe(false);
  });

  it("reads closed for any stored value other than '1'", () => {
    const s = fakeStorage();
    s.data.set("gramophantom.shape.open", "true");
    expect(readShapeFlag(s)).toBe(false);
  });

  it("reads closed when storage is null, and writing to null storage does nothing", () => {
    expect(readShapeFlag(null)).toBe(false);
    expect(() => writeShapeFlag(null, true)).not.toThrow();
  });

  it("reads closed when getItem throws", () => {
    expect(readShapeFlag(fakeStorage({ getItem: boom }))).toBe(false);
  });

  it("does not throw when setItem or removeItem throws", () => {
    expect(() => writeShapeFlag(fakeStorage({ setItem: boom }), true)).not.toThrow();
    expect(() => writeShapeFlag(fakeStorage({ removeItem: boom }), false)).not.toThrow();
  });
});
