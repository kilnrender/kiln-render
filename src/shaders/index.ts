/**
 * Shader module assembly — combines modular WGSL components into
 * complete shader programs (compute, blit, overlays).
 */

import { CONFIG } from '../core/config.js';
import { COMPUTE_UNIFORMS, LABEL_UNIFORMS, MAX_LABEL_LAYERS, SLICE_UNIFORMS } from './uniform-layout.js';

// Import WGSL shader sources
import commonWGSL from './common.wgsl?raw';
import samplingWGSL from './sampling.wgsl?raw';
import compositingWGSL from './compositing.wgsl?raw';
import raymarchingWGSL from './raymarching.wgsl?raw';
import dvrWGSL from './dvr.wgsl?raw';
import mipWGSL from './mip.wgsl?raw';
import isoWGSL from './iso.wgsl?raw';
import lodDebugWGSL from './lod-debug.wgsl?raw';
import wireframeWGSL from './wireframe.wgsl?raw';
import axisWGSL from './axis.wgsl?raw';
import blitWGSL from './blit.wgsl?raw';
import accumulateWGSL from './accumulate.wgsl?raw';
import slicePlanesWGSL from './slice-planes.wgsl?raw';
import labelsWGSL from './labels.wgsl?raw';
import labelMarchWGSL from './label-march.wgsl?raw';

// Inject rendering constants into shader source. Atlas size is per-viewer (the
// atlas may be budget-shrunk), so it's passed in rather than read from CONFIG.
function injectConfig(shader: string, atlasSize: number = CONFIG.ATLAS_SIZE): string {
  return shader
    .replace(/LOGICAL_BRICK_SIZE: f32 = \d+\.0/, `LOGICAL_BRICK_SIZE: f32 = ${CONFIG.LOGICAL_BRICK_SIZE}.0`)
    .replace(/PHYSICAL_BRICK_SIZE: f32 = \d+\.0/, `PHYSICAL_BRICK_SIZE: f32 = ${CONFIG.PHYSICAL_BRICK_SIZE}.0`)
    .replace(/ATLAS_SIZE: f32 = \d+\.0/, `ATLAS_SIZE: f32 = ${atlasSize}.0`)
    .replace(/MAX_BRICK_TRAVERSALS: u32 = \d+u/, `MAX_BRICK_TRAVERSALS: u32 = ${CONFIG.MAX_BRICK_TRAVERSALS}u`);
}

// Shared bindings used by volume shaders
const sharedBindings = /* wgsl */ `
@group(0) @binding(1) var volumeSampler: sampler;
@group(0) @binding(2) var volumeTexture: texture_3d<f32>;
@group(0) @binding(3) var tfSampler: sampler;
@group(0) @binding(4) var tfTexture: texture_2d<f32>;
@group(0) @binding(6) var indirectionTexture: texture_3d<u32>;
@group(0) @binding(8) var volumeTexture1: texture_3d<f32>;
@group(0) @binding(9) var volumeTexture2: texture_3d<f32>;
@group(0) @binding(10) var volumeTexture3: texture_3d<f32>;

// Label layers (see labels.wgsl and LabelGpu)
const MAX_LABEL_LAYERS: u32 = ${MAX_LABEL_LAYERS}u;
struct LabelUniforms {
${LABEL_UNIFORMS.fields}
}
@group(0) @binding(12) var labelPool: texture_3d<u32>;
@group(0) @binding(13) var<storage, read> labelEntries: array<vec4u>;
@group(0) @binding(14) var<storage, read> labelPalette: array<u32>;
@group(0) @binding(15) var<uniform> labelParams: LabelUniforms;
`;

// Assemble the common shader code for a given atlas size
function buildSharedCode(atlasSize: number): string {
  return [
    injectConfig(commonWGSL, atlasSize),
    samplingWGSL,
    labelsWGSL,
    compositingWGSL,
    raymarchingWGSL,
  ].join('\n');
}

// Mode dispatch function (calls appropriate render mode)
const modeDispatch = /* wgsl */ `
// Seed the ray's jitter: the pixel; set in main()
var<private> pixelSeed: u32;

// Fraction of a step that offsets the ray's first sample: a random start per pixel, so
// neighbouring rays sample at unrelated depths, moved on by 1/φ each frame. The offsets of
// the frames accumulated so far then cover the step evenly, so a few frames already average
// out the sampling steps (woodgrain), where independent random offsets need many.
fn rayJitter() -> f32 {
    // frameIndex / φ mod 1, exact in integers: 2654435769 = 2³² / φ
    let golden = f32((uniforms.frameIndex * 2654435769u) >> 8u) / 16777216.0;
    return fract(rand(pixelSeed) + golden);
}

// Sub-voxel offset of the data lookups, in level voxels, in [-0.5, 0.5)³. Trilinear
// interpolation draws a sharp edge brighter or darker depending on where it sits between
// voxel centres, so a surface shows contour rings wherever it crosses voxel planes. Moving
// the voxel grid against the surface by a different fraction each frame averages that
// out. Per-pixel start, moved on along the R3 sequence (Roberts 2018) each frame, so the
// offsets of the accumulated frames spread evenly over the voxel.
fn voxelJitter() -> vec3f {
    let n = uniforms.frameIndex;
    let start = vec3f(f32(hash(pixelSeed ^ 0x9e3779b9u)), f32(hash(pixelSeed ^ 0x7f4a7c15u)),
                      f32(hash(pixelSeed ^ 0x85ebca6bu))) / 4294967296.0;
    let step = vec3u(n * 3518319153u, n * 2882110345u, n * 2360945575u) >> vec3u(8u);
    return fract(start + vec3f(step) / 16777216.0) - 0.5;
}

${labelMarchWGSL}
${dvrWGSL}
${mipWGSL}
${isoWGSL}
${lodDebugWGSL}

fn rayMarchMode(
    rayOrigin: vec3f, rayDir: vec3f, tStart: f32, tEnd: f32,
    normalizedSize: vec3f, datasetSize: vec3f, renderMode: i32, isoValue: f32,
    useIndirection: bool
) -> vec4f {
    // Direct atlas sampling (no indirection) for debugging
    if (!useIndirection) {
        return rayMarchSimple(rayOrigin, rayDir, tStart, tEnd, normalizedSize, datasetSize);
    }

    if (renderMode == RENDER_MODE_MIP) {
        return rayMarchMIP(rayOrigin, rayDir, tStart, tEnd, normalizedSize, datasetSize);
    } else if (renderMode == RENDER_MODE_ISO) {
        return rayMarchISO(rayOrigin, rayDir, tStart, tEnd, normalizedSize, datasetSize, isoValue);
    } else if (renderMode == RENDER_MODE_LOD) {
        return rayMarchLOD(rayOrigin, rayDir, tStart, tEnd, normalizedSize, datasetSize);
    } else {
        return rayMarchDVR(rayOrigin, rayDir, tStart, tEnd, normalizedSize, datasetSize);
    }
}
`;

// Compute shader (full-screen ray marching). Built per-viewer so the injected
// ATLAS_SIZE matches the (possibly budget-shrunk) atlas texture.
export function buildComputeShader(atlasSize: number = CONFIG.ATLAS_SIZE): string {
  return /* wgsl */ `
struct Uniforms {
${COMPUTE_UNIFORMS.fields}
}

${buildSharedCode(atlasSize)}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
${sharedBindings}
@group(0) @binding(7) var outputTexture: texture_storage_2d<rgba16float, write>;
// Ray-guided streaming: word 0 is unused, cell i is bit i & 31 of word 1 + (i >> 5).
// A one-word buffer means the feature is off (see markRayVisited).
@group(0) @binding(11) var<storage, read_write> rayVisited: array<atomic<u32>>;
// Label pick: hit voxel (w = 1 when found), then per shown layer slot + 1, palette index, colour, kind
struct LabelPickRecord {
    hit: vec4f,
    layers: array<vec4u, MAX_LABEL_LAYERS>,
}
@group(0) @binding(16) var<storage, read_write> labelPick: LabelPickRecord;

${modeDispatch}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) globalId: vec3u) {
    let pixelCoord = vec2i(globalId.xy);
    let screenSize = vec2i(uniforms.screenSize);

    if (pixelCoord.x >= screenSize.x || pixelCoord.y >= screenSize.y) { return; }
    pixelSeed = globalId.x + globalId.y * 65536u;

    let ndc = vec2f(
        (f32(pixelCoord.x) + 0.5) / f32(screenSize.x) * 2.0 - 1.0,
        1.0 - (f32(pixelCoord.y) + 0.5) / f32(screenSize.y) * 2.0
    );

    let nearPoint = uniforms.inverseViewProj * vec4f(ndc, -1.0, 1.0);
    let farPoint = uniforms.inverseViewProj * vec4f(ndc, 1.0, 1.0);
    let near = nearPoint.xyz / nearPoint.w;
    let far = farPoint.xyz / farPoint.w;

    // Orthographic rays are parallel, one per pixel, starting on the near plane
    let rayOrigin = select(uniforms.cameraPos, near, uniforms.orthographic != 0u);
    let rayDir = normalize(far - near);
    pickRay = all(vec2f(pixelCoord) == uniforms.pickPixel);

    let halfSize = uniforms.normalizedSize * 0.5;
    let hit = intersectBox(rayOrigin, rayDir, -halfSize, halfSize);

    let bgColor = vec3f(0.05, 0.05, 0.05);

    if (hit.x > hit.y || hit.y <= 0.0) {
        textureStore(outputTexture, pixelCoord, vec4f(bgColor, 1.0));
        return;
    }

    // Apply clipping planes
    let clipped = applyClippingPlanes(
        rayOrigin, rayDir, max(hit.x, 0.0), hit.y,
        uniforms.normalizedSize, uniforms.clipMin, uniforms.clipMax
    );

    if (clipped.x > clipped.y) {
        textureStore(outputTexture, pixelCoord, vec4f(bgColor, 1.0));
        return;
    }

    let useIndirection = uniforms.useIndirection > 0.5;
    let result = rayMarchMode(rayOrigin, rayDir, clipped.x, clipped.y, uniforms.normalizedSize, uniforms.datasetSize, uniforms.renderMode, uniforms.isoValue, useIndirection);

    let finalColor = result.rgb + bgColor * (1.0 - result.a);
    textureStore(outputTexture, pixelCoord, vec4f(finalColor, 1.0));
}
`;
}

// Re-export simple shaders directly
export const wireframeShader = wireframeWGSL;
export const axisShader = axisWGSL;
export const blitShader = blitWGSL;
export const accumulateShader = accumulateWGSL;

// Slice planes shader: axis-aligned cross-sections through the volume. Built
// per-viewer so the injected ATLAS_SIZE matches the atlas texture.
export function buildSlicePlanesShader(atlasSize: number = CONFIG.ATLAS_SIZE): string {
  return [
    `struct Uniforms {\n${SLICE_UNIFORMS.fields}\n}`,
    `@group(0) @binding(0) var<uniform> uniforms: Uniforms;`,
    sharedBindings,
    injectConfig(commonWGSL, atlasSize),
    samplingWGSL,
    labelsWGSL,
    slicePlanesWGSL,
  ].join('\n');
}
