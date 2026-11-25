import { describe, expect, it } from "vitest";
import { writeWav } from "../../../src/app/audio/wav.js";

const info = { INAM: "Title", IART: "Artist", ICRD: "1925", ICMT: "Note" };
const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.slice(at, at + n));

describe("writeWav", () => {
  const samples = new Float32Array([0, 1, -1, 0.5]);
  const bytes = writeWav(samples, 44100, info);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  it("writes a RIFF/WAVE header whose size matches the byte length", () => {
    expect(ascii(bytes, 0)).toBe("RIFF");
    expect(ascii(bytes, 8)).toBe("WAVE");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
  });

  it("writes a mono 24-bit PCM fmt chunk", () => {
    expect(ascii(bytes, 12)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 3);
    expect(view.getUint16(32, true)).toBe(3);
    expect(view.getUint16(34, true)).toBe(24);
  });

  it("writes known sample bytes", () => {
    expect(ascii(bytes, 36)).toBe("data");
    expect(view.getUint32(40, true)).toBe(12);
    const d = Array.from(bytes.slice(44, 56));
    expect(d).toEqual([
      0x00, 0x00, 0x00, // 0
      0xff, 0xff, 0x7f, // +full scale 8388607
      0x01, 0x00, 0x80, // -8388607
      0x00, 0x00, 0x40, // round(0.5 * 8388607) = 4194304
    ]);
  });

  it("carries INAM, IART, ICRD and ICMT in a LIST/INFO chunk", () => {
    expect(ascii(bytes, 56)).toBe("LIST");
    expect(ascii(bytes, 64)).toBe("INFO");
    const text = ascii(bytes, 0, bytes.length);
    for (const [id, v] of Object.entries(info)) {
      const at = text.indexOf(id, 64);
      expect(at).toBeGreaterThan(0);
      expect(ascii(bytes, at + 8, v.length)).toBe(v);
    }
    expect(view.getUint32(60, true)).toBe(bytes.length - 64);
  });

  it("clamps out-of-range samples and zeroes non-finite ones", () => {
    const b = writeWav(new Float32Array([2, -2, Number.NaN]), 8000, info);
    expect(Array.from(b.slice(44, 53))).toEqual([0xff, 0xff, 0x7f, 0x01, 0x00, 0x80, 0, 0, 0]);
  });

  it("pads an odd data length to a word boundary and keeps the sizes consistent", () => {
    const b = writeWav(new Float32Array([0.25]), 8000, info); // 3 data bytes
    const v = new DataView(b.buffer);
    expect(v.getUint32(40, true)).toBe(3);
    expect(b.length % 2).toBe(0);
    expect(v.getUint32(4, true)).toBe(b.length - 8);
    expect(ascii(b, 48)).toBe("LIST");
  });

  it("encodes non-ASCII info as UTF-8", () => {
    const b = writeWav(new Float32Array(0), 8000, { ...info, IART: "Café" });
    const text = ascii(b, 0, b.length);
    const at = text.indexOf("IART");
    expect(Array.from(b.slice(at + 8, at + 13))).toEqual([0x43, 0x61, 0x66, 0xc3, 0xa9]);
  });
});
