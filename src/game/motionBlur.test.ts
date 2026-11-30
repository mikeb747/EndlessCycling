import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBloomParams,
  computeMotionBlurParams,
  MOTION_BLUR_MAX_SPEED_MS,
  MOTION_BLUR_MIN_SPEED_MS,
  SpeedMotionBlurShader,
} from './motionBlur';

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
});

test('computeBloomParams disables bloom at 0% and scales glow strength smoothly up to 100%', () => {
  const off = computeBloomParams(0);
  assert.equal(off.enabled, false);
  assert.equal(off.strength, 0);

  const low = computeBloomParams(25);
  const mid = computeBloomParams(55);
  const high = computeBloomParams(100);

  assert.equal(low.enabled, true);
  assert.ok(low.strength > 0 && low.strength < mid.strength && mid.strength < high.strength);
  assert.ok(low.radius < high.radius);
  // Threshold stays cleanly above blue daylight sky luminance (~0.24..0.63) to avoid sky fogging
  assert.ok(high.threshold >= 0.78 && low.threshold >= 0.85);
});
