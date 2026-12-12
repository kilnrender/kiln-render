import type { KilnViewer, VoxelPick } from 'kiln-render';

function describe(hit: VoxelPick): string {
  const lines = [`XYZ  ${hit.voxel.join(', ')}   ·   t ${hit.timepoint}`];
  if (hit.physical) lines.push(`${hit.physical.map(v => +v.toPrecision(6)).join(', ')} ${hit.spatialUnit}`);
  lines.push(hit.values?.map((v, i) => `C${hit.sourceChannels[i]}  ${v}`).join('   ') ?? 'Source value unavailable');
  for (const segment of hit.hits) lines.push(`#${segment.id} ${segment.name ?? ''}`);
  return lines.join('\n');
}

/** One explicit request per Shift-click. A pointer move must never start a chunk download. */
export function mountVoxelInspector(viewer: KilnViewer): void {
  const output = document.createElement('output');
  output.className = 'voxel-inspector';
  output.hidden = true;
  document.body.append(output);
  let request = 0;
  const close = () => { request++; output.hidden = true; };
  window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.addEventListener('click', async e => {
    if (!viewer.ownsCanvas(e.target)) return;
    if (!e.shiftKey) return close();
    const id = ++request;
    output.hidden = false;
    output.textContent = 'Reading voxel…';
    try {
      const hit = await viewer.pickVoxel(e.target, e.clientX, e.clientY);
      if (id === request) output.textContent = hit ? describe(hit) : 'No voxel at this point';
    } catch {
      if (id === request) output.textContent = 'Could not read the source voxel';
    }
  });
}
