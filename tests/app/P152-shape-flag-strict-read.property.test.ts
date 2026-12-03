import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readShapeFlag, writeShapeFlag, shapeFlagKey } from "../../src/app/lib/storageKeys";

type Store = Parameters<typeof readShapeFlag>[0];

function fakeStorage(init: Record<string, string> = {}) {
  const m = new Map<string, string>(Object.entries(init));
  return {
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  } as unknown as NonNullable<Store>;
}

const notOne = fc.oneof(
  fc.string(),
  fc.string({ unit: "binary" }),
  fc.json(),
  fc.constantFrom("true", "open", " 1", "1 ", "01", "", "0", "false", "1\n", "١"),
).filter((s) => s !== "1");

const opts = { numRuns: 100 };

/**
 * Feature: better-songs, Property 152: The Shape_Flag read is strict
 * **Validates: Requirements 15.11**
 */
describe("P152 Shape_Flag strict read", () => {
  it("any stored value other than exactly \"1\" reads closed", () => {
    fc.assert(
      fc.property(notOne, (v) => {
        expect(readShapeFlag(fakeStorage({ [shapeFlagKey()]: v }))).toBe(false);
      }),
      opts,
    );
  });

  it("\"1\" reads open", () => {
    expect(readShapeFlag(fakeStorage({ [shapeFlagKey()]: "1" }))).toBe(true);
  });

  it("write then read round-trips the boolean", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }), (writes) => {
        const s = fakeStorage();
        for (const w of writes) {
          writeShapeFlag(s, w);
          expect(readShapeFlag(s)).toBe(w);
        }
      }),
      opts,
    );
  });

  it("null storage reads closed and write is a no-op", () => {
    expect(readShapeFlag(null)).toBe(false);
    expect(() => writeShapeFlag(null, true)).not.toThrow();
  });

  it("a throwing getItem reads closed", () => {
    const s = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {},
      removeItem: () => {},
    } as unknown as NonNullable<Store>;
    expect(readShapeFlag(s)).toBe(false);
  });

  it("writes never throw when setItem/removeItem throw", () => {
    const s = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    } as unknown as NonNullable<Store>;
    fc.assert(
      fc.property(fc.boolean(), (open) => {
        expect(() => writeShapeFlag(s, open)).not.toThrow();
      }),
      opts,
    );
  });

  it("values under other keys never affect the read", () => {
    fc.assert(
      fc.property(
        fc.string().filter((k) => k !== shapeFlagKey()),
        fc.oneof(fc.string(), fc.constant("1")),
        (k, v) => {
          expect(readShapeFlag(fakeStorage({ [k]: v }))).toBe(false);
          const s = fakeStorage({ [k]: v, [shapeFlagKey()]: "1" });
          expect(readShapeFlag(s)).toBe(true);
        },
      ),
      opts,
    );
  });
});
