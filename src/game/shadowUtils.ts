import type { GraphicsQuality } from './types';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ShadowSoftnessParams {
  /** PCFSoftShadowMap blur radius (1.0 crisp .. 3.2 soft). */
  radius: number;
  /** World-space normal bias scaled gently with softness to prevent acne. */
  normalBias: number;
  /** Depth bias applied to directional shadow map. */
  bias: number;
}

export interface SnappedShadowRig {
  targetX: number;
  targetY: number;
  targetZ: number;
  lightX: number;
  lightY: number;
  lightZ: number;
  texelU: number;
  texelV: number;
  texelSizeMeters: number;
}

export const SHADOW_FRUSTUM_SPAN_HIGH = 26;
export const SHADOW_FRUSTUM_SPAN_MEDIUM = 22;
export const SHADOW_FORWARD_BIAS_METERS = 12;
export const SHADOW_SUN_DISTANCE_METERS = 110;
export const SHADOW_DEPTH_BIAS = -0.00035;

/**
 * Returns the orthographic half-extent (in meters) for the directional sun shadow
 * frustum. Tighter frustums concentrate shadow map texels around the visible road
 * ahead of the rider at zero extra GPU cost.
 */
export function getShadowFrustumSpan(quality: GraphicsQuality): number {
  return quality === 'high' ? SHADOW_FRUSTUM_SPAN_HIGH : SHADOW_FRUSTUM_SPAN_MEDIUM;
}

/**
 * Maps the user-facing Shadow Softness slider (0..100%) to directional shadow
 * blur radius and bias parameters.
 */
export function computeShadowSoftnessParams(shadowSoftness: number): ShadowSoftnessParams {
  const clamped = Number.isFinite(shadowSoftness)
    ? Math.max(0, Math.min(100, shadowSoftness))
    : 60;
  const t = clamped / 100;
  return {
    radius: Number((1.0 + t * 2.2).toFixed(3)),
    normalBias: Number((0.022 + t * 0.01).toFixed(4)),
    bias: SHADOW_DEPTH_BIAS,
  };
}

/**
 * Computes a light-space texel-snapped directional shadow camera anchor and
 * position shifted forward along the rider's view direction.
 *
 * Projecting the target point onto the orthonormal basis of the directional
 * light and quantizing (u, v) to multiples of `worldUnitsPerTexel` prevents
 * diagonal shadow edges from swimming or shimmering as the bike moves.
 */
export function computeSnappedShadowRig(
  riderPos: Vec3Like,
  forwardXZ: { x: number; z: number },
  sunDirection: Vec3Like,
  shadowSpan: number,
  shadowMapSize: number,
  out?: SnappedShadowRig,
  forwardBiasMeters: number = SHADOW_FORWARD_BIAS_METERS,
  sunDistanceMeters: number = SHADOW_SUN_DISTANCE_METERS,
): SnappedShadowRig {
  const target: SnappedShadowRig = out ?? {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    lightX: 0,
    lightY: 0,
    lightZ: 0,
    texelU: 0,
    texelV: 0,
    texelSizeMeters: 0,
  };

  // Normalize horizontal forward vector (fallback to +Z if degenerate)
  const fwdLen = Math.hypot(forwardXZ.x, forwardXZ.z);
  const fx = fwdLen > 1e-5 ? forwardXZ.x / fwdLen : 0;
  const fz = fwdLen > 1e-5 ? forwardXZ.z / fwdLen : 1;

  // Forward-biased focus point ahead of the rider
  const rawX = riderPos.x + fx * forwardBiasMeters;
  const rawY = riderPos.y;
  const rawZ = riderPos.z + fz * forwardBiasMeters;

  // Normalize sun direction (vector pointing FROM scene TOWARD the sun)
  const sunLen = Math.hypot(sunDirection.x, sunDirection.y, sunDirection.z);
  const sx = sunLen > 1e-5 ? sunDirection.x / sunLen : 0.45;
  const sy = sunLen > 1e-5 ? sunDirection.y / sunLen : 0.78;
  const sz = sunLen > 1e-5 ? sunDirection.z / sunLen : 0.43;

  // Light forward axis (from sun toward scene) = -sunDir
  const lfx = -sx;
  const lfy = -sy;
  const lfz = -sz;

  // Pick a stable world-up reference not parallel to light forward
  const useAltUp = Math.abs(lfy) > 0.99;
  const upRefX = useAltUp ? 1 : 0;
  const upRefY = useAltUp ? 0 : 1;
  const upRefZ = 0;

  // lightRight = normalize(cross(upRef, lightForward))
  let rx = upRefY * lfz - upRefZ * lfy;
  let ry = upRefZ * lfx - upRefX * lfz;
  let rz = upRefX * lfy - upRefY * lfx;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  // lightUp = cross(lightForward, lightRight) (already unit length)
  const ux = lfy * rz - lfz * ry;
  const uy = lfz * rx - lfx * rz;
  const uz = lfx * ry - lfy * rx;

  // World units per single shadow-map texel
  const safeMapSize = Math.max(256, shadowMapSize);
  const safeSpan = Math.max(4, shadowSpan);
  const texelSize = (safeSpan * 2) / safeMapSize;

  // Project raw focus point into light space (u along right, v along up, w along lightForward)
  const u = rawX * rx + rawY * ry + rawZ * rz;
  const v = rawX * ux + rawY * uy + rawZ * uz;
  const w = rawX * lfx + rawY * lfy + rawZ * lfz;

  // Snap u and v onto exact shadow texel grid indices
  const texelU = Math.round(u / texelSize);
  const texelV = Math.round(v / texelSize);
  const snappedU = texelU * texelSize;
  const snappedV = texelV * texelSize;

  // Reconstruct snapped world-space target
  const targetX = snappedU * rx + snappedV * ux + w * lfx;
  const targetY = snappedU * ry + snappedV * uy + w * lfy;
  const targetZ = snappedU * rz + snappedV * uz + w * lfz;

  target.targetX = targetX;
  target.targetY = targetY;
  target.targetZ = targetZ;
  target.lightX = targetX + sx * sunDistanceMeters;
  target.lightY = targetY + sy * sunDistanceMeters;
  target.lightZ = targetZ + sz * sunDistanceMeters;
  target.texelU = texelU;
  target.texelV = texelV;
  target.texelSizeMeters = texelSize;

  return target;
}
