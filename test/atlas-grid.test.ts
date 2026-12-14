/**
 * Adaptive atlas sizing — the atlas grid shrinks with channel count so total
 * atlas VRAM stays within a budget (prevents 4-channel OOM crashes on
 * shared-memory mobile GPUs), and the chosen size is injected into the shaders.
 */
import { describe, it, expect } from 'vitest';
import { computeAtlasGrid, GRID_SIZE, MAX_GRID_SIZE, MIN_GRID_SIZE } from '../src/core/config.js';
import { buildComputeShader, buildSlicePlanesShader } from '../src/shaders/index.js';

describe('adaptive atlas sizing', () => {
  it('keeps full 660 grid for 1-2 channels (r16float)', () => {
    expect(computeAtlasGrid(1, 2)).toEqual({ gridSize: 10, atlasSize: 660 });
    expect(computeAtlasGrid(2, 2)).toEqual({ gridSize: 10, atlasSize: 660 });
  });
  it('shrinks the grid for 4 channels (r16float)', () => {
    const g = computeAtlasGrid(4, 2);
    expect(g.gridSize).toBeLessThan(GRID_SIZE);
    expect(g.atlasSize).toBe(g.gridSize * 66);
    // total VRAM under the default budget
    expect(4 * g.atlasSize ** 3 * 2).toBeLessThanOrEqual(1_400_000_000);
  });
  it('never exceeds the max grid and respects an explicit budget', () => {
    expect(computeAtlasGrid(1, 2, 100).gridSize).toBe(6); // clamped to MIN
    expect(computeAtlasGrid(1, 2, 1e12).gridSize).toBe(GRID_SIZE); // clamped to MAX
  });
  it('grows past 660³ when the 3D texture limit and the budget allow it', () => {
    // 2048 is WebGPU's default maxTextureDimension3D: floor(2048 / 66) = 31
    expect(computeAtlasGrid(1, 2, 1e12, 2048).gridSize).toBe(31);
    expect(computeAtlasGrid(1, 2, 1e12, 8192).gridSize).toBe(MAX_GRID_SIZE);
    // the default budget gives one 16-bit channel 13³ slots (~1.26 GB)
    const g = computeAtlasGrid(1, 2, undefined, 2048);
    expect(g.gridSize).toBe(13);
    expect(g.atlasSize ** 3 * 2).toBeLessThanOrEqual(1_400_000_000);
  });
  it('never drops below 660³ for a small 3D texture limit, but honours gridLimit', () => {
    expect(computeAtlasGrid(1, 2, 1e12, 256).gridSize).toBe(GRID_SIZE);
    expect(computeAtlasGrid(1, 2, 1e12, 2048, 20).gridSize).toBe(20);
    expect(computeAtlasGrid(1, 2, 1e12, 2048, 2).gridSize).toBe(MIN_GRID_SIZE);
  });
  it('injects the runtime atlas size into the compute + slice shaders', () => {
    expect(buildComputeShader(528)).toContain('ATLAS_SIZE: f32 = 528.0');
    expect(buildSlicePlanesShader(528)).toContain('ATLAS_SIZE: f32 = 528.0');
    expect(buildComputeShader(660)).toContain('ATLAS_SIZE: f32 = 660.0');
  });
});
