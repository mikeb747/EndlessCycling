import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPelotonMiniDots,
  computeDraftingState,
  createInitialPeloton,
  PELOTON_ROSTER,
  resolvePelotonPlayerSeparation,
  stepPeloton,
} from './peloton';
import { createInitialVehicleState, stepVehicle } from './physics';
import { createTrackData } from './track';

test('peloton spawns all riders cleanly ahead and around every biome loop', () => {
  const track = createTrackData('dales');
  const riders = createInitialPeloton(track);
  assert.equal(riders.length, PELOTON_ROSTER.length);

  for (const r of riders) {
    const q = track.queryRoad(r.x, r.z);
    assert.equal(q.onRoad, true, `${r.name} should spawn on tarmac`);
    assert.ok(r.speed > 8 && r.speed < 16);
  }
});

test('peloton riders progress continuously around the track and spin cranks/wheels', () => {
  const track = createTrackData('highland');
  const player = createInitialVehicleState(track);
  let riders = createInitialPeloton(track);
  const initialS = riders.map((r) => r.s);

  for (let step = 0; step < 60; step++) {
    riders = stepPeloton(riders, track, 1 / 60, player);
  }

  for (let i = 0; i < riders.length; i++) {
    const moved =
      ((riders[i].s - initialS[i]) % track.totalLength + track.totalLength) % track.totalLength;
    assert.ok(moved > 7 && moved < 20, `${riders[i].name} should ride smoothly (~8-16m in 1s)`);
    assert.ok(track.queryRoad(riders[i].x, riders[i].z).onRoad);
  }

  const dots = buildPelotonMiniDots(riders);
  assert.equal(dots.length, riders.length);
});

test('drafting slipstream activates directly behind an AI cyclist and boosts top speed', () => {
  const track = createTrackData('dales');
  const riders = createInitialPeloton(track);
  const lead = riders[0];

  // Place player 5.2m directly behind lead rider moving at 12 m/s
  const fwdX = Math.sin(lead.heading);
  const fwdZ = Math.cos(lead.heading);
  const behindPlayer = {
    x: lead.x - fwdX * 5.2,
    z: lead.z - fwdZ * 5.2,
    heading: lead.heading,
    speed: 12.0,
    onRoad: true,
  };

  const draft = computeDraftingState(behindPlayer, riders);
  assert.ok(draft.draftStrength > 0.65, `expected strong draft, got ${draft.draftStrength}`);
  assert.equal(draft.targetRiderName, lead.name);
  assert.equal(draft.targetIndex, 0);

  // Far lateral offset breaks slipstream
  const rightX = -fwdZ;
  const rightZ = fwdX;
  const widePlayer = {
    ...behindPlayer,
    x: behindPlayer.x + rightX * 3.0,
    z: behindPlayer.z + rightZ * 3.0,
  };
  assert.equal(computeDraftingState(widePlayer, riders).draftStrength, 0);

  // Compare steady sprint acceleration with and without drafting slipstream
  let solo = createInitialVehicleState(track);
  let drafting = createInitialVehicleState(track);
  solo.speed = 14;
  drafting.speed = 14;
  const fullGas = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  for (let i = 0; i < 120; i++) {
    solo = stepVehicle(solo, fullGas, track, 'clear', 1 / 60, 0).state;
    drafting = stepVehicle(drafting, fullGas, track, 'clear', 1 / 60, 0.9).state;
  }
  assert.ok(
    drafting.speed > solo.speed + 1.5,
    `drafting speed (${drafting.speed}) should exceed solo speed (${solo.speed})`
  );
});

test('soft player-AI separation prevents overlapping an AI cyclist', () => {
  const track = createTrackData('dales');
  const riders = createInitialPeloton(track);
  const lead = riders[0];
  const overlapping = {
    ...createInitialVehicleState(track),
    x: lead.x + 0.15,
    z: lead.z + 0.1,
    speed: 14,
  };
  const separated = resolvePelotonPlayerSeparation(overlapping, riders);
  const distAfter = Math.hypot(separated.x - lead.x, separated.z - lead.z);
  assert.ok(distAfter > Math.hypot(0.15, 0.1), 'player should be nudged cleanly away');
});
