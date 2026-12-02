import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIKE_MOTION_BLUR_SCALE,
  computeBloomParams,
  computeMotionBlurParams,
  MOTION_BLUR_MAX_SPEED_MS,
  MOTION_BLUR_MIN_SPEED_MS,
  SpeedMotionBlurShader,
} from './motionBlur';
import { computeTitleAutopilotInput, createInitialVehicleState, stepVehicle } from './physics';
import { createTrackData } from './track';

test('motion blur stays completely disabled on title screen and below activation speed', () => {
  const title = computeMotionBlurParams(18, 0.2, 'cockpit', 'title');
  assert.equal(title.strength, 0);
  assert.equal(title.chromaticAmount, 0);
  assert.equal(title.vignetteAmount, 0);

  const standstill = computeMotionBlurParams(0, 0, 'cockpit', 'playing');
  assert.equal(standstill.strength, 0);

  const slow = computeMotionBlurParams(MOTION_BLUR_MIN_SPEED_MS - 0.1, 0, 'cockpit', 'playing');
  assert.equal(slow.strength, 0);
});

test('motion blur strength increases monotonically with cyclist speed up to sprint cap', () => {
  const speeds = [4, 7, 10, 13, 16, MOTION_BLUR_MAX_SPEED_MS];
  let prevStrength = 0;

  for (const speed of speeds) {
    const params = computeMotionBlurParams(speed, 0, 'cockpit', 'playing');
    assert.ok(
      params.strength > prevStrength,
      `expected blur strength at ${speed} m/s (${params.strength}) > previous (${prevStrength})`
    );
    prevStrength = params.strength;
  }

  const maxSprint = computeMotionBlurParams(MOTION_BLUR_MAX_SPEED_MS, 0, 'cockpit', 'playing');
  assert.ok(maxSprint.strength > 0.75 && maxSprint.strength <= 1.0);
  assert.ok(maxSprint.chromaticAmount > 0);
  assert.ok(maxSprint.vignetteAmount > 0);
});

test('steering shifts focal vanishing point and turn shear symmetrically across turns', () => {
  const leftTurn = computeMotionBlurParams(15, 0.35, 'cockpit', 'playing');
  const rightTurn = computeMotionBlurParams(15, -0.35, 'cockpit', 'playing');
  const straight = computeMotionBlurParams(15, 0, 'cockpit', 'playing');

  assert.equal(straight.centerX, 0.5);
  assert.ok(leftTurn.centerX < 0.5);
  assert.ok(rightTurn.centerX > 0.5);
  assert.ok(Math.abs(leftTurn.centerX + rightTurn.centerX - 1.0) < 1e-6);
  assert.ok(Math.abs(leftTurn.turnShear + rightTurn.turnShear) < 1e-6);
});

test('cockpit view enables bottom-center clarity protection while chase view does not', () => {
  const cockpit = computeMotionBlurParams(16, 0, 'cockpit', 'playing');
  const chase = computeMotionBlurParams(16, 0, 'chase', 'playing');
  assert.equal(cockpit.cockpitProtect, 1);
  assert.equal(chase.cockpitProtect, 0);
  assert.ok(cockpit.centerY > chase.centerY);
});

test('motion blur intensity slider scales speed perception cleanly across cockpit and chase views', () => {
  for (const mode of ['cockpit', 'chase'] as const) {
    const off = computeMotionBlurParams(16, 0.2, mode, 'playing', MOTION_BLUR_MAX_SPEED_MS, 0);
    const subtle = computeMotionBlurParams(16, 0.2, mode, 'playing', MOTION_BLUR_MAX_SPEED_MS, 30);
    const medium = computeMotionBlurParams(16, 0.2, mode, 'playing', MOTION_BLUR_MAX_SPEED_MS, 65);
    const intense = computeMotionBlurParams(16, 0.2, mode, 'playing', MOTION_BLUR_MAX_SPEED_MS, 100);

    assert.equal(off.strength, 0);
    assert.ok(subtle.strength > 0 && subtle.strength < medium.strength);
    assert.ok(medium.strength < intense.strength && intense.strength <= 1.0);
    assert.ok(Math.abs(intense.turnShear) > Math.abs(subtle.turnShear));
  }
  assert.ok(
    SpeedMotionBlurShader.fragmentShader.includes('skyClarityMask'),
    'expected motion blur shader to preserve upper-sky clarity while moving'
  );
  assert.equal(BIKE_MOTION_BLUR_SCALE, 0.4);
  assert.equal(SpeedMotionBlurShader.uniforms.uBikeBlurScale.value, 0.4);
  assert.ok(
    SpeedMotionBlurShader.fragmentShader.includes('computeBikeMask') &&
      SpeedMotionBlurShader.fragmentShader.includes('tDepth'),
    'expected depth-aware motion blur shader separating bike/arms from world signs, trees, and arches'
  );
});

test('title screen autopilot rides cleanly around the entire valley loop without hitting walls', () => {
  const track = createTrackData();
  let state = createInitialVehicleState(track);
  let wallHits = 0;
  let offRoadSteps = 0;
  const dt = 1 / 30;
  // Simulate 210 seconds (~1,600+ meters = full closed loop)
  for (let i = 0; i < 210 * 30; i++) {
    const input = computeTitleAutopilotInput(state, track);
    const res = stepVehicle(state, input, track, 'clear', dt);
    state = res.state;
    if (res.hitWall) wallHits++;
    if (!state.onRoad) offRoadSteps++;
  }
  assert.equal(wallHits, 0, `expected 0 wall hits on title autopilot loop, got ${wallHits}`);
  assert.equal(offRoadSteps, 0, `expected cyclist to remain strictly on tarmac, got ${offRoadSteps} off-road steps`);
  assert.ok(state.distanceMeters > 1400, `expected >1400m ridden around course, got ${state.distanceMeters.toFixed(1)}m`);
  assert.ok(state.speed >= 5.5 && state.speed <= 9.5, `expected smooth touring speed, got ${state.speed.toFixed(2)} m/s`);
});

test('computeBloomParams disables bloom at 0% and keeps glow restrained with high selective threshold', () => {
  const off = computeBloomParams(0);
  assert.equal(off.enabled, false);
  assert.equal(off.strength, 0);

  const low = computeBloomParams(25);
  const mid = computeBloomParams(55);
  const high = computeBloomParams(100);

  assert.equal(low.enabled, true);
  assert.ok(low.strength > 0 && low.strength < mid.strength && mid.strength < high.strength);
  assert.ok(high.strength <= 0.4, `expected restrained max bloom strength, got ${high.strength}`);
  assert.ok(low.radius < high.radius);
  // Threshold stays cleanly above standard lit surfaces (> 1.15 linear HDR) so daylight world never glows
  assert.ok(high.threshold >= 1.15 && low.threshold >= 1.25);
});

test('SpeedMotionBlurShader avoids undefined inverted GLSL smoothstep(edge0 > edge1) calls and guards HDR NaNs', () => {
  const frag = SpeedMotionBlurShader.fragmentShader;
  assert.ok(frag.includes('sanitizeHdr('), 'expected NaN-safe HDR sanitization in motion blur shader');

  const numericSmoothstep = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g;
  let match: RegExpExecArray | null;
  let checked = 0;
  while ((match = numericSmoothstep.exec(frag)) !== null) {
    const e0 = Number(match[1]);
    const e1 = Number(match[2]);
    assert.ok(
      e0 < e1,
      `Found undefined GLSL smoothstep(${match[1]}, ${match[2]}, ...) where edge0 >= edge1`
    );
    checked++;
  }
  assert.ok(checked >= 10, `expected to audit >=10 numeric smoothstep calls, audited ${checked}`);
});

