import * as THREE from 'three';
import { ROAD_HALF_WIDTH, WALL_OFFSET, type TrackData } from './track';
import type { RouteId, TrackPoint } from './types';

/**
 * Centralized rules governing how 3D roadside walls, cliff barriers, boulders,
 * and small vegetation interact with terrain slope, drop-offs, distance, and
 * wall occlusion across every cycling route.
 */

export type RoadsideEdgeMode = 'none' | 'wall' | 'narrow-barrier';

export interface RoadsideEdgeDecision {
  mode: RoadsideEdgeMode;
  /** Lateral distance from road centerline (positive meters). */
  offset: number;
  /** Road deck edge height on this side (accounting for superelevation banking). */
  roadEdgeY: number;
  /** Terrain height sampled at the chosen footing offset. */
  footingY: number;
  /** Maximum downward drop from roadEdgeY across the footing width. */
  dropBelowRoad: number;
  /** Lateral cross-slope |dh/dlateral| across the wall footing width. */
  lateralSlope: number;
}

export interface RouteRoadsideEdgeProfile {
  left: RoadsideEdgeDecision[];
  right: RoadsideEdgeDecision[];
}

/** Narrow cliffside guardrail sits right at the tarmac shoulder lip before a steep drop. */
export const NARROW_BARRIER_OFFSET = ROAD_HALF_WIDTH + 0.56; // 4.96m from centerline
/** Minimum lateral offset where a full-width dry-stone wall can still sit safely beside tarmac. */
export const MIN_WALL_OFFSET = ROAD_HALF_WIDTH + 1.25; // 5.65m from centerline
/** Half-width of a dry-stone wall's ground footing (battered base ~0.96m + safety margin). */
export const WALL_FOOTING_HALF_WIDTH = 0.55;

/** Dry-stone wall lateral footing limits (longitudinal climb/descent along road is allowed). */
export const MAX_WALL_DROP_BELOW_ROAD = 0.42; // meters below road deck edge
export const MAX_WALL_RISE_ABOVE_ROAD = 0.95; // meters above road deck edge
export const MAX_WALL_LATERAL_SLOPE = 0.28; // ~15.6 deg max lateral cross-slope under wall

/** Candidate lateral offsets tried from standard verge inward toward road edge. */
const WALL_CANDIDATE_OFFSETS = [
  WALL_OFFSET, // 7.00m (classic country verge)
  ROAD_HALF_WIDTH + 1.9, // 6.30m (tighter verge before embankment)
  MIN_WALL_OFFSET, // 5.65m (hugging shoulder where verge narrows)
] as const;

export type TerrainHeightSampler = (x: number, z: number) => number;

/**
 * Evaluates a single track point and side (-1 = left, +1 = right) to determine:
 * 1. Whether a dry-stone wall fits on flat/gently-sloped lateral ground at WALL_OFFSET,
 * 2. Whether moving the wall closer to the road edge avoids a steep outer drop-off, or
 * 3. Whether the terrain drops away too steeply laterally, requiring a narrow cliffside barrier
 *    tight against the road edge instead of a stone wall.
 *
 * Longitudinal road slope (climbs/descents in the direction of the wall) is explicitly allowed.
 */
export function evaluateRoadsideEdge(
  pt: Pick<TrackPoint, 'x' | 'y' | 'z' | 'rx' | 'rz' | 'bankAngle' | 'hasStoneWallLeft' | 'hasStoneWallRight'>,
  side: -1 | 1,
  sampleHeight: TerrainHeightSampler,
  forceRequested = false
): RoadsideEdgeDecision {
  const requested = forceRequested || (side < 0 ? pt.hasStoneWallLeft : pt.hasStoneWallRight);
  const roadEdgeLat = side * ROAD_HALF_WIDTH;
  const roadEdgeY = pt.y - (pt.bankAngle !== 0 ? roadEdgeLat * Math.tan(pt.bankAngle) : 0);

  if (!requested) {
    const sx = pt.x + pt.rx * side * WALL_OFFSET;
    const sz = pt.z + pt.rz * side * WALL_OFFSET;
    const fy = sampleHeight(sx, sz);
    return {
      mode: 'none',
      offset: WALL_OFFSET,
      roadEdgeY,
      footingY: fy,
      dropBelowRoad: roadEdgeY - fy,
      lateralSlope: 0,
    };
  }

  let bestDrop = Infinity;
  let bestLateralSlope = Infinity;

  for (const offset of WALL_CANDIDATE_OFFSETS) {
    const innerLat = offset - WALL_FOOTING_HALF_WIDTH;
    const outerLat = offset + WALL_FOOTING_HALF_WIDTH;

    const hInner = sampleHeight(pt.x + pt.rx * side * innerLat, pt.z + pt.rz * side * innerLat);
    const hCenter = sampleHeight(pt.x + pt.rx * side * offset, pt.z + pt.rz * side * offset);
    const hOuter = sampleHeight(pt.x + pt.rx * side * outerLat, pt.z + pt.rz * side * outerLat);

    // Account for road superelevation banking along the immediate shoulder so banked corners
    // judge drop relative to the banked plane continuation rather than flat centerline height.
    const bankContinuation =
      pt.bankAngle !== 0 ? -(side * (offset - ROAD_HALF_WIDTH)) * Math.tan(pt.bankAngle) : 0;
    const expectedBaseY = roadEdgeY + Math.min(0.25, Math.max(-0.45, bankContinuation));

    const minFootY = Math.min(hInner, hCenter, hOuter);
    const maxFootY = Math.max(hInner, hCenter, hOuter);
    const dropBelowRoad = Math.max(roadEdgeY - minFootY, expectedBaseY - minFootY);
    const riseAboveRoad = maxFootY - roadEdgeY;

    // Lateral slope across the wall's base width AND immediate verge drop from tarmac edge
    const baseCrossSlope = Math.abs(hOuter - hInner) / (WALL_FOOTING_HALF_WIDTH * 2);
    const shoulderSpan = Math.max(0.5, offset - ROAD_HALF_WIDTH);
    const shoulderDropSlope = Math.max(0, roadEdgeY - hOuter) / shoulderSpan;
    const lateralSlope = Math.max(baseCrossSlope, shoulderDropSlope);

    if (dropBelowRoad < bestDrop) bestDrop = dropBelowRoad;
    if (lateralSlope < bestLateralSlope) bestLateralSlope = lateralSlope;

    const fitsCleanly =
      dropBelowRoad <= MAX_WALL_DROP_BELOW_ROAD &&
      riseAboveRoad <= MAX_WALL_RISE_ABOVE_ROAD &&
      lateralSlope <= MAX_WALL_LATERAL_SLOPE;

    if (fitsCleanly) {
      return {
        mode: 'wall',
        offset,
        roadEdgeY,
        footingY: hCenter,
        dropBelowRoad,
        lateralSlope,
      };
    }
  }

  // No full dry-stone wall fits before the terrain drops/steepens laterally:
  // place a narrow cliffside guard barrier right at the tarmac shoulder edge.
  const bx = pt.x + pt.rx * side * NARROW_BARRIER_OFFSET;
  const bz = pt.z + pt.rz * side * NARROW_BARRIER_OFFSET;
  const barrierGroundY = sampleHeight(bx, bz);
  return {
    mode: 'narrow-barrier',
    offset: NARROW_BARRIER_OFFSET,
    roadEdgeY,
    footingY: Math.max(barrierGroundY, roadEdgeY - 0.14),
    dropBelowRoad: bestDrop,
    lateralSlope: bestLateralSlope,
  };
}

/**
 * Evaluates roadside wall vs. narrow-barrier placement across an entire route,
 * smoothing isolated 1-point mode flickers and gently blending wall lateral offsets
 * so consecutive stone wall spans join seamlessly without awkward kinks.
 */
export function computeRouteRoadsideEdgeProfile(
  track: TrackData,
  sampleHeight: TerrainHeightSampler
): RouteRoadsideEdgeProfile {
  const n = track.points.length;
  const left: RoadsideEdgeDecision[] = new Array(n);
  const right: RoadsideEdgeDecision[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const pt = track.points[i];
    left[i] = evaluateRoadsideEdge(pt, -1, sampleHeight);
    right[i] = evaluateRoadsideEdge(pt, 1, sampleHeight);
  }

  const smoothSide = (arr: RoadsideEdgeDecision[]) => {
    // 1. Prevent 1-sample isolated stone wall islands sandwiched inside narrow cliffside barriers
    for (let i = 0; i < n; i++) {
      if (arr[i].mode !== 'wall') continue;
      const prevIdx = track.isClosedLoop ? (i - 1 + n) % n : Math.max(0, i - 1);
      const nextIdx = track.isClosedLoop ? (i + 1) % n : Math.min(n - 1, i + 1);
      if (
        prevIdx !== i &&
        nextIdx !== i &&
        arr[prevIdx].mode === 'narrow-barrier' &&
        arr[nextIdx].mode === 'narrow-barrier'
      ) {
        arr[i] = {
          ...arr[i],
          mode: 'narrow-barrier',
          offset: NARROW_BARRIER_OFFSET,
          footingY: Math.max(arr[i].footingY, arr[i].roadEdgeY - 0.14),
        };
      }
    }

    // 2. Smooth lateral offset transitions along contiguous wall runs (never pushing outward
    //    past a point's own safe evaluated offset so walls never creep back over a drop-off!)
    const rawOffsets = arr.map((d) => d.offset);
    for (let i = 0; i < n; i++) {
      if (arr[i].mode !== 'wall') continue;
      const prevIdx = track.isClosedLoop ? (i - 1 + n) % n : Math.max(0, i - 1);
      const nextIdx = track.isClosedLoop ? (i + 1) % n : Math.min(n - 1, i + 1);
      let minNeighbor = rawOffsets[i];
      if (arr[prevIdx].mode === 'wall') {
        minNeighbor = Math.min(minNeighbor, rawOffsets[prevIdx]);
      }
      if (arr[nextIdx].mode === 'wall') {
        minNeighbor = Math.min(minNeighbor, rawOffsets[nextIdx]);
      }
      // Pull gently inward toward tighter neighbors for clean tapered transitions
      if (minNeighbor < rawOffsets[i]) {
        arr[i] = {
          ...arr[i],
          offset: rawOffsets[i] * 0.55 + minNeighbor * 0.45,
        };
      }
    }
  };

  smoothSide(left);
  smoothSide(right);

  return { left, right };
}

// ---------------------------------------------------------------------------
// 2. Boulder / Large Rock Terrain-Conforming Placement Rules
// ---------------------------------------------------------------------------

export interface BoulderPlacementInput {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  /** Normalized model height in meters at scale=1 (e.g. ~1.4m–3.1m for KayKit rocks). */
  nominalHeight: number;
  /** Approximate horizontal footprint radius at scale=1 (e.g. ~0.55 * nominalHeight). */
  nominalRadius: number;
  sampleHeight: TerrainHeightSampler;
}

export interface BoulderPlacementResult {
  valid: boolean;
  reason?: 'too-steep' | 'buried-excessively';
  x: number;
  y: number;
  z: number;
  quaternion: THREE.Quaternion;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  terrainSlope: number;
  minFootprintY: number;
  centerY: number;
  embedDepth: number;
}

/** Reject round boulders on sheer cliff faces (> ~37 degrees) where they would overhang. */
export const MAX_BOULDER_TERRAIN_SLOPE = 0.76;
/** Maximum tilt angle (radians) toward local terrain normal so boulders sit bedded naturally. */
export const MAX_BOULDER_TILT_RAD = 0.36;

const _upAxis = new THREE.Vector3(0, 1, 0);
const _terrainNormal = new THREE.Vector3();
const _blendedUp = new THREE.Vector3();
const _tiltQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();

/**
 * Computes physically grounded placement for rounded/faceted boulders whose geometry pivot
 * sits at bounding-box minY = 0:
 * - Samples terrain across the entire 9-point footprint (center + 8 perimeter points).
 * - Rejects sheer cliff faces where boulders would hang precariously.
 * - Anchors the boulder base below the LOWEST perimeter ground point plus proportional burial
 *   depth so the broad lower belly embeds solidly into the earth (never balancing on a point!).
 * - Tilts gently toward the local terrain normal and widens the horizontal base slightly.
 */
export function computeBoulderPlacement(input: BoulderPlacementInput): BoulderPlacementResult {
  const { x, z, yaw, scale, nominalHeight, nominalRadius, sampleHeight } = input;

  // Slightly broaden base footprint & gently squat vertical aspect so round boulders read heavy/stable
  const scaleX = scale * 1.08;
  const scaleY = scale * 0.84;
  const scaleZ = scale * 1.04;

  const effectiveHeight = Math.max(0.4, nominalHeight * scaleY);
  const footprintR = Math.max(0.45, nominalRadius * Math.max(scaleX, scaleZ) * 0.82);
  const diagR = footprintR * 0.70710678;

  const hCenter = sampleHeight(x, z);
  const hPosX = sampleHeight(x + footprintR, z);
  const hNegX = sampleHeight(x - footprintR, z);
  const hPosZ = sampleHeight(x, z + footprintR);
  const hNegZ = sampleHeight(x, z - footprintR);
  const hPP = sampleHeight(x + diagR, z + diagR);
  const hPN = sampleHeight(x + diagR, z - diagR);
  const hNP = sampleHeight(x - diagR, z + diagR);
  const hNN = sampleHeight(x - diagR, z - diagR);

  const minFootprintY = Math.min(hCenter, hPosX, hNegX, hPosZ, hNegZ, hPP, hPN, hNP, hNN);
  const maxFootprintY = Math.max(hCenter, hPosX, hNegX, hPosZ, hNegZ, hPP, hPN, hNP, hNN);
  const heightSpread = maxFootprintY - minFootprintY;

  const dhDx = (hPosX - hNegX) / (2 * footprintR);
  const dhDz = (hPosZ - hNegZ) / (2 * footprintR);
  const terrainSlope = Math.hypot(dhDx, dhDz);

  if (terrainSlope > MAX_BOULDER_TERRAIN_SLOPE || heightSpread > effectiveHeight * 0.78) {
    return {
      valid: false,
      reason: 'too-steep',
      x,
      y: minFootprintY,
      z,
      quaternion: new THREE.Quaternion(),
      scaleX,
      scaleY,
      scaleZ,
      terrainSlope,
      minFootprintY,
      centerY: hCenter,
      embedDepth: 0,
    };
  }

  // Embed lower ~27% of the rounded boulder below the LOWEST perimeter height so the wide
  // lower belly sits cleanly inside the ground around 100% of its circumference (zero point-balancing!)
  const embedDepth = Math.max(0.27 * effectiveHeight, 0.24 * scale) + heightSpread * 0.16;
  const anchoredY = minFootprintY - embedDepth;

  // Verify the boulder still protrudes meaningfully above center ground (at least 38% visible)
  const visibleAboveCenter = anchoredY + effectiveHeight - hCenter;
  if (visibleAboveCenter < effectiveHeight * 0.36) {
    return {
      valid: false,
      reason: 'buried-excessively',
      x,
      y: anchoredY,
      z,
      quaternion: new THREE.Quaternion(),
      scaleX,
      scaleY,
      scaleZ,
      terrainSlope,
      minFootprintY,
      centerY: hCenter,
      embedDepth,
    };
  }

  // Compute gentle settling orientation: blend 48% toward local terrain normal, clamped to MAX_BOULDER_TILT_RAD
  _terrainNormal.set(-dhDx, 1, -dhDz).normalize();
  _blendedUp.copy(_upAxis).lerp(_terrainNormal, 0.48).normalize();
  const tiltAngle = Math.acos(THREE.MathUtils.clamp(_upAxis.dot(_blendedUp), -1, 1));
  if (tiltAngle > MAX_BOULDER_TILT_RAD) {
    const ratio = MAX_BOULDER_TILT_RAD / tiltAngle;
    _blendedUp.copy(_upAxis).lerp(_blendedUp, ratio).normalize();
  }

  _tiltQuat.setFromUnitVectors(_upAxis, _blendedUp);
  _yawQuat.setFromAxisAngle(_upAxis, yaw);
  const quaternion = _tiltQuat.clone().multiply(_yawQuat);

  return {
    valid: true,
    x,
    y: anchoredY,
    z,
    quaternion,
    scaleX,
    scaleY,
    scaleZ,
    terrainSlope,
    minFootprintY,
    centerY: hCenter,
    embedDepth,
  };
}

// ---------------------------------------------------------------------------
// 3. Small Vegetation Distance & Wall-Occlusion Rules
// ---------------------------------------------------------------------------

export type FloraAssetSizeClass = 'micro' | 'small' | 'hedgerow';

export interface SmallFloraPlacementRuleInput {
  assetClass: FloraAssetSizeClass;
  routeId: RouteId;
  /** Lateral distance from road centerline (positive meters). */
  lateralDistance: number;
  /** Roadside barrier mode on this side of the road. */
  edgeMode: RoadsideEdgeMode;
  /** Lateral offset of the roadside wall/barrier on this side (meters from centerline). */
  edgeOffset: number;
  /** World-space asset height (meters) to verify tall hedgerow clearance over walls. */
  assetHeightMeters?: number;
  /** Optional local terrain drop below road edge at candidate spot (meters). */
  dropBelowRoad?: number;
}

export interface SmallFloraPlacementDecision {
  allowed: boolean;
  reason?:
    | 'on-road'
    | 'behind-wall'
    | 'inside-wall-footprint'
    | 'too-far-from-road'
    | 'steep-cliff-verge'
    | 'too-short-behind-wall';
}

/** Nominal dry-stone wall height including coping stones (meters). */
export const STONE_WALL_OCCLUSION_HEIGHT = 1.28;

/**
 * Enforces visibility, wall-occlusion, and near-road distance rules for small vegetation:
 * - 'micro' (grass tufts, wildflowers):
 *   * NEVER placed behind a stone wall or narrow barrier.
 *   * When a wall/barrier exists, sits strictly on the visible road-side verge inside the wall.
 *   * When open (no wall), capped tightly near the road (<= 8.2m on Dales, <= 8.8m elsewhere).
 * - 'small' (low bushes, fallen woodland logs):
 *   * NEVER placed behind a stone wall (walls hide small props from the cyclist!).
 *   * When open (no wall), capped near the road (<= 10.8m on Dales, <= 12.2m elsewhere).
 * - 'hedgerow' (tall shrubs clearly rising above dry-stone walls, height >= 1.8m):
 *   * Allowed directly behind a stone wall as a visible hedgerow crest (within +1.05m..+2.8m
 *     of the wall line), or on open verges up to 13.5m (11.5m on Dales).
 */
export function evaluateSmallFloraPlacement(
  input: SmallFloraPlacementRuleInput
): SmallFloraPlacementDecision {
  const {
    assetClass,
    routeId,
    lateralDistance,
    edgeMode,
    edgeOffset,
    assetHeightMeters = 1.0,
    dropBelowRoad = 0,
  } = input;

  const hasBarrier = edgeMode === 'wall' || edgeMode === 'narrow-barrier';
  const isDales = routeId === 'dales';

  // Never encroach onto tarmac
  const minRoadClearance = assetClass === 'micro' ? ROAD_HALF_WIDTH + 0.25 : ROAD_HALF_WIDTH + 1.15;
  if (lateralDistance < minRoadClearance) {
    return { allowed: false, reason: 'on-road' };
  }

  // Reject small vegetation clinging to sheer drop-offs outside the shoulder
  if (dropBelowRoad > 0.85) {
    return { allowed: false, reason: 'steep-cliff-verge' };
  }

  if (assetClass === 'micro') {
    if (hasBarrier) {
      // Must stay strictly road-side of wall/barrier inner face (never inside or behind wall!)
      const wallHalfWidth = edgeMode === 'wall' ? 0.62 : 0.35;
      const maxVergeLat = edgeOffset - wallHalfWidth;
      if (lateralDistance > maxVergeLat) {
        return { allowed: false, reason: 'behind-wall' };
      }
      return { allowed: true };
    }

    // Open verge without a wall: keep micro vegetation close to the road where riders see it
    const maxOpenMicroDist = isDales ? ROAD_HALF_WIDTH + 3.8 : ROAD_HALF_WIDTH + 4.4;
    if (lateralDistance > maxOpenMicroDist) {
      return { allowed: false, reason: 'too-far-from-road' };
    }
    return { allowed: true };
  }

  if (assetClass === 'small') {
    if (hasBarrier) {
      // Small bushes & fallen logs must NEVER be hidden behind walls or clip into narrow barriers
      if (edgeMode === 'narrow-barrier') {
        return { allowed: false, reason: 'steep-cliff-verge' };
      }
      return { allowed: false, reason: 'behind-wall' };
    }

    const maxOpenSmallDist = isDales ? ROAD_HALF_WIDTH + 6.4 : ROAD_HALF_WIDTH + 7.8;
    if (lateralDistance > maxOpenSmallDist) {
      return { allowed: false, reason: 'too-far-from-road' };
    }
    return { allowed: true };
  }

  // 'hedgerow': taller shrubs that rise well above dry-stone walls to frame the lane
  if (hasBarrier) {
    if (edgeMode === 'narrow-barrier') {
      return { allowed: false, reason: 'steep-cliff-verge' };
    }
    // Must not sit inside the stone wall body itself
    if (lateralDistance < edgeOffset + 0.95) {
      return { allowed: false, reason: 'inside-wall-footprint' };
    }
    // Must be tall enough to rise visibly above the stone wall coping stones
    if (assetHeightMeters < STONE_WALL_OCCLUSION_HEIGHT + 0.48) {
      return { allowed: false, reason: 'too-short-behind-wall' };
    }
    // Keep wall-backed hedgerows tight behind the wall (never scattered far into open fields!)
    const maxBehindWallDist = edgeOffset + (isDales ? 2.4 : 3.2);
    if (lateralDistance > maxBehindWallDist) {
      return { allowed: false, reason: 'too-far-from-road' };
    }
    return { allowed: true };
  }

  const maxOpenHedgerowDist = isDales ? ROAD_HALF_WIDTH + 7.2 : ROAD_HALF_WIDTH + 9.0;
  if (lateralDistance > maxOpenHedgerowDist) {
    return { allowed: false, reason: 'too-far-from-road' };
  }
  return { allowed: true };
}
