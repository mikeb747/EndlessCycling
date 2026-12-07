import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrackData, WALL_OFFSET } from './track';
import {
  TOTAL_FORWARD_GEARS,
  computeGearAndRpm,
  createInitialVehicleState,
  getWeatherGripMultiplier,
  stepVehicle,
} from './physics';

test('cyclist accelerates smoothly, brakes to standstill without reversing, and glides without vertical bouncing', () => {
  const track = createTrackData();
  let state = createInitialVehicleState(track);
  const startZ = state.z;

  const ySamples: number[] = [state.y];
  const pitchSamples: number[] = [state.pitch];

  // Pedal straight ahead for 3 seconds (90 ticks at 30 Hz, crossing ~10+ track sample segments)
  for (let i = 0; i < 90; i++) {
    state = stepVehicle(
      state,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30
    ).state;
    ySamples.push(state.y);
    pitchSamples.push(state.pitch);
  }

  assert.ok(state.speed > 11, `expected speed > 11 m/s after 3s pedaling, got ${state.speed}`);
  assert.ok(state.distanceMeters > 20, `expected > 20m traveled, got ${state.distanceMeters}`);
  assert.ok(state.z < startZ - 20, 'spawn faces -Z down the sunlit valley');
  assert.ok(state.cadenceRpm >= 60, `expected realistic cadence while pedaling, got ${state.cadenceRpm}`);

  // Anti-bounce assertion: consecutive y deltas must be tiny and free of sawtooth oscillations
  let maxStepYJump = 0;
  let maxSecondDiff = 0;
  for (let i = 1; i < ySamples.length; i++) {
    maxStepYJump = Math.max(maxStepYJump, Math.abs(ySamples[i] - ySamples[i - 1]));
    if (i >= 2) {
      const d1 = ySamples[i - 1] - ySamples[i - 2];
      const d2 = ySamples[i] - ySamples[i - 1];
      maxSecondDiff = Math.max(maxSecondDiff, Math.abs(d2 - d1));
    }
  }
  assert.ok(
    maxStepYJump < 0.08,
    `road height step should be smooth without sudden jumps, maxStepYJump=${maxStepYJump}`
  );
  assert.ok(
    maxSecondDiff < 0.012,
    `vertical acceleration should not bounce on the road, maxSecondDiff=${maxSecondDiff}`
  );

  // Brake cleanly to 0 (bicycle never rolls backwards in reverse)
  for (let i = 0; i < 60; i++) {
    state = stepVehicle(
      state,
      { throttle: 0, brake: 1, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30
    ).state;
  }
  assert.equal(state.speed, 0, 'braking past standstill halts cleanly at 0 without reversing');
});

test('stone walls contain the cyclist cleanly without tunneling out of the lane', () => {
  const track = createTrackData();
  let state = createInitialVehicleState(track);
  let hitCount = 0;

  // Steer hard right toward the stone wall while pedaling
  for (let i = 0; i < 120; i++) {
    const res = stepVehicle(
      state,
      { throttle: 1, brake: 0, steer: -1, handbrake: false },
      track,
      'clear',
      1 / 30
    );
    state = res.state;
    if (res.hitWall) hitCount++;
  }

  const road = track.queryRoad(state.x, state.z);
  assert.ok(hitCount > 0, 'hard steering into stone wall should trigger containment');
  assert.ok(
    Math.abs(road.lateralOffset) <= WALL_OFFSET + 0.5,
    `cyclist must remain inside stone wall boundary, lateralOffset=${road.lateralOffset}`
  );
});

test('idle cyclist survives safely with zero input and defaults to virtual gear 12', () => {
  const track = createTrackData();
  let state = createInitialVehicleState(track);
  let lastCmd = state.trainerCommand;
  for (let i = 0; i < 120; i++) {
    const res = stepVehicle(
      state,
      { throttle: 0, brake: 0, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30
    );
    state = res.state;
    lastCmd = res.trainerCommand;
  }
  assert.equal(state.speed, 0);
  assert.equal(state.onRoad, true);
  assert.equal(state.gear, '12');
  assert.equal(state.virtualGear, 12);
  assert.equal(state.gearRatio, 2.4);
  assert.equal(state.cadenceRpm, 0);
  assert.equal(lastCmd.virtualGear, 12);
  assert.equal(lastCmd.crr, 0.004);
  assert.equal(lastCmd.cda, 0.51);
});

test('24 virtual gears scale cadence, top speed, and FTMS command output cleanly across speed & weather', () => {
  assert.equal(TOTAL_FORWARD_GEARS, 24);
  assert.ok(getWeatherGripMultiplier('storm') < getWeatherGripMultiplier('rain'));
  assert.ok(getWeatherGripMultiplier('rain') < getWeatherGripMultiplier('clear'));

  assert.equal(computeGearAndRpm(0, false).gear, '12');
  assert.equal(computeGearAndRpm(0, false).cadenceRpm, 0);

  // At a constant 10 m/s road speed, shifting up from Gear 8 to Gear 20 monotonically reduces cadence
  const g8 = computeGearAndRpm(10, true, 8);
  const g12 = computeGearAndRpm(10, true, 12);
  const g20 = computeGearAndRpm(10, true, 20);
  assert.equal(g8.gear, '8');
  assert.equal(g12.gear, '12');
  assert.equal(g20.gear, '20');
  assert.ok(
    g8.cadenceRpm > g12.cadenceRpm && g12.cadenceRpm > g20.cadenceRpm,
    `expected cadence to drop as gear increases at 10 m/s: ${g8.cadenceRpm} > ${g12.cadenceRpm} > ${g20.cadenceRpm}`
  );

  // Coasting sets cadence to 0 while preserving selected virtual gear
  const coast = computeGearAndRpm(10, false, 16);
  assert.equal(coast.cadenceRpm, 0);
  assert.equal(coast.gear, '16');

  // High gear reaches higher flat top speed than low gear in speed-only mode
  const track = createTrackData('dales');
  let lowState = createInitialVehicleState(track);
  let highState = createInitialVehicleState(track);
  for (let i = 0; i < 150; i++) {
    lowState = stepVehicle(
      lowState,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30,
      0,
      { virtualGear: 4 }
    ).state;
    highState = stepVehicle(
      highState,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30,
      0,
      { virtualGear: 20 }
    ).state;
  }
  assert.ok(
    highState.speed > lowState.speed + 4.0,
    `high virtual gear (${highState.speed.toFixed(1)} m/s) should outrun low gear (${lowState.speed.toFixed(1)} m/s) on flats`
  );
});
