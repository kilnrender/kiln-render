// Gallery tiles: one Kiln feature per tile, shown on a dataset that suits it.
// Adding a tile is one entry here. Links are RELATIVE (app/… , app/multichannel/…)
// so they resolve under the production root, branch previews and the private
// remote alike. Credits for every dataset live at the bottom of docs/gallery.md.

export interface GallerySource {
  label: string;
  url: string;
}

export interface GalleryItem {
  /** The feature the tile shows. */
  title: string;
  /** Dataset name and specs. */
  meta: string;
  href: string;
  /** Thumbnail image URL; omit to show the dimensions placeholder instead. */
  thumb?: string;
  alt?: string;
  /** Shown in place of a missing thumbnail. */
  placeholder?: string;
  /** One-line description of the feature and the dataset. */
  description?: string;
  /** Attribution / provenance link. */
  source?: GallerySource;
}

const SCIVIS = 'https://github.com/InsightSoftwareConsortium/OMEZarrOpenSciVisDatasets';

export const gallery: GalleryItem[] = [
  {
    title: 'Gradient shading',
    meta: 'Veiled chameleon · CT · uint16 · 2.2 GB · 1024 × 1024 × 1080',
    href: 'app/?mode=dvr&wc=0.35&ww=0.55&iso=0.20&tf=grayscale&shade=0.80&boundary=0.40&up=-y&scale=0.5&cam=0.070%2C3.630%2C1.497%2C0.108%2C0.001%2C-0.066',
    thumb: 'gallery/chameleon.webp',
    alt: 'Veiled chameleon CT scan',
    description:
      'DVR lit by the volume gradient, with boundary emphasis bringing out surface detail. CT scan of Chamaeleo calyptratus.',
    source: { label: 'Open SciVis — Chameleon', url: `${SCIVIS}#chameleon` },
  },
  {
    title: 'Transfer function',
    meta: 'Backpack · CT · uint16 · 187 MB · 512 × 512 × 373',
    href: 'app/?dataset=https%3A%2F%2Fome-zarr-scivis.s3.us-east-1.amazonaws.com%2Fv0.5%2F96x2%2Fbackpack.ome.zarr&mode=dvr&wc=0.03&ww=0.07&density=1.00&iso=0.20&tf=coolwarm&tfpts=0.00%2C0.00%2C0.25%2C0.00%2C1.00%2C1.00&up=-y&scale=0.50&cam=0.200%2C3.620%2C1.351%2C0.018%2C0.113%2C-0.037',
    thumb: 'gallery/backpack.webp',
    alt: 'Backpack CT scan',
    description: 'A cool-warm colour map and an opacity curve that hide the fabric and keep the dense objects inside.',
    source: { label: 'Open SciVis Datasets', url: SCIVIS },
  },
  {
    title: 'Maximum intensity projection',
    meta: 'Kingsnake · CT · uint8 · 795 MB · 1024 × 1024 × 795',
    href: 'app/?dataset=https%3A%2F%2Fome-zarr-scivis.s3.us-east-1.amazonaws.com%2Fv0.5%2F96x2%2Fkingsnake.ome.zarr&mode=mip&wc=0.39&ww=0.37&density=1.00&iso=0.48&tf=hot&tfpts=0.00%2C0.00%2C0.25%2C0.00%2C1.00%2C1.00&up=y&scale=0.50&cam=0.240%2C-0.940%2C0.838%2C0.041%2C0.016%2C0.114',
    thumb: 'gallery/kingsnake.webp',
    alt: 'Kingsnake CT scan',
    description: 'MIP shows the brightest voxel along each ray: the whole skeleton of a coiled kingsnake.',
    source: { label: 'Open SciVis Datasets', url: SCIVIS },
  },
  {
    title: 'Isosurface',
    meta: 'Pawpawsaurus · CT · uint16 · 1.3 GB · 958 × 646 × 1088',
    href: 'app/?dataset=https%3A%2F%2Fome-zarr-scivis.s3.us-east-1.amazonaws.com%2Fv0.5%2F96x2%2Fpawpawsaurus.ome.zarr&mode=iso&wc=0.46&ww=0.56&density=1.00&iso=0.20&tf=viridis&tfpts=0.00%2C0.00%2C0.25%2C0.00%2C1.00%2C1.00&up=-y&scale=0.50&cam=0.470%2C2.590%2C1.679%2C-0.034%2C0.049%2C0.076',
    thumb: 'gallery/pawpawsaurus.webp',
    alt: 'Pawpawsaurus skull CT scan',
    description: 'A shaded surface at one threshold, ray-marched directly from the volume. CT scan of a Pawpawsaurus skull.',
    source: { label: 'Open SciVis Datasets', url: SCIVIS },
  },
  {
    title: 'Clipping',
    meta: 'Vibrio cholerae · Cryo-ET · float32 · 1.1 GB · 1023 × 1440 × 400',
    href: 'app/?dataset=https%3A%2F%2Fd39zu0xtgv0613.cloudfront.net%2Fsma2022-07-13-10.zarr&mode=dvr&wc=0.50&ww=1.00&iso=0.20&tf=grayscale-inverted&tfpts=0.00%2C1.00%2C1.00%2C1.00&up=-z&scale=0.50&cam=0.550%2C12.050%2C1.203%2C0.046%2C0.017%2C0.146&clipMin=0.00%2C0.00%2C0.37&wireframe=1',
    thumb: 'gallery/cryo.webp',
    alt: 'Vibrio cholerae cryo-ET tomogram',
    description: 'A clip box cuts the tomogram at a depth of interest; the wireframe shows the full extent.',
    source: {
      label: 'CryoET Data Portal',
      url: 'https://cryoetdataportal.czscience.com/runs/33757?table-tab=Tomograms',
    },
  },
  {
    title: 'Slice planes',
    meta: 'Yeast smFISH (IDR0047) · Fluorescence · uint16 · 4 channels · 2048 × 2048 × 25',
    href: 'app/multichannel/?dataset=https%3A%2F%2Fd39zu0xtgv0613.cloudfront.net%2Fmultichannel%2F4496763.zarr%2F4496763.zarr&up=-y&mode=slice&scale=0.50&cam=-0.380%2C3.140%2C1.261%2C-0.001%2C0.074%2C0.007&channels=0%2C0%2C255%2C1.00%2C1%2C0.00%2C0.04%3B255%2C255%2C0%2C1.00%2C1%2C0.02%2C0.04%3B255%2C0%2C0%2C1.00%2C1%2C0.01%2C0.09%3B255%2C255%2C255%2C1.00%2C1%2C0.01%2C0.05&slice=1024%2C1024%2C13%2C1%2C1%2C1',
    thumb: 'gallery/yeast.webp',
    alt: 'Yeast smFISH, 4-channel fluorescence',
    description: 'Axis-aligned slices through a flat stack: single-molecule mRNA FISH in Saccharomyces cerevisiae.',
    source: { label: 'IDR0047 · Li & Neuert, 2019', url: 'https://doi.org/10.1038/s41597-019-0106-6' },
  },
  {
    title: 'Quad layout',
    meta: 'Pancreas · CT · int16 · 120 MB · 240 × 512 × 512',
    href: 'app/?dataset=https%3A%2F%2Fome-zarr-scivis.s3.us-east-1.amazonaws.com%2Fv0.5%2F96x2%2Fpancreas.ome.zarr&layout=quad&up=x&mode=dvr&wc=0.33&ww=0.10&tf=grayscale&tfpts=0.00%2C0.00%2C0.40%2C0.00%2C1.00%2C1.00&shade=0.60&scale=0.50&cam=0.300%2C3.500%2C2.000%2C0%2C0%2C0',
    thumb: 'gallery/pancreas.webp',
    alt: 'Abdominal CT in a four-pane layout',
    description: 'Front, side and top slices next to the 3D view. Abdominal CT in signed Hounsfield units (int16).',
    source: { label: 'Open SciVis Datasets', url: SCIVIS },
  },
  {
    title: 'Out-of-core streaming',
    meta: 'Woodbranch · µCT · uint16 · 16.0 GB · 2048³',
    href: 'app/?dataset=https%3A%2F%2Fome-zarr-scivis.s3.us-east-1.amazonaws.com%2Fv0.5%2F96x2%2Fwoodbranch.ome.zarr&mode=dvr&wc=0.06&ww=0.13&iso=0.20&tf=grayscale&up=-y&scale=0.50&cam=0.540%2C3.870%2C1.488%2C0.016%2C-0.003%2C-0.008',
    thumb: 'gallery/woodbranch.webp',
    alt: 'Woodbranch micro-CT scan',
    description: 'A 16 GB volume streamed brick by brick from S3; zoom in and finer levels load where you look.',
    source: { label: 'Open SciVis Datasets', url: SCIVIS },
  },
  {
    title: 'Multichannel',
    meta: 'Zebrafish embryo · Fluorescence · uint16 · 4 channels · 512 × 512 × 103',
    href: 'app/multichannel/?dataset=https%3A%2F%2Flivingobjects.ebi.ac.uk%2Fbioimaging-integrator-data%2FS-BSST410%2FIM4%2FIM4.zarr%2F0&up=-z&mode=mip&scale=0.50&cam=0.740%2C2.700%2C1.489%2C0.003%2C0.039%2C0.037&channels=0%2C0%2C255%2C1.00%2C1%2C0.00%2C0.04%3B255%2C255%2C0%2C1.00%2C1%2C0.00%2C0.06%3B255%2C0%2C0%2C1.00%2C1%2C0.00%2C0.01%3B255%2C255%2C255%2C1.00%2C1%2C0.00%2C0.02&slice=256%2C256%2C52%2C1%2C1%2C1',
    thumb: 'gallery/zebrafish-embryo-im4.webp',
    alt: 'Zebrafish embryo, 4-channel fluorescence',
    description: 'Four channels with their own colour and window, streamed from the BioImage Archive.',
    source: { label: 'BioImage Archive · S-BSST410 (IM4)', url: 'https://livingobjects.ebi.ac.uk/bioimaging-integrator-data/pages/S-BSST410/IM4.html' },
  },
  {
    title: 'Channel selection',
    meta: 'In situ genome sequencing (IDR0101) · Fluorescence · uint16 · 6 channels · 198 × 223 × 12',
    href: 'app/multichannel/?dataset=https%3A%2F%2Flivingobjects.ebi.ac.uk%2Fidr%2Fzarr%2Fv0.4%2Fidr0101A%2F13457537.zarr&sourceChannels=4%2C0%2C1%2C2&mode=mip&scale=0.50&channels=0%2C80%2C255%2C1.00%2C1%2C0.00%2C0.15%3B0%2C255%2C80%2C1.00%2C1%2C0.00%2C0.018%3B255%2C0%2C200%2C1.00%2C1%2C0.00%2C0.018%3B255%2C200%2C0%2C1.00%2C1%2C0.00%2C0.018&cam=0.300%2C3.500%2C2.200%2C0%2C0%2C0',
    thumb: 'gallery/channels-idr0101.webp',
    alt: 'Nucleus with in situ sequencing spots',
    description: 'Any 4 of a dataset\'s channels: DAPI and three of the six sequencing channels, streamed directly from IDR.',
    source: { label: 'IDR0101 · Payne et al., 2021', url: 'https://doi.org/10.1126/science.aay3446' },
  },
  {
    title: 'Labels',
    meta: 'Nuclei (IDR0062) · Fluorescence · uint16 · 271 × 275 × 236',
    href: 'app/?dataset=https%3A%2F%2Flivingobjects.ebi.ac.uk%2Fidr%2Fzarr%2Fv0.4%2Fidr0062A%2F6001240.zarr&sourceChannels=0&mode=mip&wc=0.010&ww=0.018&tf=grayscale&labels=0%3A0.60%3Asurface%3Afill&scale=0.50&cam=0.300%2C3.500%2C1.900%2C0%2C0%2C0',
    thumb: 'gallery/labels-idr0062.webp',
    alt: 'Segmented nuclei as shaded surfaces over the nuclear envelope',
    description: 'The dataset\'s nucleus segmentation as shaded surfaces over the nuclear envelope, streamed directly from IDR.',
    source: { label: 'IDR0062 · Blin et al., 2019', url: 'https://doi.org/10.1371/journal.pbio.3000388' },
  },
  {
    title: 'Time series',
    meta: 'Zebrafish nuclei (IDR0051) · Fluorescence · uint16 · 79 timepoints · 333 × 333 × 201',
    href: 'app/?dataset=https%3A%2F%2Flivingobjects.ebi.ac.uk%2Fidr%2Fzarr%2Fv0.5%2Fidr0051%2F180712_H2B_22ss_Courtney1_20180712-163837_p00_c00_preview.zarr&timepoint=60&mode=mip&wc=0.013&ww=0.022&tf=hot&scale=0.50&cam=0.250%2C3.300%2C2.000%2C0%2C0%2C0',
    thumb: 'gallery/timeseries-idr0051.webp',
    alt: 'Zebrafish embryo nuclei, time-lapse',
    description: 'Drag the time slider through 79 timepoints of a developing zebrafish embryo, streamed directly from IDR (OME-Zarr v0.5).',
    source: { label: 'IDR0051 · Attardi et al., 2018', url: 'https://doi.org/10.1242/dev.166728' },
  },
];
