import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBikeSwayAndCameraShake, computeProceduralWindState } from './rideFeel';

test('bike frame sway oscillates left and right in sync with pedaling crank angle and scales with speed', () => {
  const slowLeft = computeBikeSwayAndCameraShake({
    speedMs: 5,
    crankAngle: Math.PI * 0.5,
    isPedaling: true,
    cadenceRpm: 65,
    onRoad: true,
    trauma: 0,
    elapsed: 1.0,
    cameraMode: 'cockpit',
  });
  const fastLeft = computeBikeSwayAndCameraShake({
    speedMs: 18,
    crankAngle: Math.PI * 0.5,
    isPedaling: true,
    cadenceRpm: 105,
    onRoad: true,
    trauma: 0,
    elapsed: 1.0,
    cameraMode: 'cockpit',
  });
  const fastRight = computeBikeSwayAndCameraShake({
    speedMs: 18,
    crankAngle: Math.PI * 1.5,
    isPedaling: true,
    cadenceRpm: 105,
    onRoad: true,
    trauma: 0,
    elapsed: 1.0,
    cameraMode: 'cockpit',
  });
  const stopped = computeBikeSwayAndCameraShake({
    speedMs: 0,
    crankAngle: Math.PI * 0.5,
    isPedaling: false,
    cadenceRpm: 0,
    onRoad: true,
    trauma: 0,
    elapsed: 1.0,
    cameraMode: 'cockpit',
  });

  assert.equal(stopped.frameSwayRoll, 0, 'stationary bike should not sway');
  assert.ok(fastLeft.frameSwayRoll > 0 && fastRight.frameSwayRoll < 0, 'frame should sway opposite directions on alternating pedal strokes');
  assert.ok(
    Math.abs(fastLeft.frameSwayRoll) > Math.abs(slowLeft.frameSwayRoll) * 2,
    'high-speed pedaling should intensify left-right bike frame sway'
  );
});

test('camera shake intensity increases with bike speed and scales smoothly across camera views', () => {
  let slowEnergy = 0;
  let fastEnergy = 0;
  let chaseEnergy = 0;

  for (let i = 0; i < 20; i++) {
    const t = i * 0.13;
    const slow = computeBikeSwayAndCameraShake({
      speedMs: 4,
      crankAngle: t * 5,
      isPedaling: true,
      cadenceRpm: 60,
      onRoad: true,
      trauma: 0,
      elapsed: t,
      cameraMode: 'cockpit',
    });
    const fast = computeBikeSwayAndCameraShake({
      speedMs: 19,
      crankAngle: t * 9,
      isPedaling: true,
      cadenceRpm: 105,
      onRoad: true,
      trauma: 0,
      elapsed: t,
      cameraMode: 'cockpit',
    });
    const chase = computeBikeSwayAndCameraShake({
      speedMs: 19,
      crankAngle: t * 9,
      isPedaling: true,
      cadenceRpm: 105,
      onRoad: true,
      trauma: 0,
      elapsed: t,
      cameraMode: 'chase',
    });
    slowEnergy += Math.hypot(slow.camShakeX, slow.camShakeY);
    fastEnergy += Math.hypot(fast.camShakeX, fast.camShakeY);
    chaseEnergy += Math.hypot(chase.camShakeX, chase.camShakeY);
  }

  assert.ok(fastEnergy > slowEnergy * 4, 'camera shake must intensify strongly at high speeds');
  assert.ok(fastEnergy > chaseEnergy, 'cockpit view should feel more immediate vibration than chase cam');
});

test('procedural wind system scales tree/flora sway and airborne particles by weather condition', () => {
  const fog = computeProceduralWindState('fog', 0.16, 4.2, 1.0);
  const sunny = computeProceduralWindState('sunny', 0.16, 4.2, 1.0);
  const clear = computeProceduralWindState('clear', 0.24, 4.2, 1.0);
  const cloudy = computeProceduralWindState('cloudy', 0.42, 4.2, 1.0);
  const rain = computeProceduralWindState('rain', 0.66, 4.2, 1.0);
  const storm = computeProceduralWindState('storm', 1.0, 4.2, 1.0);

  assert.ok(fog.swayIntensity < sunny.swayIntensity);
  assert.ok(sunny.swayIntensity < clear.swayIntensity);
  assert.ok(clear.swayIntensity < cloudy.swayIntensity);
  assert.ok(cloudy.swayIntensity < rain.swayIntensity);
  assert.ok(rain.swayIntensity < storm.swayIntensity);

  // Wind-blown leaves & twigs/debris ramp up dramatically in strong winds & storms
  assert.equal(sunny.debrisDensity, 0, 'calm sunny day has no storm debris');
  assert.ok(cloudy.debrisDensity > 0 && rain.debrisDensity > cloudy.debrisDensity);
  assert.equal(storm.debrisDensity, 1.0);
  assert.equal(storm.leafDensity, 1.0);
  assert.ok(storm.particleSpeed > clear.particleSpeed * 3);

  // Hot sunny daylight activates warm floating sun-motes; night sunny disables them
  assert.ok(sunny.hotSunMotes > 0.9);
  assert.equal(computeProceduralWindState('sunny', 0.16, 4.2, 0.0).hotSunMotes, 0);
  assert.equal(clear.hotSunMotes, 0);

  // Wind direction stays unit length
  assert.ok(Math.abs(Math.hypot(storm.dirX, storm.dirZ) - 1) < 1e-6);
});
