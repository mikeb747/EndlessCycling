import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPelotonMiniDots,
  computeDraftingState,
  createInitialPeloton,
  PACELINE_GROUP_ID,
  PACELINE_SPACING_METERS,
  PACELINE_SPEED_KMH,
  PACELINE_SPEED_MS,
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
    assert.ok(r.speed > 8 && r.speed <= 18, `unexpected spawn speed ${r.speed} for ${r.name}`);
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

test('4-cyclist paceline rides single-file at 60 km/h drafting each other continuously', () => {
  const track = createTrackData('dales');
  const player = createInitialVehicleState(track);
  let riders = createInitialPeloton(track);

  const initialTrain = riders.filter((r) => r.pacelineGroup === PACELINE_GROUP_ID);
  assert.equal(initialTrain.length, 4, 'expected exactly 4 riders in the 60 km/h drafting paceline');
  assert.ok(Math.abs(PACELINE_SPEED_MS * 3.6 - PACELINE_SPEED_KMH) < 1e-6);

  // Simulate 10 full seconds (600 steps at 60 Hz) around curves & slopes
  for (let step = 0; step < 600; step++) {
    riders = stepPeloton(riders, track, 1 / 60, player);
  }

  const train = riders
    .map((r, idx) => ({ r, idx }))
    .filter(({ r }) => r.pacelineGroup === PACELINE_GROUP_ID)
    .sort((a, b) => a.r.pacelineSlot - b.r.pacelineSlot);

  assert.equal(train.length, 4);
  assert.equal(train[0].r.isDrafting, false, 'lead rider breaks the wind');

  for (let k = 0; k < train.length; k++) {
    const { r } = train[k];
    const kmh = r.speed * 3.6;
    assert.ok(
      kmh >= 56 && kmh <= 62,
      `${r.name} should hold ~60 km/h pace, got ${kmh.toFixed(1)} km/h`
    );
    assert.equal(track.queryRoad(r.x, r.z).onRoad, true, `${r.name} must remain on tarmac`);

    if (k > 0) {
      const ahead = train[k - 1];
      let ds = (ahead.r.s - r.s) % track.totalLength;
      if (ds > track.totalLength * 0.5) ds -= track.totalLength;
      if (ds < -track.totalLength * 0.5) ds += track.totalLength;

      assert.ok(
        Math.abs(ds - PACELINE_SPACING_METERS) < 0.45,
        `${r.name} gap behind ${ahead.r.name} should stay near ${PACELINE_SPACING_METERS}m, got ${ds.toFixed(2)}m`
      );
      assert.ok(
        Math.abs(ahead.r.lateralOffset - r.lateralOffset) < 0.25,
        `${r.name} should stay aligned single-file behind ${ahead.r.name}`
      );
      assert.equal(r.isDrafting, true, `${r.name} should actively draft ${ahead.r.name}`);
      assert.equal(r.draftingTargetIndex, ahead.idx);
    }
  }

  // Player tucked 4.5m behind the 4th rider in the 60 km/h train gets a strong slipstream
  const tail = train[3].r;
  const fwdX = Math.sin(tail.heading);
  const fwdZ = Math.cos(tail.heading);
  const draftBehindTrain = computeDraftingState(
    {
      x: tail.x - fwdX * 4.5,
      z: tail.z - fwdZ * 4.5,
      heading: tail.heading,
      speed: PACELINE_SPEED_MS,
      onRoad: true,
    },
    riders
  );
  assert.ok(
    draftBehindTrain.draftStrength > 0.7,
    `expected strong draft behind 60 km/h train tail, got ${draftBehindTrain.draftStrength}`
  );
  assert.equal(draftBehindTrain.targetRiderId, tail.id);
});
