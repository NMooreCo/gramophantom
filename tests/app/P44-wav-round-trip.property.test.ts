// Property 44: WAV writer round-trips and reports its true format.
// Validates: Requirements 11.14
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { writeWav } from "../../src/app/audio/wav";

const SAMPLE_RATE = 48000;
const INFO = { INAM: "Title", IART: "Artist", ICRD: "1925", ICMT: "Comment" };

// Local arbitrary: mono samples in -1..1 (the writer clamps outside that range).
const monoSamples = fc
  .array(
    fc.float({ min: Math.fround(-1), max: Math.fround(1), noNaN: true }),
    { maxLength: 300 },
  )
  .map((xs) => Float32Array.from(xs));

const tag = (b: Uint8Array, at: number): string =>
  String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

describe("P44: WAV writer round-trips and reports its true format", () => {
  it("header sizes match real lengths, format is 48000 Hz 24-bit, samples read back within 1/2^23", () => {
    fc.assert(
      fc.property(monoSamples, (samples) => {
        const bytes = writeWav(samples, SAMPLE_RATE, INFO);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        expect(tag(bytes, 0)).toBe("RIFF");
        expect(tag(bytes, 8)).toBe("WAVE");
        expect(view.getUint32(4, true)).toBe(bytes.length - 8);

        expect(tag(bytes, 12)).toBe("fmt ");
        expect(view.getUint16(20, true)).toBe(1);
        expect(view.getUint16(22, true)).toBe(1);
        expect(view.getUint32(24, true)).toBe(48000);
        expect(view.getUint16(34, true)).toBe(24);

        expect(tag(bytes, 36)).toBe("data");
        const dataLen = view.getUint32(40, true);
        expect(dataLen).toBe(samples.length * 3);
        expect(44 + dataLen).toBeLessThanOrEqual(bytes.length);

        // Walk to the LIST chunk and check its size equals its real length.
        const listAt = 44 + dataLen + (dataLen % 2);
        expect(tag(bytes, listAt)).toBe("LIST");
        expect(listAt + 8 + view.getUint32(listAt + 4, true)).toBe(bytes.length);

        for (let i = 0; i < samples.length; i++) {
          const at = 44 + i * 3;
          let v = bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
          if (v & 0x800000) v -= 0x1000000;
          expect(Math.abs(v / 8388607 - samples[i]!)).toBeLessThanOrEqual(1 / 2 ** 23);
        }
      }),
      { numRuns: 100 },
    );
  });
});
