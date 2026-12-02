import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../../src/app/audio/loudness', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/app/audio/loudness')>();
  return { ...actual, beatEnergies: vi.fn(actual.beatEnergies) };
});

import { beatEnergies } from '../../../src/app/audio/loudness';
import { measureLoudness } from '../../../src/app/engine/laneLoudness';

function fakeBuffer(): AudioBuffer {
  const data = new Float32Array(8000).map((_, i) => Math.sin(i / 10) * 0.5);
  return { sampleRate: 8000, getChannelData: () => data } as unknown as AudioBuffer;
}

describe('measureLoudness', () => {
  beforeEach(() => {
    vi.mocked(beatEnergies).mockClear();
  });

  it('measures once for the same buffer and beats', () => {
    const buf = fakeBuffer();
    const beats = [0, 0.25, 0.5, 0.75];
    const a = measureLoudness(buf, beats);
    const b = measureLoudness(buf, [...beats]);
    expect(b).toEqual(a);
    expect(beatEnergies).toHaveBeenCalledTimes(1);
  });

  it('re-measures when the beats differ', () => {
    const buf = fakeBuffer();
    measureLoudness(buf, [0, 0.25, 0.5]);
    measureLoudness(buf, [0, 0.3, 0.6]);
    expect(beatEnergies).toHaveBeenCalledTimes(2);
  });
});
