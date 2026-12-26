import {
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isHighlandRoute,
  isRouteId,
  type BiomeDefinition,
} from './biomes';
import type { PowerBalanceConfig } from '../physics/powerBalance';
import {
  buildWorkoutRouteProfile,
  DEFAULT_TEST_WORKOUT_FTP_WATTS,
  type WorkoutDefinition,
  type WorkoutPathLayout,
  type WorkoutRouteProfile,
} from './workoutRoute';
import { createWorkoutHorizontalPathMapper } from './workoutPath';
import type {
  CheckpointDef,
  DistanceMarkerDef,
  RoadAgingProfile,
  RoadAgingSegment,
  RoadAgingVariant,
  RoadQueryResult,
  RouteId,
  TrackPoint,
} from './types';

export const ROAD_AGING_VARIANTS: readonly RoadAgingVariant[] = [
  'fresh',
  'weathered',
  'cracked',
  'mossy_verge',
  'faded_lane',
  'ancient_country',
] as const;

export const ROAD_AGING_PRESETS: Record<
  RoadAgingVariant,
  Omit<RoadAgingProfile, 'variant'>
> = {
  fresh: {
    crackIntensity: 0.06,
    edgeMoss: 0.08,
    markingFade: 0.05,
    surfaceAge: 0.12,
  },
  weathered: {
    crackIntensity: 0.34,
    edgeMoss: 0.30,
    markingFade: 0.42,
    surfaceAge: 0.62,
  },
  cracked: {
    crackIntensity: 0.86,
    edgeMoss: 0.22,
    markingFade: 0.56,
    surfaceAge: 0.74,
  },
  mossy_verge: {
    crackIntensity: 0.28,
    edgeMoss: 0.90,
    markingFade: 0.38,
    surfaceAge: 0.52,
  },
  faded_lane: {
    crackIntensity: 0.40,
    edgeMoss: 0.26,
    markingFade: 0.88,
    surfaceAge: 0.84,
  },
  ancient_country: {
    crackIntensity: 0.82,
    edgeMoss: 0.84,
    markingFade: 0.82,
    surfaceAge: 0.92,
  },
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerpRoadAging(
  a: RoadAgingProfile,
  b: RoadAgingProfile,
  t: number
): RoadAgingProfile {
  return {
    variant: t < 0.5 ? a.variant : b.variant,
    crackIntensity: a.crackIntensity + (b.crackIntensity - a.crackIntensity) * t,
    edgeMoss: a.edgeMoss + (b.edgeMoss - a.edgeMoss) * t,
    markingFade: a.markingFade + (b.markingFade - a.markingFade) * t,
    surfaceAge: a.surfaceAge + (b.surfaceAge - a.surfaceAge) * t,
  };
}

export const ROAD_HALF_WIDTH = 4.4; // Generous ~8.8m two-lane country tarmac feel so driving is joyful & navigable
export const MIN_ROAD_EDGE_WIDTH = 1.65; // Guaranteed minimum stable roadside edge/shoulder outside tarmac on both sides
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

export const PROCEDURAL_FORWARD_FOV_DEG = 85;
export const PROCEDURAL_MAX_CLIMB_GRADE = 0.25;
export const DEFAULT_PROCEDURAL_SEED = 2026;

/**
 * Determines whether a world XZ point (or bounding sphere of radius `radiusMargin`)
 * lies strictly in front of the rider and within the rider's forward-facing FOV cone
 * (default 85° total, ±42.5° half-angle). Everything behind the rider is ignored.
 */
export function isPointInRiderForwardFov(
  riderX: number,
  riderZ: number,
  riderHeading: number,
  targetX: number,
  targetZ: number,
  fovDeg: number = PROCEDURAL_FORWARD_FOV_DEG,
  radiusMargin: number = 0
): boolean {
  const dx = targetX - riderX;
  const dz = targetZ - riderZ;
  const distSq = dx * dx + dz * dz;
  if (distSq <= 1e-6) {
    return true;
  }

  const fx = Math.sin(riderHeading);
  const fz = Math.cos(riderHeading);
  const rx = -fz;
  const rz = fx;

  const forward = dx * fx + dz * fz;
  if (forward + radiusMargin <= 0) {
    return false;
  }

  const lateral = Math.abs(dx * rx + dz * rz);
  const halfAngleRad = (fovDeg * 0.5 * Math.PI) / 180;
  const sinHalf = Math.sin(halfAngleRad);
  const cosHalf = Math.cos(halfAngleRad);

  return lateral * cosHalf - forward * sinHalf <= radiusMargin;
}

interface ProceduralRawSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  curvature: number;
  bankAngle: number;
  slope: number;
  zone: string;
  wallL: boolean;
  wallR: boolean;
}

/**
 * Builds an open (non-loop) procedural mountain switchback route featuring:
 * - Sustained 25% climbing ramps (slope = dy / ds_horiz = 0.25)
 * - 6 tight banked hairpin corners (156° heading reversals, up to ±21° superelevation banking)
 * - Monotonic eastward switchback progression so tiers stay >= 42m apart with zero self-intersection
 */
function buildProceduralClimbSamples(
  totalSamples: number,
  seed: number
): ProceduralRawSample[] {
  interface SegmentSpec {
    kind: 'climb' | 'hairpin';
    horizLength: number;
    turnAngleRad: number;
    peakBankRad: number;
    targetGrade: number;
    zone: string;
    wallL: boolean;
    wallR: boolean;
  }

  const degToRad = Math.PI / 180;
  const hairpinTurnRad = 156 * degToRad;
  const j = (idx: number) => (hash2D(seed + idx * 17, 409) - 0.5) * 4.0;

  const segments: SegmentSpec[] = [
    {
      kind: 'climb',
      horizLength: 124 + j(1),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Valley Wall',
      wallL: true,
      wallR: true,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: -hairpinTurnRad, // Right-hand banked hairpin (curvature > 0, bankAngle > 0)
      peakBankRad: 20.0 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin I',
      wallL: true,
      wallR: false,
    },
    {
      kind: 'climb',
      horizLength: 120 + j(2),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Fellside Ramp',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: +hairpinTurnRad, // Left-hand banked hairpin (curvature < 0, bankAngle < 0)
      peakBankRad: -20.0 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin II',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'climb',
      horizLength: 128 + j(3),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Cairn Wall',
      wallL: true,
      wallR: false,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: -hairpinTurnRad, // Right-hand banked hairpin
      peakBankRad: 20.5 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin III',
      wallL: true,
      wallR: false,
    },
    {
      kind: 'climb',
      horizLength: 122 + j(4),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Skyline Ramp',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: +hairpinTurnRad, // Left-hand banked hairpin
      peakBankRad: -20.5 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin IV',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'climb',
      horizLength: 130 + j(5),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Ridge Wall',
      wallL: true,
      wallR: false,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: -hairpinTurnRad, // Right-hand banked hairpin
      peakBankRad: 21.0 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin V',
      wallL: true,
      wallR: false,
    },
    {
      kind: 'climb',
      horizLength: 124 + j(6),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: '25% Cloudline Ramp',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'hairpin',
      horizLength: 68,
      turnAngleRad: +hairpinTurnRad, // Left-hand banked hairpin
      peakBankRad: -21.0 * degToRad,
      targetGrade: 0.12,
      zone: 'Banked Hairpin VI',
      wallL: false,
      wallR: true,
    },
    {
      kind: 'climb',
      horizLength: 134 + j(7),
      turnAngleRad: 0,
      peakBankRad: 0,
      targetGrade: PROCEDURAL_MAX_CLIMB_GRADE,
      zone: 'Summit 25% Finale',
      wallL: true,
      wallR: true,
    },
  ];

  const totalHorizLength = segments.reduce((acc, s) => acc + s.horizLength, 0);
  const stepHoriz = totalHorizLength / Math.max(1, totalSamples - 1);

  // Precompute cumulative horizontal start distances and starting headings for each segment
  const segStarts: number[] = [];
  const segStartHeadings: number[] = [];
  let accumH = 0;
  let headingCursor = Math.PI; // Start at (0, 40) facing due -Z (heading = PI)
  for (const seg of segments) {
    segStarts.push(accumH);
    segStartHeadings.push(headingCursor);
    accumH += seg.horizLength;
    headingCursor += seg.turnAngleRad;
  }

  const samples: ProceduralRawSample[] = [];
  let x = 0;
  let y = 2.0;
  let z = 40;
  let prevH = 0;
  let prevHeading = Math.PI;

  for (let i = 0; i < totalSamples; i++) {
    const h = Math.min(totalHorizLength, i * stepHoriz);
    let segIdx = segments.length - 1;
    for (let s = 0; s < segments.length; s++) {
      const sStart = segStarts[s];
      const sEnd = sStart + segments[s].horizLength;
      if (h <= sEnd || s === segments.length - 1) {
        segIdx = s;
        break;
      }
    }

    const seg = segments[segIdx];
    const localU = Math.max(0, Math.min(seg.horizLength, h - segStarts[segIdx]));
    const t = seg.horizLength > 1e-5 ? localU / seg.horizLength : 0;

    // Clothoid raised-cosine bell profile: zero curvature & zero bank at segment boundaries
    const bell = 0.5 * (1 - Math.cos(2 * Math.PI * t)); // 0 -> 1 -> 0
    const headingProgress = t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
    const heading = segStartHeadings[segIdx] + seg.turnAngleRad * headingProgress;

    // Signed horizontal curvature: positive for right turn (turnAngleRad < 0), negative for left turn
    const dHeadingDu =
      seg.horizLength > 1e-5 ? (seg.turnAngleRad / seg.horizLength) * (2 * bell) : 0;
    const curvature = -dHeadingDu;

    // Superelevation banking angle in radians (+ = tilted into right turn, - = tilted into left turn)
    const bankAngle = seg.kind === 'hairpin' ? seg.peakBankRad * bell : 0;

    // Longitudinal grade (dy / ds_horiz): reaches sustained 0.25 (25% climb) on all climb segments
    // with smooth C1 transitions into and out of the 0.12 hairpin turns
    let slope: number;
    if (seg.kind === 'climb') {
      const rampIn =
        segIdx === 0 ? smoothstep(0, 10, localU) : smoothstep(0, 9, localU);
      const rampOut =
        segIdx === segments.length - 1
          ? 1 - 0.65 * smoothstep(seg.horizLength - 16, seg.horizLength, localU)
          : 1 - smoothstep(seg.horizLength - 9, seg.horizLength, localU);
      const baseGrade = segIdx === 0 ? 0.10 : 0.12;
      const envelope = Math.min(rampIn, rampOut);
      slope = baseGrade + (seg.targetGrade - baseGrade) * envelope;
    } else {
      slope = seg.targetGrade;
    }

    if (i > 0) {
      const dh = h - prevH;
      const midHeading = 0.5 * (prevHeading + heading);
      x += Math.sin(midHeading) * dh;
      z += Math.cos(midHeading) * dh;
      y += slope * dh;
    }

    const htx = Math.sin(heading);
    const htz = Math.cos(heading);
    const norm3d = Math.hypot(1, slope);
    const tx = htx / norm3d;
    const ty = slope / norm3d;
    const tz = htz / norm3d;
    const rx = -htz;
    const rz = htx;

    samples.push({
      x,
      y,
      z,
      tx,
      ty,
      tz,
      rx,
      rz,
      curvature,
      bankAngle,
      slope,
      zone: seg.zone,
      wallL: seg.wallL,
      wallR: seg.wallR,
    });

    prevH = h;
    prevHeading = heading;
  }

  return samples;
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
  bankAngle: number;
  slope: number;
  nearRightGate: boolean;
  roadAging: RoadAgingProfile;
}

export interface TrackData {
  routeId: RouteId;
  biome: BiomeDefinition;
  /** True for closed-circuit loops ('dales', 'coastal', 'highland', 'autumn', 'downtown', 'winter'); false for open point-to-point routes ('procedural', 'test') */
  isClosedLoop: boolean;
  /** Optional procedural seed for reproducible procedural route generation */
  proceduralSeed?: number;
  /** Structured FTP workout distance/elevation profile for the straight Test Route */
  workoutProfile?: WorkoutRouteProfile;
  points: TrackPoint[];
  totalLength: number;
  checkpoints: CheckpointDef[];
  distanceMarkers: DistanceMarkerDef[];
  roadAgingSegments: RoadAgingSegment[];
  bridgeSite: BridgeSite;
  spawnPoint: { x: number; y: number; z: number; heading: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  queryRoad: (x: number, z: number, hintIndex?: number) => RoadQueryResult;
  sampleTrackAtS: (rawS: number) => TrackSampleAtS;
  groundHeightAt: (x: number, z: number) => number;
  baseValleyHeightAt: (x: number, z: number) => number;
  patchTypeAt: (x: number, z: number) => 'meadow' | 'clover' | 'wheat' | 'woodland';
}

/** Smooth vertical curve length (meters) spread across each gradient transition on the Test Route (1–2 m range) */
export const TEST_ROUTE_GRADE_TRANSITION_SPAN_M = 1.8;
/** Number of subdivided road & terrain cross-section segments across each 1.8 m vertical curve */
export const TEST_ROUTE_GRADE_TRANSITION_SUBDIVS = 8;

export interface CreateTrackWorkoutOptions {
  ftpWatts?: number;
  physicsConfig?: Partial<PowerBalanceConfig>;
  /** Custom, imported, or built-in workout definition to build the 3D workout road from */
  workout?: WorkoutDefinition;
  /** Optional 2D horizontal centerline path layout (defaults to straight road; extensible for curved/drawn maps) */
  pathLayout?: WorkoutPathLayout;
  /** Optional Trainer Difficulty fraction in [0, 1] scaling steady-state workout pace */
  trainerDifficulty?: number;
}

export function createTrackData(
  routeIdOrSamples?: RouteId | number,
  samplesPerSegmentArg = 24,
  proceduralSeedArg = DEFAULT_PROCEDURAL_SEED,
  workoutOptions?: CreateTrackWorkoutOptions
): TrackData {
  const routeId: RouteId = isRouteId(routeIdOrSamples)
    ? routeIdOrSamples
    : DEFAULT_ROUTE_ID;
  const samplesPerSegment =
    typeof routeIdOrSamples === 'number' ? routeIdOrSamples : samplesPerSegmentArg;

  const isWorkoutTestRoute = routeId === 'test';
  let isStrictlyStraightTestRoute = isWorkoutTestRoute;
  const isClosedLoop = routeId !== 'procedural' && !isWorkoutTestRoute;
  const biome = getBiomeDefinition(routeId);
  const controlPoints = biome.controlPoints;
  const checkpointLabels = biome.checkpointLabels;
  const n = controlPoints.length;

  let workoutProfile: WorkoutRouteProfile | undefined;
  let totalSamples = isClosedLoop
    ? n * samplesPerSegment
    : Math.max(16 * samplesPerSegment, 384);

  const points: TrackPoint[] = [];
  let accumS = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  // Reserve a clean opening in dry-stone walls around the scenic brook bridge site
  let bridgeSampleIndex = Math.floor(biome.bridgeFraction * totalSamples) % totalSamples;

  if (isWorkoutTestRoute) {
    // Build dynamic workout road whose vertical elevation & 1.8m C2 smooth gradient transitions
    // match the selected WorkoutDefinition, mapped onto a pluggable 2D horizontal centerline path.
    workoutProfile = buildWorkoutRouteProfile(
      workoutOptions?.ftpWatts ?? DEFAULT_TEST_WORKOUT_FTP_WATTS,
      workoutOptions?.physicsConfig,
      workoutOptions?.workout,
      workoutOptions?.trainerDifficulty ?? 1.0
    );
    const horizontalPath = createWorkoutHorizontalPathMapper(
      workoutOptions?.pathLayout ?? workoutProfile.pathLayout
    );
    isStrictlyStraightTestRoute = horizontalPath.isStrictlyStraight;
    const tl = workoutProfile.timeline;

    // 1. Group consecutive timeline steps with identical slope into piecewise-constant grade runs
    interface SlopeRun {
      hStart: number;
      hEnd: number;
      yStart: number;
      yEnd: number;
      slope: number;
      zoneName: string;
    }
    const runs: SlopeRun[] = [];
    for (let i = 0; i < tl.length - 1; i++) {
      const curr = tl[i];
      const next = tl[i + 1];
      if (next.horizDistM <= curr.horizDistM + 1e-6) continue;
      const prevRun = runs[runs.length - 1];
      if (prevRun && Math.abs(prevRun.slope - curr.slope) < 1e-5) {
        prevRun.hEnd = next.horizDistM;
        prevRun.yEnd = next.y;
      } else {
        runs.push({
          hStart: curr.horizDistM,
          hEnd: next.horizDistM,
          yStart: curr.y,
          yEnd: next.y,
          slope: curr.slope,
          zoneName: curr.zoneName,
        });
      }
    }

    // 2. Define exact elevation-preserving C2 vertical fillets (span ~1.8 m) centered on every grade change
    interface GradeFillet {
      hCenter: number;
      yCenter: number;
      hStart: number;
      hEnd: number;
      halfSpan: number;
      slopeBefore: number;
      slopeAfter: number;
      zoneBefore: string;
      zoneAfter: string;
    }
    const targetHalfSpan = TEST_ROUTE_GRADE_TRANSITION_SPAN_M * 0.5;
    const fillets: Array<GradeFillet | null> = new Array(Math.max(0, runs.length - 1)).fill(null);
    for (let k = 1; k < runs.length; k++) {
      const prev = runs[k - 1];
      const next = runs[k];
      const prevLen = prev.hEnd - prev.hStart;
      const nextLen = next.hEnd - next.hStart;
      const halfSpan = Math.min(targetHalfSpan, prevLen * 0.45, nextLen * 0.45);
      if (halfSpan >= 0.05) {
        fillets[k - 1] = {
          hCenter: next.hStart,
          yCenter: next.yStart,
          hStart: next.hStart - halfSpan,
          hEnd: next.hStart + halfSpan,
          halfSpan,
          slopeBefore: prev.slope,
          slopeAfter: next.slope,
          zoneBefore: prev.zoneName,
          zoneAfter: next.zoneName,
        };
      }
    }

    // 3. Emit dense subdivided stations across every 1.8 m curve + regular 24 m stations on straight stretches
    const straightStepM = 24;
    const subdivs = TEST_ROUTE_GRADE_TRANSITION_SUBDIVS;
    const rawStations: Array<{ h: number; y: number; slope: number; zoneName: string }> = [];

    const pushStation = (h: number, y: number, slope: number, zoneName: string) => {
      const prev = rawStations[rawStations.length - 1];
      if (prev && h <= prev.h + 1e-3) {
        return;
      }
      rawStations.push({ h, y, slope, zoneName });
    };

    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const run = runs[rIdx];
      const prevFillet = rIdx > 0 ? fillets[rIdx - 1] : null;
      const nextFillet = rIdx < fillets.length ? fillets[rIdx] : null;

      const interiorStart = prevFillet ? prevFillet.hEnd : run.hStart;
      const interiorEnd = nextFillet ? nextFillet.hStart : run.hEnd;

      // Ensure crisp spawn anchors near the start of the route (h = 0, 2, 4)
      if (rIdx === 0) {
        for (const anchorH of [0, 2, 4]) {
          if (anchorH < interiorEnd - 0.5) {
            pushStation(
              anchorH,
              run.yStart + run.slope * (anchorH - run.hStart),
              run.slope,
              run.zoneName
            );
          }
        }
      }

      // Straight interior samples spaced at most 24 m apart
      const span = Math.max(0, interiorEnd - interiorStart);
      const interiorSteps = Math.max(1, Math.ceil(span / straightStepM));
      for (let s = 0; s <= interiorSteps; s++) {
        const h = interiorStart + (s / interiorSteps) * span;
        const y = run.yStart + run.slope * (h - run.hStart);
        pushStation(h, y, run.slope, run.zoneName);
      }

      // Subdivided C2 raised-cosine vertical curve across [hCenter - R, hCenter + R]
      if (nextFillet) {
        const f = nextFillet;
        const yFilletStart = f.yCenter - f.slopeBefore * f.halfSpan;
        const dSlope = f.slopeAfter - f.slopeBefore;
        const fullSpan = 2 * f.halfSpan;
        for (let s = 0; s <= subdivs; s++) {
          const u = s / subdivs;
          const localH = u * fullSpan;
          const h = f.hStart + localH;
          const slope = f.slopeBefore + dSlope * 0.5 * (1 - Math.cos(Math.PI * u));
          const y =
            yFilletStart +
            f.slopeBefore * localH +
            dSlope * f.halfSpan * (u - Math.sin(Math.PI * u) / Math.PI);
          pushStation(h, y, slope, u < 0.5 ? f.zoneBefore : f.zoneAfter);
        }
      }
    }

    totalSamples = rawStations.length;
    bridgeSampleIndex = totalSamples - 1;

    for (let k = 0; k < totalSamples; k++) {
      const st = rawStations[k];
      const hSample = horizontalPath.sampleAtHorizontalDist(st.h);
      const x = hSample.x;
      const z = hSample.z;
      const y = st.y;
      if (k > 0) {
        const prev = points[k - 1];
        accumS += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
      }

      const slope = st.slope;
      const hyp = Math.hypot(1, slope) || 1;
      const tx = hSample.htx / hyp;
      const ty = slope / hyp;
      const tz = hSample.htz / hyp;
      const rx = hSample.rx;
      const rz = hSample.rz;

      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);

      points.push({
        x,
        y,
        z,
        tx,
        ty,
        tz,
        rx,
        rz,
        s: accumS,
        curvature: hSample.curvature,
        bankAngle: hSample.bankAngle,
        slope,
        hasStoneWallLeft: false,
        hasStoneWallRight: false,
        hasFarmGateRight: false,
        zoneName: st.zoneName,
        roadAging: {
          variant: 'fresh',
          ...ROAD_AGING_PRESETS.fresh,
        },
      });
    }
  } else if (!isClosedLoop) {
    const procSamples = buildProceduralClimbSamples(totalSamples, proceduralSeedArg);
    for (let i = 0; i < totalSamples; i++) {
      const curr = procSamples[i];
      if (i > 0) {
        const prev = procSamples[i - 1];
        accumS += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
      }

      const distToBridge = Math.abs(i - bridgeSampleIndex);
      const onBridgeSpan = distToBridge <= 4;
      const wallL = onBridgeSpan ? false : curr.wallL;
      const wallR = onBridgeSpan ? false : curr.wallR;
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
        tx: curr.tx,
        ty: curr.ty,
        tz: curr.tz,
        rx: curr.rx,
        rz: curr.rz,
        s: accumS,
        curvature: curr.curvature,
        bankAngle: curr.bankAngle,
        slope: curr.slope,
        hasStoneWallLeft: wallL,
        hasStoneWallRight: wallR,
        hasFarmGateRight,
        zoneName: curr.zone,
        roadAging: {
          variant: 'weathered',
          ...ROAD_AGING_PRESETS.weathered,
        },
      });
    }
  } else {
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

    // Raise the road gently into a scenic humpback bridge (+1.28m peak over ±7 samples)
    // so there is authentic arch clearance above the brook water and zero culvert poke-through
    const bridgeHumpRadius = 7;
    const bridgeHumpPeak = 1.28;
    for (let i = 0; i < totalSamples; i++) {
      const dist = Math.min(
        Math.abs(i - bridgeSampleIndex),
        totalSamples - Math.abs(i - bridgeSampleIndex)
      );
      if (dist < bridgeHumpRadius) {
        const humpT = 0.5 * (1 + Math.cos((dist / bridgeHumpRadius) * Math.PI));
        rawPts[i].y += humpT * bridgeHumpPeak;
      }
    }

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
      const horizDist = Math.hypot(dx, dz) || 1;
      const slope = dy / horizDist;

      // Clear dry-stone walls within ±4 samples of the brook bridge so stone bridge parapets sit cleanly
      const distToBridge = Math.min(
        Math.abs(i - bridgeSampleIndex),
        totalSamples - Math.abs(i - bridgeSampleIndex)
      );
      const onBridgeSpan = distToBridge <= 4;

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
        bankAngle: 0,
        slope,
        hasStoneWallLeft: wallL,
        hasStoneWallRight: wallR,
        hasFarmGateRight,
        zoneName: curr.zone,
        roadAging: {
          variant: 'weathered',
          ...ROAD_AGING_PRESETS.weathered,
        },
      });
    }
  }

  const lastPt = points[totalSamples - 1];
  const firstPt = points[0];
  const totalLength = isClosedLoop
    ? accumS + Math.hypot(firstPt.x - lastPt.x, firstPt.y - lastPt.y, firstPt.z - lastPt.z)
    : accumS;

  // Procedurally partition the circuit/route into contiguous road-aging variants
  // (cracks, encroaching edge moss, faded markings, weathered/fresh resurfaced stretches)
  // informed by local stone walls, woodland shade, curvature stress, slope, and biome character.
  const routeSeed =
    routeId === 'dales'
      ? 11
      : routeId === 'coastal'
        ? 29
        : isHighlandRoute(routeId)
          ? 47
          : routeId === 'autumn'
            ? 73
            : routeId === 'downtown'
              ? 131
              : routeId === 'winter'
                ? 157
                : 101;

  const rawAgingSegments: Array<{
    startSample: number;
    endSample: number;
    variant: RoadAgingVariant;
  }> = [];

  // Build variable-length contiguous aging stretches (~15..28 samples each, ~60..120m)
  let segCursor = 0;
  let segIdx = 0;
  while (segCursor < totalSamples) {
    const remaining = totalSamples - segCursor;
    // Keep the opening stretch crisp-to-mossy & concise so riders quickly encounter varied aging ahead
    const targetLen =
      segIdx === 0
        ? Math.min(remaining, Math.max(12, Math.floor(samplesPerSegment * 0.72)))
        : Math.floor(15 + hash2D(segIdx * 7 + routeSeed, 913) * 14);
    const endSample =
      remaining <= 20 ? totalSamples : Math.min(totalSamples, segCursor + targetLen);

    // Measure local environmental factors over this stretch
    let wallSum = 0;
    let woodSum = 0;
    let curveSum = 0;
    let slopeSum = 0;
    let nearBridge = false;
    const span = Math.max(1, endSample - segCursor);

    for (let k = segCursor; k < endSample; k++) {
      const pt = points[k];
      wallSum += (pt.hasStoneWallLeft ? 0.5 : 0) + (pt.hasStoneWallRight ? 0.5 : 0);
      const pL = patchTypeAt(pt.x - pt.rx * 14, pt.z - pt.rz * 14);
      const pR = patchTypeAt(pt.x + pt.rx * 14, pt.z + pt.rz * 14);
      if (pL === 'woodland' || pR === 'woodland') woodSum += 1;
      curveSum += Math.min(1, Math.abs(pt.curvature) * 18);
      slopeSum += Math.min(1, Math.abs(pt.ty) * 10);
      const distBridge = isClosedLoop
        ? Math.min(
            Math.abs(k - bridgeSampleIndex),
            totalSamples - Math.abs(k - bridgeSampleIndex)
          )
        : Math.abs(k - bridgeSampleIndex);
      if (distBridge <= 9) nearBridge = true;
    }

    const wallRatio = wallSum / span;
    const woodRatio = woodSum / span;
    const curveRatio = curveSum / span;
    const slopeRatio = slopeSum / span;

    // Score each candidate variant using environment + biome personality + deterministic jitter
    const prevVariant =
      rawAgingSegments.length > 0
        ? rawAgingSegments[rawAgingSegments.length - 1].variant
        : null;
    const firstVariant = rawAgingSegments.length > 0 ? rawAgingSegments[0].variant : null;
    const isLastSegment = endSample >= totalSamples;

    const scores: Record<RoadAgingVariant, number> = {
      fresh:
        0.48 +
        (1 - wallRatio) * 0.22 +
        (1 - curveRatio) * 0.18 +
        (routeId === 'dales' ? 0.08 : 0) +
        hash2D(segIdx + routeSeed, 1009) * 0.62,
      weathered:
        0.56 +
        (routeId === 'coastal' ? 0.18 : 0.06) +
        hash2D(segIdx + routeSeed, 1021) * 0.64,
      cracked:
        0.48 +
        curveRatio * 0.58 +
        slopeRatio * 0.44 +
        (isHighlandRoute(routeId) || routeId === 'procedural' ? 0.26 : 0.06) +
        hash2D(segIdx + routeSeed, 1033) * 0.62,
      mossy_verge:
        0.44 +
        wallRatio * 0.46 +
        woodRatio * 0.52 +
        (nearBridge ? 0.48 : 0) +
        (routeId === 'autumn' || routeId === 'winter' ? 0.34 : routeId === 'dales' ? 0.14 : 0) +
        hash2D(segIdx + routeSeed, 1049) * 0.60,
      faded_lane:
        0.46 +
        curveRatio * 0.36 +
        (1 - woodRatio) * 0.22 +
        (routeId === 'coastal' ? 0.30 : 0.08) +
        hash2D(segIdx + routeSeed, 1061) * 0.62,
      ancient_country:
        0.40 +
        wallRatio * 0.32 +
        woodRatio * 0.34 +
        curveRatio * 0.32 +
        (nearBridge ? 0.32 : 0) +
        (isHighlandRoute(routeId) || routeId === 'autumn' || routeId === 'procedural'
          ? 0.22
          : 0.1) +
        hash2D(segIdx + routeSeed, 1087) * 0.58,
    };

    // Penalize consecutive repeats (and wrap-around repeat on last segment) so asphalt never feels monotonous
    if (prevVariant) scores[prevVariant] -= 0.72;
    if (isLastSegment && firstVariant) scores[firstVariant] -= 0.55;

    // Seed opening visibility: start on an authentic country-lane mossy/weathered stretch and
    // transition right down the opening straight into cracked/faded asphalt for immediate variety.
    let chosen: RoadAgingVariant = 'weathered';
    if (segIdx === 0) {
      chosen = routeId === 'coastal' ? 'faded_lane' : 'mossy_verge';
    } else if (segIdx === 1) {
      chosen = routeId === 'autumn' ? 'ancient_country' : 'cracked';
    } else {
      let bestScore = -Infinity;
      for (const v of ROAD_AGING_VARIANTS) {
        if (scores[v] > bestScore) {
          bestScore = scores[v];
          chosen = v;
        }
      }
    }

    rawAgingSegments.push({
      startSample: segCursor,
      endSample,
      variant: chosen,
    });
    segCursor = endSample;
    segIdx++;
  }

  // Guarantee every route includes at least one cracked, mossy_verge, faded_lane, and fresh/ancient contrast
  const requiredVariants: RoadAgingVariant[] = [
    'cracked',
    'mossy_verge',
    'faded_lane',
    'ancient_country',
    'fresh',
  ];
  const present = new Set(rawAgingSegments.map((seg) => seg.variant));
  let replaceSlot = 2;
  for (const req of requiredVariants) {
    if (!present.has(req) && rawAgingSegments.length > 4) {
      const idx = Math.min(rawAgingSegments.length - 1, replaceSlot);
      rawAgingSegments[idx].variant = req;
      present.add(req);
      replaceSlot = (replaceSlot + 2) % rawAgingSegments.length;
    }
  }

  // Compute raw per-sample aging channels with local environmental modulation
  const rawCrack = new Float32Array(totalSamples);
  const rawMoss = new Float32Array(totalSamples);
  const rawFade = new Float32Array(totalSamples);
  const rawAge = new Float32Array(totalSamples);
  const sampleVariant: RoadAgingVariant[] = new Array(totalSamples);

  for (const seg of rawAgingSegments) {
    const preset = ROAD_AGING_PRESETS[seg.variant];
    for (let i = seg.startSample; i < seg.endSample; i++) {
      const pt = points[i];
      sampleVariant[i] = seg.variant;
      const microNoise = fbm2D(pt.x * 0.032 + routeSeed * 1.7, pt.z * 0.032 - routeSeed * 1.1);
      const wallBoost = (pt.hasStoneWallLeft ? 0.09 : 0) + (pt.hasStoneWallRight ? 0.09 : 0);
      const curveStress = Math.min(0.22, Math.abs(pt.curvature) * 6.5);
      const distBridge = isClosedLoop
        ? Math.min(
            Math.abs(i - bridgeSampleIndex),
            totalSamples - Math.abs(i - bridgeSampleIndex)
          )
        : Math.abs(i - bridgeSampleIndex);
      const dampBridgeBoost = distBridge <= 8 ? (1 - distBridge / 9) * 0.24 : 0;
      const woodAdj =
        patchTypeAt(pt.x - pt.rx * 13, pt.z - pt.rz * 13) === 'woodland' ||
        patchTypeAt(pt.x + pt.rx * 13, pt.z + pt.rz * 13) === 'woodland'
          ? 0.14
          : 0;

      const jitter = (microNoise - 0.5) * 0.24;
      rawCrack[i] = clamp01(preset.crackIntensity + curveStress + jitter * 0.85);
      rawMoss[i] = clamp01(
        preset.edgeMoss + wallBoost + woodAdj + dampBridgeBoost + jitter * 0.75
      );
      rawFade[i] = clamp01(preset.markingFade + curveStress * 0.65 + jitter * 0.8);
      rawAge[i] = clamp01(preset.surfaceAge + jitter * 0.7);
    }
  }

  // Cosine-weighted smoothing (±4 samples) so transitions between road aging
  // variants flow organically with zero hard edges anywhere on the route
  const smoothRadius = 4;
  const weights: number[] = [];
  let weightTotal = 0;
  for (let off = -smoothRadius; off <= smoothRadius; off++) {
    const w = 0.5 * (1 + Math.cos((off / (smoothRadius + 1)) * Math.PI));
    weights.push(w);
    weightTotal += w;
  }

  for (let i = 0; i < totalSamples; i++) {
    let cSum = 0;
    let mSum = 0;
    let fSum = 0;
    let aSum = 0;
    for (let off = -smoothRadius; off <= smoothRadius; off++) {
      const idx = isClosedLoop
        ? (i + off + totalSamples) % totalSamples
        : Math.max(0, Math.min(totalSamples - 1, i + off));
      const w = weights[off + smoothRadius];
      cSum += rawCrack[idx] * w;
      mSum += rawMoss[idx] * w;
      fSum += rawFade[idx] * w;
      aSum += rawAge[idx] * w;
    }
    points[i].roadAging = {
      variant: sampleVariant[i],
      crackIntensity: clamp01(cSum / weightTotal),
      edgeMoss: clamp01(mSum / weightTotal),
      markingFade: clamp01(fSum / weightTotal),
      surfaceAge: clamp01(aSum / weightTotal),
    };
  }

  // Build final segment summary table for inspection, analytics, and testing
  const roadAgingSegments: RoadAgingSegment[] = rawAgingSegments.map((seg, index) => {
    let cSum = 0;
    let mSum = 0;
    let fSum = 0;
    let aSum = 0;
    const count = Math.max(1, seg.endSample - seg.startSample);
    for (let i = seg.startSample; i < seg.endSample; i++) {
      const ra = points[i].roadAging;
      cSum += ra.crackIntensity;
      mSum += ra.edgeMoss;
      fSum += ra.markingFade;
      aSum += ra.surfaceAge;
    }
    const startS = points[seg.startSample].s;
    const endS = seg.endSample >= totalSamples ? totalLength : points[seg.endSample].s;
    return {
      index,
      startSample: seg.startSample,
      endSample: seg.endSample,
      startS,
      endS,
      variant: seg.variant,
      avgCrack: cSum / count,
      avgMoss: mSum / count,
      avgMarkingFade: fSum / count,
      avgSurfaceAge: aSum / count,
    };
  });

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

  // Build 8 evenly spaced checkpoints along the route, keeping clear of the brook bridge span
  const checkpoints: CheckpointDef[] = [];
  const cpCount = 8;
  for (let c = 0; c < cpCount; c++) {
    let idx = isClosedLoop
      ? Math.floor(((c + 0.55) / cpCount) * totalSamples) % totalSamples
      : Math.min(
          totalSamples - 4,
          Math.max(12, Math.floor(((c + 0.65) / (cpCount + 0.1)) * totalSamples))
        );
    const distToBridge = isClosedLoop
      ? Math.min(
          Math.abs(idx - bridgeSampleIndex),
          totalSamples - Math.abs(idx - bridgeSampleIndex)
        )
      : Math.abs(idx - bridgeSampleIndex);
    if (distToBridge <= 7) {
      idx = (bridgeSampleIndex + 9) % totalSamples;
    }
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
    // Fast O(log N) exact projection for strictly straight -Z Test Route
    if (isStrictlyStraightTestRoute) {
      const lastIdx = points.length - 1;
      let segIdx = 0;
      if (z >= points[0].z) {
        segIdx = 0;
      } else if (z <= points[lastIdx].z) {
        segIdx = Math.max(0, lastIdx - 1);
      } else {
        let lo = 0;
        let hi = lastIdx - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (z > points[mid].z) {
            hi = mid - 1;
          } else if (z < points[mid + 1].z) {
            lo = mid + 1;
          } else {
            segIdx = mid;
            break;
          }
        }
      }

      const a = points[segIdx];
      const b = points[Math.min(lastIdx, segIdx + 1)];
      const dzSeg = b.z - a.z;
      const projT =
        Math.abs(dzSeg) > 1e-6 ? Math.max(0, Math.min(1, (z - a.z) / dzSeg)) : 0;
      const centerZ = a.z + dzSeg * projT;
      const centerY = a.y + (b.y - a.y) * projT;
      const segS = b.s - a.s;
      const lateralOffset = x; // rx = 1, rz = 0 along straight -Z road
      const dzErr = z - centerZ;
      const distance = Math.hypot(lateralOffset, dzErr);
      const slope = a.slope + (b.slope - a.slope) * projT;

      return {
        sampleIndex: segIdx,
        s: a.s + projT * segS,
        centerX: 0,
        centerY,
        centerZ,
        tx: 0,
        tz: -1,
        rx: 1,
        rz: 0,
        lateralOffset,
        distance,
        onRoad: Math.abs(lateralOffset) <= ROAD_HALF_WIDTH + 0.35,
        bankAngle: 0,
        slope,
        hasStoneWallLeft: false,
        hasStoneWallRight: false,
        zoneName: projT < 0.5 ? a.zoneName : b.zoneName,
        roadAging: lerpRoadAging(a.roadAging, b.roadAging, projT),
      };
    }

    let bestIdx = 0;
    let bestDistSq = Infinity;

    // Try local window around hintIndex first (fast path for vehicle physics)
    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < points.length) {
      const windowRadius = 24;
      for (let off = -windowRadius; off <= windowRadius; off++) {
        const rawIdx = hintIndex + off;
        if (!isClosedLoop && (rawIdx < 0 || rawIdx >= points.length)) {
          continue;
        }
        const idx = isClosedLoop
          ? (rawIdx + points.length) % points.length
          : rawIdx;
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
    const prevIdx = isClosedLoop
      ? (bestIdx - 1 + total) % total
      : Math.max(0, bestIdx - 1);
    const nextIdx = isClosedLoop
      ? (bestIdx + 1) % total
      : Math.min(total - 1, bestIdx + 1);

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
    const bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * projT;
    const slope = a.slope + (b.slope - a.slope) * projT;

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
      bankAngle,
      slope,
      hasStoneWallLeft: projT < 0.5 ? a.hasStoneWallLeft : b.hasStoneWallLeft,
      hasStoneWallRight: projT < 0.5 ? a.hasStoneWallRight : b.hasStoneWallRight,
      zoneName: projT < 0.5 ? a.zoneName : b.zoneName,
      roadAging: lerpRoadAging(a.roadAging, b.roadAging, projT),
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

    if (routeId === 'test') {
      // Rising valley corridor tracking the straight workout road elevation with gentle flanking hills
      const roadRef = queryRoad(0, z);
      const absX = Math.abs(x);
      const bankRise =
        smoothstep(18, 125, absX) *
        (10 + 22 * fbm2D(x * 0.008 + 4.2, z * 0.008 - 3.1));
      const gentleUndulation =
        smoothstep(12, 48, absX) * (rolling * 0.35 + detail * 0.55);
      return roadRef.centerY + bankRise + gentleUndulation;
    }

    if (routeId === 'downtown') {
      // Gently graded metropolitan plateau for crisp urban avenues & flush building foundations
      return 1.2 + (fbm2D(x * 0.004 + 2.1, z * 0.004 - 1.4) - 0.5) * 1.4;
    }

    if (routeId === 'procedural') {
      // Steep alpine massif rising along +X and -Z to support the 25% switchback climb up to ~265m
      const eastAscent = Math.max(0, x + 12) * 0.55;
      const northAscent = Math.max(0, 42 - z) * 0.19;
      const alpineRidges =
        smoothstep(210, 460, radial) *
        (36 + 48 * fbm2D(x * 0.007 - 2.4, z * 0.007 + 5.3));
      return 2.0 + eastAscent + northAscent + rolling * 0.85 + detail + alpineRidges;
    }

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

    if (isHighlandRoute(routeId)) {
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

    if (routeId === 'winter') {
      // Cozy snow-blanketed alpine valley ringed by dramatic winter ridges & a carved central frozen lake at (132, -28)
      const rimFactor = smoothstep(188, 410, radial);
      const alpinePeaks =
        rimFactor * (48 + 56 * fbm2D(x * 0.0072 - 3.6, z * 0.0072 + 5.8));
      const eastAlps =
        smoothstep(238, 405, x) * (26 + 30 * fbm2D(x * 0.0095 + 1.8, z * 0.0095));
      const westAlps =
        smoothstep(-62, -242, x) * (24 + 28 * fbm2D(x * 0.01 + 4.9, z * 0.01));

      // Carve central frozen lake basin centered at (132, -28) below waterLevelY = 1.0
      const lx = (x - 132) / 86;
      const lz = (z + 28) / 96;
      const lakeDist = Math.hypot(lx, lz);
      const lakeBasin = 1 - smoothstep(0.42, 1.04, lakeDist);

      const rawY = 3.2 + rolling * 1.0 + detail * 0.95 + alpinePeaks + eastAlps + westAlps;
      return rawY * (1 - lakeBasin) + (-2.1) * lakeBasin;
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
   * (including superelevation banking on banked hairpin corners) so tarmac, dry-stone
   * walls, gates, and flora never clip or float, while gently carving the brook gully
   * outside the roadbed beneath the stone bridge.
   */
  function groundHeightAt(x: number, z: number): number {
    const road = queryRoad(x, z);
    const natural = baseValleyHeightAt(x, z);

    // Flatten roadbed cleanly across tarmac, guaranteed minimum road edge shoulder, and dry-stone wall corridor.
    // On Switchbacks ('procedural'), use a tighter blend radius (19.5m) so adjacent switchback tiers never overlap.
    const flatRadius = Math.max(
      ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH + 1.35,
      isClosedLoop ? ROAD_HALF_WIDTH + 5.8 : ROAD_HALF_WIDTH + 3.0
    );
    const blendOuter = isClosedLoop ? 38.0 : 19.5;

    // Include superelevation banking offset (-lat * tan(bankAngle)) across the roadbed & verge
    let targetRoadY = road.centerY;
    if (road.bankAngle !== 0) {
      const clampedLat = Math.max(
        -flatRadius,
        Math.min(flatRadius, road.lateralOffset)
      );
      targetRoadY -= clampedLat * Math.tan(road.bankAngle);
    }

    let height: number;
    if (road.distance <= flatRadius) {
      height = targetRoadY;
    } else if (road.distance >= blendOuter) {
      height = natural;
    } else {
      const t = smoothstep(flatRadius, blendOuter, road.distance);
      height = targetRoadY * (1 - t) + natural * t;
    }

    // Carve a deep, wide, extended meandering brook valley passing beneath the stone bridge
    // Extended to ±70m on both sides so water flows freely through lowered banks with zero grass cover
    const bdx = x - bridgeSite.x;
    const bdz = z - bridgeSite.z;
    const signedAlong = bdx * bridgeSite.tx + bdz * bridgeSite.tz;
    const signedAcross = bdx * bridgeSite.rx + bdz * bridgeSite.rz;
    const acrossAbs = Math.abs(signedAcross);
    const meander =
      Math.sin(signedAcross * 0.065) * 3.0 * Math.min(1, acrossAbs / 14);
    const streamCrossDist = Math.abs(signedAlong - meander);

    if (
      routeId !== 'downtown' &&
      routeId !== 'test' &&
      streamCrossDist < 15.5 &&
      acrossAbs > ROAD_HALF_WIDTH + 0.65 &&
      acrossAbs < 72
    ) {
      const bankProfile = 1 - smoothstep(4.6, 15.5, streamCrossDist);
      const roadClear = isClosedLoop
        ? smoothstep(ROAD_HALF_WIDTH + 0.65, ROAD_HALF_WIDTH + 3.2, acrossAbs)
        : smoothstep(ROAD_HALF_WIDTH + 0.65, ROAD_HALF_WIDTH + 3.2, acrossAbs) *
          smoothstep(flatRadius, flatRadius + 5.0, road.distance);
      const outerEnd = 1 - smoothstep(54, 72, acrossAbs);
      const channelMask = bankProfile * roadClear * outerEnd;
      const bedTargetY = bridgeSite.y - 3.45;
      height = height * (1 - channelMask) + Math.min(height - 2.6, bedTargetY) * channelMask;
    }

    // Carve the John o' Groats harbour cove strictly seaward (west) of the coastal road promenade
    // so the stone quay wall, breakwater piers, and moored fishing boats float cleanly in open water.
    if (routeId === 'coastal' && x < -44.2 && z > 72 && z < 144) {
      const coveX = smoothstep(-44.6, -50.8, x);
      const coveZ = smoothstep(74, 83, z) * (1 - smoothstep(133, 142, z));
      const coveMask = coveX * coveZ;
      if (coveMask > 0) {
        const basinTargetY = -5.4;
        height = height * (1 - coveMask) + Math.min(height, basinTargetY) * coveMask;
      }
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

    if (routeId === 'winter') {
      // Snowy pine valley: dense spruce woodland groves framing crisp open snowfields & drifts
      const wNoise = valueNoise2D(x * 0.012 - 2.3, z * 0.012 + 3.7);
      if (wNoise > 0.50) return 'woodland';
      if (wNoise > 0.28) return 'clover';
      if (wNoise > 0.14) return 'wheat';
      return 'meadow';
    }

    if (isHighlandRoute(routeId) || routeId === 'procedural') {
      // Alpine heather ('clover') & bracken ('wheat') moors with pine stands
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
   * Samples an interpolated centerline point at any arc-length s along the track,
   * plus slope, curvature, bankAngle, and nearby gate check.
   */
  function sampleTrackAtS(rawS: number): TrackSampleAtS {
    const sWrapped = isClosedLoop
      ? ((rawS % totalLength) + totalLength) % totalLength
      : Math.max(0, Math.min(totalLength, rawS));
    const total = points.length;
    let idxA = isClosedLoop ? total - 1 : total - 2;
    for (let i = 0; i < total - 1; i++) {
      if (sWrapped >= points[i].s && sWrapped < points[i + 1].s) {
        idxA = i;
        break;
      }
    }
    const idxB = isClosedLoop ? (idxA + 1) % total : Math.min(total - 1, idxA + 1);
    const a = points[idxA];
    const b = points[idxB];
    const segLen = idxB === 0 && isClosedLoop ? totalLength - a.s : b.s - a.s;
    const t = segLen > 1e-4 ? Math.max(0, Math.min(1, (sWrapped - a.s) / segLen)) : 0;

    const rawTx = a.tx + (b.tx - a.tx) * t;
    const rawTz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.hypot(rawTx, rawTz) || 1;
    const tx = rawTx / tLen;
    const tz = rawTz / tLen;
    const rx = -tz;
    const rz = tx;
    const slope = isClosedLoop
      ? segLen > 1e-3
        ? (b.y - a.y) / segLen
        : 0
      : a.slope + (b.slope - a.slope) * t;
    const curvature = a.curvature + (b.curvature - a.curvature) * t;
    const bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * t;

    let nearRightGate = false;
    for (let off = -2; off <= 2; off++) {
      const checkIdx = isClosedLoop
        ? (idxA + off + total) % total
        : Math.max(0, Math.min(total - 1, idxA + off));
      if (points[checkIdx].hasFarmGateRight) {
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
      bankAngle,
      slope,
      nearRightGate,
      roadAging: lerpRoadAging(a.roadAging, b.roadAging, t),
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
      !isClosedLoop && c === 0
        ? cp.s
        : ((cp.s - prevCp.s) % totalLength + totalLength) % totalLength || totalLength;

    for (const remainingMeters of countdownDistances) {
      // Keep clean breathing room (~10m) after the previous checkpoint archway
      if (remainingMeters > spanFromPrev - 10) continue;

      const sample = sampleTrackAtS(cp.s - remainingMeters);
      // Do not draw roadside distance signs inside or overlapping the stone brook bridge span
      const rawBridgeDelta = Math.abs(sample.s - bridgeSite.s);
      const bridgeArcDist = isClosedLoop
        ? Math.min(rawBridgeDelta, totalLength - rawBridgeDelta)
        : rawBridgeDelta;
      if (bridgeArcDist < 19.5) continue;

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
    isClosedLoop,
    ...(isClosedLoop || isWorkoutTestRoute ? {} : { proceduralSeed: proceduralSeedArg }),
    ...(workoutProfile ? { workoutProfile } : {}),
    points,
    totalLength,
    checkpoints,
    distanceMarkers,
    roadAgingSegments,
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


