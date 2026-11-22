// The stretch node must be built with one (unconnected) input. With zero inputs the Signalsmith
// worklet's process() reads `inputs.length` on an undefined `inputs[0]` and throws inside the
// AudioWorklet, which window.onerror never sees.
import { describe, expect, it, vi } from "vitest";

const factory = vi.fn();
vi.mock("signalsmith-stretch", () => ({ default: (...args: unknown[]) => factory(...args) }));

import { createStretchNode, stretchNodeOptions } from "../../../src/app/engine/stretcher";

describe("stretchNodeOptions", () => {
  it("keeps one input and one output with the channel count", () => {
    expect(stretchNodeOptions(2)).toEqual({ numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    expect(stretchNodeOptions(1).outputChannelCount).toEqual([1]);
  });
});

describe("createStretchNode", () => {
  it("asks the factory for a node with an input, then loads the buffers", async () => {
    const node = { addBuffers: vi.fn().mockResolvedValue(8), disconnect: vi.fn() };
    factory.mockResolvedValue(node);
    const ctx = {} as BaseAudioContext;
    const channels = [new Float32Array(4), new Float32Array(4)];
    await createStretchNode(ctx, channels);
    expect(factory).toHaveBeenCalledWith(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    expect(node.addBuffers).toHaveBeenCalledWith(channels);
  });
});
