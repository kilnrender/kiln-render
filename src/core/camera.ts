/** Arcball camera — mouse (orbit/pan/wheel) and touch (orbit/pinch/pan). */

import { mat4 } from 'wgpu-matrix';
import type { ViewParams } from './view.js';

export type UpAxis = 'x' | 'y' | 'z' | '-x' | '-y' | '-z';
export type Projection = 'perspective' | 'orthographic';

// Orbit distance clamp (normalized units), shared by mouse wheel and touch pinch
// so the two paths can't drift — mobile must zoom in as close as desktop.
const MIN_DISTANCE = 0.1;
const MAX_DISTANCE = 10;

// Orthographic near plane, behind the eye: zooming in never clips the volume
const ORTHO_NEAR = -10;

export class Camera {
  position: Float32Array;

  /** Vertical field of view in radians. */
  readonly fovY = Math.PI / 4;

  private target: [number, number, number] = [0, 0, 0];  // Pan target
  private distance = 3.0;  // Distance from target in normalized units
  private rotationX = 0.3;
  private rotationY = 3.5;
  private isDragging = false;
  private isPanning = false;
  private lastInteractionTime = 0;
  private lastX = 0;
  private lastY = 0;

  private readonly viewScratch = new Float32Array(16);
  private readonly projScratch = new Float32Array(16);

  // Touch state tracking
  private activeTouches: Map<number, { x: number; y: number }> = new Map();
  private lastPinchDistance = 0;
  private lastTouchCenter = { x: 0, y: 0 };
  private isTouchPanning = false;

  // Up vector configuration
  private upAxis: UpAxis = '-y';
  private upVector: [number, number, number] = [0, -1, 0];

  // Clamp away from poles to avoid degenerate view matrix
  private poleEpsilon = 0.001;

  // monotonic counter to capture state changes
  private version_ = 0;

  // Free rotation. The turntable orbit is two angles, with the elevation clamped just short of the
  // poles, so the model can't be turned over the top or rolled. In free mode the view is two orthonormal vectors instead, `back` (from the target to the eye) and `up` (screen
  // up): dragging rotates them about the screen's own axes, so there are no poles and no gimbal lock.
  // Shift + drag rolls about the view axis. With freeRotation = false the turntable behaviour (and its
  // angles, which drive the view again) is back. rotationX / rotationY are kept in step either way, so
  // getOrbitState() still describes where the camera is.
  private freeRotation = true;
  private back: [number, number, number] = [0, 0, 1];
  private up: [number, number, number] = [0, 1, 0];

  get version(): number {
    return this.version_;
  }

  private projection_: Projection = 'perspective';

  /**
   * Perspective (default) or orthographic. Orthographic keeps the perspective view's framing
   * at the target, so switching keeps the volume's size; zooming then changes the view height.
   */
  get projection(): Projection {
    return this.projection_;
  }

  set projection(value: Projection) {
    if (value === this.projection_) return;
    this.projection_ = value;
    this.version_++;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.position = new Float32Array(3);
    this.orientationFromAngles();
    this.updatePosition();

    // Disable context menu on right-click
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('mousedown', (e) => {
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      if (e.button === 0) {
        this.isDragging = true;  // Left click: orbit
      } else if (e.button === 2) {
        this.isPanning = true;   // Right click: pan
      }
    });

    canvas.addEventListener('mousemove', (e) => {
      if (!this.isDragging && !this.isPanning) return;

      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.isDragging) {
        this.applyOrbit(dx, dy, e.shiftKey);
      } else if (this.isPanning) {
        this.applyPan(dx, dy);
      }

      this.lastInteractionTime = performance.now();
      this.updatePosition();
    });

    canvas.addEventListener('mouseup', () => {
      this.isDragging = false;
      this.isPanning = false;
    });
    canvas.addEventListener('mouseleave', () => {
      this.isDragging = false;
      this.isPanning = false;
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.distance *= 1 + e.deltaY * 0.001;
      this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this.distance));
      this.lastInteractionTime = performance.now();
      this.updatePosition();
    }, { passive: false });

    // Touch controls
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();

      // Update active touches map
      for (const touch of Array.from(e.changedTouches)) {
        this.activeTouches.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
      }

      if (e.touches.length === 1) {
        // Single finger: start orbit
        const touch = e.touches[0]!;
        this.lastX = touch.clientX;
        this.lastY = touch.clientY;
        this.isDragging = true;
        this.isTouchPanning = false;
      } else if (e.touches.length === 2) {
        // Two fingers: initialize pinch/pan state
        const t1 = e.touches[0]!;
        const t2 = e.touches[1]!;
        this.lastPinchDistance = this.getTouchDistance(t1, t2);
        this.lastTouchCenter = this.getTouchCenter(t1, t2);
        this.isDragging = false;
        this.isTouchPanning = true;
      }
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();

      // Update positions in map
      for (const touch of Array.from(e.changedTouches)) {
        if (this.activeTouches.has(touch.identifier)) {
          this.activeTouches.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
        }
      }

      if (e.touches.length === 1 && this.isDragging) {
        // Single finger orbit
        const touch = e.touches[0]!;
        const dx = touch.clientX - this.lastX;
        const dy = touch.clientY - this.lastY;
        this.lastX = touch.clientX;
        this.lastY = touch.clientY;

        this.applyOrbit(dx, dy);

        this.lastInteractionTime = performance.now();
        this.updatePosition();

      } else if (e.touches.length === 2 && this.isTouchPanning) {
        const t1 = e.touches[0]!;
        const t2 = e.touches[1]!;

        // Pinch zoom
        const currentDistance = this.getTouchDistance(t1, t2);
        if (this.lastPinchDistance > 0) {
          const pinchRatio = this.lastPinchDistance / currentDistance;
          this.distance *= pinchRatio;
          this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this.distance));
        }
        this.lastPinchDistance = currentDistance;

        // Two-finger pan
        const currentCenter = this.getTouchCenter(t1, t2);
        const dx = currentCenter.x - this.lastTouchCenter.x;
        const dy = currentCenter.y - this.lastTouchCenter.y;

        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          this.applyPan(dx, dy);
        }
        this.lastTouchCenter = currentCenter;

        this.lastInteractionTime = performance.now();
        this.updatePosition();
      }
    }, { passive: false });

    const handleTouchEnd = (e: TouchEvent) => {
      e.preventDefault();

      // Remove ended touches from map
      for (const touch of Array.from(e.changedTouches)) {
        this.activeTouches.delete(touch.identifier);
      }

      // Handle transition from 2 fingers to 1 finger
      if (e.touches.length === 1) {
        const touch = e.touches[0]!;
        this.lastX = touch.clientX;
        this.lastY = touch.clientY;
        this.isDragging = true;
        this.isTouchPanning = false;
        this.lastPinchDistance = 0;
      } else if (e.touches.length === 0) {
        // All fingers lifted: reset all state
        this.isDragging = false;
        this.isPanning = false;
        this.isTouchPanning = false;
        this.lastPinchDistance = 0;
        this.activeTouches.clear();
      }
    };

    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', handleTouchEnd, { passive: false });
  }

  /** When false, dragging pans instead of orbiting, e.g. for fixed front, side and top views. */
  orbitEnabled = true;

  private applyOrbit(dx: number, dy: number, roll = false): void {
    if (!this.orbitEnabled) {
      this.applyPan(dx, dy);
      return;
    }
    if (this.freeRotation) {
      this.rotateFree(dx, dy, roll);
      return;
    }
    // The azimuth always increases towards the screen's right for a positive up axis and towards its left for a negative one,
    // so dragging right must lower it for +x/+y/+z and raise it for -x/-y/-z.
    const hSign = this.upAxis.startsWith('-') ? 1 : -1;
    this.rotationY += hSign * dx * 0.01;
    this.rotationX += dy * 0.01;
    this.rotationX = Math.max(-Math.PI / 2 + this.poleEpsilon, Math.min(Math.PI / 2 - this.poleEpsilon, this.rotationX));
  }

  private applyPan(dx: number, dy: number): void {
    const panSpeed = this.distance * 0.002;
    const { right, up } = this.getScreenSpaceVectors();
    this.target[0] -= (dx * right[0]! - dy * up[0]!) * panSpeed;
    this.target[1] -= (dx * right[1]! - dy * up[1]!) * panSpeed;
    this.target[2] -= (dx * right[2]! - dy * up[2]!) * panSpeed;
  }

  /** Calculate distance between two touch points */
  private getTouchDistance(t1: Touch, t2: Touch): number {
    const dx = t2.clientX - t1.clientX;
    const dy = t2.clientY - t1.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Calculate midpoint between two touch points */
  private getTouchCenter(t1: Touch, t2: Touch): { x: number; y: number } {
    return {
      x: (t1.clientX + t2.clientX) / 2,
      y: (t1.clientY + t2.clientY) / 2,
    };
  }

  /** The (back, up) pair the turntable angles describe, without touching any state. */
  private turntableBasis(
    rotationX = this.rotationX, rotationY = this.rotationY,
  ): { back: [number, number, number]; up: [number, number, number] | null } {
    const cosX = Math.cos(rotationX), sinX = Math.sin(rotationX);
    const cosY = Math.cos(rotationY), sinY = Math.sin(rotationY);
    const sign = this.upAxis.startsWith('-') ? -1 : 1;
    const back = ({
      x: [sign * sinX, cosY * cosX, sinY * cosX],
      y: [sinY * cosX, sign * sinX, cosY * cosX],
      z: [cosY * cosX, sinY * cosX, sign * sinX],
    } as const)[this.upAxis.replace('-', '') as 'x' | 'y' | 'z'];
    return { back: [back[0], back[1], back[2]], up: Camera.orthogonalTo(this.upVector, back) };
  }

  /** `v` with its component along the unit vector `n` removed, normalised. */
  private static orthogonalTo(
    v: readonly number[], n: readonly number[],
  ): [number, number, number] | null {
    const d = v[0]! * n[0]! + v[1]! * n[1]! + v[2]! * n[2]!;
    const w = [v[0]! - n[0]! * d, v[1]! - n[1]! * d, v[2]! - n[2]! * d] as const;
    const len = Math.hypot(w[0], w[1], w[2]);
    return len > 1e-9 ? [w[0] / len, w[1] / len, w[2] / len] : null;
  }

  /** Rotates `v` about the unit axis `k` by `angle` (Rodrigues' formula). */
  private static rotateAbout(
    v: readonly number[], k: readonly number[], angle: number,
  ): [number, number, number] {
    const c = Math.cos(angle), s = Math.sin(angle);
    const d = (k[0]! * v[0]! + k[1]! * v[1]! + k[2]! * v[2]!) * (1 - c);
    return [
      v[0]! * c + (k[1]! * v[2]! - k[2]! * v[1]!) * s + k[0]! * d,
      v[1]! * c + (k[2]! * v[0]! - k[0]! * v[2]!) * s + k[1]! * d,
      v[2]! * c + (k[0]! * v[1]! - k[1]! * v[0]!) * s + k[2]! * d,
    ];
  }

  /** Makes (back, up) follow the turntable angles. */
  private orientationFromAngles(): void {
    const { back, up } = this.turntableBasis();
    this.back = back;
    this.up = up ?? this.up;
  }

  /** Makes the turntable angles follow (back, up): the elevation and azimuth of the eye. */
  private anglesFromOrientation(): void {
    const [x, y, z] = this.back;
    const sign = this.upAxis.startsWith('-') ? -1 : 1;
    const [along, hc, hs] = ({ x: [x, y, z], y: [y, z, x], z: [z, x, y] } as const)[
      this.upAxis.replace('-', '') as 'x' | 'y' | 'z'
    ];
    const limit = Math.PI / 2 - this.poleEpsilon;
    this.rotationX = Math.max(-limit, Math.min(limit, Math.asin(Math.max(-1, Math.min(1, along * sign)))));
    if (Math.hypot(hc, hs) > 1e-6) this.rotationY = Math.atan2(hs, hc);
  }

  /**
   * Free rotation. A horizontal drag turns the model about the screen's vertical axis, a vertical drag
   * about its horizontal axis (the model follows the pointer, as with the turntable), and with `roll`
   * a horizontal drag turns it clockwise / counter-clockwise about the view axis.
   */
  private rotateFree(dx: number, dy: number, roll: boolean): void {
    let { back, up } = this;
    if (roll) {
      up = Camera.rotateAbout(up, back, dx * 0.01);
    } else {
      back = Camera.rotateAbout(back, up, -dx * 0.01);
      const right: [number, number, number] = [
        up[1] * back[2] - up[2] * back[1],
        up[2] * back[0] - up[0] * back[2],
        up[0] * back[1] - up[1] * back[0],
      ];
      back = Camera.rotateAbout(back, right, -dy * 0.01);
      up = Camera.rotateAbout(up, right, -dy * 0.01);
    }
    // Rotations accumulate rounding errors: keep the pair unit length and perpendicular
    const bl = Math.hypot(back[0], back[1], back[2]);
    back = [back[0] / bl, back[1] / bl, back[2] / bl];
    this.back = back;
    this.up = Camera.orthogonalTo(up, back) ?? this.up;
    this.anglesFromOrientation();
  }

  /** Switches between free rotation and the turntable. Back on the turntable the view is levelled (no roll). */
  setFreeRotation(enabled: boolean): void {
    enabled = !!enabled;
    if (enabled === this.freeRotation) return;
    if (!enabled) this.anglesFromOrientation();
    this.freeRotation = enabled;
    this.updatePosition();
  }

  isFreeRotation(): boolean {
    return this.freeRotation;
  }

  private updatePosition() {
    this.version_++;
    if (this.freeRotation) {
      for (let i = 0; i < 3; i++) this.position[i] = this.target[i]! + this.back[i]! * this.distance;
      return;
    }
    this.orientationFromAngles();
    const cosX = Math.cos(this.rotationX);
    const sinX = Math.sin(this.rotationX);
    const cosY = Math.cos(this.rotationY);
    const sinY = Math.sin(this.rotationY);

    // Determine sign for negative axes
    const sign = this.upAxis.startsWith('-') ? -1 : 1;
    const baseAxis = this.upAxis.replace('-', '') as 'x' | 'y' | 'z';

    // Orbit around target based on up axis
    // The "horizontal" rotation is around the up axis
    // The "vertical" rotation tilts toward/away from up
    switch (baseAxis) {
      case 'x':
        // X is up: orbit in YZ plane, tilt toward X
        this.position[0] = this.target[0] + sign * sinX * this.distance;
        this.position[1] = this.target[1] + cosY * cosX * this.distance;
        this.position[2] = this.target[2] + sinY * cosX * this.distance;
        break;
      case 'y':
        // Y is up (default): orbit in XZ plane, tilt toward Y
        this.position[0] = this.target[0] + sinY * cosX * this.distance;
        this.position[1] = this.target[1] + sign * sinX * this.distance;
        this.position[2] = this.target[2] + cosY * cosX * this.distance;
        break;
      case 'z':
        // Z is up: orbit in XY plane, tilt toward Z
        this.position[0] = this.target[0] + cosY * cosX * this.distance;
        this.position[1] = this.target[1] + sinY * cosX * this.distance;
        this.position[2] = this.target[2] + sign * sinX * this.distance;
        break;
    }
  }

  /** Get screen-space right and up vectors from view matrix for panning */
  private getScreenSpaceVectors(): { right: [number, number, number]; up: [number, number, number] } {
    const viewMatrix = this.getViewMatrix();
    // View matrix columns (column-major order): right is column 0, up is column 1
    return {
      right: [viewMatrix[0]!, viewMatrix[4]!, viewMatrix[8]!],
      up: [viewMatrix[1]!, viewMatrix[5]!, viewMatrix[9]!],
    };
  }

  /**
   * Set the up axis for camera orientation
   * Supports positive and negative axes: 'x', 'y', 'z', '-x', '-y', '-z'
   */
  setUpAxis(axis: UpAxis): void {
    this.upAxis = axis;
    switch (axis) {
      case 'x':
        this.upVector = [1, 0, 0];
        break;
      case '-x':
        this.upVector = [-1, 0, 0];
        break;
      case 'y':
        this.upVector = [0, 1, 0];
        break;
      case '-y':
        this.upVector = [0, -1, 0];
        break;
      case 'z':
        this.upVector = [0, 0, 1];
        break;
      case '-z':
        this.upVector = [0, 0, -1];
        break;
    }
    // Reset rotation and pan to sensible defaults for the new up axis
    this.rotationX = 0.3;
    this.rotationY = 0.4;
    this.target = [0, 0, 0];
    this.orientationFromAngles();
    this.updatePosition();
  }

  /** Orbit to view the target from world direction `dir`; distance and pan are kept. */
  lookFrom(dir: [number, number, number]): void {
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len === 0) return;
    const [x, y, z] = [dir[0] / len, dir[1] / len, dir[2] / len];
    if (this.freeRotation) {
      // Look from `dir`, keeping the current screen up as far as it fits (else the up axis)
      this.back = [x, y, z];
      this.up = Camera.orthogonalTo(this.up, this.back)
        ?? Camera.orthogonalTo(this.upVector, this.back)
        ?? Camera.orthogonalTo([0, 1, 0], this.back)
        ?? [1, 0, 0];
      this.anglesFromOrientation();
      this.updatePosition();
      return;
    }
    const sign = this.upAxis.startsWith('-') ? -1 : 1;
    // Inverse of updatePosition(): (along-up, horizontal cos, horizontal sin) per up axis
    const [up, hc, hs] = ({ x: [x, y, z], y: [y, z, x], z: [z, x, y] } as const)[
      this.upAxis.replace('-', '') as 'x' | 'y' | 'z'
    ];
    // Along-up views stop just short of the pole and keep the current azimuth
    const limit = Math.PI / 2 - this.poleEpsilon;
    this.rotationX = Math.max(-limit, Math.min(limit, Math.asin(Math.max(-1, Math.min(1, up * sign)))));
    if (Math.hypot(hc, hs) > 1e-6) this.rotationY = Math.atan2(hs, hc);
    this.updatePosition();
  }

  /** Reset pan to center on origin */
  resetPan(): void {
    this.target = [0, 0, 0];
    this.updatePosition();
  }

  getUpAxis(): UpAxis {
    return this.upAxis;
  }

  /** Get orbital state: [rotationX, rotationY, distance, targetX, targetY, targetZ] */
  getOrbitState(): [number, number, number, number, number, number] {
    return [this.rotationX, this.rotationY, this.distance, this.target[0], this.target[1], this.target[2]];
  }

  /**
   * Like getOrbitState(), plus the exact orientation, [..., backX, backY, backZ, upX, upY, upZ], when the
   * turntable angles cannot describe it (the view is rolled or was turned over a pole). Used for share links.
   */
  getFullOrbitState(): [number, number, number, number, number, number] | [number, number, number, number, number, number, number, number, number, number, number, number] {
    const state = this.getOrbitState();
    const ref = this.turntableBasis();
    const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const sameAsTurntable = ref.up && dot(this.back, ref.back) > 1 - 1e-9 && dot(this.up, ref.up) > 1 - 1e-9;
    return sameAsTurntable ? state : [...state, ...this.back, ...this.up] as [number, number, number, number, number, number, number, number, number, number, number, number];
  }

  /**
   * Set orbital state: [rotationX, rotationY, distance], [rotationX, rotationY, distance, targetX, targetY, targetZ],
   * or the 12 numbers of getFullOrbitState() (which switch to free rotation, as the turntable cannot show them).
   */
  setOrbitState(state: readonly number[]): void {
    this.rotationX = state[0]!;
    this.rotationY = state[1]!;
    this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, state[2]!));
    if (state.length >= 6) {
      this.target = [state[3]!, state[4]!, state[5]!];
    }
    this.orientationFromAngles();
    if (state.length === 12) {
      const back = state.slice(6, 9);
      const bl = Math.hypot(back[0]!, back[1]!, back[2]!);
      const unitBack: [number, number, number] | null = bl > 1e-9 ? [back[0]! / bl, back[1]! / bl, back[2]! / bl] : null;
      const up = unitBack ? Camera.orthogonalTo(state.slice(9, 12), unitBack) : null;
      if (unitBack && up) {
        this.back = unitBack;
        this.up = up;
        this.freeRotation = true;
        this.anglesFromOrientation();
      }
    }
    this.updatePosition();
  }

   isInteracting(): boolean {
    return this.isDragging || this.isPanning || this.isTouchPanning
      || performance.now() - this.lastInteractionTime < 200;
  }

  getViewMatrix(): Float32Array {
    return mat4.lookAt(this.position, this.target, this.up, this.viewScratch) as Float32Array;
  }

  getProjectionMatrix(aspect: number): Float32Array {
    if (this.projection_ === 'perspective') {
      return mat4.perspective(this.fovY, aspect, 0.01, 100, this.projScratch) as Float32Array;
    }
    // Half the height the perspective view shows at the target
    const h = this.distance * Math.tan(this.fovY / 2);
    return mat4.ortho(-h * aspect, h * aspect, -h, h, ORTHO_NEAR, 100, this.projScratch) as Float32Array;
  }

  /** Snapshot for the engine: matrices, position and interaction state for a viewport. */
  getViewParams(width: number, height: number): ViewParams {
    return {
      position: this.position,
      view: this.getViewMatrix(),
      proj: this.getProjectionMatrix(width / height),
      fovY: this.fovY,
      width,
      height,
      interacting: this.isInteracting(),
    };
  }
}

/** Frustum planes for culling. Each plane [a,b,c,d]: normal points inward. */
export type FrustumPlanes = {
  left: [number, number, number, number];
  right: [number, number, number, number];
  bottom: [number, number, number, number];
  top: [number, number, number, number];
  near: [number, number, number, number];
  far: [number, number, number, number];
};

/**
 * Extract frustum planes from a view-projection matrix.
 * Uses Gribb/Hartmann method.
 */
export function extractFrustumPlanes(viewProj: Float32Array): FrustumPlanes {
  const normalizePlane = (p: [number, number, number, number]): [number, number, number, number] => {
    const len = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
    return [p[0] / len, p[1] / len, p[2] / len, p[3] / len];
  };

  // Left: row3 + row0
  const left: [number, number, number, number] = [
    viewProj[3]! + viewProj[0]!,
    viewProj[7]! + viewProj[4]!,
    viewProj[11]! + viewProj[8]!,
    viewProj[15]! + viewProj[12]!,
  ];

  // Right: row3 - row0
  const right: [number, number, number, number] = [
    viewProj[3]! - viewProj[0]!,
    viewProj[7]! - viewProj[4]!,
    viewProj[11]! - viewProj[8]!,
    viewProj[15]! - viewProj[12]!,
  ];

  // Bottom: row3 + row1
  const bottom: [number, number, number, number] = [
    viewProj[3]! + viewProj[1]!,
    viewProj[7]! + viewProj[5]!,
    viewProj[11]! + viewProj[9]!,
    viewProj[15]! + viewProj[13]!,
  ];

  // Top: row3 - row1
  const top: [number, number, number, number] = [
    viewProj[3]! - viewProj[1]!,
    viewProj[7]! - viewProj[5]!,
    viewProj[11]! - viewProj[9]!,
    viewProj[15]! - viewProj[13]!,
  ];

  // Near: row3 + row2
  const near: [number, number, number, number] = [
    viewProj[3]! + viewProj[2]!,
    viewProj[7]! + viewProj[6]!,
    viewProj[11]! + viewProj[10]!,
    viewProj[15]! + viewProj[14]!,
  ];

  // Far: row3 - row2
  const far: [number, number, number, number] = [
    viewProj[3]! - viewProj[2]!,
    viewProj[7]! - viewProj[6]!,
    viewProj[11]! - viewProj[10]!,
    viewProj[15]! - viewProj[14]!,
  ];

  return {
    left: normalizePlane(left),
    right: normalizePlane(right),
    bottom: normalizePlane(bottom),
    top: normalizePlane(top),
    near: normalizePlane(near),
    far: normalizePlane(far),
  };
}

/**
 * Test if an AABB intersects or is inside the frustum.
 * Returns true if any part of the box is visible.
 */
export function isAABBInFrustum(
  min: [number, number, number],
  max: [number, number, number],
  frustum: FrustumPlanes
): boolean {
  const planes = [frustum.left, frustum.right, frustum.bottom, frustum.top, frustum.near, frustum.far];

  for (const plane of planes) {
    // Find the positive vertex (furthest along plane normal)
    const px = plane[0] >= 0 ? max[0] : min[0];
    const py = plane[1] >= 0 ? max[1] : min[1];
    const pz = plane[2] >= 0 ? max[2] : min[2];

    // If positive vertex is outside, box is completely outside
    if (plane[0] * px + plane[1] * py + plane[2] * pz + plane[3] < 0) {
      return false;
    }
  }

  return true;
}

