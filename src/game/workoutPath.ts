import {
  DEFAULT_WORKOUT_PATH_LAYOUT,
  type WorkoutPathLayout,
} from './workoutRoute';

/**
 * 2D horizontal road centerline sample at horizontal arc distance `h` (meters).
 * Orthogonal to vertical elevation `y(h)` and longitudinal grade `slope(h)` so
 * workout elevation profiles and 1.8m C2 vertical gradient fillets work identically
 * across straight roads, banked curves, hairpins, 45° turns, and custom drawn maps.
 */
export interface HorizontalPathSample {
  x: number;
  z: number;
  /** Unit horizontal forward tangent X in XZ plane */
  htx: number;
  /** Unit horizontal forward tangent Z in XZ plane */
  htz: number;
  /** Unit horizontal right vector X in XZ plane (-htz) */
  rx: number;
  /** Unit horizontal right vector Z in XZ plane (+htx) */
  rz: number;
  /** Signed horizontal curvature (rad/m) */
  curvature: number;
  /** Signed road superelevation banking angle (rad) */
  bankAngle: number;
}

export interface WorkoutHorizontalPathMapper {
  readonly layout: WorkoutPathLayout;
  /** True when centerline is strictly x = 0 along -Z (enables O(log N) exact projection) */
  readonly isStrictlyStraight: boolean;
  sampleAtHorizontalDist: (h: number) => HorizontalPathSample;
}

function createStraightPathMapper(startZ = 40): WorkoutHorizontalPathMapper {
  const layout: WorkoutPathLayout = { kind: 'straight', startZ };
  return {
    layout,
    isStrictlyStraight: true,
    sampleAtHorizontalDist: (h: number): HorizontalPathSample => ({
      x: 0,
      z: startZ - h,
      htx: 0,
      htz: -1,
      rx: 1,
      rz: 0,
      curvature: 0,
      bankAngle: 0,
    }),
  };
}

/**
 * Arc-length-parameterized 2D polyline path mapper designed for future curved roads,
 * 45° turns, switchback hairpins, and custom line-drawn map polylines.
 * Extends cleanly past the last waypoint along its terminal tangent if a workout is
 * longer than the drawn line.
 */
function createPolylinePathMapper(
  waypoints: Array<{ x: number; z: number }>,
  bankFactor = 0
): WorkoutHorizontalPathMapper {
  // Clean degenerate consecutive duplicate waypoints
  const pts: Array<{ x: number; z: number }> = [];
  for (const wp of waypoints) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(wp.x - prev.x, wp.z - prev.z) > 1e-3) {
      pts.push({ x: wp.x, z: wp.z });
    }
  }
  if (pts.length < 2) {
    return createStraightPathMapper(40);
  }

  const cumDist: number[] = [0];
  const segTx: number[] = [];
  const segTz: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dz = pts[i + 1].z - pts[i].z;
    const len = Math.hypot(dx, dz) || 1;
    segTx.push(dx / len);
    segTz.push(dz / len);
    cumDist.push(cumDist[i] + len);
  }

  // Per-vertex smoothed tangent & signed curvature estimate
  const vTx: number[] = [];
  const vTz: number[] = [];
  const vCurv: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prevSeg = Math.max(0, i - 1);
    const nextSeg = Math.min(segTx.length - 1, i);
    const tx = segTx[prevSeg] + segTx[nextSeg];
    const tz = segTz[prevSeg] + segTz[nextSeg];
    const tLen = Math.hypot(tx, tz) || 1;
    vTx.push(tx / tLen);
    vTz.push(tz / tLen);

    if (i > 0 && i < pts.length - 1) {
      const cross = segTx[prevSeg] * segTz[nextSeg] - segTz[prevSeg] * segTx[nextSeg];
      const dot = Math.max(-1, Math.min(1, segTx[prevSeg] * segTx[nextSeg] + segTz[prevSeg] * segTz[nextSeg]));
      const angle = Math.atan2(cross, dot);
      const localSpan = Math.max(1, 0.5 * ((cumDist[i] - cumDist[i - 1]) + (cumDist[i + 1] - cumDist[i])));
      vCurv.push(angle / localSpan);
    } else {
      vCurv.push(0);
    }
  }

  const totalPolylineLen = cumDist[cumDist.length - 1];
  const layout: WorkoutPathLayout = {
    kind: 'polyline',
    waypoints: pts,
    bankFactor,
  };

  const sampleAtHorizontalDist = (hRaw: number): HorizontalPathSample => {
    const h = Math.max(0, hRaw);
    if (h >= totalPolylineLen) {
      const extra = h - totalPolylineLen;
      const last = pts[pts.length - 1];
      const htx = segTx[segTx.length - 1];
      const htz = segTz[segTz.length - 1];
      return {
        x: last.x + htx * extra,
        z: last.z + htz * extra,
        htx,
        htz,
        rx: -htz,
        rz: htx,
        curvature: 0,
        bankAngle: 0,
      };
    }

    // Binary search active segment
    let lo = 0;
    let hi = cumDist.length - 2;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (h > cumDist[mid + 1]) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    const segLen = Math.max(1e-6, cumDist[lo + 1] - cumDist[lo]);
    const t = Math.max(0, Math.min(1, (h - cumDist[lo]) / segLen));
    const a = pts[lo];
    const b = pts[lo + 1];
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;

    const rawTx = vTx[lo] + (vTx[lo + 1] - vTx[lo]) * t;
    const rawTz = vTz[lo] + (vTz[lo + 1] - vTz[lo]) * t;
    const tLen = Math.hypot(rawTx, rawTz) || 1;
    const htx = rawTx / tLen;
    const htz = rawTz / tLen;
    const curvature = vCurv[lo] + (vCurv[lo + 1] - vCurv[lo]) * t;
    const bankAngle = Math.max(-0.32, Math.min(0.32, curvature * bankFactor));

    return {
      x,
      z,
      htx,
      htz,
      rx: -htz,
      rz: htx,
      curvature,
      bankAngle,
    };
  };

  return {
    layout,
    isStrictlyStraight: false,
    sampleAtHorizontalDist,
  };
}

/**
 * Factory creating a 2D horizontal centerline mapper from a `WorkoutPathLayout`.
 * Defaults to a straight -Z road starting at z = 40.
 */
export function createWorkoutHorizontalPathMapper(
  layout: WorkoutPathLayout = DEFAULT_WORKOUT_PATH_LAYOUT
): WorkoutHorizontalPathMapper {
  if (layout.kind === 'polyline') {
    return createPolylinePathMapper(layout.waypoints, layout.bankFactor ?? 0);
  }
  return createStraightPathMapper(layout.startZ ?? 40);
}
