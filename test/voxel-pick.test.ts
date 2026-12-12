import { describe, expect, it, vi } from 'vitest';
import { Array as ZarrArray } from 'zarrita';
import { KilnEngine } from '../src/engine.js';
import { KilnViewer } from '../src/viewer.js';
import { LocalZarrDataProvider } from '../src/data/local-zarr-provider.js';
import { ShardedDataProvider } from '../src/data/sharded-provider.js';
import { v2ToV3ArrayMetadata } from '../src/data/zarr-v2-metadata.js';

describe('source voxel reads', () => {
  it.each([[2, 1, 0], [0, 1, 2]])('reads original float32 by time and selected channels (x axis %i)', async (x, y, z) => {
    const p = new LocalZarrDataProvider({} as FileSystemDirectoryHandle);
    const get = vi.fn(async (key: string) => {
      const values = new Float32Array(8);
      values[2 ** (2 - x)] = key.includes('/1/3/') ? 8193.25 : -1234.125;
      return new Uint8Array(values.buffer);
    });
    const finest = new ZarrArray({ get }, '/0', v2ToV3ArrayMetadata({
      shape: [2, 4, 2, 2, 2], chunks: [1, 1, 2, 2, 2], dtype: '<f4',
      compressor: null, fill_value: 0, order: 'C', dimension_separator: '/',
    }));
    Object.assign(p, { finest, metadata: { sourceChannels: [3, 0] }, lodParams: [{
      timeAxisIdx: 0, timepoint: 1, channelAxisIdx: 1, shapePrefixLength: 2, spatialOrder: [x, y, z],
    }] });
    expect(await p.readVoxel([1, 0, 0])).toEqual([8193.25, -1234.125]);
    expect(get.mock.calls.map(c => c[0])).toEqual(['/0/1/3/0/0/0', '/0/1/0/0/0/0']);
  });

  it('skips the ghost border and bypasses the display format on a brick boundary', async () => {
    const p = new ShardedDataProvider('test');
    const data = new Uint16Array(66 ** 3);
    data[1 + 66 * (64 + 66 * 3)] = 65531;
    const fetchBrick = vi.fn(async () => ({ data }));
    Object.assign(p, { metadata: { brickSize: 64, physicalBrickSize: 66 }, fetchBrick });
    p.setTargetFormat('r16float');
    expect(await p.readVoxel([64, 63, 130])).toEqual([65531]);
    expect(fetchBrick).toHaveBeenCalledWith(0, 1, 0, 2, 'r16unorm');
  });
});

function fixture() {
  const renderer = { pick: vi.fn(async () => new ArrayBuffer(16)) };
  const readVoxel = vi.fn(async () => [33]);
  return Object.assign(Object.create(KilnEngine.prototype), {
    views: [{ renderer }], selectionVersion: 0, dataProvider: { readVoxel },
    labels: { resolvePick: () => ({ voxel: [3.8, 8, 1.5], hits: [] }) },
    metadata: { dimensions: [8, 8, 8], voxelSpacing: [1, 2, 3], spatialUnit: 'mm', numChannels: 1 },
  });
}

describe('voxel picking', () => {
  it('maps CSS coordinates to the correct pane and rejects out-of-bounds points', async () => {
    const canvas = { width: 200, height: 100, getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 50 }) };
    const pickVoxel = vi.fn();
    const viewer = Object.assign(Object.create(KilnViewer.prototype), { panes: [{ canvas }], engine: { pickVoxel } });
    await viewer.pickVoxel(canvas, 36, 44);
    expect(pickVoxel).toHaveBeenCalledWith(52, 48, 1);
    expect(await viewer.pickVoxel(canvas, 110, 20)).toBeNull();
    expect(await viewer.pickVoxel({}, 0, 0)).toBeNull();
    expect(pickVoxel).toHaveBeenCalledTimes(1);
  });

  it('clamps the far face to the last voxel and reports calibrated offsets', async () => {
    const engine = fixture();
    expect(await engine.pickVoxel(4, 2)).toMatchObject({ voxel: [3, 7, 1], physical: [3, 14, 3], values: [33] });
    expect(engine.dataProvider.readVoxel).toHaveBeenCalledWith([3, 7, 1]);
  });

  it('does not fetch data on a miss or after a timepoint change', async () => {
    const engine = fixture();
    const pending = engine.pickVoxel(4, 2);
    engine.selectionVersion++;
    expect(await pending).toBeNull();
    engine.labels.resolvePick = () => ({ voxel: null, hits: [] });
    expect(await engine.pickVoxel(4, 2)).toBeNull();
    expect(engine.dataProvider.readVoxel).not.toHaveBeenCalled();
  });
});
