import { mat4 } from 'wgpu-matrix';
import { describe, expect, it, vi } from 'vitest';
import { Camera } from '../src/core/camera.js';
import { Renderer } from '../src/core/renderer.js';
import { axisViews } from '../examples/shared/quad-layout.js';
import { projectPoint, stepPlane } from '../examples/shared/slice-crosshair.js';

describe('linked slice coordinates', () => {
  it('steps one index at a time and clamps to the outermost voxel centres', () => {
    expect(stepPlane(0.5, 5, 100)).toBe(0.7);
    expect(stepPlane(0.5, 5, -100)).toBe(0.3);
    expect(stepPlane(0, 5, -1)).toBe(0.1);
    expect(stepPlane(1, 5, 1)).toBe(0.9);
    expect(stepPlane(0.5, 1, 1)).toBe(0.5);
  });

  it.each(['x', '-x', 'y', '-y', 'z', '-z'] as const)('round trips a panned anisotropic point for up=%s', up => {
    const camera = new Camera({ addEventListener: vi.fn() } as unknown as HTMLCanvasElement);
    camera.setUpAxis(up);
    const size: [number, number, number] = [1, 0.65, 0.45];
    const dims = [512, 512, 128];
    const point: [number, number, number] = [0.6, 0.4, 0.7];
    for (const { dir } of axisViews(up)) {
      camera.setOrbitState([0.3, 0.4, 2, 0.05, 0.02, -0.02]);
      camera.lookFrom(dir);
      for (const projection of ['orthographic', 'perspective'] as const) {
        camera.projection = projection;
        const vp = mat4.multiply(camera.getProjectionMatrix(2), camera.getViewMatrix());
        const [x, y] = projectPoint(vp, size, point)!;
        const renderer = Object.assign(Object.create(Renderer.prototype), {
          hasRendered: true, screenWidth: 1000, screenHeight: 500,
          lastCameraPos: camera.position, lastOrthographic: projection === 'orthographic',
          invVPScratch: mat4.inverse(vp), config: { normalizedSize: size, dimensions: dims },
          showSliceX: true, showSliceY: true, showSliceZ: true,
          sliceX: point[0], sliceY: point[1], sliceZ: point[2],
        });
        const axis = dir.findIndex(v => v !== 0);
        const hit = renderer.slicePlaneVoxel(x * 10 - 0.5, y * 5 - 0.5, axis);
        point.forEach((v, i) => expect(hit[i] / dims[i]!).toBeCloseTo(v, 4));
        renderer[['showSliceX', 'showSliceY', 'showSliceZ'][axis]!] = false;
        expect(renderer.slicePlaneVoxel(x * 10 - 0.5, y * 5 - 0.5, axis)).toBeNull();
      }
    }
  });
});
