/**
 * Martin et al. (1998) Road Cycling Power-Balance Physics Engine with Kinetic & Rotational Inertia.
 *
 * Framework-agnostic, pure TypeScript implementation of:
 *   P_wheel = P_rider * eta_drivetrain
 *   F_aero  = 0.5 * rho * CdA * (v + v_wind) * |v + v_wind|
 *   F_roll  = m * g * Crr * cos(theta)
 *   F_grav  = m * g * sin(theta)
 *   F_drive = P_wheel / max(v, 1.5)
 *   a       = (F_drive - (F_aero + F_roll + F_grav)) / (m * (1 + wheelInertiaFactor))
 */

/** Configurable Martin et al. road cycling physics parameters */
export interface PowerBalanceConfig {
  /** Rider body mass in kilograms (default 75 kg) */
  riderMassKg: number;
  /** Complete bicycle + kit mass in kilograms (default 7.5 kg) */
  bikeMassKg: number;
  /** Aerodynamic drag area CdA in m² (default 0.29 m²) */
  cdA: number;
  /** Tire rolling resistance coefficient Crr (default 0.0038) */
  crr: number;
  /** Mechanical drivetrain efficiency in [0.0, 1.0] (default 0.97) */
  drivetrainEfficiency: number;
  /** Air density rho in kg/m³ (default 1.225 kg/m³ at sea level) */
  airDensity: number;
  /** Gravitational acceleration in m/s² (default 9.81 m/s²) */
  gravity: number;
  /** Ambient wind speed in m/s (+ = headwind, - = tailwind; default 0 m/s) */
  headwindMs: number;
  /** Wheel rotational inertia allowance as a fraction of system mass (default 0.015 = 1.5%) */
  wheelInertiaFactor: number;
}

/** Instantaneous resistive power breakdown (Watts) at the rear wheel */
export interface PowerBreakdown {
  /** Aerodynamic drag power loss (W) */
  aeroWatts: number;
  /** Tire rolling resistance power loss (W) */
  rollingWatts: number;
  /** Gravitational climbing/descending power component (W, negative on descents) */
  gravityWatts: number;
  /** Total instantaneous resistive power at the wheel (W) */
  totalResistiveWatts: number;
}

/** Mutable or immutable simulation state tracked across frames */
export interface PowerBalanceState {
  /** Current ground speed in m/s */
  velocityMs: number;
  /** Cumulative distance ridden in meters */
  distanceMeters: number;
  /** Cumulative positive elevation gain in meters */
  elevationGainMeters: number;
}

/** Full telemetry snapshot returned from each physics integration step */
export interface PowerBalanceStepResult {
  /** Updated simulation state (velocityMs, distanceMeters, elevationGainMeters) */
  state: PowerBalanceState;
  /** Instantaneous linear acceleration in m/s² */
  accelerationMs2: number;
  /** Current speed in km/h */
  speedKmh: number;
  /** Current speed in mph */
  speedMph: number;
  /** Cumulative distance in km */
  totalDistanceKm: number;
  /** Cumulative elevation gain in meters */
  elevationGainM: number;
  /** Instantaneous force components in Newtons */
  forcesN: {
    drive: number;
    aero: number;
    rolling: number;
    gravity: number;
    resistive: number;
    net: number;
  };
  /** Instantaneous resistive power breakdown in Watts for HUD/telemetry */
  powerBreakdown: PowerBreakdown;
}

/** Default Martin et al. road cycling physics configuration */
export const DEFAULT_POWER_BALANCE_CONFIG: Readonly<PowerBalanceConfig> = {
  riderMassKg: 75,
  bikeMassKg: 7.5,
  cdA: 0.29,
  crr: 0.0038,
  drivetrainEfficiency: 0.97,
  airDensity: 1.225,
  gravity: 9.81,
  headwindMs: 0,
  wheelInertiaFactor: 0.015,
};

export const MS_TO_KMH = 3.6;
export const MS_TO_MPH = 2.2369362920544;
export const STANDSTILL_TRACTION_V_MIN_MS = 1.5;

/**
 * Merges a partial configuration patch onto DEFAULT_POWER_BALANCE_CONFIG with safe physical bounds.
 */
export function resolvePowerBalanceConfig(
  config?: Partial<PowerBalanceConfig>
): PowerBalanceConfig {
  return {
    riderMassKg: Math.max(20, config?.riderMassKg ?? DEFAULT_POWER_BALANCE_CONFIG.riderMassKg),
    bikeMassKg: Math.max(2, config?.bikeMassKg ?? DEFAULT_POWER_BALANCE_CONFIG.bikeMassKg),
    cdA: Math.max(0.1, config?.cdA ?? DEFAULT_POWER_BALANCE_CONFIG.cdA),
    crr: Math.max(0.0005, config?.crr ?? DEFAULT_POWER_BALANCE_CONFIG.crr),
    drivetrainEfficiency: Math.max(
      0.5,
      Math.min(1, config?.drivetrainEfficiency ?? DEFAULT_POWER_BALANCE_CONFIG.drivetrainEfficiency)
    ),
    airDensity: Math.max(0.5, config?.airDensity ?? DEFAULT_POWER_BALANCE_CONFIG.airDensity),
    gravity: Math.max(1, config?.gravity ?? DEFAULT_POWER_BALANCE_CONFIG.gravity),
    headwindMs: config?.headwindMs ?? DEFAULT_POWER_BALANCE_CONFIG.headwindMs,
    wheelInertiaFactor: Math.max(
      0,
      config?.wheelInertiaFactor ?? DEFAULT_POWER_BALANCE_CONFIG.wheelInertiaFactor
    ),
  };
}

/**
 * Creates a fresh zeroed PowerBalanceState.
 */
export function createInitialPowerBalanceState(
  initialVelocityMs = 0
): PowerBalanceState {
  return {
    velocityMs: Math.max(0, initialVelocityMs),
    distanceMeters: 0,
    elevationGainMeters: 0,
  };
}

/**
 * Computes instantaneous resistive forces (Newtons) and power breakdown (Watts)
 * at a given ground velocity `velocityMs` (m/s) and `gradePercent` (%).
 */
export function computeResistiveForcesAndPower(
  velocityMs: number,
  gradePercent: number,
  configInput?: Partial<PowerBalanceConfig>
): {
  thetaRad: number;
  fAero: number;
  fRoll: number;
  fGrav: number;
  fResist: number;
  powerBreakdown: PowerBreakdown;
} {
  const cfg = resolvePowerBalanceConfig(configInput);
  const v = Math.max(0, velocityMs);
  const totalMassKg = cfg.riderMassKg + cfg.bikeMassKg;
  const thetaRad = Math.atan(gradePercent / 100);

  const vAir = v + cfg.headwindMs;
  const fAero = 0.5 * cfg.airDensity * cfg.cdA * vAir * Math.abs(vAir);
  const fRoll = totalMassKg * cfg.gravity * cfg.crr * Math.cos(thetaRad);
  const fGrav = totalMassKg * cfg.gravity * Math.sin(thetaRad);
  const fResist = fAero + fRoll + fGrav;

  const aeroWatts = fAero * v;
  const rollingWatts = fRoll * v;
  const gravityWatts = fGrav * v;

  return {
    thetaRad,
    fAero,
    fRoll,
    fGrav,
    fResist,
    powerBreakdown: {
      aeroWatts,
      rollingWatts,
      gravityWatts,
      totalResistiveWatts: aeroWatts + rollingWatts + gravityWatts,
    },
  };
}

/**
 * Integrates one physics frame of the Martin et al. road cycling power-balance equation
 * with realistic kinetic + rotational wheel inertia.
 *
 * @param state Previous velocity, distance, and elevation gain state
 * @param powerWatts Current rider crank power in Watts
 * @param gradePercent Current road gradient in percent (e.g. 4 for 4%, 25 for 25%)
 * @param dt Delta time in seconds
 * @param configInput Optional rider/environment physics configuration overrides
 * @param extraBrakeDecelMs2 Optional braking deceleration in m/s² (default 0)
 */
export function stepPowerBalance(
  state: PowerBalanceState,
  powerWatts: number,
  gradePercent: number,
  dt: number,
  configInput?: Partial<PowerBalanceConfig>,
  extraBrakeDecelMs2 = 0
): PowerBalanceStepResult {
  const cfg = resolvePowerBalanceConfig(configInput);
  const safeDt = Math.max(0, dt);
  const vPrev = Math.max(0, state.velocityMs);
  const totalMassKg = cfg.riderMassKg + cfg.bikeMassKg;
  const effectiveMassKg = totalMassKg * (1 + cfg.wheelInertiaFactor);

  // 1-2. Slope angle & resistive forces
  const { thetaRad, fAero, fRoll, fGrav, fResist } = computeResistiveForcesAndPower(
    vPrev,
    gradePercent,
    cfg
  );

  // 3. Propulsive force from rider crank power (traction clamped at vEff >= 1.5 m/s)
  const wheelPower = Math.max(0, powerWatts) * cfg.drivetrainEfficiency;
  const vEff = Math.max(vPrev, STANDSTILL_TRACTION_V_MIN_MS);
  const fDrive = wheelPower / vEff;
  const fBrake = Math.max(0, extraBrakeDecelMs2) * effectiveMassKg;

  // 4. Integrate acceleration, velocity, distance & elevation gain with kinetic inertia
  const netForce = fDrive - fResist - fBrake;
  const accelerationMs2 = netForce / effectiveMassKg;
  const vNext = Math.max(0, vPrev + accelerationMs2 * safeDt);
  const stepDistMeters = vNext * safeDt;
  const distanceMeters = state.distanceMeters + stepDistMeters;
  const elevationGainMeters =
    state.elevationGainMeters + Math.max(0, stepDistMeters * Math.sin(thetaRad));

  // Instantaneous power breakdown at the updated velocity for crisp HUD telemetry
  const postForces = computeResistiveForcesAndPower(vNext, gradePercent, cfg);

  return {
    state: {
      velocityMs: vNext,
      distanceMeters,
      elevationGainMeters,
    },
    accelerationMs2,
    speedKmh: vNext * MS_TO_KMH,
    speedMph: vNext * MS_TO_MPH,
    totalDistanceKm: distanceMeters / 1000,
    elevationGainM: elevationGainMeters,
    forcesN: {
      drive: fDrive,
      aero: fAero,
      rolling: fRoll,
      gravity: fGrav,
      resistive: fResist,
      net: netForce,
    },
    powerBreakdown: postForces.powerBreakdown,
  };
}

/**
 * Pure steady-state road speed solver (m/s) via 30 iterations of bisection over v in [0, 40] m/s.
 *
 * Solves:
 *   powerWatts * drivetrainEfficiency =
 *     (0.5 * airDensity * cdA * (v + headwindMs)^2
 *       + m * gravity * crr * cos(theta)
 *       + m * gravity * sin(theta)) * v
 *
 * Ideal for HUD interval previews (predicted speed, distance & elevation gain before an interval ends).
 */
export function getSteadyStateSpeedMs(
  powerWatts: number,
  gradePercent: number,
  configInput?: Partial<PowerBalanceConfig>
): number {
  const cfg = resolvePowerBalanceConfig(configInput);
  const wheelPower = Math.max(0, powerWatts) * cfg.drivetrainEfficiency;
  const totalMassKg = cfg.riderMassKg + cfg.bikeMassKg;
  const thetaRad = Math.atan(gradePercent / 100);
  const fRoll = totalMassKg * cfg.gravity * cfg.crr * Math.cos(thetaRad);
  const fGrav = totalMassKg * cfg.gravity * Math.sin(thetaRad);

  const resistivePowerAt = (v: number): number => {
    const vAir = v + cfg.headwindMs;
    const fAero = 0.5 * cfg.airDensity * cfg.cdA * vAir * Math.abs(vAir);
    return (fAero + fRoll + fGrav) * v;
  };

  // If zero power on flat/uphill, steady-state speed is 0
  if (wheelPower <= 0 && fRoll + fGrav >= 0) {
    return 0;
  }

  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 30; i++) {
    const mid = 0.5 * (lo + hi);
    if (resistivePowerAt(mid) < wheelPower) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}
