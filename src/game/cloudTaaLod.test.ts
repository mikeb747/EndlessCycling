import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AdaptiveCloudLodController,
  CLOUD_LOD_FPS_DROP_THRESHOLD,
  CLOUD_MAX_RAW_SCALE,
  CLOUD_MAX_TAA_SCALE,
  HALTON_2_3_OFFSETS,
  computeCloudLodSettings,
  getCloudTaaJitter,
} from './cloudTaaLod';

test('getCloudTaaJitter produces bounded sub-pixel Halton(2,3) offsets and golden-ratio depth phase', () => {
  const rawW = 640;
  const rawH = 360;
  const seen = new Set<string>();

  for (let i = 0; i < HALTON_2_3_OFFSETS.length; i++) {
    const j = getCloudTaaJitter(i, rawW, rawH);
    assert.ok(Math.abs(j.uvX) <= 0.5 / rawW + 1e-9);
    assert.ok(Math.abs(j.uvY) <= 0.5 / rawH + 1e-9);
    assert.ok(Math.abs(j.ndcX - j.uvX * 2) < 1e-12);
    assert.ok(Math.abs(j.ndcY - j.uvY * 2) < 1e-12);
    assert.ok(j.temporalPhase >= 0 && j.temporalPhase < 1);
    seen.add(`${j.uvX.toFixed(6)},${j.uvY.toFixed(6)}`);
  }

  // Every sample in the 8-frame Halton sequence should be distinct
  assert.equal(seen.size, HALTON_2_3_OFFSETS.length);

  // Wraps cleanly after the cycle length
  const j0 = getCloudTaaJitter(0, rawW, rawH);
  const jWrap = getCloudTaaJitter(HALTON_2_3_OFFSETS.length, rawW, rawH);
  assert.equal(j0.uvX, jWrap.uvX);
  assert.equal(j0.uvY, jWrap.uvY);
});

test('computeCloudLodSettings monotonically lowers resolution and sampling steps across LOD tiers', () => {
  for (const quality of ['high', 'medium', 'low'] as const) {
    const t0 = computeCloudLodSettings(quality, 0);
    const t1 = computeCloudLodSettings(quality, 1);
    const t2 = computeCloudLodSettings(quality, 2);

    assert.ok(t0.rawResolutionScale <= CLOUD_MAX_RAW_SCALE);
    assert.ok(t0.taaResolutionScale <= CLOUD_MAX_TAA_SCALE);
    assert.ok(t0.taaResolutionScale > t0.rawResolutionScale);

    // Tier 1 (<40 FPS) reduces raw resolution and raymarch step count
    assert.ok(t1.rawResolutionScale < t0.rawResolutionScale);
    assert.ok(t1.marchSteps < t0.marchSteps);
    assert.equal(t1.lightSteps, 1);
    assert.equal(t1.updateInterval, 1);

    // Tier 2 (<29 FPS) reduces resolution further and switches to half-rate raw updates
    assert.ok(t2.rawResolutionScale < t1.rawResolutionScale);
    assert.ok(t2.marchSteps <= t1.marchSteps);
    assert.equal(t2.lightSteps, 1);
    assert.equal(t2.updateInterval, 2);
  }
});

test('AdaptiveCloudLodController stays at Tier 0 at 60 FPS and drops to Tier 1 when FPS falls below 40', () => {
  const controller = new AdaptiveCloudLodController(false);

  // Warmup + 1.5s at 60 FPS (16.67 ms) remains at Tier 0
  for (let i = 0; i < 90; i++) {
    const s = controller.update(16.67, 1 / 60, 'high');
    assert.equal(s.tier, 0);
  }
  assert.equal(controller.getTier(), 0);

  // Sustained dip below 40 FPS (30 ms => ~33.3 FPS) triggers Tier 1 LOD
  for (let i = 0; i < 60; i++) {
    controller.update(30.0, 0.03, 'high');
  }
  assert.equal(controller.getTier(), 1);
  const t1 = controller.getTelemetry('high');
  assert.ok(t1.smoothedFps < CLOUD_LOD_FPS_DROP_THRESHOLD);
  assert.ok(t1.marchSteps < computeCloudLodSettings('high', 0).marchSteps);
  assert.ok(t1.rawResolutionScale < computeCloudLodSettings('high', 0).rawResolutionScale);

  // Hysteresis: hovering at 42 FPS (23.8 ms, between 40 and 45 FPS) must NOT flip back to Tier 0
  for (let i = 0; i < 90; i++) {
    controller.update(23.8, 0.0238, 'high');
  }
  assert.equal(controller.getTier(), 1);

  // Recovering cleanly above 45 FPS (16.67 ms => 60 FPS) restores Tier 0 after hysteresis hold
  for (let i = 0; i < 120; i++) {
    controller.update(16.67, 1 / 60, 'high');
  }
  assert.equal(controller.getTier(), 0);
});

test('AdaptiveCloudLodController escalates to Tier 2 below 29 FPS and respects frozen/disabled modes', () => {
  const controller = new AdaptiveCloudLodController(false);

  // Warmup at 60 FPS
  for (let i = 0; i < 12; i++) {
    controller.update(16.67, 1 / 60, 'high');
  }

  // Severe load (~25 FPS, 40 ms) drops Tier 0 -> Tier 1 -> Tier 2 (half-rate updateInterval = 2)
  for (let i = 0; i < 80; i++) {
    controller.update(40.0, 0.04, 'high');
  }
  assert.equal(controller.getTier(), 2);
  assert.equal(controller.getTelemetry('high').updateInterval, 2);

  // Frozen flag (e.g., paused or running Performance Analyzer benchmark) locks current tier
  for (let i = 0; i < 150; i++) {
    controller.update(16.67, 1 / 60, 'high', true);
  }
  assert.equal(controller.getTier(), 2);

  // Unfrozen recovery to 38 FPS (26.3 ms) recovers from Tier 2 back to Tier 1 (but stays below Tier 0 recovery)
  for (let i = 0; i < 120; i++) {
    controller.update(26.3, 0.0263, 'high', false);
  }
  assert.equal(controller.getTier(), 1);

  // Disabled controller (e.g., Software WebGL) never shifts off Tier 0
  const swController = new AdaptiveCloudLodController(true);
  for (let i = 0; i < 120; i++) {
    swController.update(80.0, 0.08, 'high');
  }
  assert.equal(swController.getTier(), 0);
});
