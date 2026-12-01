import {
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isRouteId,
  type BiomeDefinition,
} from './biomes';
import type {
  CheckpointDef,
  DistanceMarkerDef,
  RoadQueryResult,
  RouteId,
  TrackPoint,
} from './types';

export const ROAD_HALF_WIDTH = 4.4; // Generous ~8.8m two-lane country tarmac feel so driving is joyful & navigable
export const ROAD_SURFACE_OFFSET = 0.18; // Raised country lane crown above roadbed to keep tarmac cleanly clear of terrain
export const VERGE_WIDTH = 4.5; // Grassy wildflower shoulder before stone walls / fences
export const WALL_OFFSET = ROAD_HALF_WIDTH + 2.6; // 7.0m from centerline
export const DISTANCE_MARKER_OFFSET = ROAD_HALF_WIDTH + 1.05; // 5.45m from centerline (cleanly on grassy verge inside stone walls)
export const OUTER_DRIVE_LIMIT = ROAD_HALF_WIDTH + 9.5; // Maximum off-road excursion if no wall

/**
 * Visual vertical lift so bicycle tires rest flush on top of the raised tarmac ribbon
 * (ROAD_SURFACE_OFFSET) and smoothly blend back to terrain height across the grassy verge edge.
 */
export function computeRoadSurfaceLift(distanceFromRoadCenter: number): number {
  const clearLift = ROAD_SURFACE_OFFSET + 0.006;
  if (distanceFromRoadCenter <= ROAD_HALF_WIDTH) {
    return clearLift;
  }
  const edgeBlend = 0.55;
  if (distanceFromRoadCenter >= ROAD_HALF_WIDTH + edgeBlend) {
    return 0;
  }
  const t = (distanceFromRoadCenter - ROAD_HALF_WIDTH) / edgeBlend;
  const smooth = 1 - t * t * (3 - 2 * t);
  return clearLift * smooth;
}

/** Deterministic 2D hash in [0, 1) */
export function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Smooth 2D value noise in [0, 1] */
export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** 3-octave FBM noise in [0, 1] */
export function fbm2D(x: number, z: number): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    value += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.05;
    amp *= 0.45;
  }
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export interface BridgeSite {
  sampleIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  heading: number;
}

export interface TrackSampleAtS {
  sampleIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  curvature: number;
  slope: number;
  nearRightGate: boolean;
}

export interface TrackData {
  routeId: RouteId;
  biome: BiomeDefinition;
  points: TrackPoint[];
  totalLength: number;
  checkpoints: CheckpointDef[];
  distanceMarkers: DistanceMarkerDef[];
  bridgeSite: BridgeSite;
  spawnPoint: { x: number; y: number; z: number; heading: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  queryRoad: (x: number, z: number, hintIndex?: number) => RoadQueryResult;
  sampleTrackAtS: (rawS: number) => TrackSampleAtS;
  groundHeightAt: (x: number, z: number) => number;
  baseValleyHeightAt: (x: number, z: number) => number;
  patchTypeAt: (x: number, z: number) => 'meadow' | 'clover' | 'wheat' | 'woodland';
}

export function createTrackData(
  routeIdOrSamples?: RouteId | number,
  samplesPerSegmentArg = 24
): TrackData {
  const routeId: RouteId = isRouteId(routeIdOrSamples)
    ? routeIdOrSamples
    : DEFAULT_ROUTE_ID;
  const samplesPerSegment =
    typeof routeIdOrSamples === 'number' ? routeIdOrSamples : samplesPerSegmentArg;

  const biome = getBiomeDefinition(routeId);
  const controlPoints = biome.controlPoints;
  const checkpointLabels = biome.checkpointLabels;
  const n = controlPoints.length;
  const totalSamples = n * samplesPerSegment;
  const rawPts: Array<{
    x: number;
    y: number;
    z: number;
    zone: string;
    wallL: boolean;
    wallR: boolean;
  }> = [];

  for (let seg = 0; seg < n; seg++) {
    const p0 = controlPoints[(seg - 1 + n) % n];
    const p1 = controlPoints[seg];
    const p2 = controlPoints[(seg + 1) % n];
    const p3 = controlPoints[(seg + 2) % n];

    for (let j = 0; j < samplesPerSegment; j++) {
      const t = j / samplesPerSegment;
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
      const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t);
      const ref = t < 0.5 ? p1 : p2;
      rawPts.push({
        x,
        y,
        z,
        zone: ref.zone,
        wallL: ref.wallL,
        wallR: ref.wallR,
      });
    }
  }

  // Reserve a clean opening in dry-stone walls around the scenic brook bridge site
  const bridgeSampleIndex = Math.floor(biome.bridgeFraction * totalSamples) % totalSamples;

  const points: TrackPoint[] = [];
  let accumS = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < totalSamples; i++) {
    const prev = rawPts[(i - 1 + totalSamples) % totalSamples];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % totalSamples];

    if (i > 0) {
      accumS += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    }

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    const hLen = Math.hypot(tx, tz) || 1;
    const htx = tx / hLen;
    const htz = tz / hLen;
    // Right vector in Three.js XZ plane (facing forward = (htx, htz), up = +Y): right = forward x up = (-htz, htx)
    const rx = -htz;
    const rz = htx;

    // Estimate curvature
    const d1x = curr.x - prev.x;
    const d1z = curr.z - prev.z;
    const d2x = next.x - curr.x;
    const d2z = next.z - curr.z;
    const cross = d1x * d2z - d1z * d2x;
    const segLen = Math.hypot(d2x, d2z) || 1;
    const curvature = cross / (segLen * segLen * segLen + 1e-4);

    // Clear dry-stone walls within ±3 samples of the brook bridge so stone bridge parapets sit cleanly
    const distToBridge = Math.min(
      Math.abs(i - bridgeSampleIndex),
      totalSamples - Math.abs(i - bridgeSampleIndex)
    );
    const onBridgeSpan = distToBridge <= 3;

    const wallL = onBridgeSpan ? false : curr.wallL;
    const wallR = onBridgeSpan ? false : curr.wallR;

    // Place scenic wooden farm gates periodically on stone-walled right sections (including near spawn!)
    const hasFarmGateRight =
      wallR && (i === 14 || i === 120 || i === 230 || i === 330);

    minX = Math.min(minX, curr.x);
    maxX = Math.max(maxX, curr.x);
    minZ = Math.min(minZ, curr.z);
    maxZ = Math.max(maxZ, curr.z);

    points.push({
      x: curr.x,
      y: curr.y,
      z: curr.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      s: accumS,
      curvature,
      hasStoneWallLeft: wallL,
      hasStoneWallRight: wallR,
      hasFarmGateRight,
      zoneName: curr.zone,
    });
  }

  const last = rawPts[totalSamples - 1];
  const first = rawPts[0];
  const totalLength = accumS + Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);

  const bp = points[bridgeSampleIndex];
  const bridgeSite: BridgeSite = {
    sampleIndex: bridgeSampleIndex,
    s: bp.s,
    x: bp.x,
    y: bp.y,
    z: bp.z,
    tx: bp.tx,
    tz: bp.tz,
    rx: bp.rx,
    rz: bp.rz,
    heading: Math.atan2(bp.tx, bp.tz),
  };

  // Build 8 evenly spaced checkpoints around the loop
  const checkpoints: CheckpointDef[] = [];
  const cpCount = 8;
  for (let c = 0; c < cpCount; c++) {
    // First checkpoint is ~180m ahead of spawn so player hits it shortly after starting
    const idx = Math.floor(((c + 0.55) / cpCount) * totalSamples) % totalSamples;
    const pt = points[idx];
    checkpoints.push({
      index: c,
      sampleIndex: idx,
      s: pt.s,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      tx: pt.tx,
      tz: pt.tz,
      name: pt.zoneName,
      signLabel: checkpointLabels[c % checkpointLabels.length],
    });
  }

  // Spatial lookup grid for ultra-fast O(1) road queries during terrain & physics
  const cellSize = 18;
  const grid = new Map<string, number[]>();
  const keyOf = (cx: number, cz: number) => `${cx},${cz}`;

  for (let i = 0; i < points.length; i++) {
    const cx = Math.floor(points[i].x / cellSize);
    const cz = Math.floor(points[i].z / cellSize);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const k = keyOf(cx + ox, cz + oz);
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(i);
      }
    }
  }

  function queryRoad(x: number, z: number, hintIndex?: number): RoadQueryResult {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    // Try local window around hintIndex first (fast path for vehicle physics)
    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < points.length) {
      const windowRadius = 24;
      for (let off = -windowRadius; off <= windowRadius; off++) {
        const idx = (hintIndex + off + points.length) % points.length;
        const p = points[idx];
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }

    // If no hint or far from hint, check spatial grid
    if (bestDistSq > 400) {
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      const candidates = grid.get(keyOf(cx, cz));
      if (candidates && candidates.length > 0) {
        for (let i = 0; i < candidates.length; i++) {
          const idx = candidates[i];
          const p = points[idx];
          const dx = x - p.x;
          const dz = z - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = idx;
          }
        }
      } else {
        // Fallback full scan (only for distant terrain vertices far from road)
        for (let i = 0; i < points.length; i += 2) {
          const p = points[i];
          const dx = x - p.x;
          const dz = z - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    }

    // Project onto BOTH incident segments (prev -> bestIdx AND bestIdx -> next) and pick the closer one.
    // This guarantees 100% C0-continuous elevation & road centerline with zero sawtooth bouncing!
    const total = points.length;
    const prevIdx = (bestIdx - 1 + total) % total;
    const nextIdx = (bestIdx + 1) % total;

    const projectOntoSegment = (idxA: number, idxB: number) => {
      const a = points[idxA];
      const b = points[idxB];
      const sdx = b.x - a.x;
      const sdz = b.z - a.z;
      const lenSq = sdx * sdx + sdz * sdz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * sdx + (z - a.z) * sdz) / lenSq));
      const cx = a.x + sdx * t;
      const cy = a.y + (b.y - a.y) * t;
      const cz = a.z + sdz * t;
      const ddx = x - cx;
      const ddz = z - cz;
      return {
        idxA,
        a,
        b,
        t,
        segLen: Math.sqrt(lenSq),
        cx,
        cy,
        cz,
        distSq: ddx * ddx + ddz * ddz,
      };
    };

    const segPrev = projectOntoSegment(prevIdx, bestIdx);
    const segNext = projectOntoSegment(bestIdx, nextIdx);
    const bestSeg = segPrev.distSq <= segNext.distSq ? segPrev : segNext;

    const { a, b, t: projT, cx: centerX, cy: centerY, cz: centerZ, segLen } = bestSeg;

    // Smoothly interpolate tangent & right vectors along the active segment
    const rawTx = a.tx + (b.tx - a.tx) * projT;
    const rawTz = a.tz + (b.tz - a.tz) * projT;
    const tLen = Math.hypot(rawTx, rawTz) || 1;
    const tx = rawTx / tLen;
    const tz = rawTz / tLen;
    const rx = -tz;
    const rz = tx;

    const dx = x - centerX;
    const dz = z - centerZ;
    const lateralOffset = dx * rx + dz * rz;
    const distance = Math.hypot(dx, dz);

    return {
      sampleIndex: bestSeg.idxA,
      s: a.s + projT * segLen,
      centerX,
      centerY,
      centerZ,
      tx,
      tz,
      rx,
      rz,
      lateralOffset,
      distance,
      onRoad: Math.abs(lateralOffset) <= ROAD_HALF_WIDTH + 0.35,
      hasStoneWallLeft: projT < 0.5 ? a.hasStoneWallLeft : b.hasStoneWallLeft,
      hasStoneWallRight: projT < 0.5 ? a.hasStoneWallRight : b.hasStoneWallRight,
      zoneName: projT < 0.5 ? a.zoneName : b.zoneName,
    };
  }

  /**
   * Natural countryside valley topography tailored per route/biome.
   * 'dales' preserves the exact original Lake District / Yorkshire Dales elevation formula.
   */
  function baseValleyHeightAt(x: number, z: number): number {
    // Center of the valley bowl is near (130, -40)
    const vx = x - 130;
    const vz = z + 40;
    const radial = Math.hypot(vx * 0.72, vz * 0.85);

    const rolling = (fbm2D(x * 0.0085 + 11.3, z * 0.0085 - 5.7) - 0.42) * 14.0;
    const detail = (valueNoise2D(x * 0.032, z * 0.032) - 0.5) * 2.2;

    if (routeId === 'coastal') {
      // Dramatic sea-cliff drop into western turquoise ocean (x < -28), sunlit chalk downs inland east
      const seaDrop = smoothstep(-24, -155, x);
      const seaFloor = -6.8 + (fbm2D(x * 0.015, z * 0.015) - 0.5) * 2.2;
      const inlandDowns =
        smoothstep(180, 395, x) * (24 + 34 * fbm2D(x * 0.008 + 2.2, z * 0.008 - 3.1));
      const northHeadland =
        smoothstep(-215, -390, z) * (18 + 22 * fbm2D(x * 0.009, z * 0.009));
      const landY = 4.6 + rolling * 0.9 + detail + inlandDowns + northHeadland;
      return landY * (1 - seaDrop) + seaFloor * seaDrop;
    }

    if (routeId === 'highland') {
      // Towering Scottish mountain peaks on outer rim + sunken central loch basin at (130, -25)
      const rimFactor = smoothstep(185, 410, radial);
      const peaks =
        rimFactor * (54 + 62 * fbm2D(x * 0.007 - 4.3, z * 0.007 + 6.1));
      const eastMunro =
        smoothstep(245, 420, x) * (32 + 34 * fbm2D(x * 0.009 + 1.4, z * 0.009));
      const westTor =
        smoothstep(-55, -240, x) * (28 + 32 * fbm2D(x * 0.01 + 5.2, z * 0.01));

      // Carve valley loch depression centered near (130, -25)
      const lx = (x - 130) / 86;
      const lz = (z + 25) / 96;
      const lochDist = Math.hypot(lx, lz);
      const lochBasin = 1 - smoothstep(0.42, 1.05, lochDist);

      const rawY = 4.2 + rolling * 1.15 + detail * 1.2 + peaks + eastMunro + westTor;
      return rawY * (1 - lochBasin) + (-2.4) * lochBasin;
    }

    if (routeId === 'autumn') {
      // Gentle rolling golden woodland hills with rich valley slopes
      const rimFactor = smoothstep(200, 420, radial);
      const forestHills =
        rimFactor * (28 + 38 * fbm2D(x * 0.007 + 7.2, z * 0.007 - 2.9));
      const eastRidge =
        smoothstep(235, 395, x) * (18 + 22 * fbm2D(x * 0.01 + 2.1, z * 0.01));
      const westSlope =
        smoothstep(-70, -245, x) * (18 + 20 * fbm2D(x * 0.011 + 6.0, z * 0.011));
      return 2.4 + rolling * 0.95 + detail + forestHills + eastRidge + westSlope;
    }

    // Default 'dales': exact original Yorkshire Dales / Lake District terrain
    const rimFactor = smoothstep(205, 420, radial);
    const fellRidges =
      rimFactor *
      (34 + 46 * fbm2D(x * 0.0065 - 3.1, z * 0.0065 + 8.4));

    const eastFell =
      smoothstep(230, 390, x) * (22 + 24 * fbm2D(x * 0.01, z * 0.01));
    const westHill =
      smoothstep(-65, -240, x) * (20 + 26 * fbm2D(x * 0.011 + 4, z * 0.011));

    return 1.2 + rolling + detail + fellRidges + eastFell + westHill;
  }

  /**
   * Smoothly blends terrain elevation into the exact road height along the lane
   * so tarmac, dry-stone walls, gates, and flora never clip or float, while
   * gently carving the brook gully outside the roadbed beneath the stone bridge.
   */
  function groundHeightAt(x: number, z: number): number {
    const road = queryRoad(x, z);
    const natural = baseValleyHeightAt(x, z);

    // Flatten roadbed cleanly across tarmac, verge, and dry-stone wall corridor, then blend gently up to 38m
    // so steep hillsides never ramp abruptly into the lane.
    const flatRadius = ROAD_HALF_WIDTH + 5.8;
    const blendOuter = 38.0;
    let height: number;
    if (road.distance <= flatRadius) {
      height = road.centerY;
    } else if (road.distance >= blendOuter) {
      height = natural;
    } else {
      const t = smoothstep(flatRadius, blendOuter, road.distance);
      height = road.centerY * (1 - t) + natural * t;
    }

    // Carve a gentle brook channel flowing perpendicular beneath the stone bridge outside the roadbed
    const bdx = x - bridgeSite.x;
    const bdz = z - bridgeSite.z;
    const alongRoad = Math.abs(bdx * bridgeSite.tx + bdz * bridgeSite.tz);
    const acrossRoad = Math.abs(bdx * bridgeSite.rx + bdz * bridgeSite.rz);
    if (alongRoad < 9.5 && acrossRoad > ROAD_HALF_WIDTH + 2.2 && acrossRoad < 42) {
      const channelMask =
        (1 - smoothstep(3.2, 9.5, alongRoad)) *
        smoothstep(ROAD_HALF_WIDTH + 2.2, ROAD_HALF_WIDTH + 6.0, acrossRoad) *
        (1 - smoothstep(28, 42, acrossRoad));
      height -= channelMask * 1.85;
    }

    return height;
  }

  /**
   * Patchwork farmland field classification tailored per route/biome.
   */
  function patchTypeAt(x: number, z: number): 'meadow' | 'clover' | 'wheat' | 'woodland' {
    if (routeId === 'autumn') {
      // Rich dense autumn woodland flanking most of the circuit with warm golden glades
      const wNoise = valueNoise2D(x * 0.011 + 3.4, z * 0.011 - 2.1);
      if (wNoise > 0.42) return 'woodland';
      if (wNoise < 0.24) return 'wheat';
      return 'meadow';
    }

    if (routeId === 'highland') {
      // Purple heather ('clover') & russet bracken ('wheat') moors with pine stands
      const hNoise = valueNoise2D(x * 0.013 - 1.7, z * 0.013 + 4.2);
      if (hNoise > 0.68) return 'woodland';
      if (hNoise > 0.36) return 'clover';
      if (hNoise > 0.16) return 'wheat';
      return 'meadow';
    }

    if (routeId === 'coastal') {
      // Sunlit sea-cliff meadows, golden chalk downs, and sheltered inland copses
      if (x > 195 && z > -60 && z < 120) return 'woodland';
      const cNoise = valueNoise2D(x * 0.012 + 5.1, z * 0.012 - 1.3);
      if (cNoise < 0.28) return 'wheat';
      if (cNoise < 0.62) return 'meadow';
      return 'clover';
    }

    // Original Yorkshire Dales patchwork agricultural fields
    if (x < -38 && z > -210 && z < 80) {
      return 'woodland';
    }
    if (x > 190 && z > -30 && z < 110) {
      return 'woodland';
    }
    const rx = x * 0.88 + z * 0.47;
    const rz = -x * 0.47 + z * 0.88;
    const cellX = Math.floor(rx / 72);
    const cellZ = Math.floor(rz / 58);
    const h = hash2D(cellX + 37, cellZ + 91);
    if (h < 0.22) return 'wheat';
    if (h < 0.56) return 'clover';
    return 'meadow';
  }

  /**
   * Samples an interpolated centerline point at any arc-length s (mod totalLength)
   * along the closed circuit, plus slope, curvature, and nearby gate check.
   */
  function sampleTrackAtS(rawS: number): TrackSampleAtS {
    const sWrapped = ((rawS % totalLength) + totalLength) % totalLength;
    const total = points.length;
    let idxA = total - 1;
    for (let i = 0; i < total - 1; i++) {
      if (sWrapped >= points[i].s && sWrapped < points[i + 1].s) {
        idxA = i;
        break;
      }
    }
    const idxB = (idxA + 1) % total;
    const a = points[idxA];
    const b = points[idxB];
    const segLen = idxB === 0 ? totalLength - a.s : b.s - a.s;
    const t = segLen > 1e-4 ? Math.max(0, Math.min(1, (sWrapped - a.s) / segLen)) : 0;

    const rawTx = a.tx + (b.tx - a.tx) * t;
    const rawTz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.hypot(rawTx, rawTz) || 1;
    const tx = rawTx / tLen;
    const tz = rawTz / tLen;
    const rx = -tz;
    const rz = tx;
    const slope = segLen > 1e-3 ? (b.y - a.y) / segLen : 0;
    const curvature = a.curvature + (b.curvature - a.curvature) * t;

    let nearRightGate = false;
    for (let off = -2; off <= 2; off++) {
      if (points[(idxA + off + total) % total].hasFarmGateRight) {
        nearRightGate = true;
        break;
      }
    }

    return {
      sampleIndex: idxA,
      s: sWrapped,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      tx,
      tz,
      rx,
      rz,
      curvature,
      slope,
      nearRightGate,
    };
  }

  // Procedural countdown distance marker posts leading into every major checkpoint (150m, 100m, 50m, 25m)
  const distanceMarkers: DistanceMarkerDef[] = [];
  const countdownDistances = [150, 100, 50, 25];
  let markerCounter = 0;

  for (let c = 0; c < checkpoints.length; c++) {
    const cp = checkpoints[c];
    const prevCp = checkpoints[(c - 1 + checkpoints.length) % checkpoints.length];
    const spanFromPrev =
      ((cp.s - prevCp.s) % totalLength + totalLength) % totalLength || totalLength;

    for (const remainingMeters of countdownDistances) {
      // Keep clean breathing room (~10m) after the previous checkpoint archway
      if (remainingMeters > spanFromPrev - 10) continue;

      const sample = sampleTrackAtS(cp.s - remainingMeters);
      // Prefer right-hand verge (+1), switching cleanly to left verge (-1) near right-side farm gates
      const side: 1 | -1 = sample.nearRightGate ? -1 : 1;
      const mx = sample.x + sample.rx * side * DISTANCE_MARKER_OFFSET;
      const mz = sample.z + sample.rz * side * DISTANCE_MARKER_OFFSET;
      const my = groundHeightAt(mx, mz);

      distanceMarkers.push({
        index: markerCounter++,
        sampleIndex: sample.sampleIndex,
        s: sample.s,
        x: mx,
        y: my,
        z: mz,
        tx: sample.tx,
        tz: sample.tz,
        rx: sample.rx,
        rz: sample.rz,
        side,
        remainingMeters,
        checkpointIndex: cp.index,
        checkpointLabel: cp.signLabel,
        checkpointName: cp.name,
      });
    }
  }

  // Spawn at sample 2 (straight stone-walled lane facing straight down the sunlit valley toward -Z)
  const sp = points[2];
  const spawnHeading = Math.atan2(sp.tx, sp.tz);

  return {
    routeId,
    biome,
    points,
    totalLength,
    checkpoints,
    distanceMarkers,
    bridgeSite,
    spawnPoint: {
      x: sp.x,
      y: sp.y,
      z: sp.z,
      heading: spawnHeading,
    },
    bounds: { minX, maxX, minZ, maxZ },
    queryRoad,
    sampleTrackAtS,
    groundHeightAt,
    baseValleyHeightAt,
    patchTypeAt,
  };
}

