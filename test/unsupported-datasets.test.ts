/**
 * Datasets Kiln can't open as a volume fail with a plain reason that says what the URL points to
 * and, for HCS plates and wells, where the images are.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ZarrDataProvider } from '../src/data/zarr-provider.js';
import { TolerantFetchStore } from '../src/data/tolerant-fetch-store.js';
import { validateZarrSupport } from '../src/data/zarr-validator.js';

const BASE = 'https://example.org/data.zarr';

function serve(files: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = files[String(url).slice(BASE.length)];
    return body === undefined ? new Response(null, { status: 404 }) : new Response(JSON.stringify(body), { status: 200 });
  }));
}

const openError = () => new ZarrDataProvider(BASE).initialize().then(() => '', (e: Error) => e.message);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('unsupported datasets', () => {
  it('points from an HCS plate to its first well', async () => {
    serve({ '/zarr.json': { zarr_format: 3, node_type: 'group', attributes: { ome: { version: '0.5', plate: { wells: [{ path: 'B/3' }] } } } } });
    expect(await openError()).toBe('This is an HCS plate. Kiln opens single images: add a well to the URL, for example /B/3, then one of its fields');
  });

  it('points from a well to its first field', async () => {
    serve({ '/.zgroup': { zarr_format: 2 }, '/.zattrs': { well: { images: [{ path: '1' }] } } });
    expect(await openError()).toBe('This is a well of an HCS plate. Kiln opens single images: add a field to the URL, for example /1');
  });

  it('says when nothing is there', async () => {
    serve({});
    expect(await openError()).toBe('No Zarr dataset found at this location');
  });

  it('says when the URL is a plain array', async () => {
    serve({
      '/zarr.json': {
        zarr_format: 3, node_type: 'array', shape: [64, 64, 64], data_type: 'uint8', fill_value: 0,
        chunk_grid: { name: 'regular', configuration: { chunk_shape: [64, 64, 64] } },
        chunk_key_encoding: { name: 'default', configuration: { separator: '/' } }, codecs: [{ name: 'bytes' }],
      },
    });
    expect(await openError()).toBe('This is a plain Zarr array without OME-Zarr image metadata');
  });

  it('calls 2D images 2D', () => {
    const axes = (...names: string[]) => names.map(name => ({ name, type: name === 'c' ? 'channel' : 'space' }));
    expect(validateZarrSupport({ axes: axes('c', 'y', 'x'), datasets: [] }, [3, 512, 512], 'uint8'))
      .toEqual(['This is a 2D image; Kiln renders 3D volumes with z, y and x axes']);
    expect(validateZarrSupport({ axes: axes('y', 'x'), datasets: [] }, [512, 512], 'uint8'))
      .toEqual(['The image has 2 dimensions; Kiln renders 3D volumes']);
  });

  it('names the URL, without its query, and CORS when the server can\'t be reached', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    const result = new TolerantFetchStore(`${BASE}?sig=secret`).get('/zarr.json').then(() => '', (e: Error) => e.message);
    await vi.runAllTimersAsync();
    expect(await result).toBe(`Could not reach ${BASE}/zarr.json: the network failed, or the server doesn't allow cross-origin requests (CORS)`);
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/zarr.json?sig=secret`, expect.anything());
  });
});
