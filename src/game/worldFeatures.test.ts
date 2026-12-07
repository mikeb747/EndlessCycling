import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_CATALOG } from './biomes';
import {
  applyFreeCamPointerDrag,
  applyFreeCamWheelSpeed,
  computeFreeCamPose,
  createFreeCamStateFromPose,
  FREE_CAM_MAX_SPEED,
  FREE_CAM_MIN_SPEED,
  stepFreeCamState,
} from './cameraModel';
import {
  computeDowntownStreetscapeLayout,
  DOWNTOWN_PARKED_CAR_OFFSET,
  DOWNTOWN_SIDEWALK_INNER,
  DOWNTOWN_SIDEWALK_OUTER,
} from './downtownCity';
import { ROAD_EDGE_SHELF_OUTER, ROAD_EMBANKMENT_OUTER } from './flora';
import { getGraphicsConfig } from './graphics';
import { createRideStatsAccumulator } from './rideStats';
import { createTrackData, MIN_ROAD_EDGE_WIDTH, ROAD_HALF_WIDTH } from './track';

test('Procedural route is renamed to Switchbacks for users while preserving internal route id', () => {
  assert.equal(BIOME_CATALOG.procedural.id, 'procedural');
  assert.equal(BIOME_CATALOG.procedural.name, 'Switchbacks');
  assert.equal(BIOME_CATALOG.procedural.shortName, 'Switchbacks');
});

test('all roads enforce guaranteed minimum road edge shoulder width outside tarmac', () => {
  assert.ok(MIN_ROAD_EDGE_WIDTH >= 1.5, 'expected generous minimum road edge width');
  assert.ok(
    ROAD_EDGE_SHELF_OUTER >= ROAD_HALF_WIDTH + 0.9,
    'expected flat road-edge shoulder shelf outside tarmac'
  );
  assert.ok(
    ROAD_EMBANKMENT_OUTER >= ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH - 1e-6,
    'expected outer embankment foot to satisfy MIN_ROAD_EDGE_WIDTH'
  );

  // Verify groundHeightAt remains flat across at least ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH on Switchbacks
  const switchbacks = createTrackData('procedural');
  const sample = switchbacks.points[Math.floor(switchbacks.points.length * 0.2)];
  const edgeX = sample.x + sample.rx * (ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH);
  const edgeZ = sample.z + sample.rz * (ROAD_HALF_WIDTH + MIN_ROAD_EDGE_WIDTH);
  const groundAtEdge = switchbacks.groundHeightAt(edgeX, edgeZ);
  assert.ok(
    Math.abs(groundAtEdge - sample.y) < 1.2,
    `expected stable road edge support on Switchbacks, diff=${Math.abs(groundAtEdge - sample.y).toFixed(2)}m`
  );
});

test('Free Cam flies freely in 3D, rotates via mouse drag, adjusts speed via wheel, and stays above terrain', () => {
  let state = createFreeCamStateFromPose(0, 10, 0, 0, 0, -1, 20);
  assert.equal(state.x, 0);
  assert.equal(state.y, 10);
  assert.equal(state.z, 0);

  // Move forward along -Z and ascend
  state = stepFreeCamState(
    state,
    { forward: 1, right: 0, up: 0.5, boost: false },
    0.1,
    () => 0
  );
  assert.ok(state.z < -1.0, `expected Free Cam to fly forward along -Z, got z=${state.z}`);
  assert.ok(state.y > 10.5, `expected Free Cam to ascend, got y=${state.y}`);

  // Pointer drag rotates look yaw & pitch
  const dragged = applyFreeCamPointerDrag(state, 100, -50);
  assert.ok(dragged.targetYaw !== state.targetYaw);
  assert.ok(dragged.targetPitch > state.targetPitch);

  // Wheel speed scaling clamps cleanly within [MIN, MAX]
  let fast = dragged;
  for (let i = 0; i < 40; i++) fast = applyFreeCamWheelSpeed(fast, -120);
  assert.equal(fast.speed, FREE_CAM_MAX_SPEED);
  let slow = dragged;
  for (let i = 0; i < 40; i++) slow = applyFreeCamWheelSpeed(slow, 120);
  assert.equal(slow.speed, FREE_CAM_MIN_SPEED);

  // Terrain floor clamp prevents diving underground
  const floored = stepFreeCamState(
    { ...state, y: 5 },
    { forward: 0, right: 0, up: -1, boost: true },
    0.1,
    () => 12
  );
  assert.ok(floored.y >= 12.5, `expected terrain floor protection, got y=${floored.y}`);

  const pose = computeFreeCamPose(floored);
  assert.ok(Number.isFinite(pose.lookX) && Number.isFinite(pose.lookY) && Number.isFinite(pose.lookZ));
});

test('Downtown streetscape populates textured sidewalks, streetlights, businesses, curbside parked cars, bus stops, and trash cans cleanly clear of tarmac', () => {
  const track = createTrackData('downtown');
  const layout = computeDowntownStreetscapeLayout(track, getGraphicsConfig('high').quality);

  assert.ok(DOWNTOWN_SIDEWALK_INNER > ROAD_HALF_WIDTH + 1.8, 'parking lane separates curb from riding tarmac');
  assert.ok(DOWNTOWN_SIDEWALK_OUTER - DOWNTOWN_SIDEWALK_INNER >= 3.8, 'sidewalk is generously wide');
  assert.ok(DOWNTOWN_PARKED_CAR_OFFSET > ROAD_HALF_WIDTH + 0.9, 'parked cars sit outside riding tarmac');

  assert.ok(layout.businesses.length >= 20, `expected storefront businesses, got ${layout.businesses.length}`);
  assert.ok(layout.streetLights.length >= 40, `expected street lights, got ${layout.streetLights.length}`);
  assert.ok(layout.parkedCars.length >= 12, `expected parked cars, got ${layout.parkedCars.length}`);
  assert.ok(layout.busStops.length >= 4, `expected bus stops, got ${layout.busStops.length}`);
  assert.ok(layout.trashCans.length >= 20, `expected trash cans, got ${layout.trashCans.length}`);

  // Verify zero parked cars intrude onto the main riding tarmac
  for (const car of layout.parkedCars) {
    const rq = track.queryRoad(car.x, car.z);
    assert.ok(
      rq.distance >= ROAD_HALF_WIDTH + 0.95,
      `parked car intruded too close to tarmac: dist=${rq.distance.toFixed(2)}m`
    );
  }
});

test('RideStatsAccumulator accurately tracks ride distance, duration, speeds, elevation gain, power, cadence, laps, and calories', () => {
  const acc = createRideStatsAccumulator('procedural');

  // 10 seconds climbing at 10 m/s (36 km/h), +0.12m/step, 280W, 90 RPM
  let dist = 0;
  let alt = 10;
  for (let i = 0; i < 100; i++) {
    const dt = 0.1;
    dist += 10 * dt;
    alt += 0.12;
    acc.recordStep({
      dt,
      speedMs: i === 50 ? 15 : 10, // spike to 54 km/h
      distanceMeters: dist,
      altitudeY: alt,
      powerWatts: i === 50 ? 450 : 280,
      cadenceRpm: 90,
      passedCheckpoint: i === 40 || i === 80,
      completedLap: i === 99,
    });
  }

  // Simulate an instant road reset teleport (+25m in one tick) -> must NOT count as elevation climbed!
  acc.recordStep({
    dt: 0.1,
    speedMs: 0,
    distanceMeters: dist,
    altitudeY: alt + 25,
    powerWatts: 0,
    cadenceRpm: 0,
    passedCheckpoint: false,
    completedLap: false,
  });

  const snap = acc.getSnapshot();
  assert.equal(snap.routeName, 'Switchbacks');
  assert.ok(Math.abs(snap.totalDistanceKm - 0.1) < 0.002);
  assert.ok(snap.elapsedSeconds >= 10.0);
  assert.ok(Math.abs(snap.maxSpeedKmh - 54) < 0.2);
  assert.ok(snap.avgSpeedKmh > 34 && snap.avgSpeedKmh < 37);
  assert.ok(snap.elevationGainM > 11.5 && snap.elevationGainM < 12.5, `unexpected elevationGainM=${snap.elevationGainM}`);
  assert.equal(snap.maxPowerWatts, 450);
  assert.ok(snap.avgPowerWatts >= 275 && snap.avgPowerWatts <= 290);
  assert.equal(snap.avgCadenceRpm, 90);
  assert.equal(snap.checkpointsPassed, 2);
  assert.equal(snap.lapsCompleted, 1);
  assert.ok(snap.estimatedCalories >= 2);

  acc.reset('downtown');
  const cleared = acc.getSnapshot();
  assert.equal(cleared.routeName, 'Downtown Criterium');
  assert.equal(cleared.totalDistanceKm, 0);
  assert.equal(cleared.elevationGainM, 0);
  assert.equal(cleared.lapsCompleted, 0);
});
