# Resolution scaling & TAA

## Resolution scaling

The ray marcher renders at `renderScale` × the canvas size (0.25–1, default 0.5): at 0.5 a 1920 × 1080 canvas casts 960 × 540 rays, a quarter of the pixels. A blit pass upscales bilinearly. While the camera moves the scale drops to 0.25 and returns when the view settles (`KilnEngine.interactionRenderScale`; 0 disables the drop).

Overlays (wireframe, axis) and their depth buffer stay at full resolution.

## Jitter and accumulation

Fixed sample positions produce banding where surfaces align with sample planes. Kiln turns the banding into noise and then averages it away:

- **Jitter:** each ray's first sample is offset by a fraction of a step. The fraction starts at a random value per pixel, so neighbouring rays sample at unrelated depths, and each frame moves it on by 1/φ (golden ratio). The offsets of the frames accumulated so far then cover the step evenly, so a few frames already average out what independent random offsets need many frames for. The offset is applied at the first loaded brick, and after skipped bricks the samples advance by whole steps, so the pattern stays consistent along the ray.

  ```wgsl
  let jitterFrac = fract(rand(pixelSeed) + frameIndex / φ);
  tSample = t + jitterFrac * brick.stepSize; // at the first valid brick
  ```

- **Accumulation:** a compute pass averages each new frame into a history texture (ping-pong pair) with `weight = 1 / (frameCount + 1)`. After 64 frames the image counts as converged and rendering stops until something changes.

Accumulation restarts when the camera moves or a render setting changes (mode, transfer function, window, threshold, …).

Streamed bricks don't restart it. A commit, debounced to 100 ms after the last one and at most 250 ms after the first, keeps the history weighted as four frames, so new bricks blend in over a few frames instead of the image dropping back to one jittered frame while bricks keep arriving.
