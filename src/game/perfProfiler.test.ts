import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFeatureCostRanking,
  createDefaultPerfToggles,
  PERF_FEATURES,
  PerfRollingTracker,
} from './perfProfiler';

test('createDefaultPerfToggles enables every registered performance feature', () => {
  const toggles = createDefaultPerfToggles();
  for (const feat of PERF_FEATURES) {
    assert.equal(toggles[feat.key], true, `expected ${feat.key} to default to true`);
  }
});

test('computeFeatureCostRanking orders features by measured frame-time cost and clamps negative savings', () => {
  const ranked = computeFeatureCostRanking(20.0, 120, 240000, [
    { key: 'particles', disabledFrameMs: 19.6, disabledDrawCalls: 117, disabledTriangles: 238000 },
    { key: 'volumetricClouds', disabledFrameMs: 14.0, disabledDrawCalls: 119, disabledTriangles: 239200 },
    { key: 'shadows', disabledFrameMs: 16.5, disabledDrawCalls: 75, disabledTriangles: 145000 },
    { key: 'motionBlur', disabledFrameMs: 20.4, disabledDrawCalls: 118, disabledTriangles: 239998 },
  ]);

  assert.equal(ranked[0].key, 'volumetricClouds');
  assert.ok(Math.abs(ranked[0].savedMs - 6.0) < 1e-6);
  assert.ok(Math.abs(ranked[0].costPct - 30.0) < 1e-6);

  assert.equal(ranked[1].key, 'shadows');
  assert.equal(ranked[1].drawCallsSaved, 45);
  assert.equal(ranked[1].trianglesSaved, 95000);

  assert.equal(ranked[2].key, 'particles');
  assert.equal(ranked[3].key, 'motionBlur');
  assert.equal(ranked[3].savedMs, 0);
  assert.equal(ranked[3].costPct, 0);
});

test('PerfRollingTracker computes avg FPS, 1% low FPS, and EMA CPU breakdown accurately', () => {
  const tracker = new PerfRollingTracker();
  assert.equal(tracker.getSummary().avgFps, 0);

  // Record 19 steady 16.67ms (60 FPS) frames and 1 spike at 40ms (25 FPS)
  for (let i = 0; i < 19; i++) {
    tracker.recordFrame(16.67, 0.2, 0.3, 0.4, 0.1, 0.15, 2.5);
  }
  tracker.recordFrame(40.0, 0.2, 0.3, 0.4, 0.1, 0.15, 2.5);

  const summary = tracker.getSummary();
  assert.ok(summary.avgFps >= 54 && summary.avgFps <= 58, `unexpected avgFps=${summary.avgFps}`);
  assert.equal(summary.onePercentLowFps, 25, 'expected 1% low to reflect 40ms spike frame');
  assert.ok(Math.abs(summary.cpu.renderMs - 2.5) < 0.05);
  assert.ok(Math.abs(summary.cpu.totalCpuMs - 3.65) < 0.1);

  tracker.reset();
  assert.equal(tracker.getSummary().avgFps, 0);
  assert.equal(tracker.getSummary().frameTimeMs, 0);
});
