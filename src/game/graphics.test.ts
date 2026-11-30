import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFov,
  computeCameraTargetFov,
  DEFAULT_FOV,
  DEFAULT_GRAPHICS_QUALITY,
  getGraphicsConfig,
  isGraphicsQuality,
  MAX_FOV,
  MIN_FOV,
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

  const titleDefault = computeCameraTargetFov(DEFAULT_FOV, 'cockpit', 'title', 0);
  const titleWide = computeCameraTargetFov(95, 'cockpit', 'title', 0);
  assert.equal(titleDefault, 54);
  assert.ok(titleWide > titleDefault);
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
