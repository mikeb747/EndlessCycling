/**
 * Standalone, framework-agnostic 24-speed Virtual Shifting Drivetrain & FTMS Trainer Controller model.
 * Pairs a 24-step virtual gear ratio progression (neutral baseline Gear 12 = 2.40) with a
 * 52/36T semi-compact front chainring & 11-36T 12-speed rear cassette mapping, plus
 * Bluetooth SIG FTMS (0x2AD9) simulation & ERG output command generation.
 */

export const MIN_VIRTUAL_GEAR = 1;
export const MAX_VIRTUAL_GEAR = 24;
export const DEFAULT_VIRTUAL_GEAR = 12;
export const REFERENCE_GEAR = 12;
export const REFERENCE_GEAR_RATIO = 2.4;

/** Standard 700x28c road wheel circumference in meters */
export const WHEEL_CIRCUMFERENCE_M = 2.105;

/** 2x12 Semi-compact road crankset (36T climbing ring, 52T aero ring) */
export const FRONT_CHAINRINGS = [36, 52] as const;

/** 12-speed 11-36T wide-range road cassette ordered easiest -> hardest */
export const REAR_CASSETTE_11_36 = [
  36, 32, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11,
] as const;

/** Authoritative 24-speed virtual shifting gear ratio table (Gears 1..24) */
export const VIRTUAL_GEAR_RATIOS = [
  0.75, 0.87, 0.99, 1.11, 1.23, 1.38, 1.53, 1.68,
  1.86, 2.04, 2.22, 2.40, 2.61, 2.82, 3.03, 3.24,
  3.49, 3.74, 3.99, 4.24, 4.54, 4.84, 5.14, 5.49,
] as const;

export const DEFAULT_FTMS_CRR = 0.004;
export const DEFAULT_FTMS_CDA = 0.51;
export const DEFAULT_FTMS_WIND_SPEED_MPS = 0;
export const DEFAULT_RIDER_SYSTEM_MASS_KG = 78;
/** Default Zwift-style Trainer Difficulty fraction (0.5 = 50% uphill scaling, 25% downhill scaling) */
export const DEFAULT_TRAINER_DIFFICULTY = 0.5;
export const GRAVITY_MPS2 = 9.80665;
export const AIR_DENSITY_KG_M3 = 1.225;

export interface VirtualGearInfo {
  /** Active virtual gear index (1..24) */
  gear: number;
  /** Mechanical virtual gear ratio from VIRTUAL_GEAR_RATIOS */
  ratio: number;
  /** Normalized multiplier relative to baseline Gear 12 (ratio / R_ref) */
  normalizedMultiplier: number;
  /** Active 52/36 front chainring tooth count */
  frontChainring: 36 | 52;
  /** Active 11-36 rear cassette cog tooth count */
  rearCog: number;
  /** Cassette cog position 1..12 (1 = 36T easiest, 12 = 11T hardest) */
  rearCogIndex: number;
  /** Compact drivetrain label (e.g. "36×11", "52×21") */
  drivetrainLabel: string;
  /** Raw physical 52/36 × 11-36 tooth ratio (frontChainring / rearCog) */
  mechanicalRatio: number;
}

export interface GearShiftEvent {
  previousGear: number;
  nextGear: number;
  direction: 'up' | 'down';
  /** True when shifting crosses between the 36T small chainring (1..12) and 52T big chainring (13..24) */
  isChainringShift: boolean;
  info: VirtualGearInfo;
}

export interface TrainerCommandState {
  /** Raw world terrain slope (%) */
  worldGradePercent: number;
  /** Trainer Difficulty setting fraction in [0, 1] (0 = Flat/Off, 0.5 = 50% Default, 1.0 = 100% Max) */
  trainerDifficulty: number;
  /** World gradient after applying Trainer Difficulty (uphill × td, downhill × 0.5 × td) before virtual gear bias */
  difficultyScaledGradePercent: number;
  /** Effective grade scaled by Trainer Difficulty and virtual gear ratio for FTMS OpCode 0x11 */
  ftmsSimulatedGradePercent: number;
  /** Rolling resistance coefficient (default 0.004) for FTMS OpCode 0x11 */
  crr: number;
  /** Wind resistance coefficient kg/m (default 0.51) for FTMS OpCode 0x11 */
  cda: number;
  /** Simulated wind speed m/s (default 0) for FTMS OpCode 0x11 */
  windSpeedMps: number;
  /** Target watts fallback for FTMS OpCode 0x05 (Set Target Power) if trainer lacks simulation mode */
  targetErgWatts: number;
  /** Active virtual gear metadata */
  virtualGear: number;
  gearRatio: number;
}

export interface SpeedModeGearProfile {
  /** Gear-scaled maximum flat/road speed (m/s) */
  maxSpeedMs: number;
  /** Acceleration responsiveness multiplier accounting for gear ratio vs terrain grade */
  accelFactor: number;
  /** Climbing efficiency in [0.22, 1.15] (1.0+ for easy climbing gears, penalized when mashing heavy gears uphill) */
  climbEfficiency: number;
  /** True when pushing a heavy gear up a steep slope */
  isMashing: boolean;
}

export interface PowerDrivenStepInput {
  currentSpeedMs: number;
  riderPowerWatts: number;
  riderCadenceRpm?: number;
  roadGradePercent: number;
  gearRatio: number;
  dt: number;
  onRoad: boolean;
  draftStrength?: number;
  brakeDecelMs2?: number;
  crr?: number;
  cda?: number;
  windSpeedMps?: number;
  totalMassKg?: number;
  /** Mechanical drivetrain efficiency fraction in (0.5..1.0], defaults to 0.97 */
  drivetrainEfficiency?: number;
}

export interface PowerDrivenStepOutput {
  nextSpeedMs: number;
  cadenceRpm: number;
  wheelRpm: number;
  theoreticalWheelSpeedMs: number;
  crankTorqueNm: number;
  roadLoadWatts: number;
}

export interface TrainerCommandInput {
  worldGradePercent: number;
  speedMs: number;
  virtualGear: number;
  gearRatio: number;
  isPedaling: boolean;
  riderPowerWatts?: number;
  /** Trainer Difficulty fraction in [0, 1] (0 = Flat/Off, 0.5 = 50%, 1.0 = 100% Max) */
  trainerDifficulty?: number;
  crr?: number;
  cda?: number;
  windSpeedMps?: number;
  totalMassKg?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function clampVirtualGear(gear: number): number {
  if (!Number.isFinite(gear)) return DEFAULT_VIRTUAL_GEAR;
  return clamp(Math.round(gear), MIN_VIRTUAL_GEAR, MAX_VIRTUAL_GEAR);
}

export function getVirtualGearInfo(gear: number): VirtualGearInfo {
  const clamped = clampVirtualGear(gear);
  const ratio = VIRTUAL_GEAR_RATIOS[clamped - 1];
  const isBigRing = clamped > REAR_CASSETTE_11_36.length;
  const frontChainring: 36 | 52 = isBigRing ? FRONT_CHAINRINGS[1] : FRONT_CHAINRINGS[0];
  const cogZeroIdx = isBigRing ? clamped - REAR_CASSETTE_11_36.length - 1 : clamped - 1;
  const rearCog = REAR_CASSETTE_11_36[cogZeroIdx];

  return {
    gear: clamped,
    ratio,
    normalizedMultiplier: ratio / REFERENCE_GEAR_RATIO,
    frontChainring,
    rearCog,
    rearCogIndex: cogZeroIdx + 1,
    drivetrainLabel: `${frontChainring}×${rearCog}`,
    mechanicalRatio: frontChainring / rearCog,
  };
}

/**
 * Derives virtual wheel RPM from crank cadence and active gear ratio.
 */
export function computeWheelRpmFromCadence(
  crankCadenceRpm: number,
  gearRatio: number
): number {
  if (crankCadenceRpm <= 0 || gearRatio <= 0) return 0;
  return crankCadenceRpm * gearRatio;
}

/**
 * Derives theoretical wheel linear speed (m/s) for a 700x28c wheel (2.105m circumference).
 */
export function computeWheelSpeedFromCadence(
  crankCadenceRpm: number,
  gearRatio: number
): number {
  const wheelRpm = computeWheelRpmFromCadence(crankCadenceRpm, gearRatio);
  return (wheelRpm * WHEEL_CIRCUMFERENCE_M) / 60;
}

/**
 * Derives required crank cadence (RPM) from ground speed (m/s) and active gear ratio:
 * cadence = (v_ground / 2.105) * 60 / currentGearRatio
 */
export function computeCadenceFromSpeed(
  groundSpeedMs: number,
  gearRatio: number
): number {
  if (groundSpeedMs <= 0 || gearRatio <= 0) return 0;
  return ((groundSpeedMs / WHEEL_CIRCUMFERENCE_M) * 60) / gearRatio;
}

/**
 * Computes instantaneous crank torque (N·m) from pedaling power (W) and cadence (RPM).
 */
export function computeCrankTorqueNm(powerWatts: number, cadenceRpm: number): number {
  if (powerWatts <= 0 || cadenceRpm <= 0) return 0;
  const omegaRadPerSec = (cadenceRpm * Math.PI * 2) / 60;
  return powerWatts / Math.max(0.5, omegaRadPerSec);
}

/**
 * Computes speed-only mode virtual gear scaling relative to terrain grade:
 * - Higher gears raise top speed on flats/descents (`v_max` scales with `ratio / R_ref`),
 *   but suffer an acceleration & climbing penalty on steep uphill grades ("mashing").
 * - Lower gears cap maximum speed proportionally (spin-out), while preserving full
 *   climbing efficiency on steep gradients (even 25% climbs).
 */
export function computeSpeedModeGearProfile(
  gearRatio: number,
  roadGradePercent: number,
  baseNeutralTopSpeedMs = 13.4,
  draftStrength = 0
): SpeedModeGearProfile {
  const ratioMult = Math.max(0.25, gearRatio / REFERENCE_GEAR_RATIO);
  const clampedDraft = clamp(draftStrength, 0, 1);

  // Neutral Gear 12 (1.0x) rides briskly at ~48 km/h; Gear 1 (0.3125x) spins out near ~15 km/h;
  // Gear 24 (2.2875x) unlocks full pro aero sprint/descent top speed (~80+ km/h).
  const rawMaxSpeed = baseNeutralTopSpeedMs * ratioMult + clampedDraft * 2.6;
  const maxSpeedMs = clamp(rawMaxSpeed, 3.6, 25.0);

  const positiveGrade = Math.max(0, roadGradePercent);
  const downhillBoost = roadGradePercent < -1 ? Math.min(0.25, (-roadGradePercent - 1) * 0.022) : 0;

  // On climbs, ideal ratio drops sharply with grade (e.g. ~0.5x on 12%+, ~0.35x on 25%).
  // Pushing a gear heavier than ideal incurs a realistic mashing penalty.
  const idealClimbMult = 1 / (1 + positiveGrade * 0.085);
  const overload = Math.max(0, ratioMult - idealClimbMult);
  const mashingPenalty =
    positiveGrade > 0.5
      ? clamp(overload * (0.14 + positiveGrade * 0.032), 0, 0.78)
      : 0;

  // Low gears accelerate snappily off the line & on hills; tall gears feel heavier to wind up.
  const launchTorqueFactor = clamp(1.18 - (ratioMult - 1.0) * 0.24, 0.62, 1.38);
  const climbEfficiency = clamp(1.06 - mashingPenalty, 0.22, 1.15);
  const accelFactor = clamp(launchTorqueFactor * climbEfficiency + downhillBoost, 0.2, 1.45);

  return {
    maxSpeedMs,
    accelFactor,
    climbEfficiency,
    isMashing: mashingPenalty > 0.26,
  };
}

/**
 * Estimates steady-state resistive road power (Watts) required to hold speedMs on roadGradePercent.
 */
export function computeResistiveRoadPowerWatts(
  speedMs: number,
  roadGradePercent: number,
  crr = DEFAULT_FTMS_CRR,
  cda = DEFAULT_FTMS_CDA,
  windSpeedMps = DEFAULT_FTMS_WIND_SPEED_MPS,
  totalMassKg = DEFAULT_RIDER_SYSTEM_MASS_KG,
  draftStrength = 0
): number {
  const v = Math.max(0, speedMs);
  if (v <= 0.01) return 0;
  const gradeFrac = clamp(roadGradePercent, -35, 35) / 100;
  const slopeAngle = Math.atan(gradeFrac);
  const fGravity = totalMassKg * GRAVITY_MPS2 * Math.sin(slopeAngle);
  const fRoll = crr * totalMassKg * GRAVITY_MPS2 * Math.cos(slopeAngle);
  const effectiveCda = cda * (1 - clamp(draftStrength, 0, 1) * 0.35);
  const vAir = v + windSpeedMps;
  // FTMS wind resistance coefficient cda is in kg/m (= rho * Cd * A), so 0.5 * cda * v^2 gives Newtons
  const fAero = 0.5 * effectiveCda * vAir * Math.abs(vAir);
  return Math.max(0, (fGravity + fRoll + fAero) * v);
}

/**
 * Power-driven cycling physics solver (rider watts + road grade + virtual gear ratio -> v_ground).
 * Derives crank cadence and crank torque directly from ground velocity and active gear ratio.
 */
export function stepPowerDrivenPhysics(input: PowerDrivenStepInput): PowerDrivenStepOutput {
  const dt = clamp(input.dt, 0, 0.05);
  const mass = input.totalMassKg ?? DEFAULT_RIDER_SYSTEM_MASS_KG;
  const baseCrr = input.crr ?? DEFAULT_FTMS_CRR;
  const effectiveCrr = input.onRoad ? baseCrr : Math.max(baseCrr * 5.5, 0.022);
  const cda = input.cda ?? DEFAULT_FTMS_CDA;
  const wind = input.windSpeedMps ?? DEFAULT_FTMS_WIND_SPEED_MPS;
  const draft = clamp(input.draftStrength ?? 0, 0, 1);

  const vPrev = Math.max(0, input.currentSpeedMs);
  const gradeFrac = clamp(input.roadGradePercent, -35, 35) / 100;
  const slopeAngle = Math.atan(gradeFrac);

  const fGravity = mass * GRAVITY_MPS2 * Math.sin(slopeAngle);
  const fRoll = effectiveCrr * mass * GRAVITY_MPS2 * Math.cos(slopeAngle);
  const effectiveCda = cda * (1 - draft * 0.35);
  const vAir = vPrev + wind;
  const fAero = 0.5 * effectiveCda * vAir * Math.abs(vAir);
  const fBrake = (input.brakeDecelMs2 ?? 0) * mass;

  // Cadence-dependent biomechanical efficiency: extreme spinout (>130 RPM) or severe bogging (<32 RPM)
  // gently reduces effective transfer to the rear wheel.
  const rawCadence =
    input.riderCadenceRpm !== undefined
      ? Math.max(0, input.riderCadenceRpm)
      : computeCadenceFromSpeed(Math.max(vPrev, 0.6), input.gearRatio);
  let gearTransferEfficiency = clamp(input.drivetrainEfficiency ?? 0.97, 0.5, 1.0);
  if (rawCadence > 130) {
    gearTransferEfficiency *= clamp(1 - (rawCadence - 130) * 0.012, 0.45, 1);
  } else if (rawCadence > 0 && rawCadence < 32 && input.roadGradePercent > 4) {
    gearTransferEfficiency *= clamp(0.74 + (rawCadence / 32) * 0.26, 0.74, 1);
  }

  const watts = Math.max(0, input.riderPowerWatts);
  const fDrive = watts > 0 ? (watts * gearTransferEfficiency) / Math.max(vPrev, 1.1) : 0;

  const netAccel = (fDrive - fGravity - fRoll - fAero - fBrake) / mass;
  const nextSpeedMs = clamp(vPrev + netAccel * dt, 0, 28.0);

  const derivedCadence =
    watts > 1
      ? input.riderCadenceRpm !== undefined
        ? Math.max(0, input.riderCadenceRpm)
        : computeCadenceFromSpeed(nextSpeedMs, input.gearRatio)
      : 0;
  const wheelRpm = computeWheelRpmFromCadence(derivedCadence, input.gearRatio);
  const theoreticalWheelSpeedMs = computeWheelSpeedFromCadence(derivedCadence, input.gearRatio);
  const crankTorqueNm = computeCrankTorqueNm(watts, derivedCadence);
  const roadLoadWatts = computeResistiveRoadPowerWatts(
    nextSpeedMs,
    input.roadGradePercent,
    effectiveCrr,
    cda,
    wind,
    mass,
    draft
  );

  return {
    nextSpeedMs,
    cadenceRpm: derivedCadence,
    wheelRpm,
    theoreticalWheelSpeedMs,
    crankTorqueNm,
    roadLoadWatts,
  };
}

/**
 * Scales an in-game road gradient (%) using Zwift's Trainer Difficulty rules:
 * - Uphills (grade >= 0): `feltGrade = grade * trainerDifficulty` (e.g., +10% @ 50% -> +5%).
 * - Downhills (grade < 0): downhill grade is halved first, then multiplied by `trainerDifficulty`
 *   (e.g., -10% @ 50% -> -2.5%, -10% @ 100% -> -5%, -10% @ 0% -> 0%).
 * - At 0% (0.0), returns 0% regardless of terrain so the trainer feels completely flat.
 * - Strictly adjusts felt trainer resistance / virtual cassette range without changing avatar speed or watts.
 */
export function applyTrainerDifficultyToGrade(
  worldGradePercent: number,
  trainerDifficulty: number = DEFAULT_TRAINER_DIFFICULTY
): number {
  const td = clamp(
    Number.isFinite(trainerDifficulty) ? trainerDifficulty : DEFAULT_TRAINER_DIFFICULTY,
    0,
    1
  );
  if (td <= 0 || !Number.isFinite(worldGradePercent)) return 0;
  return worldGradePercent < 0
    ? worldGradePercent * 0.5 * td
    : worldGradePercent * td;
}

/**
 * Generates the typed FTMS 0x2AD9 TrainerCommandState emitted at the end of every physics tick.
 * - Applies Zwift-style Trainer Difficulty scaling to road gradient (uphill × td, downhill × 0.5 × td).
 * - At baseline Gear 12 (ratio = 2.40, multiplier = 1.0), ftmsSimulatedGradePercent equals the
 *   difficulty-scaled road gradient (100% pass-through when trainerDifficulty is omitted).
 * - Shifting up increases simulated grade/resistance; shifting down reduces it for climbing relief.
 */
export function computeTrainerCommandState(input: TrainerCommandInput): TrainerCommandState {
  const crr = input.crr ?? DEFAULT_FTMS_CRR;
  const cda = input.cda ?? DEFAULT_FTMS_CDA;
  const windSpeedMps = input.windSpeedMps ?? DEFAULT_FTMS_WIND_SPEED_MPS;
  const mass = input.totalMassKg ?? DEFAULT_RIDER_SYSTEM_MASS_KG;
  const virtualGear = clampVirtualGear(input.virtualGear);
  const gearRatio = input.gearRatio > 0 ? input.gearRatio : VIRTUAL_GEAR_RATIOS[virtualGear - 1];
  const ratioMult = gearRatio / REFERENCE_GEAR_RATIO;
  const trainerDifficulty = clamp(
    input.trainerDifficulty !== undefined && Number.isFinite(input.trainerDifficulty)
      ? input.trainerDifficulty
      : 1.0,
    0,
    1
  );

  // Scale road incline/decline by Trainer Difficulty (uphill × td, downhill × 0.5 × td).
  // At 0% Trainer Difficulty, road inclines and declines are completely ignored (0% terrain grade).
  const scaledGrade = applyTrainerDifficultyToGrade(input.worldGradePercent, trainerDifficulty);
  const difficultyScaledGradePercent = Math.round(scaledGrade * 100) / 100;

  // Neutral Gear 12 (1.0x) passes the difficulty-scaled grade 1:1.
  // Heavier gears amplify resistance and add a progressive flat-road resistance bias;
  // lighter gears ease uphill grade so climbers spin smoothly without grinding on the trainer.
  const flatGearGradeBias = (ratioMult - 1.0) * 3.5;
  const rawSimulatedGrade = scaledGrade * ratioMult + flatGearGradeBias;
  const ftmsSimulatedGradePercent =
    Math.round(clamp(rawSimulatedGrade, -10, 25) * 100) / 100;

  let targetErgWatts = 0;
  if (input.isPedaling) {
    if (input.riderPowerWatts !== undefined && input.riderPowerWatts > 0) {
      targetErgWatts = Math.round(clamp(input.riderPowerWatts, 40, 1400));
    } else {
      const refSpeed = Math.max(input.speedMs, 2.5);
      const roadWatts = computeResistiveRoadPowerWatts(
        refSpeed,
        input.worldGradePercent,
        crr,
        cda,
        windSpeedMps,
        mass
      );
      const baseSpinWatts = 75 + ratioMult * 55;
      targetErgWatts = Math.round(clamp(Math.max(baseSpinWatts, roadWatts), 50, 1200));
    }
  }

  return {
    worldGradePercent: Math.round(input.worldGradePercent * 100) / 100,
    trainerDifficulty,
    difficultyScaledGradePercent,
    ftmsSimulatedGradePercent,
    crr,
    cda,
    windSpeedMps,
    targetErgWatts,
    virtualGear,
    gearRatio,
  };
}

/**
 * Encodes FTMS Control Point (0x2AD9) OpCode 0x11 (Set Indoor Bike Simulation Parameters).
 * Byte layout per Bluetooth SIG FTMS spec:
 * [0]   OpCode = 0x11
 * [1-2] Wind Speed (sint16, 0.001 m/s)
 * [3-4] Grade (sint16, 0.01 %)
 * [5]   Crr (uint8, 0.0001)
 * [6]   Cw / CdA (uint8, 0.01 kg/m)
 */
export function encodeFtmsSimParameters(cmd: TrainerCommandState): Uint8Array {
  const buf = new ArrayBuffer(7);
  const view = new DataView(buf);
  view.setUint8(0, 0x11);
  view.setInt16(1, clamp(Math.round(cmd.windSpeedMps * 1000), -32768, 32767), true);
  view.setInt16(3, clamp(Math.round(cmd.ftmsSimulatedGradePercent * 100), -32768, 32767), true);
  view.setUint8(5, clamp(Math.round(cmd.crr * 10000), 0, 255));
  view.setUint8(6, clamp(Math.round(cmd.cda * 100), 0, 255));
  return new Uint8Array(buf);
}

/**
 * Encodes FTMS Control Point (0x2AD9) OpCode 0x05 (Set Target Power) fallback payload.
 * [0]   OpCode = 0x05
 * [1-2] Target Power (sint16, 1 W resolution)
 */
export function encodeFtmsTargetPower(watts: number): Uint8Array {
  const buf = new ArrayBuffer(3);
  const view = new DataView(buf);
  view.setUint8(0, 0x05);
  view.setInt16(1, clamp(Math.round(watts), 0, 4000), true);
  return new Uint8Array(buf);
}

/**
 * Stateful 24-speed Virtual Drivetrain controller.
 * Framework-agnostic and directly callable from keyboard shortcuts or future BLE controllers
 * (e.g. Zwift Click, Wahoo / Shimano Di2 BLE shifters).
 */
export class VirtualDrivetrain {
  private currentGear: number;
  private readonly listeners = new Set<(event: GearShiftEvent) => void>();

  constructor(initialGear: number = DEFAULT_VIRTUAL_GEAR) {
    this.currentGear = clampVirtualGear(initialGear);
  }

  getGear(): number {
    return this.currentGear;
  }

  getCurrentRatio(): number {
    return VIRTUAL_GEAR_RATIOS[this.currentGear - 1];
  }

  getGearInfo(): VirtualGearInfo {
    return getVirtualGearInfo(this.currentGear);
  }

  shiftUp(): VirtualGearInfo {
    return this.setGear(this.currentGear + 1);
  }

  shiftDown(): VirtualGearInfo {
    return this.setGear(this.currentGear - 1);
  }

  setGear(gear: number): VirtualGearInfo {
    const nextGear = clampVirtualGear(gear);
    const prevGear = this.currentGear;
    const prevInfo = getVirtualGearInfo(prevGear);
    this.currentGear = nextGear;
    const nextInfo = getVirtualGearInfo(nextGear);

    if (nextGear !== prevGear) {
      const event: GearShiftEvent = {
        previousGear: prevGear,
        nextGear,
        direction: nextGear > prevGear ? 'up' : 'down',
        isChainringShift: prevInfo.frontChainring !== nextInfo.frontChainring,
        info: nextInfo,
      };
      this.listeners.forEach((listener) => listener(event));
    }
    return nextInfo;
  }

  reset(): VirtualGearInfo {
    this.currentGear = DEFAULT_VIRTUAL_GEAR;
    return this.getGearInfo();
  }

  onShift(listener: (event: GearShiftEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
