import { describe, expect, it } from "vitest";
import { stretchOrBuffer } from "../../../src/app/engine/voiceFallback.js";
import type { Voice } from "../../../src/app/engine/stretcher.js";

const voice = (name: string): Voice => ({ name }) as unknown as Voice;

function fakeBuffer(data: Float32Array[]): AudioBuffer {
  return {
    numberOfChannels: data.length,
    getChannelData: (c: number) => data[c],
  } as unknown as AudioBuffer;
}

const ctx = {} as BaseAudioContext;

describe("stretchOrBuffer", () => {
  it("returns the stretch voice when the stretch starts", async () => {
    const stretch = voice("stretch");
    const r = await stretchOrBuffer(
      {
        createStretchVoice: async () => stretch,
        createBufferVoice: () => voice("buffer"),
      },
      ctx,
      fakeBuffer([new Float32Array([1, 2])]),
      1.1,
    );
    expect(r).toEqual({ voice: stretch, kind: "stretch", stretchFailed: false });
  });

  it("falls back to a buffer voice and flags the failure when the stretch throws", async () => {
    const buf = fakeBuffer([new Float32Array([1])]);
    let bufferArg: AudioBuffer | null = null;
    const fallback = voice("buffer");
    const r = await stretchOrBuffer(
      {
        createStretchVoice: () => Promise.reject(new Error("no worklet")),
        createBufferVoice: (_c, b) => {
          bufferArg = b;
          return fallback;
        },
      },
      ctx,
      buf,
      0.9,
    );
    expect(r).toEqual({ voice: fallback, kind: "buffer", stretchFailed: true });
    expect(bufferArg).toBe(buf);
  });

  it("passes copies of the channels and the lock rate", async () => {
    const left = new Float32Array([1, 2, 3]);
    const right = new Float32Array([4, 5, 6]);
    let got: Float32Array[] = [];
    let gotRate = 0;
    await stretchOrBuffer(
      {
        createStretchVoice: async (_c, channels, rate) => {
          got = channels;
          gotRate = rate;
          return voice("stretch");
        },
        createBufferVoice: () => voice("buffer"),
      },
      ctx,
      fakeBuffer([left, right]),
      1.25,
    );
    expect(gotRate).toBe(1.25);
    expect(got).toHaveLength(2);
    expect(got[0]).not.toBe(left);
    expect(got[1]).not.toBe(right);
    expect(Array.from(got[0]!)).toEqual([1, 2, 3]);
  });
});
