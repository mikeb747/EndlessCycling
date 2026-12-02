import type { CloudLodTelemetry } from './cloudTaaLod';
import type { GraphicsQuality } from './types';

export type PerfFeatureKey =
  | 'volumetricClouds'
  | 'shadows'
  | 'motionBlur'
  | 'treesAndBushes'
  | 'terrain'
  | 'roadDetails'
  | 'grassAndFlowers'
  | 'particles';

export type PerfFeatureToggles = Record<PerfFeatureKey, boolean>;

export interface PerfFeatureMeta {
  key: PerfFeatureKey;
  label: string;
  costType: 'GPU Fragment' | 'GPU Pass' | 'GPU Fillrate' | 'GPU Vertex+Frag' | 'GPU Instanced' | 'CPU + GPU';
  detail: string;
}

export const PERF_FEATURES: readonly PerfFeatureMeta[] = [
  {
    key: 'volumetricClouds',
    label: 'Volumetric Sky Clouds',
    costType: 'GPU Fragment',
    detail: 'Low-res TAA upsampled 3D-LUT clouds + dynamic <40 FPS LOD',
  },
  {
    key: 'shadows',
    label: 'Dynamic Shadow Map',
    costType: 'GPU Pass',
    detail: 'Adaptive 30Hz/0.15m shadow pass + 4-quadrant caster culling',
  },
  {
    key: 'motionBlur',
    label: 'Motion Blur Post-FX',
    costType: 'GPU Fillrate',
    detail: 'Zero-MSAA HalfFloat target + early-out radial blur + fused ACES',
  },
  {
    key: 'treesAndBushes',
    label: 'Trees & Bushes',
    costType: 'GPU Vertex+Frag',
    detail: '4-quadrant instanced oaks, <98m distance-gated wind & leaf shader',
  },
  {
    key: 'terrain',
    label: 'Terrain & Grass Shader',
    costType: 'GPU Fragment',
    detail: 'Early-out (<95m/<240m) procedural grass blades + dual-lobe Mie fog',
  },
  {
    key: 'roadDetails',
    label: 'Walls, Verge & Road Props',
    costType: 'GPU Vertex+Frag',
    detail: '4-quadrant walls, wall-base AO, Specular AA road & instanced milestones',
  },
  {
    key: 'grassAndFlowers',
    label: '3D Grass & Wildflowers',
    costType: 'GPU Instanced',
    detail: 'Up to 2,860 wind-swaying instanced clumps + hay bales',
  },
  {
    key: 'particles',
    label: 'Wind & Tire Spray',
    costType: 'CPU + GPU',
    detail: 'Per-frame matrix sim for wind leaves, pollen & tire spray',
  },
] as const;

export function createDefaultPerfToggles(): PerfFeatureToggles {
  return {
    volumetricClouds: true,
    shadows: true,
    motionBlur: true,
    treesAndBushes: true,
    terrain: true,
    roadDetails: true,
    grassAndFlowers: true,
    particles: true,
  };
}

export interface PerfCpuTimings {
  physicsMs: number;
  skyMs: number;
  floraMs: number;
  sprayMs: number;
  audioMs: number;
  renderMs: number;
  totalCpuMs: number;
}

export interface PerfRendererStats {
  drawCalls: number;
  triangles: number;
  lines: number;
  geometries: number;
  textures: number;
  programs: number;
  pixelRatio: number;
  width: number;
  height: number;
  shadowsEnabled: boolean;
  quality: GraphicsQuality;
  cloudLod?: CloudLodTelemetry;
}

export interface PerfRawFeatureSample {
  key: PerfFeatureKey;
  disabledFrameMs: number;
  disabledDrawCalls: number;
  disabledTriangles: number;
}

export interface PerfFeatureCostResult {
  key: PerfFeatureKey;
  label: string;
  costType: PerfFeatureMeta['costType'];
  detail: string;
  baselineFrameMs: number;
  disabledFrameMs: number;
  savedMs: number;
  costPct: number;
  drawCallsSaved: number;
  trianglesSaved: number;
}

export interface FlickerLayerAuditItem {
  id: string;
  label: string;
  elevationMm: number;
  gapFromPrevMm: number | null;
  polygonOffset: string;
  renderOrder: number;
  highlightHex: string | null;
  status: 'ok' | 'warn';
}

export interface FlickerAuditReport {
  cameraNear: number;
  cameraFar: number;
  depthRatio: number;
  minClearanceMm: number;
  allLayersClear: boolean;
  highlightEnabled: boolean;
  shadowSpanMeters: number;
  shadowTexelCm: number;
  shadowSoftness: number;
  layers: FlickerLayerAuditItem[];
}

export interface PerfSnapshot {
  avgFps: number;
  onePercentLowFps: number;
  frameTimeMs: number;
  cpu: PerfCpuTimings;
  renderer: PerfRendererStats;
  toggles: PerfFeatureToggles;
  flickerAudit: FlickerAuditReport;
  benchmarkRunning: boolean;
  benchmarkProgress: number;
  benchmarkStepLabel: string | null;
  benchmarkResults: PerfFeatureCostResult[];
  benchmarkBaselineMs: number | null;
}

export interface FlickerAuditLayerInput {
  id: string;
  label: string;
  elevationMeters: number;
  polygonOffset: string;
  renderOrder: number;
  highlightHex: string | null;
}

export const MIN_SAFE_LAYER_GAP_MM = 6;

/**
 * Pure deterministic audit of the vertical road-overlay stack and camera depth precision.
 * Flags any adjacent layer pair separated by less than MIN_SAFE_LAYER_GAP_MM (6 mm) as 'warn'.
 */
export function buildFlickerAuditReport(params: {
  cameraNear: number;
  cameraFar: number;
  highlightEnabled: boolean;
  shadowSpanMeters: number;
  shadowMapSize: number;
  shadowSoftness: number;
  layers: readonly FlickerAuditLayerInput[];
}): FlickerAuditReport {
  const sorted = [...params.layers].sort((a, b) => a.elevationMeters - b.elevationMeters);
  let minClearanceMm = Number.POSITIVE_INFINITY;
  let allLayersClear = true;

  const audited: FlickerLayerAuditItem[] = sorted.map((layer, idx) => {
    const elevationMm = Math.round(layer.elevationMeters * 1000);
    if (idx === 0) {
      return {
        id: layer.id,
        label: layer.label,
        elevationMm,
        gapFromPrevMm: null,
        polygonOffset: layer.polygonOffset,
        renderOrder: layer.renderOrder,
        highlightHex: layer.highlightHex,
        status: 'ok',
      };
    }
    const prevMm = Math.round(sorted[idx - 1].elevationMeters * 1000);
    const gapFromPrevMm = elevationMm - prevMm;
    if (gapFromPrevMm < minClearanceMm) {
      minClearanceMm = gapFromPrevMm;
    }
    const status: 'ok' | 'warn' = gapFromPrevMm >= MIN_SAFE_LAYER_GAP_MM ? 'ok' : 'warn';
    if (status === 'warn') {
      allLayersClear = false;
    }
    return {
      id: layer.id,
      label: layer.label,
      elevationMm,
      gapFromPrevMm,
      polygonOffset: layer.polygonOffset,
      renderOrder: layer.renderOrder,
      highlightHex: layer.highlightHex,
      status,
    };
  });

  if (!Number.isFinite(minClearanceMm)) {
    minClearanceMm = 0;
  }

  const safeNear = Math.max(0.01, params.cameraNear);
  const safeMap = Math.max(256, params.shadowMapSize);
  const shadowTexelCm = Number((((params.shadowSpanMeters * 2) / safeMap) * 100).toFixed(2));

  return {
    cameraNear: Number(safeNear.toFixed(2)),
    cameraFar: Math.round(params.cameraFar),
    depthRatio: Math.round(params.cameraFar / safeNear),
    minClearanceMm,
    allLayersClear,
    highlightEnabled: params.highlightEnabled,
    shadowSpanMeters: params.shadowSpanMeters,
    shadowTexelCm,
    shadowSoftness: Math.round(params.shadowSoftness),
    layers: audited,
  };
}

/**
 * Pure deterministic ranking of measured live feature isolation samples.
 * Calculates real frame-time savings (ms and % of baseline frame budget), draw calls saved,
 * and triangles saved, ranked highest cost first.
 */
export function computeFeatureCostRanking(
  baselineFrameMs: number,
  baselineDrawCalls: number,
  baselineTriangles: number,
  samples: readonly PerfRawFeatureSample[]
): PerfFeatureCostResult[] {
  const safeBaseline = Math.max(0.1, baselineFrameMs);
  const metaByKey = new Map<PerfFeatureKey, PerfFeatureMeta>(
    PERF_FEATURES.map((f) => [f.key, f])
  );

  const ranked: PerfFeatureCostResult[] = samples.map((s) => {
    const meta = metaByKey.get(s.key)!;
    const savedMs = Math.max(0, safeBaseline - s.disabledFrameMs);
    const costPct = Math.min(100, (savedMs / safeBaseline) * 100);
    return {
      key: s.key,
      label: meta.label,
      costType: meta.costType,
      detail: meta.detail,
      baselineFrameMs: safeBaseline,
      disabledFrameMs: Math.max(0.1, s.disabledFrameMs),
      savedMs,
      costPct,
      drawCallsSaved: Math.max(0, Math.round(baselineDrawCalls - s.disabledDrawCalls)),
      trianglesSaved: Math.max(0, Math.round(baselineTriangles - s.disabledTriangles)),
    };
  });

  ranked.sort((a, b) => {
    if (Math.abs(b.savedMs - a.savedMs) > 0.05) {
      return b.savedMs - a.savedMs;
    }
    if (b.trianglesSaved !== a.trianglesSaved) {
      return b.trianglesSaved - a.trianglesSaved;
    }
    return b.drawCallsSaved - a.drawCallsSaved;
  });

  return ranked;
}

/**
 * Zero-GC rolling frame-time & CPU-subsystem EMA tracker used while the Performance Analyzer is open.
 */
export class PerfRollingTracker {
  private readonly frameRing = new Float32Array(120);
  private readonly sortedScratch = new Float32Array(120);
  private ringCursor = 0;
  private ringCount = 0;

  private physicsMs = 0;
  private skyMs = 0;
  private floraMs = 0;
  private sprayMs = 0;
  private audioMs = 0;
  private renderMs = 0;
  private initialized = false;

  reset() {
    this.ringCursor = 0;
    this.ringCount = 0;
    this.initialized = false;
    this.physicsMs = 0;
    this.skyMs = 0;
    this.floraMs = 0;
    this.sprayMs = 0;
    this.audioMs = 0;
    this.renderMs = 0;
  }

  recordFrame(
    frameDeltaMs: number,
    physicsMs: number,
    skyMs: number,
    floraMs: number,
    sprayMs: number,
    audioMs: number,
    renderMs: number
  ) {
    const clampedFrame = Math.max(0.1, Math.min(250, frameDeltaMs));
    this.frameRing[this.ringCursor] = clampedFrame;
    this.ringCursor = (this.ringCursor + 1) % this.frameRing.length;
    if (this.ringCount < this.frameRing.length) {
      this.ringCount++;
    }

    const alpha = this.initialized ? 0.14 : 1.0;
    this.initialized = true;
    this.physicsMs += (physicsMs - this.physicsMs) * alpha;
    this.skyMs += (skyMs - this.skyMs) * alpha;
    this.floraMs += (floraMs - this.floraMs) * alpha;
    this.sprayMs += (sprayMs - this.sprayMs) * alpha;
    this.audioMs += (audioMs - this.audioMs) * alpha;
    this.renderMs += (renderMs - this.renderMs) * alpha;
  }

  getSummary(): {
    avgFps: number;
    onePercentLowFps: number;
    frameTimeMs: number;
    cpu: PerfCpuTimings;
  } {
    const count = this.ringCount;
    if (count === 0) {
      return {
        avgFps: 0,
        onePercentLowFps: 0,
        frameTimeMs: 0,
        cpu: {
          physicsMs: 0,
          skyMs: 0,
          floraMs: 0,
          sprayMs: 0,
          audioMs: 0,
          renderMs: 0,
          totalCpuMs: 0,
        },
      };
    }

    let sum = 0;
    for (let i = 0; i < count; i++) {
      const v = this.frameRing[i];
      sum += v;
      this.sortedScratch[i] = v;
    }
    const avgFrameMs = sum / count;
    const avgFps = Math.round(1000 / Math.max(0.1, avgFrameMs));

    // Sort active slice descending (worst frames first) to compute 1% low FPS cleanly
    const slice = this.sortedScratch.subarray(0, count);
    slice.sort(); // ascending; highest frame times are at the end
    const worstBucket = Math.max(1, Math.ceil(count * 0.05));
    let worstSum = 0;
    for (let i = count - worstBucket; i < count; i++) {
      worstSum += slice[i];
    }
    const worstFrameMs = worstSum / worstBucket;
    const onePercentLowFps = Math.round(1000 / Math.max(0.1, worstFrameMs));

    const totalCpuMs =
      this.physicsMs +
      this.skyMs +
      this.floraMs +
      this.sprayMs +
      this.audioMs +
      this.renderMs;

    return {
      avgFps,
      onePercentLowFps,
      frameTimeMs: avgFrameMs,
      cpu: {
        physicsMs: this.physicsMs,
        skyMs: this.skyMs,
        floraMs: this.floraMs,
        sprayMs: this.sprayMs,
        audioMs: this.audioMs,
        renderMs: this.renderMs,
        totalCpuMs,
      },
    };
  }
}
