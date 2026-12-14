# Crop shapes

Crop shapes remove part of the volume from the 3D view, on top of the axis-aligned clip box: up to 8 planes, boxes, cylinders and spheres. Each shape removes either its inside (a hole is cut) or everything outside it (only what lies inside is kept). Several shapes combine by union of what they remove, so a voxel is drawn only if no enabled shape removes it.

Crop shapes act on the ray-marched modes (DVR, MIP, ISO and the LOD view); slice planes are not cropped. In ISO mode, where a ray leaves a cut into material above the iso value, the cut face is drawn as a surface, shaded with the crop shape's normal.

## Setting them

There is no viewer control yet; set shapes through the API:

```ts
const viewer = await KilnViewer.create(canvas, url, {
  crop: [
    { type: 'sphere', center: [0.5, 0.5, 0.5], size: [0.3, 0, 0] },              // cut a ball out
    { type: 'plane', center: [0.5, 0.5, 0.4], rotation: [30, 0, 0] },            // remove what lies behind a tilted plane
  ],
});

viewer.renderer.setCropShapes([{ type: 'box', mode: 'outside', size: [0.2, 0.2, 0.2] }]); // keep a box only
viewer.getState().crop; // the shapes with every field filled in
```

| Field | Default | Meaning |
|-------|---------|---------|
| `type` | | `plane`, `box`, `cylinder` or `sphere` |
| `mode` | `inside` | `inside` removes the shape's inside, `outside` everything outside it |
| `enabled` | `true` | A disabled shape stays in the list but removes nothing |
| `center` | `[0.5, 0.5, 0.5]` | Fraction 0–1 of the volume box, like `clipMin`/`clipMax`; for a plane, a point on the plane |
| `size` | 0.25 | World units, where the longest side of the volume box is 1. Box: half extents. Cylinder: `[radius, half height]`. Sphere: `[radius]`. Plane: unused |
| `rotation` | `[0, 0, 0]` | Euler angles in degrees, applied as Rz · Ry · Rx. The cylinder's axis is the shape's local Z, the plane's normal its local +Z |

A plane's inside is its back, the side away from its normal, so with `mode: 'inside'` the side the normal points to is kept.

`isCropRemoved(shapes, normalizedSize, p)` and `renderer.isCropRemoved(p)` tell whether a world position is cut away, for picking points the way they are drawn.

## Cost

Every sample along a ray tests the enabled shapes, and cut-away bricks are still streamed and traversed. With no shapes the loop runs zero times.
