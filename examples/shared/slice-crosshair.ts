import { mat4 } from 'wgpu-matrix';
import type { KilnViewer, ViewerPane } from 'kiln-render';

type XYZ = [number, number, number];
const colors = ['#ff7777', '#65e6a3', '#69baff'];

/** Positions use the same normalized box coordinates as the renderer and share URL. */
export function stepPlane(position: number, count: number, direction: number): number {
  const index = Math.min(count - 1, Math.floor(position * count));
  return (Math.max(0, Math.min(count - 1, index + Math.sign(direction))) + 0.5) / count;
}

/** Project through the pane's actual camera, including pan, zoom and the top view's azimuth. */
export function projectPoint(vp: Float32Array, size: XYZ, position: XYZ): [number, number] | null {
  const x = (position[0] - 0.5) * size[0];
  const y = (position[1] - 0.5) * size[1];
  const z = (position[2] - 0.5) * size[2];
  const component = (i: number) => vp[i]! * x + vp[i + 4]! * y + vp[i + 8]! * z + vp[i + 12]!;
  const w = component(3);
  if (w <= 0 || component(2) < 0 || component(2) > w) return null;
  return [50 * (1 + component(0) / w), 50 * (1 - component(1) / w)];
}

/** One overlay per pane. The renderer remains the sole owner of the linked position. */
export function mountCrosshair(
  viewer: KilnViewer, pane: ViewerPane, view: number, normal: () => number, changed: () => void,
): () => void {
  const { canvas, camera } = pane;
  const overlay = document.createElement('div');
  overlay.className = 'slice-crosshair';
  overlay.setAttribute('aria-hidden', 'true');
  canvas.parentElement!.append(overlay);
  const position = (): XYZ => [viewer.renderer.sliceX, viewer.renderer.sliceY, viewer.renderer.sliceZ];
  const enabled = () => {
    const r = viewer.renderer;
    return pane.mode === 'slice' && [r.showSliceX, r.showSliceY, r.showSliceZ][normal()];
  };
  const move = (point: XYZ) => {
    const r = viewer.renderer;
    [r.sliceX, r.sliceY, r.sliceZ] = point;
    r.markDirty();
    changed();
  };

  let start: [number, number] | null = null;
  canvas.addEventListener('pointerdown', e => {
    start = e.isPrimary && e.button === 0 && !e.shiftKey ? [e.clientX, e.clientY] : null;
  });
  canvas.addEventListener('pointermove', e => {
    if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) start = null;
  });
  canvas.addEventListener('pointercancel', () => { start = null; });
  canvas.addEventListener('pointerup', e => {
    const down = start;
    start = null;
    if (!down || e.shiftKey || !enabled() || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) * canvas.width / rect.width);
    const y = Math.floor((e.clientY - rect.top) * canvas.height / rect.height);
    const axis = normal();
    const hit = viewer.engine.getRenderer(view).slicePlaneVoxel(x, y, axis);
    if (!hit) return;
    const point = position();
    const dims = viewer.metadata.dimensions;
    for (let i = 0; i < 3; i++) {
      if (i !== axis) point[i] = (Math.floor(hit[i]!) + 0.5) / dims[i]!;
    }
    move(point);
  });
  canvas.addEventListener('wheel', e => {
    if (!e.shiftKey || !enabled()) return;
    const delta = e.deltaY || e.deltaX;
    if (!delta) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the camera zooms on an unmodified wheel
    const axis = normal();
    const point = position();
    point[axis] = stepPlane(point[axis]!, viewer.metadata.dimensions[axis]!, delta);
    move(point);
  }, { capture: true, passive: false });

  let previous = '';
  const vp = mat4.create();
  return () => {
    overlay.hidden = !enabled();
    if (overlay.hidden) return;
    const point = position();
    const axis = normal();
    const key = `${camera.version}:${canvas.width}:${canvas.height}:${axis}:${point}`;
    if (key === previous) return;
    previous = key;
    mat4.multiply(camera.getProjectionMatrix(canvas.width / canvas.height), camera.getViewMatrix(), vp);
    const size = viewer.engine.config.normalizedSize;
    const lines: string[] = [];
    for (let i = 0; i < 3; i++) {
      if (i === axis) continue;
      const end: XYZ = [...point];
      end[i] = 0;
      const a = projectPoint(vp, size, end);
      end[i] = 1;
      const b = projectPoint(vp, size, end);
      if (a && b) {
        // Colour each intersection by the other plane's normal (X red, Y green, Z blue).
        lines.push(`<line x1="${a[0]}%" y1="${a[1]}%" x2="${b[0]}%" y2="${b[1]}%" stroke="${colors[3 - i - axis]}"/>`);
      }
    }
    overlay.innerHTML = `<svg width="100%" height="100%">${lines.join('')}</svg>`;
  };
}
