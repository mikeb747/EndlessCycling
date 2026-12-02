import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSunFlareState, computeSunTerrainVisibility } from './sunFlare';
import { createTrackData } from './track';
import type { WeatherMode } from './types';

test('sun flare only activates in sunny weather', () => {
  const lowSun = { x: 0.25, y: 0.16, z: -0.95 };
  const nonSunny: WeatherMode[] = ['clear', 'cloudy', 'rain', 'fog', 'storm'];

  for (const weather of nonSunny) {
    const res = computeSunFlareState(weather, lowSun, 1.0, 0.1, 0.2, true);
    assert.equal(res.visible, false, `expected flare hidden in ${weather} weather`);
    assert.equal(res.intensity, 0);
  }

  const sunny = computeSunFlareState('sunny', lowSun, 1.0, 0.1, 0.2, true);
  assert.equal(sunny.visible, true);
  assert.ok(sunny.intensity > 0.5 && sunny.intensity <= 1.0);
  assert.ok(Math.abs(sunny.sunUvX - 0.55) < 1e-6);
  assert.ok(Math.abs(sunny.sunUvY - 0.6) < 1e-6);
});

test('sun flare requires the sun to be low in the sky above the horizon', () => {
  const belowHorizon = computeSunFlareState('sunny', { x: 0.2, y: -0.04, z: -0.98 }, 1.0, 0, 0, true);
  assert.equal(belowHorizon.visible, false);

  const highMidday = computeSunFlareState('sunny', { x: 0.2, y: 0.62, z: -0.75 }, 1.0, 0, 0.3, true);
  assert.equal(highMidday.visible, false);

  const lowGolden = computeSunFlareState('sunny', { x: 0.2, y: 0.18, z: -0.96 }, 1.0, 0.15, 0.25, true);
  const risingTransition = computeSunFlareState('sunny', { x: 0.2, y: 0.34, z: -0.92 }, 1.0, 0.15, 0.25, true);
  assert.equal(lowGolden.visible, true);
  assert.equal(risingTransition.visible, true);
  assert.ok(lowGolden.intensity > risingTransition.intensity);
});

test('sun flare hides when sun is behind camera or off-screen and fades cleanly near screen edge', () => {
  const lowSun = { x: 0.2, y: 0.18, z: -0.96 };

  const behind = computeSunFlareState('sunny', lowSun, 1.0, 0, 0, false);
  assert.equal(behind.visible, false);

  const offScreen = computeSunFlareState('sunny', lowSun, 1.0, 1.25, 0.1, true);
  assert.equal(offScreen.visible, false);

  const centered = computeSunFlareState('sunny', lowSun, 1.0, 0.1, 0.15, true);
  const nearEdge = computeSunFlareState('sunny', lowSun, 1.0, 0.94, 0.15, true);
  assert.equal(centered.visible, true);
  assert.equal(nearEdge.visible, true);
  assert.ok(centered.intensity > nearEdge.intensity);
});

test('sun flare is occluded when hills or distant mountains block the line of sight to the sun', () => {
  const track = createTrackData('highland');
  const camPos = { x: track.spawnPoint.x, y: track.spawnPoint.y + 1.8, z: track.spawnPoint.z };

  // Very low sun directed straight into the towering eastern Highland mountains must be occluded
  const blockedVis = computeSunTerrainVisibility(camPos, { x: 0.996, y: 0.04, z: -0.08 }, track);
  assert.ok(blockedVis < 0.15, `expected low sun behind Highland ridge to be occluded, got ${blockedVis}`);

  // High sun clearing all surrounding peaks must remain unobstructed
  const clearVis = computeSunTerrainVisibility(camPos, { x: 0.4, y: 0.72, z: -0.56 }, track);
  assert.equal(clearVis, 1);

  // Zero terrain visibility fully suppresses the sun flare state
  const occludedState = computeSunFlareState('sunny', { x: 0.2, y: 0.18, z: -0.96 }, 1.0, 0, 0.1, true, 0);
  assert.equal(occludedState.visible, false);
  assert.equal(occludedState.intensity, 0);
});
