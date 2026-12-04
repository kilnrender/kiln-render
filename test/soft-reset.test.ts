import { describe, expect, it, vi } from 'vitest';
import { Renderer, SOFT_RESET_FRAMES } from '../src/core/renderer.js';

function renderer(counts: number[]) {
  const r: any = Object.create(Renderer.prototype);
  const sets = counts.map(accumFrameCount => ({ accumFrameCount }));
  Object.assign(r, {
    enableJitter: true, enableTAA: true,
    scaleSets: new Map(sets.map((set, i) => [i, set])), onDirty: vi.fn(),
  });
  return { r, sets };
}

describe('brick commits and accumulation', () => {
  it('keep at most SOFT_RESET_FRAMES of history', () => {
    const { r, sets } = renderer([64, 2, 0]);
    r.bricksCommitted();
    expect(sets.map(s => s.accumFrameCount)).toEqual([SOFT_RESET_FRAMES, 2, 0]);
    expect(r.onDirty).toHaveBeenCalled();
  });

  it('jitter only while frames accumulate', () => {
    const { r } = renderer([]);
    expect(r.jitterMode).toBe(1);
    r.enableTAA = false;
    expect(r.jitterMode).toBe(0);
    r.enableTAA = true;
    r.enableJitter = false;
    expect(r.jitterMode).toBe(0);
  });
});
