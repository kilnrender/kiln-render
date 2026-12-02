/**
 * Zarr dataset validation for Kiln Render. Supports OME-NGFF v0.4/v0.5.
 * Shared by dialog pre-validation and provider-level safety-net.
 */

import { open, root } from 'zarrita';
import { TolerantFetchStore } from './tolerant-fetch-store.js';
import { FileSystemStore } from './filesystem-store.js';
import { SUPPORTED_DTYPES } from './value-types.js';
import { ZYX } from './chunk-math.js';
import type { SpatialOrder } from './chunk-math.js';

interface MultiscalesEntry {
  axes?: unknown; // may be string[] (v0.4) or {name,type}[] (v0.5) or absent
  datasets: { path: string }[];
  version?: string;
}

/** Normalised axis descriptor used internally */
export interface NormalizedAxis {
  name: string;
  type: string;
}

/** Normalise axes from OME-NGFF v0.4 (strings) / v0.5 (typed objects) to uniform shape. */
export function normalizeAxes(raw: unknown): NormalizedAxis[] {
  if (!raw || !Array.isArray(raw) || raw.length === 0) {
    return [
      { name: 'z', type: 'space' },
      { name: 'y', type: 'space' },
      { name: 'x', type: 'space' },
    ];
  }
  return raw.map(a => {
    if (typeof a === 'string') {
      // v0.4 string form — infer type from conventional axis name
      const type = a === 't' ? 'time' : a === 'c' ? 'channel' : 'space';
      return { name: a, type };
    }
    const obj = a as { name?: string; type?: string };
    const name = obj.name ?? '';
    const type = obj.type ?? (name === 't' ? 'time' : name === 'c' ? 'channel' : 'space');
    return { name, type };
  });
}

/** The unit shared by all spatial axes (v0.5+ typed axes), or undefined when absent or mixed. */
export function spatialUnit(raw: unknown): string | undefined {
  if (!Array.isArray(raw)) return undefined;
  const axes = normalizeAxes(raw);
  const units = raw
    .filter((_, i) => axes[i]?.type === 'space')
    .map(a => (typeof a === 'object' && a ? (a as { unit?: unknown }).unit : undefined));
  const [first] = units;
  return typeof first === 'string' && first && units.every(u => u === first) ? first : undefined;
}

/**
 * Extract the first multiscales entry from zarr group attrs.
 * Handles both v0.5 layout (attrs.ome.multiscales) and v0.4 (attrs.multiscales).
 */
export function extractMultiscales(attrs: Record<string, unknown>): MultiscalesEntry | null {
  const omeAttr = attrs['ome'] as { multiscales?: MultiscalesEntry[] } | undefined;
  return (
    omeAttr?.multiscales?.[0] ??
    (attrs['multiscales'] as MultiscalesEntry[] | undefined)?.[0] ??
    null
  );
}

/** Assembly reads the volume from the last three array dims; reject layouts that do not match. */
function validateSpatialLayout(axes: NormalizedAxis[], axesProvided: boolean, rank: number): string[] {
  if (rank < 3) return [`The image has ${rank} dimensions; Kiln renders 3D volumes`];
  if (!axesProvided) return [];
  if (axes.length !== rank) return [`Axes metadata lists ${axes.length} axes but the array has ${rank} dimensions`];

  const spatial = axes.map((a, i) => ({ ...a, i })).filter(a => a.type === 'space');
  if (spatial.length === 2) return ['This is a 2D image; Kiln renders 3D volumes with z, y and x axes'];
  if (spatial.length !== 3) return [`Expected 3 spatial axes, found ${spatial.length}`];
  if (spatial.some((a, k) => a.i !== rank - 3 + k)) return ['Spatial axes must be the last three array dimensions (…, z, y, x)'];
  return [];
}

/** Where x, y and z sit within the last three array dimensions, from the axis names.
 *  Unnamed or unrecognised spatial axes are taken as the usual z, y, x. */
export function spatialOrder(axes: NormalizedAxis[], rank: number): SpatialOrder {
  const names = axes.length === rank ? axes.slice(-3).map(a => a.name.toLowerCase()) : [];
  const order = ['x', 'y', 'z'].map(n => names.indexOf(n));
  return order.every(i => i >= 0) ? order as SpatialOrder : ZYX;
}

/**
 * Why a Zarr group without multiscales can't be opened, pointing to what can be:
 * HCS plates and wells hold images one or two levels down.
 */
export function missingMultiscalesReason(attrs: Record<string, unknown> | undefined): string {
  const meta = { ...attrs, ...(attrs?.['ome'] as Record<string, unknown> | undefined) } as {
    plate?: { wells?: { path?: string }[] };
    well?: { images?: { path?: string }[] };
  };
  if (meta.plate) {
    const well = meta.plate.wells?.[0]?.path ?? 'A/1';
    // Fields are listed in the well's own metadata; the well message names one.
    return `This is an HCS plate. Kiln opens single images: add a well to the URL, for example /${well}, then one of its fields`;
  }
  if (meta.well) {
    const field = meta.well.images?.[0]?.path ?? '0';
    return `This is a well of an HCS plate. Kiln opens single images: add a field to the URL, for example /${field}`;
  }
  return 'No OME-NGFF multiscales metadata found';
}

/** A plain reason when opening the dataset root fails because it isn't an image, or null for other errors. */
export function openFailureReason(e: unknown): string | null {
  if (!(e instanceof Error)) return null;
  if (e.name === 'NodeNotFoundError') return 'No Zarr dataset found at this location';
  if (e.message.startsWith('Expected node of kind group, found array')) {
    return 'This is a plain Zarr array without OME-Zarr image metadata';
  }
  return null;
}

/**
 * Validate whether a dataset is supported.
 * Returns a list of human-readable reasons; empty array means fully supported.
 */
export function validateZarrSupport(
  ms: MultiscalesEntry,
  firstArrayShape: number[],
  dtype: string,
): string[] {
  const reasons: string[] = [];
  const axes = normalizeAxes(ms.axes);
  reasons.push(...validateSpatialLayout(axes, Array.isArray(ms.axes) && ms.axes.length > 0, firstArrayShape.length));

  if (ms.version && ms.version !== '0.5') {
    console.warn(`[Kiln] OME-NGFF version "${ms.version}" detected — parsing best-effort`);
  }

  if (!SUPPORTED_DTYPES.includes(dtype)) {
    reasons.push(`Data type "${dtype}" is not supported (only uint8, uint16, int16, or float32)`);
  } else if (dtype === 'float64') {
    console.warn('[Kiln] float64 detected — will be read as float32 (precision loss possible)');
  }

  return reasons;
}

/** Pre-validate a remote zarr URL (metadata only, no volume data fetched). */
export async function preValidateRemoteZarr(url: string): Promise<string[]> {
  const store = new TolerantFetchStore(url.replace(/\/$/, ''));
  let rootGroup;
  try {
    rootGroup = await open(root(store), { kind: 'group' });
  } catch (e) {
    const reason = openFailureReason(e);
    if (reason) return [reason];
    throw e;
  }
  const attrs = rootGroup.attrs as Record<string, unknown>;

  // Try root attrs first; fall back to bioformats2raw sub-group "0"
  let ms = extractMultiscales(attrs);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let group: any = rootGroup;
  if (!ms) {
    try {
      const subGroup = await open(rootGroup.resolve('0'), { kind: 'group' });
      ms = extractMultiscales(subGroup.attrs as Record<string, unknown>);
      if (ms) group = subGroup;
    } catch {
      // sub-group doesn't exist
    }
  }

  if (!ms) {
    return [missingMultiscalesReason(attrs)];
  }

  const firstPath = ms.datasets[0]?.path;
  if (!firstPath) return ['Dataset has no array entries'];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const arr = await open(group.resolve(firstPath), { kind: 'array' }) as any;
  return validateZarrSupport(ms, arr.shape, String(arr.dtype));
}

/**
 * Pre-validate a local zarr directory handle.
 * Same logic as preValidateRemoteZarr but reads from the local filesystem.
 */
export async function preValidateLocalZarr(handle: FileSystemDirectoryHandle): Promise<string[]> {
  const store = new FileSystemStore(handle);
  let rootGroup;
  try {
    rootGroup = await open(root(store), { kind: 'group' });
  } catch (e) {
    const reason = openFailureReason(e);
    if (reason) return [reason];
    throw e;
  }
  const attrs = rootGroup.attrs as Record<string, unknown>;

  // Try root attrs first; fall back to bioformats2raw sub-group "0"
  let ms = extractMultiscales(attrs);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let group: any = rootGroup;
  if (!ms) {
    try {
      const subGroup = await open(rootGroup.resolve('0'), { kind: 'group' });
      ms = extractMultiscales(subGroup.attrs as Record<string, unknown>);
      if (ms) group = subGroup;
    } catch {
      // sub-group doesn't exist
    }
  }

  if (!ms) {
    return [missingMultiscalesReason(attrs)];
  }

  const firstPath = ms.datasets[0]?.path;
  if (!firstPath) return ['Dataset has no array entries'];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const arr = await open(group.resolve(firstPath), { kind: 'array' }) as any;
  return validateZarrSupport(ms, arr.shape, String(arr.dtype));
}
