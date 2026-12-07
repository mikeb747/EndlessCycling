import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCogganZone,
  computeCogganFtpZones,
  computeFtpWkg,
  computeTotalSystemMassKg,
  DEFAULT_RIDER_PROFILE,
  dragAreaToFtmsWindCoeff,
  normalizeRiderProfile,
  RIDER_PROFILE_BOUNDS,
  riderProfileToPowerBalanceConfig,
} from './riderProfile';
import { createInitialVehicleState, stepVehicle } from './physics';
import { createTrackData } from './track';
import { getSteadyStateSpeedMs } from '../physics/powerBalance';
import { buildWorkoutRouteProfile, evaluateWorkoutAtTime } from './workoutRoute';
import {
  applyTrainerDifficultyToGrade,
  computeTrainerCommandState,
  DEFAULT_TRAINER_DIFFICULTY,
} from './VirtualDrivetrain';

test('normalizeRiderProfile clamps out-of-range values and falls back on invalid inputs', () => {
  const defaults = normalizeRiderProfile(null);
  assert.deepEqual(defaults, DEFAULT_RIDER_PROFILE);

  const clampedHigh = normalizeRiderProfile({
    ftpWatts: 9999,
    riderWeightKg: 500,
    bikeWeightKg: 99,
    dragAreaM2: 3.5,
    rollingResistance: 0.5,
    drivetrainEfficiencyPct: 120,
    trainerDifficultyPct: 180,
  });
  assert.equal(clampedHigh.ftpWatts, RIDER_PROFILE_BOUNDS.ftpWatts.max);
  assert.equal(clampedHigh.riderWeightKg, RIDER_PROFILE_BOUNDS.riderWeightKg.max);
  assert.equal(clampedHigh.bikeWeightKg, RIDER_PROFILE_BOUNDS.bikeWeightKg.max);
  assert.equal(clampedHigh.dragAreaM2, RIDER_PROFILE_BOUNDS.dragAreaM2.max);
  assert.equal(clampedHigh.rollingResistance, RIDER_PROFILE_BOUNDS.rollingResistance.max);
  assert.equal(
    clampedHigh.drivetrainEfficiencyPct,
    RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.max
  );
  assert.equal(
    clampedHigh.trainerDifficultyPct,
    RIDER_PROFILE_BOUNDS.trainerDifficultyPct.max
  );

  const clampedLow = normalizeRiderProfile({
    ftpWatts: -10,
    riderWeightKg: 5,
    bikeWeightKg: 1,
    dragAreaM2: 0.01,
    rollingResistance: 0,
    drivetrainEfficiencyPct: 10,
    trainerDifficultyPct: -25,
  });
  assert.equal(clampedLow.ftpWatts, RIDER_PROFILE_BOUNDS.ftpWatts.min);
  assert.equal(clampedLow.riderWeightKg, RIDER_PROFILE_BOUNDS.riderWeightKg.min);
  assert.equal(clampedLow.bikeWeightKg, RIDER_PROFILE_BOUNDS.bikeWeightKg.min);
  assert.equal(clampedLow.dragAreaM2, RIDER_PROFILE_BOUNDS.dragAreaM2.min);
  assert.equal(clampedLow.rollingResistance, RIDER_PROFILE_BOUNDS.rollingResistance.min);
  assert.equal(
    clampedLow.drivetrainEfficiencyPct,
    RIDER_PROFILE_BOUNDS.drivetrainEfficiencyPct.min
  );
  assert.equal(
    clampedLow.trainerDifficultyPct,
    RIDER_PROFILE_BOUNDS.trainerDifficultyPct.min
  );
});

test('computeCogganFtpZones produces standard 5-tier Coggan FTP bands with live Watts & W/kg', () => {
  const zones = computeCogganFtpZones(300, 75);
  assert.equal(zones.length, 5);
  assert.deepEqual(
    zones.map((z) => z.id),
    ['Z1', 'Z2', 'Z3', 'Z4', 'Z5+']
  );
  assert.deepEqual(
    zones.map((z) => z.percentLabel),
    ['< 55%', '55–75%', '76–90%', '91–105%', '> 105%']
  );

  // At 300 W FTP & 75 kg (4.00 W/kg):
  // 55% = 165 W, 75% = 225 W, 76% = 228 W, 90% = 270 W, 91% = 273 W, 105% = 315 W
  assert.equal(zones[0].wattsLabel, '< 165 W');
  assert.equal(zones[0].wkgLabel, '< 2.20');
  assert.equal(zones[1].wattsLabel, '165–225 W');
  assert.equal(zones[1].wkgLabel, '2.20–3.00');
  assert.equal(zones[2].wattsLabel, '228–270 W');
  assert.equal(zones[2].wkgLabel, '3.04–3.60');
  assert.equal(zones[3].wattsLabel, '273–315 W');
  assert.equal(zones[3].wkgLabel, '3.64–4.20');
  assert.equal(zones[4].wattsLabel, '> 315 W');
  assert.equal(zones[4].wkgLabel, '> 4.20');

  assert.equal(computeTotalSystemMassKg({ ...DEFAULT_RIDER_PROFILE, riderWeightKg: 70, bikeWeightKg: 7.4 }), 77.4);
  assert.equal(computeFtpWkg({ ...DEFAULT_RIDER_PROFILE, ftpWatts: 300, riderWeightKg: 75 }), 4.0);
});

test('classifyCogganZone maps watts cleanly across all 5 Coggan FTP thresholds', () => {
  assert.equal(classifyCogganZone(100, 250), 'Z1'); // 40%
  assert.equal(classifyCogganZone(137, 250), 'Z1'); // 54.8%
  assert.equal(classifyCogganZone(138, 250), 'Z2'); // 55.2%
  assert.equal(classifyCogganZone(187, 250), 'Z2'); // 74.8%
  assert.equal(classifyCogganZone(200, 250), 'Z3'); // 80%
  assert.equal(classifyCogganZone(250, 250), 'Z4'); // 100%
  assert.equal(classifyCogganZone(262, 250), 'Z4'); // 104.8%
  assert.equal(classifyCogganZone(265, 250), 'Z5+'); // 106%
});

test('RiderProfileSettings affects power-driven cycling physics and FTMS TrainerCommandState', () => {
  const track = createTrackData('dales');
  const startState = {
    ...createInitialVehicleState(track),
    speed: 6.0,
  };

  const aeroLightProfile = normalizeRiderProfile({
    ftpWatts: 300,
    riderWeightKg: 60,
    bikeWeightKg: 6.8,
    dragAreaM2: 0.24,
    rollingResistance: 0.0025,
    drivetrainEfficiencyPct: 99,
  });

  const heavyUprightProfile = normalizeRiderProfile({
    ftpWatts: 300,
    riderWeightKg: 105,
    bikeWeightKg: 14.0,
    dragAreaM2: 0.50,
    rollingResistance: 0.009,
    drivetrainEfficiencyPct: 88,
  });

  let lightState = startState;
  let heavyState = startState;
  const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };

  for (let i = 0; i < 80; i++) {
    lightState = stepVehicle(lightState, input, track, 'clear', 0.05, 0, {
      virtualGear: 14,
      riderPowerWatts: 260,
      riderProfile: aeroLightProfile,
    }).state;
    heavyState = stepVehicle(heavyState, input, track, 'clear', 0.05, 0, {
      virtualGear: 14,
      riderPowerWatts: 260,
      riderProfile: heavyUprightProfile,
    }).state;
  }

  assert.ok(
    lightState.speed > heavyState.speed + 1.0,
    `Expected lighter/more aero/more efficient rider (${lightState.speed.toFixed(2)} m/s) to ride noticeably faster than heavier/higher-drag rider (${heavyState.speed.toFixed(2)} m/s) at equal watts`
  );

  // Verify FTMS TrainerCommandState reflects configured rolling resistance & drag area
  assert.equal(lightState.trainerCommand.crr, aeroLightProfile.rollingResistance);
  assert.equal(
    lightState.trainerCommand.cda,
    dragAreaToFtmsWindCoeff(aeroLightProfile.dragAreaM2)
  );
  assert.equal(heavyState.trainerCommand.crr, heavyUprightProfile.rollingResistance);
  assert.equal(
    heavyState.trainerCommand.cda,
    dragAreaToFtmsWindCoeff(heavyUprightProfile.dragAreaM2)
  );
});

test('Trainer Difficulty defaults to 50% (0.5), halves downhills, and scales both trainer feel and in-game pace', () => {
  assert.equal(DEFAULT_RIDER_PROFILE.trainerDifficultyPct, 50);
  assert.equal(DEFAULT_TRAINER_DIFFICULTY, 0.5);

  // 100% (1:1 uphill, 50% downhill)
  assert.equal(applyTrainerDifficultyToGrade(25, 1.0), 25);
  assert.equal(applyTrainerDifficultyToGrade(10, 1.0), 10);
  assert.equal(applyTrainerDifficultyToGrade(-10, 1.0), -5);

  // 50% default (1:2 uphill -> apparent 25% rides like 12.5%, 25% downhill)
  assert.equal(applyTrainerDifficultyToGrade(25, 0.5), 12.5);
  assert.equal(applyTrainerDifficultyToGrade(10, 0.5), 5);
  assert.equal(applyTrainerDifficultyToGrade(-10, 0.5), -2.5);
  assert.equal(applyTrainerDifficultyToGrade(25), 12.5);
  assert.equal(applyTrainerDifficultyToGrade(-10), -2.5);

  // 0% Off (flat simulation — ignores all inclines and declines)
  assert.equal(applyTrainerDifficultyToGrade(25, 0), 0);
  assert.equal(applyTrainerDifficultyToGrade(-10, 0), 0);

  // Verify FTMS TrainerCommandState at neutral gear 12
  const cmd50Up = computeTrainerCommandState({
    worldGradePercent: 25,
    speedMs: 5,
    virtualGear: 12,
    gearRatio: 2.4,
    isPedaling: true,
    trainerDifficulty: 0.5,
  });
  assert.equal(cmd50Up.difficultyScaledGradePercent, 12.5);
  assert.equal(cmd50Up.ftmsSimulatedGradePercent, 12.5);

  const cmd50Down = computeTrainerCommandState({
    worldGradePercent: -10,
    speedMs: 12,
    virtualGear: 12,
    gearRatio: 2.4,
    isPedaling: true,
    trainerDifficulty: 0.5,
  });
  assert.equal(cmd50Down.difficultyScaledGradePercent, -2.5);
  assert.equal(cmd50Down.ftmsSimulatedGradePercent, -2.5);

  const cmd0Up = computeTrainerCommandState({
    worldGradePercent: 12,
    speedMs: 4,
    virtualGear: 12,
    gearRatio: 2.4,
    isPedaling: true,
    trainerDifficulty: 0,
  });
  assert.equal(cmd0Up.difficultyScaledGradePercent, 0);
  assert.equal(cmd0Up.ftmsSimulatedGradePercent, 0);

  // In-game pace scales with Trainer Difficulty on a steep climbing road: 0% fastest > 50% > 100%
  const track = createTrackData('procedural');
  const climbPt = track.points.find((p) => p.slope > 0.08) ?? track.points[10];
  const baseState = {
    ...createInitialVehicleState(track),
    x: climbPt.x,
    y: climbPt.y,
    z: climbPt.z,
    heading: Math.atan2(climbPt.tx, climbPt.tz),
    speed: 4.5,
  };
  const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };

  let s0 = baseState;
  let s50 = baseState;
  let s100 = baseState;
  for (let i = 0; i < 40; i++) {
    s0 = stepVehicle(s0, input, track, 'clear', 0.05, 0, {
      virtualGear: 12,
      riderPowerWatts: 280,
      riderProfile: { ...DEFAULT_RIDER_PROFILE, trainerDifficultyPct: 0 },
    }).state;
    s50 = stepVehicle(s50, input, track, 'clear', 0.05, 0, {
      virtualGear: 12,
      riderPowerWatts: 280,
      riderProfile: { ...DEFAULT_RIDER_PROFILE, trainerDifficultyPct: 50 },
    }).state;
    s100 = stepVehicle(s100, input, track, 'clear', 0.05, 0, {
      virtualGear: 12,
      riderPowerWatts: 280,
      riderProfile: { ...DEFAULT_RIDER_PROFILE, trainerDifficultyPct: 100 },
    }).state;
  }

  assert.ok(
    s0.speed > s50.speed + 0.5 && s50.speed > s100.speed + 0.3,
    `Expected climbing pace to scale 0% (${s0.speed.toFixed(2)} m/s) > 50% (${s50.speed.toFixed(2)} m/s) > 100% (${s100.speed.toFixed(2)} m/s)`
  );
  assert.ok(s0.distanceMeters > s50.distanceMeters && s50.distanceMeters > s100.distanceMeters);

  // Trainer resistance grade also scales 0% < 50% < 100%
  assert.equal(s0.trainerCommand.difficultyScaledGradePercent, 0);
  assert.ok(
    s50.trainerCommand.difficultyScaledGradePercent > 0 &&
      s100.trainerCommand.difficultyScaledGradePercent >
        s50.trainerCommand.difficultyScaledGradePercent
  );

  // Verify apparent 25% Z5+ workout interval at 50% Trainer Difficulty rides at exact 12.5% steady-state speed
  const physicsCfg = riderProfileToPowerBalanceConfig(DEFAULT_RIDER_PROFILE);
  const profile50 = buildWorkoutRouteProfile(315, physicsCfg, undefined, 0.5);
  const profile100 = buildWorkoutRouteProfile(315, physicsCfg, undefined, 1.0);
  // t = 185s is inside the first 10s @ 200% FTP (Z5+, apparent 25% gradient) interval
  const eval50 = evaluateWorkoutAtTime(profile50, 185, 315, physicsCfg, true, 0.5);
  const eval100 = evaluateWorkoutAtTime(profile100, 185, 315, physicsCfg, true, 1.0);
  assert.equal(eval50.targetGradePercent, 25);
  assert.equal(eval100.targetGradePercent, 25);
  const expectedSpeedAt12_5 = getSteadyStateSpeedMs(eval50.targetWatts, 12.5, physicsCfg) * 3.6;
  assert.ok(
    Math.abs(eval50.predictedSpeedKmh - expectedSpeedAt12_5) < 0.05,
    `Expected 50% Trainer Difficulty on 25% climb (${eval50.predictedSpeedKmh.toFixed(2)} km/h) to match 12.5% pace (${expectedSpeedAt12_5.toFixed(2)} km/h)`
  );
  assert.ok(
    eval50.predictedSpeedKmh > eval100.predictedSpeedKmh + 5,
    `Expected 50% Trainer Difficulty (${eval50.predictedSpeedKmh.toFixed(2)} km/h) to be much faster than 100% (${eval100.predictedSpeedKmh.toFixed(2)} km/h) on a 25% climb`
  );
  assert.ok(profile50.totalDistanceM > profile100.totalDistanceM);
});
