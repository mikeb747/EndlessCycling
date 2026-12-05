import { PROCEDURAL_FORWARD_FOV_DEG } from './track';
import type {
  AdvancedGraphicsSettings,
  BikeModelType,
  CameraMode,
  EnvironmentAssetPackMode,
  GamePhase,
  GraphicsConfig,
  GraphicsQuality,
  RiderModelType,
  RouteId,
} from './types';

export const GRAPHICS_PRESETS: readonly GraphicsQuality[] = ['low', 'medium', 'high'] as const;

export const DEFAULT_GRAPHICS_QUALITY: GraphicsQuality = 'high';

export const RIDER_MODELS: readonly RiderModelType[] = ['classic', 'detailed'] as const;

export const DEFAULT_RIDER_MODEL: RiderModelType = 'detailed';

export const BIKE_MODELS: readonly BikeModelType[] = ['classic', 'white'] as const;

export const DEFAULT_BIKE_MODEL: BikeModelType = 'classic';

export const ASSET_PACK_MODES: readonly EnvironmentAssetPackMode[] = ['auto', 'procedural'] as const;

export const DEFAULT_ASSET_PACK_MODE: EnvironmentAssetPackMode = 'auto';

export function getDefaultRiderModelForQuality(quality: GraphicsQuality): RiderModelType {
  return quality === 'low' ? 'classic' : 'detailed';
}

export const MIN_FOV = 50;
export const MAX_FOV = 105;
export const DEFAULT_FOV = 70;

export const MIN_MOTION_BLUR_INTENSITY = 0;
export const MAX_MOTION_BLUR_INTENSITY = 100;
export const DEFAULT_MOTION_BLUR_INTENSITY = 65;

export const MIN_BLOOM_INTENSITY = 0;
export const MAX_BLOOM_INTENSITY = 100;
export const DEFAULT_BLOOM_INTENSITY = 0;

export const MIN_SHADOW_SOFTNESS = 0;
export const MAX_SHADOW_SOFTNESS = 100;
export const DEFAULT_SHADOW_SOFTNESS = 60;

export const DEFAULT_ADVANCED_GRAPHICS: AdvancedGraphicsSettings = {
  fov: DEFAULT_FOV,
  riderModel: DEFAULT_RIDER_MODEL,
  bikeModel: DEFAULT_BIKE_MODEL,
  motionBlur: true,
  motionBlurIntensity: DEFAULT_MOTION_BLUR_INTENSITY,
  bloomIntensity: DEFAULT_BLOOM_INTENSITY,
  shadowSoftness: DEFAULT_SHADOW_SOFTNESS,
  particles: true,
  fpsOverlay: true,
  uncappedFps: true,
  assetPackMode: DEFAULT_ASSET_PACK_MODE,
};

export function isGraphicsQuality(value: unknown): value is GraphicsQuality {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function isRiderModel(value: unknown): value is RiderModelType {
  return value === 'classic' || value === 'detailed';
}

export function isBikeModel(value: unknown): value is BikeModelType {
  return value === 'classic' || value === 'white';
}

export function isEnvironmentAssetPackMode(value: unknown): value is EnvironmentAssetPackMode {
  return value === 'auto' || value === 'procedural';
}

export function clampFov(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FOV;
  return Math.round(Math.max(MIN_FOV, Math.min(MAX_FOV, value)));
}

export function clampMotionBlurIntensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MOTION_BLUR_INTENSITY;
  return Math.round(
    Math.max(MIN_MOTION_BLUR_INTENSITY, Math.min(MAX_MOTION_BLUR_INTENSITY, value))
  );
}

export function clampBloomIntensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BLOOM_INTENSITY;
  return Math.round(
    Math.max(MIN_BLOOM_INTENSITY, Math.min(MAX_BLOOM_INTENSITY, value))
  );
}

export function clampShadowSoftness(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SHADOW_SOFTNESS;
  return Math.round(
    Math.max(MIN_SHADOW_SOFTNESS, Math.min(MAX_SHADOW_SOFTNESS, value))
  );
}

export function normalizeAdvancedGraphics(raw: unknown): AdvancedGraphicsSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ADVANCED_GRAPHICS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    fov: typeof obj.fov === 'number' ? clampFov(obj.fov) : DEFAULT_FOV,
    riderModel: isRiderModel(obj.riderModel) ? obj.riderModel : DEFAULT_RIDER_MODEL,
    bikeModel: isBikeModel(obj.bikeModel) ? obj.bikeModel : DEFAULT_BIKE_MODEL,
    motionBlur: typeof obj.motionBlur === 'boolean' ? obj.motionBlur : true,
    motionBlurIntensity:
      typeof obj.motionBlurIntensity === 'number'
        ? clampMotionBlurIntensity(obj.motionBlurIntensity)
        : DEFAULT_MOTION_BLUR_INTENSITY,
    bloomIntensity:
      typeof obj.bloomIntensity === 'number'
        ? clampBloomIntensity(obj.bloomIntensity)
        : DEFAULT_BLOOM_INTENSITY,
    shadowSoftness:
      typeof obj.shadowSoftness === 'number'
        ? clampShadowSoftness(obj.shadowSoftness)
        : DEFAULT_SHADOW_SOFTNESS,
    particles: typeof obj.particles === 'boolean' ? obj.particles : true,
    fpsOverlay: typeof obj.fpsOverlay === 'boolean' ? obj.fpsOverlay : true,
    uncappedFps: typeof obj.uncappedFps === 'boolean' ? obj.uncappedFps : true,
    assetPackMode: isEnvironmentAssetPackMode(obj.assetPackMode)
      ? obj.assetPackMode
      : DEFAULT_ASSET_PACK_MODE,
  };
}

/**
 * Pure deterministic target vertical Field of View for the active camera mode & speed.
 * Uses the user's base Rider FoV (default 70°) and derives consistent Shoulder, Chase,
 * and live Title preview FoV values with subtle speed widening.
 * On the procedural route, strictly focuses on an 85-degree forward FOV in front of the rider.
 */
export function computeCameraTargetFov(
  baseFov: number,
  cameraMode: CameraMode,
  phase: GamePhase,
  speedFrac: number,
  routeId?: RouteId
): number {
  if (routeId === 'procedural') {
    return PROCEDURAL_FORWARD_FOV_DEG;
  }
  const clampedBase = clampFov(baseFov);
  const s = Math.max(0, Math.min(1, speedFrac));
  if (phase === 'title' || cameraMode === 'showcase') {
    return Math.max(42, Math.min(82, 54 + (clampedBase - DEFAULT_FOV) * 0.55));
  }
  if (cameraMode === 'orbit') {
    return Math.max(44, Math.min(92, 56 + (clampedBase - DEFAULT_FOV) * 0.55));
  }
  if (cameraMode === 'cockpit' || cameraMode === 'knees') {
    return clampedBase + s * 7;
  }
  if (cameraMode === 'hood') {
    return Math.max(44, Math.min(108, clampedBase - 8)) + s * 7;
  }
  return Math.max(40, Math.min(105, clampedBase - 12)) + s * 8;
}

/**
 * Pure deterministic graphics quality preset mapping.
 * - low: flat boxy walls, no dynamic shadow maps, lighter foliage & lower pixel ratio.
 * - medium: real 1024px directional shadows, sculpted Cotswolds dry-stone walls + coping stones, smooth canopies, distant hill trees.
 * - high: crisp 2048px shadows, high-res sculpted Cotswolds walls + dense coping stones, lush subdivided trees, distant hill trees & full flora.
 */
export function getGraphicsConfig(quality: GraphicsQuality): GraphicsConfig {
  switch (quality) {
    case 'low':
      return {
        quality: 'low',
        label: 'Low',
        shadowsEnabled: false,
        shadowMapSize: 512,
        maxPixelRatio: 1,
        wallDetail: 'box',
        copingStonesPerSegment: 0,
        foliageDetail: 1,
        floraDensity: 0.45,
        treeCastShadow: false,
        bushCastShadow: false,
        bumpScaleMultiplier: 0.6,
        foliageShadingLevel: 0,
        distantHillTreeCount: 0,
      };
    case 'medium':
      return {
        quality: 'medium',
        label: 'Medium',
        shadowsEnabled: true,
        shadowMapSize: 1024,
        maxPixelRatio: 1.25,
        wallDetail: 'sculpted',
        copingStonesPerSegment: 9,
        foliageDetail: 2,
        floraDensity: 0.78,
        treeCastShadow: true,
        bushCastShadow: false,
        bumpScaleMultiplier: 1.0,
        foliageShadingLevel: 1,
        distantHillTreeCount: 280,
      };
    case 'high':
    default:
      return {
        quality: 'high',
        label: 'High',
        shadowsEnabled: true,
        shadowMapSize: 2048,
        maxPixelRatio: 1.5,
        wallDetail: 'sculpted',
        copingStonesPerSegment: 13,
        foliageDetail: 3,
        floraDensity: 1.0,
        treeCastShadow: true,
        bushCastShadow: true,
        bumpScaleMultiplier: 1.35,
        foliageShadingLevel: 2,
        distantHillTreeCount: 460,
      };
  }
}
