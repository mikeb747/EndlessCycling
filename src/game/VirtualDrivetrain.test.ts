import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCadenceFromSpeed,
  computeCrankTorqueNm,
  computeSpeedModeGearProfile,
  computeTrainerCommandState,
  computeWheelRpmFromCadence,
  computeWheelSpeedFromCadence,
  DEFAULT_FTMS_CDA,
  DEFAULT_FTMS_CRR,
  DEFAULT_FTMS_WIND_SPEED_MPS,
  DEFAULT_VIRTUAL_GEAR,
  encodeFtmsSimParameters,
  encodeFtmsTargetPower,
  FRONT_CHAINRINGS,
  MAX_VIRTUAL_GEAR,
  MIN_VIRTUAL_GEAR,
  REAR_CASSETTE_11_36,
  REFERENCE_GEAR_RATIO,
  stepPowerDrivenPhysics,
  VIRTUAL_GEAR_RATIOS,
  VirtualDrivetrain,
  WHEEL_CIRCUMFERENCE_M,
  type GearShiftEvent,
} from './VirtualDrivetrain';

test('VirtualDrivetrain defaults to Gear 12 (2.40 ratio), shifts across 1..24, and maps 52/36 x 11-36', () => {
  const dt = new VirtualDrivetrain();
  assert.equal(dt.getGear(), DEFAULT_VIRTUAL_GEAR);
  assert.equal(dt.getGear(), 12);
  assert.equal(dt.getCurrentRatio(), 2.4);
  assert.equal(VIRTUAL_GEAR_RATIOS.length, 24);
  assert.deepEqual([...FRONT_CHAINRINGS], [36, 52]);
  assert.deepEqual([...REAR_CASSETTE_11_36], [36, 32, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11]);

  const g12 = dt.getGearInfo();
  assert.equal(g12.gear, 12);
  assert.equal(g12.ratio, REFERENCE_GEAR_RATIO);
  assert.equal(g12.normalizedMultiplier, 1);
  assert.equal(g12.frontChainring, 36);
  assert.equal(g12.rearCog, 11);
  assert.equal(g12.drivetrainLabel, '36×11');

  const events: GearShiftEvent[] = [];
  const unsub = dt.onShift((ev) => events.push(ev));

  // Crossing Gear 12 -> 13 triggers a front chainring shift (36T -> 52T)
  const g13 = dt.shiftUp();
  assert.equal(g13.gear, 13);
  assert.equal(g13.ratio, 2.61);
  assert.equal(g13.frontChainring, 52);
  assert.equal(g13.rearCog, 36);
  assert.equal(g13.drivetrainLabel, '52×36');
  assert.equal(events.length, 1);
  assert.equal(events[0].direction, 'up');
  assert.equal(events[0].isChainringShift, true);

  // Shifting within the 52T ring does not flag a chainring shift
  const g14 = dt.shiftUp();
  assert.equal(g14.gear, 14);
  assert.equal(events[1].isChainringShift, false);

  // Clamping at boundaries 1 and 24
  dt.setGear(99);
  assert.equal(dt.getGear(), MAX_VIRTUAL_GEAR);
  assert.equal(dt.getCurrentRatio(), 5.49);
  assert.equal(dt.getGearInfo().drivetrainLabel, '52×11');
  const countBeforeClamp = events.length;
  dt.shiftUp();
  assert.equal(dt.getGear(), MAX_VIRTUAL_GEAR);
  assert.equal(events.length, countBeforeClamp, 'clamped shiftUp should not emit duplicate shift event');

  dt.setGear(-5);
  assert.equal(dt.getGear(), MIN_VIRTUAL_GEAR);
  assert.equal(dt.getCurrentRatio(), 0.75);
  assert.equal(dt.getGearInfo().drivetrainLabel, '36×36');

  dt.shiftDown();
  assert.equal(dt.getGear(), MIN_VIRTUAL_GEAR);

  unsub();
  dt.reset();
  assert.equal(dt.getGear(), 12);
});

test('wheel speed, wheel RPM, and inverse cadence formulas match 700x28c (2.105m) kinematics', () => {
  assert.equal(WHEEL_CIRCUMFERENCE_M, 2.105);
  const ratio = 2.4;
  const cadence = 90;
  const wheelRpm = computeWheelRpmFromCadence(cadence, ratio);
  assert.equal(wheelRpm, 216);

  const vWheel = computeWheelSpeedFromCadence(cadence, ratio);
  assert.ok(Math.abs(vWheel - (216 * 2.105) / 60) < 1e-9);

  const recoveredCadence = computeCadenceFromSpeed(vWheel, ratio);
  assert.ok(Math.abs(recoveredCadence - cadence) < 1e-9);

  // At identical road speed, higher gear yields lower cadence and higher crank torque
  const cLow = computeCadenceFromSpeed(8.0, VIRTUAL_GEAR_RATIOS[7]); // Gear 8 (1.68)
  const cHigh = computeCadenceFromSpeed(8.0, VIRTUAL_GEAR_RATIOS[17]); // Gear 18 (3.74)
  assert.ok(cLow > cHigh, `expected lower gear cadence (${cLow}) > higher gear cadence (${cHigh})`);
  assert.ok(
    computeCrankTorqueNm(250, cHigh) > computeCrankTorqueNm(250, cLow),
    'higher gear at same watts requires higher crank torque'
  );
});

test('speed-only gear profile unlocks flat top speed in high gears and penalizes mashing steep climbs', () => {
  const flatLow = computeSpeedModeGearProfile(VIRTUAL_GEAR_RATIOS[2], 0); // Gear 3
  const flatMid = computeSpeedModeGearProfile(VIRTUAL_GEAR_RATIOS[11], 0); // Gear 12
  const flatHigh = computeSpeedModeGearProfile(VIRTUAL_GEAR_RATIOS[23], 0); // Gear 24

  assert.ok(flatLow.maxSpeedMs < flatMid.maxSpeedMs && flatMid.maxSpeedMs < flatHigh.maxSpeedMs);

  const climbLow = computeSpeedModeGearProfile(VIRTUAL_GEAR_RATIOS[1], 20); // Gear 2 on 20% climb
  const climbHeavy = computeSpeedModeGearProfile(VIRTUAL_GEAR_RATIOS[22], 20); // Gear 23 on 20% climb

  assert.ok(
    climbLow.climbEfficiency > climbHeavy.climbEfficiency + 0.4,
    `low gear should climb far more efficiently (${climbLow.climbEfficiency} vs ${climbHeavy.climbEfficiency})`
  );
  assert.equal(climbLow.isMashing, false);
  assert.equal(climbHeavy.isMashing, true);
});

test('power-driven solver derives speed, cadence, and crank torque from watts, grade, and virtual gear', () => {
  let speedFlat = 5.0;
  let lastFlat = stepPowerDrivenPhysics({
    currentSpeedMs: speedFlat,
    riderPowerWatts: 260,
    roadGradePercent: 0,
    gearRatio: VIRTUAL_GEAR_RATIOS[13], // Gear 14 (2.82)
    dt: 0.05,
    onRoad: true,
  });
  for (let i = 0; i < 400; i++) {
    lastFlat = stepPowerDrivenPhysics({
      currentSpeedMs: speedFlat,
      riderPowerWatts: 260,
      roadGradePercent: 0,
      gearRatio: VIRTUAL_GEAR_RATIOS[13],
      dt: 0.05,
      onRoad: true,
    });
    speedFlat = lastFlat.nextSpeedMs;
  }

  let speedClimb = 5.0;
  for (let i = 0; i < 120; i++) {
    const res = stepPowerDrivenPhysics({
      currentSpeedMs: speedClimb,
      riderPowerWatts: 260,
      roadGradePercent: 12,
      gearRatio: VIRTUAL_GEAR_RATIOS[3], // Gear 4 climbing gear
      dt: 0.05,
      onRoad: true,
    });
    speedClimb = res.nextSpeedMs;
  }

  assert.ok(speedFlat > 8.5, `260W on flat should accelerate well, got ${speedFlat.toFixed(2)} m/s`);
  assert.ok(speedClimb < speedFlat, '12% climb at equal watts must be slower than flat');

  // Shifting up at the same road speed visibly lowers derived cadence and raises crank torque
  const atEasyGear = stepPowerDrivenPhysics({
    currentSpeedMs: 9.0,
    riderPowerWatts: 240,
    roadGradePercent: 0,
    gearRatio: VIRTUAL_GEAR_RATIOS[9], // Gear 10 (2.04)
    dt: 0.016,
    onRoad: true,
  });
  const atHardGear = stepPowerDrivenPhysics({
    currentSpeedMs: 9.0,
    riderPowerWatts: 240,
    roadGradePercent: 0,
    gearRatio: VIRTUAL_GEAR_RATIOS[17], // Gear 18 (3.74)
    dt: 0.016,
    onRoad: true,
  });
  assert.ok(atEasyGear.cadenceRpm > atHardGear.cadenceRpm);
  assert.ok(atHardGear.crankTorqueNm > atEasyGear.crankTorqueNm);
});

test('FTMS TrainerCommandState scales grade by virtual gear and encodes valid 0x11 and 0x05 payloads', () => {
  const neutralCmd = computeTrainerCommandState({
    worldGradePercent: 8.0,
    speedMs: 5.0,
    virtualGear: 12,
    gearRatio: 2.4,
    isPedaling: true,
  });

  assert.equal(neutralCmd.worldGradePercent, 8);
  assert.equal(neutralCmd.ftmsSimulatedGradePercent, 8);
  assert.equal(neutralCmd.crr, DEFAULT_FTMS_CRR);
  assert.equal(neutralCmd.cda, DEFAULT_FTMS_CDA);
  assert.equal(neutralCmd.windSpeedMps, DEFAULT_FTMS_WIND_SPEED_MPS);
  assert.equal(neutralCmd.virtualGear, 12);
  assert.equal(neutralCmd.gearRatio, 2.4);
  assert.ok(neutralCmd.targetErgWatts >= 100);

  const easyClimbCmd = computeTrainerCommandState({
    worldGradePercent: 8.0,
    speedMs: 5.0,
    virtualGear: 4,
    gearRatio: VIRTUAL_GEAR_RATIOS[3],
    isPedaling: true,
  });
  const heavyClimbCmd = computeTrainerCommandState({
    worldGradePercent: 8.0,
    speedMs: 5.0,
    virtualGear: 20,
    gearRatio: VIRTUAL_GEAR_RATIOS[19],
    isPedaling: true,
  });
  assert.ok(easyClimbCmd.ftmsSimulatedGradePercent < neutralCmd.ftmsSimulatedGradePercent);
  assert.ok(heavyClimbCmd.ftmsSimulatedGradePercent > neutralCmd.ftmsSimulatedGradePercent);

  const simBytes = encodeFtmsSimParameters(neutralCmd);
  assert.equal(simBytes.length, 7);
  assert.equal(simBytes[0], 0x11);
  const simView = new DataView(simBytes.buffer);
  assert.equal(simView.getInt16(1, true), 0); // wind = 0.000 m/s
  assert.equal(simView.getInt16(3, true), 800); // grade = +8.00%
  assert.equal(simView.getUint8(5), 40); // crr = 0.0040
  assert.equal(simView.getUint8(6), 51); // cda = 0.51

  const ergBytes = encodeFtmsTargetPower(275);
  assert.equal(ergBytes.length, 3);
  assert.equal(ergBytes[0], 0x05);
  const ergView = new DataView(ergBytes.buffer);
  assert.equal(ergView.getInt16(1, true), 275);
});
