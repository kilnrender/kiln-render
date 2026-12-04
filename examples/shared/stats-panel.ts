/**
 * Shared telemetry: an always-on status strip (streaming state + dataset info), the
 * Diagnostics tab in the sidebar (click the strip, press 'd', or load with ?debug=1), and
 * the dataset details behind the dataset name in the top bar.
 *
 * Diagnostics leads with a summary (frame time, streaming, atlas, cache hits); Streaming,
 * Pipeline and Memory details are collapsed below it. Rows without data are hidden.
 */

import type { StreamingManager } from '@kiln/streaming/streaming-manager.js';
import type { VolumeMetadata } from '@kiln/data/data-provider.js';
import type { LoadMilestones } from '@kiln/core/milestones.js';
import type { MemoryStats } from '@kiln/core/memory-stats.js';
import { createCollapsible, createRow } from './controls/widgets.js';
import { SIDEBAR_ICONS, type Sidebar } from './sidebar.js';

export interface DatasetInfoOptions {
  /** Multiplies the raw-size estimate — multichannel viewers store N channels per voxel. */
  fileSizeChannelMultiplier?: number;
  /** Append the compression codec to the LODs line, when known. */
  includeCodec?: boolean;
}

/** A row with a bar: used / available */
interface Meter {
  row: HTMLElement;
  fill: HTMLElement;
  value: HTMLElement;
}

const SPARK_W = 56;
const SPARK_H = 14;

export class StatsPanel {
  private readonly sidebar: Sidebar;
  private tabBody!: HTMLElement;
  private rows: Record<string, HTMLElement> = {};
  private meters: Record<string, Meter> = {};
  private spark!: HTMLCanvasElement;
  private datasetRows: Record<string, HTMLElement> = {};

  private frameTimes: number[] = [];
  private lastFrameTime = 0;
  private streamingManager: StreamingManager | null = null;
  private milestones: (() => LoadMilestones) | null = null;
  private memory: (() => MemoryStats) | null = null;
  private statsUpdateInterval: number | null = null;

  private stripDot: HTMLElement | null = null;
  private stripStreamText: HTMLElement | null = null;
  private stripDatasetText: HTMLElement | null = null;
  /** Middle of the status bar, for controls that stay reachable with the sidebar closed (time) */
  readonly statusCenter = document.createElement('div');

  constructor(sidebar: Sidebar) {
    this.sidebar = sidebar;
    this.buildDiagnosticsTab();
    this.mountStatusStrip();
    this.mountDatasetDetails();
    this.wireDebugTriggers();
  }

  private addRow(section: HTMLElement, key: string, label: string, title?: string): HTMLElement {
    const { el, valueEl } = createRow(label);
    if (title) el.title = title;
    section.appendChild(el);
    this.rows[key] = valueEl;
    return el;
  }

  private addMeter(section: HTMLElement, key: string, label: string): void {
    const row = document.createElement('div');
    row.className = 'ctl-row diag-meter';
    const name = document.createElement('span');
    name.className = 'ctl-row-label';
    name.textContent = label;
    const track = document.createElement('div');
    track.className = 'diag-meter-track';
    const fill = document.createElement('div');
    fill.className = 'diag-meter-fill';
    track.appendChild(fill);
    const value = document.createElement('span');
    value.className = 'ctl-row-value ctl-mono';
    row.append(name, track, value);
    section.appendChild(row);
    this.meters[key] = { row, fill, value };
  }

  /** Text for a row; null hides it (no data yet, or not applicable). */
  private set(key: string, text: string | null): void {
    const el = this.rows[key]!;
    el.textContent = text ?? '';
    el.parentElement!.hidden = text === null;
  }

  /** Fill and text for a meter; null hides it. Nearly full bars turn amber. */
  private setMeter(key: string, used: number, max: number, text: string | null): void {
    const m = this.meters[key]!;
    m.row.hidden = text === null || max <= 0;
    if (m.row.hidden) return;
    const ratio = Math.min(1, used / max);
    m.fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    m.fill.classList.toggle('full', ratio > 0.9);
    m.value.textContent = text;
  }

  private buildDiagnosticsTab(): void {
    this.tabBody = this.sidebar.addTab({
      id: 'diagnostics', title: 'Diagnostics', icon: SIDEBAR_ICONS.diagnostics, order: -10, bottom: true,
    }).body;

    // Summary: is it smooth, is it done, is it full?
    const summary = document.createElement('div');
    summary.className = 'diag-summary';
    this.tabBody.appendChild(summary);
    const frameRow = this.addRow(summary, 'frame', 'Frame');
    this.spark = document.createElement('canvas');
    this.spark.className = 'diag-spark';
    this.spark.width = SPARK_W * devicePixelRatio;
    this.spark.height = SPARK_H * devicePixelRatio;
    frameRow.insertBefore(this.spark, this.rows.frame!);
    this.addRow(summary, 'streaming', 'Streaming');
    this.addMeter(summary, 'atlas', 'Atlas');
    this.addRow(summary, 'cacheHits', 'Cache hits', 'Brick cache · chunk cache');

    const section = (title: string) => {
      const { el, body } = createCollapsible(title, false);
      this.tabBody.appendChild(el);
      return body;
    };

    const streaming = section('Streaming');
    this.addRow(streaming, 'pendingBricks', 'Pending');
    this.addRow(streaming, 'evictedBricks', 'Evicted');
    this.addRow(streaming, 'throughput', 'Throughput');
    this.addRow(streaming, 'totalDownloaded', 'Downloaded');
    this.addRow(streaming, 'brickLatency', 'Latency');
    this.addRow(streaming, 'firstContent', 'First content');

    const pipeline = section('Pipeline');
    this.addRow(pipeline, 'pipelineQueue', 'Queue');
    this.addRow(pipeline, 'pipelineFetch', 'Fetch');
    this.addRow(pipeline, 'pipelineAssembly', 'Assembly');
    this.addRow(pipeline, 'pipelineUpload', 'Upload');
    this.addRow(pipeline, 'brickLifecycle', 'Bricks',
      'D dispatched · C committed · X cancelled · W discarded after loading · R skipped by ray guidance');
    this.addRow(pipeline, 'wastedRate', 'Wasted', 'Share of loaded bricks discarded before use');

    const memory = section('Memory');
    this.addRow(memory, 'gpuTotal', 'GPU');
    this.addRow(memory, 'gpuAtlas', 'Atlas');
    this.addRow(memory, 'gpuTargets', 'Targets', 'Render targets: colour, accumulation and history buffers');
    this.addMeter(memory, 'labels', 'Label pool');
    this.addMeter(memory, 'brickCache', 'Brick cache');
    this.addMeter(memory, 'chunkCache', 'Chunk cache');
    this.addRow(memory, 'brickEvictions', 'Cache evictions');
    this.addRow(memory, 'jsHeap', 'JS heap');
    this.addRow(memory, 'refused', 'Refused', 'Atlas allocations refused: the view needs more bricks than fit');
  }

  private mountStatusStrip(): void {
    const strip = document.createElement('div');
    strip.className = 'status-strip';
    strip.title = 'Click for diagnostics (or press d)';
    strip.innerHTML = `
      <div class="status-strip-left">
        <span class="status-dot"></span>
        <span class="status-stream-text">idle</span>
      </div>
      <div class="status-strip-right">
        <span class="status-dataset-text"></span>
      </div>
    `;
    this.statusCenter.className = 'status-strip-center';
    // Clicks on its controls don't open the diagnostics like the rest of the strip
    this.statusCenter.addEventListener('click', (e) => e.stopPropagation());
    strip.querySelector('.status-strip-left')!.after(this.statusCenter);
    document.body.appendChild(strip);
    strip.addEventListener('click', () => this.sidebar.toggle('diagnostics'));

    this.stripDot = strip.querySelector('.status-dot');
    this.stripStreamText = strip.querySelector('.status-stream-text');
    this.stripDatasetText = strip.querySelector('.status-dataset-text');
  }

  /** Static facts about the dataset, in a popover under its name in the top bar. */
  private mountDatasetDetails(): void {
    const name = document.getElementById('dataset-name');
    if (!name) return;
    const popover = document.createElement('div');
    popover.className = 'dataset-popover';
    popover.hidden = true;
    for (const [key, label] of [['dimensions', 'Size'], ['dtype', 'Data type'], ['fileSize', 'Raw size'],
      ['spacing', 'Spacing'], ['lodLevels', 'Levels'], ['textureFormat', 'GPU format']] as const) {
      const { el, valueEl } = createRow(label);
      popover.appendChild(el);
      this.datasetRows[key] = valueEl;
    }
    document.body.appendChild(popover);

    const show = (visible: boolean) => {
      popover.hidden = !visible;
      name.setAttribute('aria-expanded', String(visible));
      if (visible) popover.style.left = `${name.getBoundingClientRect().left}px`;
    };
    name.setAttribute('aria-expanded', 'false');
    name.addEventListener('click', () => show(popover.hidden));
    document.addEventListener('pointerdown', (e) => {
      if (!popover.hidden && !popover.contains(e.target as Node) && !name.contains(e.target as Node)) show(false);
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); });
  }

  private wireDebugTriggers(): void {
    const params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '1') this.sidebar.open('diagnostics');

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'd' && e.key !== 'D') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      this.sidebar.toggle('diagnostics');
    });
  }

  /** Sets the static (dataset-level) info fields and starts the periodic update loop. */
  setDatasetInfo(
    metadata: VolumeMetadata,
    textureFormat: GPUTextureFormat,
    opts: DatasetInfoOptions = {},
  ): void {
    const dims = metadata.dimensions;
    const chSuffix = metadata.numChannels > 1 ? ` × ${metadata.numChannels}ch` : '';
    const rows = this.datasetRows;
    if (rows.dimensions) {
      rows.dimensions.textContent = `${dims[0]} × ${dims[1]} × ${dims[2]}${chSuffix}`;
      rows.dtype!.textContent = dtypeLabel(metadata);

      const totalVoxels = dims[0] * dims[1] * dims[2];
      const channelMultiplier = opts.fileSizeChannelMultiplier ?? 1;
      rows.fileSize!.textContent = `${mb(totalVoxels * dtypeBytes(metadata) * channelMultiplier)} MB`;

      const spacing = metadata.voxelSpacing ?? [1, 1, 1];
      rows.spacing!.textContent = `${spacing[0].toFixed(2)} × ${spacing[1].toFixed(2)} × ${spacing[2].toFixed(2)}`;

      const codec = opts.includeCodec ? metadata.compression : undefined;
      rows.lodLevels!.textContent = `${metadata.levels.length} (LOD 0-${metadata.maxLod})${codec ? ` · ${codec}` : ''}`;

      rows.textureFormat!.textContent = textureFormat + (textureFormat === 'r8unorm' && metadata.bitDepth === 16 ? ' (⚠️ downsampled)' : '');
    }

    const stripSummary = `${dims[0]}×${dims[1]}×${dims[2]}${chSuffix} · ${dtypeLabel(metadata)}`;
    if (this.stripDatasetText) this.stripDatasetText.textContent = stripSummary;
  }

  /** Wires the streaming manager (and optional milestone and memory sources) and starts the 4×/s update loop. */
  bindStreaming(manager: StreamingManager, milestones?: () => LoadMilestones, memory?: () => MemoryStats): void {
    this.streamingManager = manager;
    this.milestones = milestones ?? null;
    this.memory = memory ?? null;
    if (this.statsUpdateInterval !== null) return;
    this.statsUpdateInterval = window.setInterval(() => this.updateStats(), 250); // 4x/s
  }

  private updateStats(): void {
    if (!this.streamingManager) return;
    const stats = this.streamingManager.getStats();
    const throughputMBps = stats.bytesPerSecond / (1024 * 1024);

    // Status strip — always on. The center spinner only covers the pre-first-render
    // phase; ongoing streaming activity lives here.
    const isActive = stats.pendingCount > 0;
    this.stripDot?.classList.toggle('active', isActive);
    if (this.stripStreamText) {
      this.stripStreamText.textContent = isActive
        ? `Streaming ${stats.pendingCount} bricks · ${throughputMBps.toFixed(1)} MB/s`
        : 'Idle';
    }

    if (this.tabBody.hidden) return;

    // Summary
    if (this.frameTimes.length > 0) {
      const avgFrameTime = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.set('frame', `${avgFrameTime.toFixed(1)} ms · ${(1000 / avgFrameTime).toFixed(0)} fps`);
      this.drawSpark();
    }
    this.set('streaming', isActive ? `${stats.pendingCount} pending · ${throughputMBps.toFixed(1)} MB/s` : 'Converged');
    this.setMeter('atlas', stats.atlasUsage, stats.atlasCapacity,
      `${((stats.atlasUsage / stats.atlasCapacity) * 100).toFixed(0)}%`);
    const pt = stats.pipelineTimings;
    const m = this.memory?.();
    const pct = (ratio: number) => `${(ratio * 100).toFixed(0)}%`;
    const brickHit = m ? pct(m.cpu.brickCacheHitRatio) : '—';
    const chunkHit = pt.chunkCacheHitRatio !== undefined ? pct(pt.chunkCacheHitRatio) : '—';
    this.set('cacheHits', `${brickHit} · ${chunkHit}`);

    // Streaming
    this.set('pendingBricks', `${stats.pendingCount}`);
    this.set('evictedBricks', `${stats.evictedCount}`);
    this.set('throughput', `${throughputMBps.toFixed(2)} MB/s`);
    this.set('totalDownloaded', `${(stats.totalBytesDownloaded / (1024 * 1024)).toFixed(2)} MB`);
    this.set('brickLatency', stats.avgBrickLatencyMs > 0 ? `${stats.avgBrickLatencyMs.toFixed(1)} ms` : null);
    // Dataset open → first frame with resident data (presentation proxy, else submit)
    const ms = this.milestones?.();
    const firstContent = ms?.firstContentFrame ?? ms?.firstContentSubmit ?? null;
    this.set('firstContent', ms && firstContent !== null ? `${(firstContent - ms.datasetOpenStart).toFixed(0)} ms` : null);

    // Pipeline
    const timing = (v: number) => (pt.sampleCount > 0 ? `${v.toFixed(1)} ms` : null);
    this.set('pipelineQueue', timing(pt.avgQueueMs));
    this.set('pipelineFetch', timing(pt.avgFetchMs));
    this.set('pipelineAssembly', timing(pt.avgAssemblyMs));
    this.set('pipelineUpload', timing(pt.avgUploadMs));
    const c = stats.bricksCommitted;
    const w = stats.bricksDiscarded;
    this.set('brickLifecycle', `D ${stats.bricksDispatched} · C ${c} · X ${stats.bricksCancelled} · W ${w}`
      + (stats.rayCulledCount > 0 ? ` · R ${stats.rayCulledCount}` : ''));
    this.set('wastedRate', c + w > 0 ? `${((w / (c + w)) * 100).toFixed(1)}%` : null);

    if (m) this.updateMemory(m);
  }

  private updateMemory(m: MemoryStats): void {
    const views = m.gpu.views > 1 ? ` · ${m.gpu.views} views` : '';
    this.set('gpuTotal', `${mb(m.gpu.totalBytes)} MB`);
    this.set('gpuAtlas', `${mb(m.gpu.atlasBytes)} MB`);
    this.set('gpuTargets', `${mb(m.gpu.renderTargetBytes)} MB${views} · ${m.gpu.scaleSets} sets`);
    const labels = m.gpu.labelBytes > 0 || m.pressure.labelPoolGrows > 0;
    this.setMeter('labels', m.gpu.labelBytes, m.gpu.labelMaxBytes,
      labels ? `${mb(m.gpu.labelBytes)} / ${mb(m.gpu.labelMaxBytes)} MB` : null);
    this.setMeter('brickCache', m.cpu.brickCacheBytes, m.cpu.brickCacheMaxBytes,
      `${mb(m.cpu.brickCacheBytes)} / ${mb(m.cpu.brickCacheMaxBytes)} MB`);
    this.setMeter('chunkCache', m.cpu.chunkCacheBytes, m.cpu.chunkCacheMaxBytes,
      `${mb(m.cpu.chunkCacheBytes)} / ${mb(m.cpu.chunkCacheMaxBytes)} MB`);
    this.set('brickEvictions', `${m.pressure.brickCacheEvictions}`);
    this.set('jsHeap', m.cpu.jsHeapBytes !== null ? `${mb(m.cpu.jsHeapBytes)} MB` : null);
    this.set('refused', `${m.pressure.allocationsRefused}`);
  }

  /** Frame times of the last 60 frames, newest on the right, scaled to the slowest. */
  private drawSpark(): void {
    const ctx = this.spark.getContext('2d');
    if (!ctx) return;
    const { width, height } = this.spark;
    const times = this.frameTimes;
    const max = Math.max(...times, 1);
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = '#2f81f7';
    ctx.lineWidth = devicePixelRatio;
    ctx.beginPath();
    times.forEach((t, i) => {
      const x = (i / Math.max(1, times.length - 1)) * width;
      const y = height - (t / max) * (height - ctx.lineWidth) - ctx.lineWidth / 2;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  /** Record a frame time for performance tracking. Call once per frame from the render loop. */
  recordFrame(): void {
    const now = performance.now();
    if (this.lastFrameTime > 0) {
      const delta = now - this.lastFrameTime;
      this.frameTimes.push(delta);
      // Keep last 60 frames for averaging
      if (this.frameTimes.length > 60) {
        this.frameTimes.shift();
      }
    }
    this.lastFrameTime = now;
  }
}

/** MB with one decimal under 100 MB, whole numbers above. */
function mb(bytes: number): string {
  const v = bytes / (1024 * 1024);
  return v < 100 ? v.toFixed(1) : v.toFixed(0);
}

/** Bytes per source voxel: from the dtype when known (float32 is 4), else the stored bit depth. */
function dtypeBytes(metadata: VolumeMetadata): number {
  const bits = /(\d+)$/.exec(metadata.dtype ?? '')?.[1];
  return bits ? Number(bits) / 8 : metadata.bitDepth / 8;
}

/** Source data type by its dtype name (uint8, uint16, int16, float32, …), as on the gallery cards.
 *  Providers without a dtype (Kiln's sharded binary) store unsigned integers of their bit depth. */
function dtypeLabel(metadata: VolumeMetadata): string {
  return metadata.dtype ?? (metadata.isFloat ? 'float32' : `uint${metadata.bitDepth}`);
}
