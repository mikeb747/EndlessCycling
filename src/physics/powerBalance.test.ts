import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResistiveForcesAndPower,
  createInitialPowerBalanceState,
  DEFAULT_POWER_BALANCE_CONFIG,
  getSteadyStateSpeedMs,
  MS_TO_KMH,
  MS_TO_MPH,
  STANDSTILL_TRACTION_V_MIN_MS,
  stepPowerBalance,
} from './powerBalance';

test('DEFAULT_POWER_BALANCE_CONFIG exposes exact Martin et al. baseline parameters', () => {
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.riderMassKg, 75);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.bikeMassKg, 7.5);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.cdA, 0.29);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.crr, 0.0038);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.drivetrainEfficiency, 0.97);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.airDensity, 1.225);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.gravity, 9.81);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.headwindMs, 0);
  assert.equal(DEFAULT_POWER_BALANCE_CONFIG.wheelInertiaFactor, 0.015);
});

test('computeResistiveForcesAndPower computes exact aero, rolling, and gravity forces & watts', () => {
  const v = 10; // m/s (36 km/h)
  const gradePercent = 4;
  const res = computeResistiveForcesAndPower(v, gradePercent, DEFAULT_POWER_BALANCE_CONFIG);

  const m = 75 + 7.5;
  const theta = Math.atan(0.04);
  const expectedFAero = 0.5 * 1.225 * 0.29 * v * v;
  const expectedFRoll = m * 9.81 * 0.0038 * Math.cos(theta);
  const expectedFGrav = m * 9.81 * Math.sin(theta);

  assert.ok(Math.abs(res.fAero - expectedFAero) < 1e-9);
  assert.ok(Math.abs(res.fRoll - expectedFRoll) < 1e-9);
  assert.ok(Math.abs(res.fGrav - expectedFGrav) < 1e-9);
  assert.ok(Math.abs(res.fResist - (expectedFAero + expectedFRoll + expectedFGrav)) < 1e-9);

  assert.ok(Math.abs(res.powerBreakdown.aeroWatts - expectedFAero * v) < 1e-9);
  assert.ok(Math.abs(res.powerBreakdown.rollingWatts - expectedFRoll * v) < 1e-9);
  assert.ok(Math.abs(res.powerBreakdown.gravityWatts - expectedFGrav * v) < 1e-9);
  assert.ok(
    Math.abs(
      res.powerBreakdown.totalResistiveWatts -
        (expectedFAero + expectedFRoll + expectedFGrav) * v
    ) < 1e-9
  );
});

test('getSteadyStateSpeedMs matches 315W FTP reference table speeds via 30-step bisection', () => {
  const ftp = 315;

  // 50% FTP (157.5 W) on 0% grade -> ~32.1 km/h (19.9 mph)
  const v50 = getSteadyStateSpeedMs(ftp * 0.5, 0, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(
    Math.abs(v50 * MS_TO_KMH - 32.1) < 0.25,
    `Expected ~32.1 km/h @ 50% FTP 0%, got ${(v50 * MS_TO_KMH).toFixed(2)} km/h`
  );
  assert.ok(Math.abs(v50 * MS_TO_MPH - 19.9) < 0.2);

  // 75% FTP (236.25 W) on 4% grade -> ~20.2 km/h (12.5 mph)
  const v75 = getSteadyStateSpeedMs(ftp * 0.75, 4, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(
    Math.abs(v75 * MS_TO_KMH - 20.2) < 0.3,
    `Expected ~20.2 km/h @ 75% FTP 4%, got ${(v75 * MS_TO_KMH).toFixed(2)} km/h`
  );

  // 92% FTP (289.8 W) on 15% grade -> ~8.1 km/h (5.0 mph)
  const v92 = getSteadyStateSpeedMs(ftp * 0.92, 15, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(
    Math.abs(v92 * MS_TO_KMH - 8.1) < 0.25,
    `Expected ~8.1 km/h @ 92% FTP 15%, got ${(v92 * MS_TO_KMH).toFixed(2)} km/h`
  );

  // 115% FTP (362.25 W) on 25% grade -> ~6.3 km/h
  const v115 = getSteadyStateSpeedMs(ftp * 1.15, 25, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(
    v115 * MS_TO_KMH > 5.8 && v115 * MS_TO_KMH < 6.8,
    `Expected ~6.3 km/h @ 115% FTP 25%, got ${(v115 * MS_TO_KMH).toFixed(2)} km/h`
  );

  // Zero watts on flat or uphill -> 0 m/s
  assert.equal(getSteadyStateSpeedMs(0, 0, DEFAULT_POWER_BALANCE_CONFIG), 0);
  assert.equal(getSteadyStateSpeedMs(0, 8, DEFAULT_POWER_BALANCE_CONFIG), 0);

  // Zero watts downhill -> rolls out cleanly to terminal speed > 0
  const vDown = getSteadyStateSpeedMs(0, -6, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(vDown * MS_TO_KMH > 40, `Expected >40 km/h coasting down -6%, got ${(vDown * MS_TO_KMH).toFixed(1)}`);
});

test('stepPowerBalance applies standstill traction clamp, rotational inertia, and converges to steady-state speed', () => {
  let state = createInitialPowerBalanceState(0);

  // First tick from standstill uses STANDSTILL_TRACTION_V_MIN_MS = 1.5 m/s so fDrive stays finite
  const firstStep = stepPowerBalance(state, 200, 0, 0.05, DEFAULT_POWER_BALANCE_CONFIG);
  assert.equal(STANDSTILL_TRACTION_V_MIN_MS, 1.5);
  assert.ok(Number.isFinite(firstStep.accelerationMs2));
  assert.ok(firstStep.state.velocityMs > 0 && firstStep.state.velocityMs < 1.0);

  // Integrate 120 seconds at 236.25 W on 4% grade -> converges cleanly to steady-state speed & accrues climb
  state = createInitialPowerBalanceState(0);
  const dt = 0.05;
  for (let i = 0; i < 120 / dt; i++) {
    const res = stepPowerBalance(state, 236.25, 4, dt, DEFAULT_POWER_BALANCE_CONFIG);
    state = res.state;
  }

  const targetSpeedMs = getSteadyStateSpeedMs(236.25, 4, DEFAULT_POWER_BALANCE_CONFIG);
  assert.ok(
    Math.abs(state.velocityMs - targetSpeedMs) < 0.05,
    `Expected inertial speed (${state.velocityMs.toFixed(3)} m/s) to converge to steady-state (${targetSpeedMs.toFixed(3)} m/s)`
  );
  assert.ok(state.distanceMeters > 640 && state.distanceMeters < 700);
  assert.ok(state.elevationGainMeters > 25 && state.elevationGainMeters < 29);
});

test('stepPowerBalance handles headwind, tailwind, and never goes negative on steep uphill coasting', () => {
  const calmSpeed = getSteadyStateSpeedMs(250, 0, DEFAULT_POWER_BALANCE_CONFIG);
  const headwindSpeed = getSteadyStateSpeedMs(250, 0, {
    ...DEFAULT_POWER_BALANCE_CONFIG,
    headwindMs: 4,
  });
  const tailwindSpeed = getSteadyStateSpeedMs(250, 0, {
    ...DEFAULT_POWER_BALANCE_CONFIG,
    headwindMs: -4,
  });
  assert.ok(headwindSpeed < calmSpeed - 1.2);
  assert.ok(tailwindSpeed > calmSpeed + 1.2);

  // Coasting uphill on 25% grade decelerates smoothly to 0 without rolling backwards
  let state = createInitialPowerBalanceState(3.0);
  for (let i = 0; i < 60; i++) {
    state = stepPowerBalance(state, 0, 25, 0.05, DEFAULT_POWER_BALANCE_CONFIG).state;
  }
  assert.equal(state.velocityMs, 0);
});
