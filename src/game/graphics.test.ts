import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSET_PACK_MODES,
  clampBloomIntensity,
  clampFov,
  clampMotionBlurIntensity,
  clampShadowSoftness,
  computeCameraTargetFov,
  DEFAULT_ASSET_PACK_MODE,
  DEFAULT_BIKE_MODEL,
  DEFAULT_BLOOM_INTENSITY,
  DEFAULT_FOV,
  DEFAULT_GRAPHICS_QUALITY,
  DEFAULT_MOTION_BLUR_INTENSITY,
  DEFAULT_RIDER_MODEL,
  DEFAULT_SHADOW_SOFTNESS,
  getDefaultRiderModelForQuality,
  getGraphicsConfig,
  isBikeModel,
  isEnvironmentAssetPackMode,
  isGraphicsQuality,
  isRiderModel,
  MAX_BLOOM_INTENSITY,
  MAX_FOV,
  MAX_MOTION_BLUR_INTENSITY,
  MAX_SHADOW_SOFTNESS,
  MIN_BLOOM_INTENSITY,
  MIN_FOV,
  MIN_MOTION_BLUR_INTENSITY,
  MIN_SHADOW_SOFTNESS,
  normalizeAdvancedGraphics,
} from './graphics';
import { computeRoadSurfaceLift, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET } from './track';

test('default graphics quality is high with real shadows and sculpted Cotswolds walls', () => {
  assert.equal(DEFAULT_GRAPHICS_QUALITY, 'high');
  const cfg = getGraphicsConfig(DEFAULT_GRAPHICS_QUALITY);
  assert.equal(cfg.shadowsEnabled, true);
  assert.equal(cfg.shadowMapSize, 2048);
  assert.equal(cfg.wallDetail, 'sculpted');
  assert.ok(cfg.copingStonesPerSegment >= 12);
  assert.ok(cfg.distantHillTreeCount > 0);
});

test('low preset disables shadows, distant hill trees, and uses lightweight boxy wall geometry', () => {
  const low = getGraphicsConfig('low');
  assert.equal(low.shadowsEnabled, false);
  assert.equal(low.wallDetail, 'box');
  assert.equal(low.copingStonesPerSegment, 0);
  assert.equal(low.maxPixelRatio, 1);
  assert.equal(low.treeCastShadow, false);
  assert.equal(low.distantHillTreeCount, 0);
});

test('quality presets scale shadows, foliage detail, coping stones, distant hill trees, and pixel ratio monotonically', () => {
  const low = getGraphicsConfig('low');
  const med = getGraphicsConfig('medium');
  const high = getGraphicsConfig('high');

  assert.equal(med.shadowsEnabled, true);
  assert.equal(med.wallDetail, 'sculpted');
  assert.equal(low.foliageShadingLevel, 0);
  assert.equal(med.foliageShadingLevel, 1);
  assert.equal(high.foliageShadingLevel, 2);
  assert.ok(low.shadowMapSize < med.shadowMapSize && med.shadowMapSize < high.shadowMapSize);
  assert.ok(low.maxPixelRatio < med.maxPixelRatio && med.maxPixelRatio < high.maxPixelRatio);
  assert.ok(low.foliageDetail < med.foliageDetail && med.foliageDetail < high.foliageDetail);
  assert.ok(low.floraDensity < med.floraDensity && med.floraDensity < high.floraDensity);
  assert.ok(
    low.copingStonesPerSegment < med.copingStonesPerSegment &&
      med.copingStonesPerSegment < high.copingStonesPerSegment
  );
  assert.ok(
    low.distantHillTreeCount === 0 &&
      med.distantHillTreeCount > 0 &&
      med.distantHillTreeCount < high.distantHillTreeCount
  );
});

test('isGraphicsQuality validates preset strings safely', () => {
  assert.equal(isGraphicsQuality('low'), true);
  assert.equal(isGraphicsQuality('medium'), true);
  assert.equal(isGraphicsQuality('high'), true);
  assert.equal(isGraphicsQuality('ultra'), false);
  assert.equal(isGraphicsQuality(null), false);
});

test('advanced graphics FoV clamping and camera target FoV calculation behave predictably', () => {
  assert.equal(clampFov(30), MIN_FOV);
  assert.equal(clampFov(140), MAX_FOV);
  assert.equal(clampFov(Number.NaN), DEFAULT_FOV);
  assert.equal(clampFov(84.6), 85);

  const normalized = normalizeAdvancedGraphics({
    fov: 92,
    motionBlur: false,
    particles: false,
    fpsOverlay: false,
  });
  assert.equal(normalized.fov, 92);
  assert.equal(normalized.motionBlur, false);
  assert.equal(normalized.particles, false);
  assert.equal(normalized.fpsOverlay, false);

  const fallback = normalizeAdvancedGraphics(null);
  assert.equal(fallback.fov, DEFAULT_FOV);
  assert.equal(fallback.motionBlur, true);
  assert.equal(fallback.particles, true);
  assert.equal(fallback.fpsOverlay, true);

  const riderStandstill = computeCameraTargetFov(85, 'cockpit', 'playing', 0);
  const riderSprint = computeCameraTargetFov(85, 'cockpit', 'playing', 1);
  assert.equal(riderStandstill, 85);
  assert.equal(riderSprint, 92);
  assert.equal(computeCameraTargetFov(85, 'knees', 'playing', 0), 85);
  assert.equal(computeCameraTargetFov(85, 'knees', 'playing', 1), 92);

  const titleDefault = computeCameraTargetFov(DEFAULT_FOV, 'cockpit', 'title', 0);
  const titleWide = computeCameraTargetFov(95, 'cockpit', 'title', 0);
  assert.equal(titleDefault, 54);
  assert.ok(titleWide > titleDefault);

  // Procedural route strictly locks camera FOV to 85 degrees in front of the rider
  assert.equal(computeCameraTargetFov(70, 'cockpit', 'playing', 0, 'procedural'), 85);
  assert.equal(computeCameraTargetFov(70, 'knees', 'playing', 0, 'procedural'), 85);
  assert.equal(computeCameraTargetFov(70, 'chase', 'playing', 1, 'procedural'), 85);
  assert.equal(computeCameraTargetFov(70, 'showcase', 'title', 0, 'procedural'), 85);
});

test('motion blur and bloom intensity clamping and normalization handle bounds and legacy payloads', () => {
  assert.equal(clampMotionBlurIntensity(-15), MIN_MOTION_BLUR_INTENSITY);
  assert.equal(clampMotionBlurIntensity(180), MAX_MOTION_BLUR_INTENSITY);
  assert.equal(clampMotionBlurIntensity(Number.NaN), DEFAULT_MOTION_BLUR_INTENSITY);
  assert.equal(clampMotionBlurIntensity(72.4), 72);

  assert.equal(clampBloomIntensity(-10), MIN_BLOOM_INTENSITY);
  assert.equal(clampBloomIntensity(140), MAX_BLOOM_INTENSITY);
  assert.equal(clampBloomIntensity(Number.NaN), DEFAULT_BLOOM_INTENSITY);
  assert.equal(clampBloomIntensity(34.6), 35);

  // Legacy saved settings lacking motionBlurIntensity/bloomIntensity get safe defaults
  const legacy = normalizeAdvancedGraphics({
    fov: 80,
    motionBlur: true,
    particles: false,
    fpsOverlay: true,
  });
  assert.equal(legacy.motionBlurIntensity, DEFAULT_MOTION_BLUR_INTENSITY);
  assert.equal(legacy.bloomIntensity, DEFAULT_BLOOM_INTENSITY);

  const custom = normalizeAdvancedGraphics({
    fov: 75,
    motionBlur: true,
    motionBlurIntensity: 90,
    bloomIntensity: 60,
    particles: true,
    fpsOverlay: false,
  });
  assert.equal(custom.motionBlurIntensity, 90);
  assert.equal(custom.bloomIntensity, 60);
});

test('computeRoadSurfaceLift keeps bike tires flush above the raised tarmac ribbon and blends off-road', () => {
  const onCenter = computeRoadSurfaceLift(0);
  const atEdge = computeRoadSurfaceLift(ROAD_HALF_WIDTH);
  const midVerge = computeRoadSurfaceLift(ROAD_HALF_WIDTH + 0.25);
  const offRoad = computeRoadSurfaceLift(ROAD_HALF_WIDTH + 1.0);

  assert.ok(onCenter >= ROAD_SURFACE_OFFSET);
  assert.equal(onCenter, atEdge);
  assert.ok(midVerge > 0 && midVerge < onCenter);
  assert.equal(offRoad, 0);
});

test('riderModel defaults to detailed for Medium/High, classic for Low, and normalizes payloads safely', () => {
  assert.equal(DEFAULT_RIDER_MODEL, 'detailed');
  assert.equal(DEFAULT_BLOOM_INTENSITY, 0);
  assert.equal(getDefaultRiderModelForQuality('low'), 'classic');
  assert.equal(getDefaultRiderModelForQuality('medium'), 'detailed');
  assert.equal(getDefaultRiderModelForQuality('high'), 'detailed');

  assert.equal(isRiderModel('classic'), true);
  assert.equal(isRiderModel('detailed'), true);
  assert.equal(isRiderModel('pro'), false);
  assert.equal(isRiderModel(null), false);

  const fallback = normalizeAdvancedGraphics({ fov: 72 });
  assert.equal(fallback.riderModel, 'detailed');
  assert.equal(fallback.bloomIntensity, 0);

  const classic = normalizeAdvancedGraphics({ riderModel: 'classic' });
  assert.equal(classic.riderModel, 'classic');

  const invalid = normalizeAdvancedGraphics({ riderModel: 'unknown' });
  assert.equal(invalid.riderModel, 'detailed');
});

test('bikeModel defaults to classic and normalizes valid and invalid payloads safely', () => {
  assert.equal(DEFAULT_BIKE_MODEL, 'classic');
  assert.equal(isBikeModel('classic'), true);
  assert.equal(isBikeModel('white'), true);
  assert.equal(isBikeModel('carbon'), false);
  assert.equal(isBikeModel(null), false);

  const fallback = normalizeAdvancedGraphics({ fov: 72 });
  assert.equal(fallback.bikeModel, 'classic');

  const white = normalizeAdvancedGraphics({ bikeModel: 'white' });
  assert.equal(white.bikeModel, 'white');

  const invalid = normalizeAdvancedGraphics({ bikeModel: 'unknown' });
  assert.equal(invalid.bikeModel, 'classic');
});

test('uncappedFps defaults to true and Showcase/Free Orbit cameras use stable inspection FoV', () => {
  const defaults = normalizeAdvancedGraphics(null);
  assert.equal(defaults.uncappedFps, true);

  const vsync = normalizeAdvancedGraphics({ uncappedFps: false });
  assert.equal(vsync.uncappedFps, false);

  const showcasePlaying = computeCameraTargetFov(DEFAULT_FOV, 'showcase', 'playing', 1);
  const titleDefault = computeCameraTargetFov(DEFAULT_FOV, 'cockpit', 'title', 0);
  assert.equal(showcasePlaying, titleDefault);

  const orbitIdle = computeCameraTargetFov(DEFAULT_FOV, 'orbit', 'playing', 0);
  const orbitFast = computeCameraTargetFov(DEFAULT_FOV, 'orbit', 'playing', 1);
  assert.equal(orbitIdle, orbitFast);
});

test('shadowSoftness clamps cleanly and normalizes legacy and custom settings', () => {
  assert.equal(clampShadowSoftness(-25), MIN_SHADOW_SOFTNESS);
  assert.equal(clampShadowSoftness(140), MAX_SHADOW_SOFTNESS);
  assert.equal(clampShadowSoftness(Number.NaN), DEFAULT_SHADOW_SOFTNESS);
  assert.equal(clampShadowSoftness(44.7), 45);

  const legacy = normalizeAdvancedGraphics({ fov: 72 });
  assert.equal(legacy.shadowSoftness, DEFAULT_SHADOW_SOFTNESS);

  const custom = normalizeAdvancedGraphics({ shadowSoftness: 85 });
  assert.equal(custom.shadowSoftness, 85);
});

test('assetPackMode defaults to auto and normalizes valid and invalid payloads safely', () => {
  assert.equal(DEFAULT_ASSET_PACK_MODE, 'auto');
  assert.deepEqual(ASSET_PACK_MODES, ['auto', 'procedural']);
  assert.equal(isEnvironmentAssetPackMode('auto'), true);
  assert.equal(isEnvironmentAssetPackMode('procedural'), true);
  assert.equal(isEnvironmentAssetPackMode('custom'), false);
  assert.equal(isEnvironmentAssetPackMode(null), false);

  const legacy = normalizeAdvancedGraphics({ fov: 72 });
  assert.equal(legacy.assetPackMode, 'auto');

  const classic = normalizeAdvancedGraphics({ assetPackMode: 'procedural' });
  assert.equal(classic.assetPackMode, 'procedural');

  const invalid = normalizeAdvancedGraphics({ assetPackMode: 'invalid' });
  assert.equal(invalid.assetPackMode, 'auto');
});
