# Changelog

All notable changes to Kiln are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Kiln uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0, minor versions may include breaking API changes.

## [Unreleased]

### Added
- Video capture: `bun run capture <shot.json>` records a viewer URL to MP4: a turntable or camera path, timed setting changes (render mode, shading, clip planes, slices, channels, timepoints), captions and a stats line. Frames are either fully loaded, refining as the camera moves, or real time. The viewers expose it on `?capture=1`.
- A scale bar in both viewers, bottom left of the main view, when the dataset's spatial axes have a unit (OME-Zarr `axes[].unit`). It shows a round length at the camera target and follows zoom and resizing. `VolumeMetadata.spatialUnit` carries the unit.

### Changed
- Plain error messages for datasets Kiln can't open as a volume. An HCS plate or well says which path to add to the URL to reach an image. A plain Zarr array, an empty location and a 2D image each say so. An unreachable server names the URL and mentions CORS, the usual cause.

### Fixed
- Woodgrain while bricks refine and right after the camera stops. Brick commits keep the accumulated image (weighted as four frames) instead of restarting it, and each pixel's jitter starts at a random offset and moves on by 1/φ per frame, so four frames already show less than half the noise of before. This was `?softreset=1`; the flag is gone.
- Woodgrain that stayed on coarse bricks after accumulation. Each brick now samples on its own jittered lattice, so the jitter covers the whole of a coarse brick's larger step instead of continuing the finer brick's comb. DVR data lookups also move by a sub-voxel offset each frame, which removes fine contour lines where surfaces cross voxel planes (`?voxeljitter=0` turns it off).
- Datasets with plane chunks (z = 1) no longer refetch every plane for each brick. The worker chunk cache now holds all chunks one brick needs (66 planes), up to 256 MB per worker. Loading the finest level of a 1024 × 1024 × 128 test volume with 1024² planes downloads 213 MB instead of 6.6 GB.
- The workers' chunk cache shows its real size in the memory stats (`?debug=1`, `?bench=1`, `getMemoryStats()`) instead of 0 MB.

## [0.6.1] - 2026-10-31

### Fixed
- TypeScript types in the npm package compile with `skipLibCheck` off. Label layer types referred to `zarrita` and to types missing from the package.
- Far fewer 404s in the browser console when opening a dataset: Kiln reads the dataset's own Zarr version instead of probing for the other one.
- The `r16unorm` atlas fallback is logged as info instead of a warning.

## [0.6.0] - 2026-10-30

### Added
- Label layers: up to 8 OME-Zarr segmentations over the volume, shaded in 3D and filled on slices, with a **Labels** panel in both viewers.
- Quad view in the single-channel viewer: front, side and top panes around the 3D view (`Q` or `?layout=quad`). Engine API for several views of one dataset (`KilnEngine.addView()`).
- Orthographic projection (`O` or `?proj=ortho`).
- Ray-guided streaming, on by default: bricks hidden behind opaque material are no longer loaded. Converges 24–41 % faster in DVR views. `?rayguide=0` turns it off.
- Gradient shading and boundary emphasis in single-channel DVR (**Shading** and **Boundaries** sliders).
- Auto contrast per channel in the multichannel viewer (**Auto** button, `A` for all channels).
- Memory stats for GPU, caches and heap in the stats panel and `?bench=1`.
- webKnossos datasets open directly (x, y, z axis order, URLs without `.zarr`).
- `?softreset=1` (experimental): less flicker while bricks refine.

### Changed
- `uint16` data is stored bit-exact where the GPU supports it. 12-bit data stays exact on the fallback path too.
- Contrast and ISO sliders span the data's actual value range instead of the whole data type range.
- `StreamingManager.setBaseLodLoadedCallback` no longer passes brick data.

### Fixed
- `int16` and `float32` values are rounded instead of truncated, and tiny values are no longer flushed to zero.
- Ray-guided streaming with TAA off.
- Quad panes now follow changes to the up axis.

## [0.5.0] - 2026-09-28

### Added
- Native OME-Zarr pyramids with per-axis downsampling (for example anisotropic or XY-only levels), with automatic fallback to the previous 2:1 model when a dataset's levels don't fit.
- `int16` volumes.
- Progressive loading: the base level fills in progressively, and multichannel datasets stream only visible channels.
- OMERO channel names and windows in the multichannel viewer.
- The viewer shows the source data type (`uint8`, `uint16`, `int16`, `float32`).
- `KilnEngine`, a headless engine for hosts that bring their own device, camera and frame loop. `KilnViewer` is now built on it.

### Removed
- The `pageLoadStart` option. Load timings are available from `viewer.milestones`.

### Fixed
- Chunk-to-brick assembly for some chunk layouts and packed channels.
- Empty-brick detection now accounts for the data type and window.
- Sharded binary format: duplicate index loads, range validation, and conversion by source data type.
- GPU resources are released when a viewer is disposed.
- Slice view: missing channel controls, and contrast and colormap controls in single-channel mode.

### Security
- Dataset rejection messages are rendered as plain text, so crafted metadata can't inject HTML.

## [0.4.1] - 2026-07-12

### Fixed
- Type declarations in the published package: no leaked `zarrita` type imports, and `@webgpu/types` is included so consumers don't need extra packages.

## [0.4.0] - 2026-07-12

### Added
- Multichannel rendering (beta): up to 4 channels with per-channel color, windowing and visibility.
- Slice views, with level-of-detail streaming.
- Density multiplier and camera-centric lighting for isosurfaces.
- Documentation site at [kilnrender.com](https://kilnrender.com) with architecture documentation.

### Changed
- Streaming overhaul: abort-safe requests, bounded concurrency, and spatial worker routing by default.
- Faster brick assembly and float16 conversion; fixes for idle render stalls.
- New control panel UI for the demo viewers.
- Includes the changes from 0.3.0, which was not published to npm.

## [0.2.1] - 2026-05-12

### Fixed
- Inlined worker imports in the published bundle.

## [0.2.0] - 2026-05-12

First release on npm.

### Added
- `KilnViewer.create()` public API with a configuration object, a public export index, and inlined workers.
- Out-of-core streaming into a bounded GPU atlas with virtual-texture indirection, screen-space-error LOD selection and an LRU brick cache.
- Remote OME-Zarr (NGFF) datasets and Kiln's sharded binary format with a conversion CLI.
- Local OME-Zarr loading through the File System Access API (Chrome/Edge).
- 8-bit and 16-bit volumes with window/level controls, auto-leveling from dataset metadata, and a histogram from the base level.
- Texture-format detection with an `r16float` fallback.
- Compute-shader ray marching with direct volume rendering, maximum intensity projection and isosurface modes, clipping planes, and temporal anti-aliasing.
- Example viewers.

### Changed
- Licensed under Apache 2.0.

[Unreleased]: https://github.com/kilnrender/kiln-render/compare/v0.6.1...HEAD
[0.6.1]: https://github.com/kilnrender/kiln-render/releases/tag/v0.6.1
[0.6.0]: https://github.com/kilnrender/kiln-render/releases/tag/v0.6.0
[0.5.0]: https://github.com/kilnrender/kiln-render/releases/tag/v0.5.0
[0.4.1]: https://github.com/kilnrender/kiln-render/releases/tag/v0.4.1
[0.4.0]: https://github.com/kilnrender/kiln-render/releases/tag/v0.4.0
[0.2.1]: https://github.com/kilnrender/kiln-render/releases/tag/v0.2.1
[0.2.0]: https://github.com/kilnrender/kiln-render/releases/tag/v0.2.0
