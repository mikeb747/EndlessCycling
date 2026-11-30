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

test('idle cyclist survives safely with zero input', () => {
  const track = createTrackData();
  let state = createInitialVehicleState(track);
  for (let i = 0; i < 120; i++) {
    state = stepVehicle(
      state,
      { throttle: 0, brake: 0, steer: 0, handbrake: false },
      track,
      'clear',
      1 / 30
    ).state;
  }
  assert.equal(state.speed, 0);
  assert.equal(state.onRoad, true);
  assert.equal(state.gear, '1');
  assert.equal(state.cadenceRpm, 0);
});

test('22 forward gears progress monotonically across cycling speed range and weather grip scales properly', () => {
  assert.equal(TOTAL_FORWARD_GEARS, 22);
  assert.ok(getWeatherGripMultiplier('storm') < getWeatherGripMultiplier('rain'));
  assert.ok(getWeatherGripMultiplier('rain') < getWeatherGripMultiplier('clear'));

  assert.equal(computeGearAndRpm(0, false).gear, '1');
  assert.equal(computeGearAndRpm(0, false).cadenceRpm, 0);

  const seenGears = new Set<number>();
  let prevGear = 1;
  for (let spd = 0.2; spd <= 19.6; spd += 0.2) {
    const res = computeGearAndRpm(spd, true);
    const g = Number(res.gear);
    assert.ok(g >= 1 && g <= 22, `gear ${g} must be in 1..22`);
    assert.ok(g >= prevGear, `gears must progress monotonically: ${prevGear} -> ${g}`);
    assert.ok(res.cadenceRpm >= 20 && res.cadenceRpm <= 115, `cadence ${res.cadenceRpm} out of range`);
    seenGears.add(g);
    prevGear = g;
  }
  assert.equal(seenGears.size, 22, `all 22 forward gears should be reachable, saw ${seenGears.size}`);

  // Cadence scales dynamically with speed: low-speed start < cruise < high-speed sprint
  const slow = computeGearAndRpm(1.5, true).cadenceRpm;
  const cruise = computeGearAndRpm(9.0, true).cadenceRpm;
  const sprint = computeGearAndRpm(18.5, true).cadenceRpm;
  assert.ok(slow < cruise && cruise < sprint, `expected cadence to rise with speed: ${slow} < ${cruise} < ${sprint}`);

  // Coasting sets cadence to 0 while retaining current speed-matched gear
  const coast = computeGearAndRpm(10, false);
  assert.equal(coast.cadenceRpm, 0);
  assert.ok(Number(coast.gear) > 1);
});
