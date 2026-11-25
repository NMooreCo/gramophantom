// Pure WAV writer: mono, 24-bit PCM, with a RIFF LIST/INFO chunk.
// No I/O, no DOM, no AudioContext. Samples in, bytes out.

export interface WavInfo {
  /** Title (INAM). */
  readonly INAM: string;
  /** Artist (IART). */
  readonly IART: string;
  /** Creation date (ICRD). */
  readonly ICRD: string;
  /** Comment (ICMT). */
  readonly ICMT: string;
}

const BYTES_PER_SAMPLE = 3;
const FULL_SCALE = 8388607; // 2^23 - 1

/** UTF-8 bytes of a string, without TextEncoder (keeps the module dependency-free). */
function utf8(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      // A lone surrogate is not encodable; write U+FFFD instead.
      const c = cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return out;
}

function infoChunk(id: string, text: string): number[] {
  // Text plus a NUL terminator; the stored size excludes the pad byte.
  const body = [...utf8(text), 0];
  const chunk: number[] = [];
  for (let i = 0; i < 4; i++) chunk.push(id.charCodeAt(i));
  const size = body.length;
  chunk.push(size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >>> 24) & 0xff);
  chunk.push(...body);
  if (size % 2 === 1) chunk.push(0);
  return chunk;
}

export function writeWav(
  samples: Float32Array,
  sampleRate: number,
  info: WavInfo,
): Uint8Array {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const dataPad = dataBytes % 2;

  const infoBody: number[] = [
    ...infoChunk("INAM", info.INAM),
    ...infoChunk("IART", info.IART),
    ...infoChunk("ICRD", info.ICRD),
    ...infoChunk("ICMT", info.ICMT),
  ];
  const listSize = 4 + infoBody.length; // "INFO" + sub-chunks (already word-aligned)

  const fmtTotal = 8 + 16;
  const dataTotal = 8 + dataBytes + dataPad;
  const listTotal = 8 + listSize;
  const riffSize = 4 + fmtTotal + dataTotal + listTotal;
  const bytes = new Uint8Array(8 + riffSize);
  const view = new DataView(bytes.buffer);

  const tag = (at: number, s: string): void => {
    for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i);
  };

  let p = 0;
  tag(p, "RIFF");
  view.setUint32(p + 4, riffSize, true);
  tag(p + 8, "WAVE");
  p += 12;

  tag(p, "fmt ");
  view.setUint32(p + 4, 16, true);
  view.setUint16(p + 8, 1, true); // PCM
  view.setUint16(p + 10, 1, true); // mono
  view.setUint32(p + 12, sampleRate, true);
  view.setUint32(p + 16, sampleRate * BYTES_PER_SAMPLE, true); // byte rate
  view.setUint16(p + 20, BYTES_PER_SAMPLE, true); // block align
  view.setUint16(p + 22, 24, true);
  p += fmtTotal;

  tag(p, "data");
  view.setUint32(p + 4, dataBytes, true);
  let q = p + 8;
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i] ?? 0;
    const s = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    const v = Math.round(s * FULL_SCALE);
    const u = v < 0 ? v + 0x1000000 : v;
    bytes[q] = u & 0xff;
    bytes[q + 1] = (u >> 8) & 0xff;
    bytes[q + 2] = (u >> 16) & 0xff;
    q += 3;
  }
  p += dataTotal; // pad byte, if any, is already zero

  tag(p, "LIST");
  view.setUint32(p + 4, listSize, true);
  tag(p + 8, "INFO");
  bytes.set(infoBody, p + 12);

  return bytes;
}

/**
 * Multi-channel variant of `writeWav` (mixing-desk R7.1): same 24-bit PCM, same header layout and same
 * LIST/INFO chunk, with the channels interleaved. One channel gives the same bytes as `writeWav`.
 * Every channel must have the length of the first; a shorter one is read as silence past its end.
 */
export function writeWavChannels(
  channels: readonly Float32Array[],
  sampleRate: number,
  info: WavInfo,
): Uint8Array {
  const count = channels.length;
  if (count < 1 || count > 0xffff) throw new RangeError("writeWavChannels needs between 1 and 65535 channels");
  const frames = channels[0]?.length ?? 0;
  const frameBytes = count * BYTES_PER_SAMPLE;
  const dataBytes = frames * frameBytes;
  const dataPad = dataBytes % 2;

  const infoBody: number[] = [
    ...infoChunk("INAM", info.INAM),
    ...infoChunk("IART", info.IART),
    ...infoChunk("ICRD", info.ICRD),
    ...infoChunk("ICMT", info.ICMT),
  ];
  const listSize = 4 + infoBody.length;

  const fmtTotal = 8 + 16;
  const dataTotal = 8 + dataBytes + dataPad;
  const listTotal = 8 + listSize;
  const riffSize = 4 + fmtTotal + dataTotal + listTotal;
  const bytes = new Uint8Array(8 + riffSize);
  const view = new DataView(bytes.buffer);

  const tag = (at: number, s: string): void => {
    for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i);
  };

  let p = 0;
  tag(p, "RIFF");
  view.setUint32(p + 4, riffSize, true);
  tag(p + 8, "WAVE");
  p += 12;

  tag(p, "fmt ");
  view.setUint32(p + 4, 16, true);
  view.setUint16(p + 8, 1, true); // PCM
  view.setUint16(p + 10, count, true);
  view.setUint32(p + 12, sampleRate, true);
  view.setUint32(p + 16, sampleRate * frameBytes, true); // byte rate
  view.setUint16(p + 20, frameBytes, true); // block align
  view.setUint16(p + 22, 24, true);
  p += fmtTotal;

  tag(p, "data");
  view.setUint32(p + 4, dataBytes, true);
  let q = p + 8;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const raw = channels[c]?.[i] ?? 0;
      const s = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      const v = Math.round(s * FULL_SCALE);
      const u = v < 0 ? v + 0x1000000 : v;
      bytes[q] = u & 0xff;
      bytes[q + 1] = (u >> 8) & 0xff;
      bytes[q + 2] = (u >> 16) & 0xff;
      q += 3;
    }
  }
  p += dataTotal;

  tag(p, "LIST");
  view.setUint32(p + 4, listSize, true);
  tag(p + 8, "INFO");
  bytes.set(infoBody, p + 12);

  return bytes;
}
