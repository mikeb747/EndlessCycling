import {
  OUTER_DRIVE_LIMIT,
  ROAD_HALF_WIDTH,
  WALL_OFFSET,
  type TrackData,
} from './track';
import type { RouteRoadsideEdgeProfile } from './terrainPlacementRules';
import type {
  DrivingInput,
  RiderProfileSettings,
  RouteId,
  VehicleState,
  WeatherMode,
} from './types';
import {
  computeTotalSystemMassKg,
  DEFAULT_RIDER_PROFILE,
  dragAreaToFtmsWindCoeff,
  riderProfileToPowerBalanceConfig,
} from './riderProfile';
import {
  computeResistiveForcesAndPower,
  DEFAULT_POWER_BALANCE_CONFIG,
  stepPowerBalance,
  type PowerBalanceConfig,
} from '../physics/powerBalance';
import {
  applyTrainerDifficultyToGrade,
  computeCadenceFromSpeed,
  computeCrankTorqueNm,
  computeResistiveRoadPowerWatts,
  computeSpeedModeGearProfile,
  computeTrainerCommandState,
  DEFAULT_FTMS_CDA,
  DEFAULT_FTMS_CRR,
  DEFAULT_RIDER_SYSTEM_MASS_KG,
  DEFAULT_VIRTUAL_GEAR,
  getVirtualGearInfo,
  MAX_VIRTUAL_GEAR,
  type TrainerCommandState,
} from './VirtualDrivetrain';

export const TOTAL_FORWARD_GEARS = MAX_VIRTUAL_GEAR; // 24 virtual gears (52/36 x 11-36)

const BASE_NEUTRAL_ROAD_TOP_SPEED = 13.4; // Neutral Gear 12 (ratio 2.40) ~48.2 km/h; Gear 24 unlocks ~80+ km/h
const MAX_SPEED_GRASS = 11.0; // ~40 km/h on grassy verges
const PEDAL_ACCEL = 9.4;
const BRAKE_DECEL = 16.5;
const COAST_DRAG = 0.85;
const GRASS_DRAG = 4.2;
const MAX_STEER_RAD = 0.54;

export function createInitialVehicleState(track: TrackData): VehicleState {
  const defaultGearInfo = getVirtualGearInfo(DEFAULT_VIRTUAL_GEAR);
  const initialTrainerCmd = computeTrainerCommandState({
    worldGradePercent: (track.points[2]?.slope ?? 0) * 100,
    speedMs: 0,
    virtualGear: defaultGearInfo.gear,
    gearRatio: defaultGearInfo.ratio,
    isPedaling: false,
    trainerDifficulty: DEFAULT_RIDER_PROFILE.trainerDifficultyPct / 100,
  });

  return {
    x: track.spawnPoint.x,
    y: track.spawnPoint.y,
    z: track.spawnPoint.z,
    heading: track.spawnPoint.heading,
    speed: 0,
    lateralSpeed: 0,
    steerAngle: 0,
    wheelTurn: 0,
    pitch: 0,
    roll: 0,
    rpm: 0,
    cadenceRpm: 0,
    gear: String(defaultGearInfo.gear),
    virtualGear: defaultGearInfo.gear,
    gearRatio: defaultGearInfo.ratio,
    drivetrainLabel: defaultGearInfo.drivetrainLabel,
    powerWatts: 0,
    crankTorqueNm: 0,
    trainerCommand: initialTrainerCmd,
    onRoad: true,
    distanceMeters: 0,
    elevationGainMeters: 0,
    powerBreakdown: {
      aeroWatts: 0,
      rollingWatts: 0,
      gravityWatts: 0,
      totalResistiveWatts: 0,
    },
    lap: 1,
    lapTime: 0,
    bestLapTime: null,
    nextCheckpointIndex: 0,
    trackS: track.points[2].s,
    zoneName: track.points[2].zoneName,
    recentCheckpointName: null,
    recentCheckpointTimer: 0,
    trauma: 0,
  };
}

export function getWeatherGripMultiplier(weather: WeatherMode): number {
  switch (weather) {
    case 'storm':
      return 0.76;
    case 'rain':
      return 0.84;
    case 'fog':
      return 0.94;
    case 'cloudy':
      return 0.98;
    case 'sunny':
    case 'clear':
    default:
      return 1.0;
  }
}

/**
 * Route-aware surface grip multiplier:
 * Winter cleared tarmac carries a subtle frosty slip (~12% softer grip than dry summer tarmac),
 * while frosted roadside verges/snowbanks offer noticeably looser traction.
 */
export function getRouteSurfaceGripMultiplier(
  routeId: RouteId,
  onRoad: boolean
): number {
  if (routeId === 'winter') {
    return onRoad ? 0.88 : 0.62;
  }
  return onRoad ? 1.0 : 0.74;
}

/**
 * Computes active virtual gear metadata & real mechanical cadence from ground speed and virtual gear:
 * cadence = (v_ground / 2.105) * 60 / currentGearRatio
 */
export function computeGearAndRpm(
  speedMs: number,
  isPedaling = true,
  virtualGear: number = DEFAULT_VIRTUAL_GEAR
): {
  gear: string;
  virtualGear: number;
  ratio: number;
  drivetrainLabel: string;
  rpm: number;
  cadenceRpm: number;
} {
  const info = getVirtualGearInfo(virtualGear);
  const spd = Math.max(0, speedMs);

  if (!isPedaling || spd < 0.15) {
    return {
      gear: String(info.gear),
      virtualGear: info.gear,
      ratio: info.ratio,
      drivetrainLabel: info.drivetrainLabel,
      rpm: 0,
      cadenceRpm: 0,
    };
  }

  const rawCadence = computeCadenceFromSpeed(spd, info.ratio);
  const activeCadence = Math.round(Math.max(18, Math.min(130, rawCadence)));
  const normRpm = Math.max(0.14, Math.min(1, activeCadence / 120));

  return {
    gear: String(info.gear),
    virtualGear: info.gear,
    ratio: info.ratio,
    drivetrainLabel: info.drivetrainLabel,
    rpm: normRpm,
    cadenceRpm: activeCadence,
  };
}

export interface StepVehicleOptions {
  /** Active virtual gear index 1..24 (defaults to prev.virtualGear) */
  virtualGear?: number;
  /** Optional direct BLE power meter / smart trainer input in Watts (activates power-driven solver) */
  riderPowerWatts?: number;
  /** Optional direct BLE cadence sensor reading in RPM */
  riderCadenceRpm?: number;
  /** Optional evaluated roadside wall / narrow cliffside barrier profile for exact containment */
  roadsideEdgeProfile?: RouteRoadsideEdgeProfile;
  /** Optional rider profile physics parameters (mass, drag area, rolling resistance, drivetrain efficiency) */
  riderProfile?: RiderProfileSettings;
  /** Optional explicit road gradient override in percent (e.g. exact workout interval gradient) */
  gradePercentOverride?: number;
}

export interface StepVehicleResult {
  state: VehicleState;
  passedCheckpoint: boolean;
  completedLap: boolean;
  hitWall: boolean;
  trainerCommand: TrainerCommandState;
}

/**
 * Pure deterministic 24-speed virtual-shifting road cyclist dynamics step.
 * Supports both speed-only mode (keyboard / arcade throttle scaled by virtual gear ratio vs grade)
 * and power-driven mode (watts + road grade -> physics solver for v_ground, crank torque & cadence).
 * Emits a typed FTMS-ready TrainerCommandState on every tick.
 */
export function stepVehicle(
  prev: VehicleState,
  input: DrivingInput,
  track: TrackData,
  weather: WeatherMode,
  rawDt: number,
  draftStrength = 0,
  options?: StepVehicleOptions
): StepVehicleResult {
  const dt = Math.max(0, Math.min(rawDt, 0.05));
  if (dt === 0) {
    return {
      state: prev,
      passedCheckpoint: false,
      completedLap: false,
      hitWall: false,
      trainerCommand: prev.trainerCommand,
    };
  }

  const clampedDraft = Math.max(0, Math.min(1, draftStrength));
  const next: VehicleState = { ...prev };
  next.lapTime += dt;
  next.trauma = Math.max(0, next.trauma - dt * 2.5);

  if (next.recentCheckpointTimer > 0) {
    next.recentCheckpointTimer = Math.max(0, next.recentCheckpointTimer - dt);
    if (next.recentCheckpointTimer === 0) {
      next.recentCheckpointName = null;
    }
  }

  const gearInfo = getVirtualGearInfo(options?.virtualGear ?? prev.virtualGear ?? DEFAULT_VIRTUAL_GEAR);
  next.virtualGear = gearInfo.gear;
  next.gear = String(gearInfo.gear);
  next.gearRatio = gearInfo.ratio;
  next.drivetrainLabel = gearInfo.drivetrainLabel;

  const roadBefore = track.queryRoad(prev.x, prev.z);
  const roadGradePercent =
    options?.gradePercentOverride !== undefined && Number.isFinite(options.gradePercentOverride)
      ? options.gradePercentOverride
      : roadBefore.slope * 100;

  const grip =
    getWeatherGripMultiplier(weather) *
    getRouteSurfaceGripMultiplier(track.routeId, prev.onRoad);
  const speedRatio = Math.min(1, Math.max(0, next.speed) / 20.0);

  // Speed-sensitive bicycle handlebar steering (nimble at low speed, steady at aero sprint pace)
  const targetSteer = input.steer * MAX_STEER_RAD * (1 - speedRatio * 0.62);
  const steerDamp = 1 - Math.exp(-11.5 * dt);
  next.steerAngle += (targetSteer - next.steerAngle) * steerDamp;

  // Visual handlebar turn angle (mirrors fork steer directly)
  next.wheelTurn = next.steerAngle;

  const isPowerDriven =
    options?.riderPowerWatts !== undefined && Number.isFinite(options.riderPowerWatts);
  const isBraking = input.brake > 0 || input.handbrake;
  const brakeDecel = isBraking
    ? (input.handbrake ? BRAKE_DECEL * 1.15 : input.brake * BRAKE_DECEL) * grip
    : 0;

  let isPedaling = false;
  let targetCadenceRpm = 0;
  let targetNormRpm = 0;
  let currentPowerWatts = 0;
  let currentCrankTorqueNm = 0;

  const profile = options?.riderProfile;
  const basePbConfig: PowerBalanceConfig = profile
    ? riderProfileToPowerBalanceConfig(profile)
    : { ...DEFAULT_POWER_BALANCE_CONFIG };
  const effectivePbConfig: PowerBalanceConfig = {
    ...basePbConfig,
    cdA: prev.onRoad ? basePbConfig.cdA * (1 - clampedDraft * 0.42) : basePbConfig.cdA,
    crr: prev.onRoad ? basePbConfig.crr : Math.max(basePbConfig.crr * 5.5, 0.022),
  };

  const totalMassKg = profile
    ? computeTotalSystemMassKg(profile)
    : DEFAULT_RIDER_SYSTEM_MASS_KG;
  const roadCrr = profile ? profile.rollingResistance : DEFAULT_FTMS_CRR;
  const ftmsCda = profile
    ? dragAreaToFtmsWindCoeff(profile.dragAreaM2)
    : DEFAULT_FTMS_CDA;
  const drivetrainEfficiency = effectivePbConfig.drivetrainEfficiency;
  const trainerDifficulty =
    (profile ? profile.trainerDifficultyPct : DEFAULT_RIDER_PROFILE.trainerDifficultyPct) / 100;
  // Trainer Difficulty scales both felt resistance and in-game pace gradient
  // (e.g. at 50%, an apparent 25% climb rides like 12.5%, and a -10% descent rides like -2.5%).
  const effectivePaceGradePercent = applyTrainerDifficultyToGrade(
    roadGradePercent,
    trainerDifficulty
  );
  const effectivePaceSlope = effectivePaceGradePercent / 100;

  if (isPowerDriven) {
    // --- Power-Driven Mode (Martin et al. road cycling power-balance solver with kinetic inertia) ---
    const watts = Math.max(0, options!.riderPowerWatts!);
    const pbRes = stepPowerBalance(
      {
        velocityMs: next.speed,
        distanceMeters: next.distanceMeters,
        elevationGainMeters: next.elevationGainMeters ?? 0,
      },
      watts,
      effectivePaceGradePercent,
      dt,
      effectivePbConfig,
      brakeDecel
    );
    next.speed = pbRes.state.velocityMs;
    if (watts <= 1 && next.speed < 0.12) {
      next.speed = 0;
    }
    // Track actual 3D world elevation gained along the visual road slope
    const actualRoadTheta = Math.atan(roadGradePercent / 100);
    next.elevationGainMeters =
      (next.elevationGainMeters ?? 0) +
      Math.max(0, next.speed * dt * Math.sin(actualRoadTheta));
    next.powerBreakdown = pbRes.powerBreakdown;

    isPedaling = watts > 1 && next.speed > 0.05;
    const derivedCadence =
      options?.riderCadenceRpm !== undefined && Number.isFinite(options.riderCadenceRpm)
        ? Math.max(0, options.riderCadenceRpm)
        : watts > 1
          ? computeCadenceFromSpeed(next.speed, gearInfo.ratio)
          : 0;
    targetCadenceRpm = Math.round(Math.max(0, Math.min(140, derivedCadence)));
    targetNormRpm = isPedaling ? Math.max(0.14, Math.min(1, targetCadenceRpm / 120)) : 0;
    currentPowerWatts = Math.round(watts);
    currentCrankTorqueNm =
      watts > 1
        ? Math.round(computeCrankTorqueNm(watts, Math.max(18, derivedCadence)) * 10) / 10
        : 0;
  } else {
    // --- Speed-Only Mode (Keyboard / Test mode scaled by virtual gear ratio vs difficulty-scaled grade) ---
    const gearProfile = computeSpeedModeGearProfile(
      gearInfo.ratio,
      effectivePaceGradePercent,
      BASE_NEUTRAL_ROAD_TOP_SPEED,
      clampedDraft
    );
    const roadTopCap = gearProfile.maxSpeedMs;
    const grassTopCap = Math.min(MAX_SPEED_GRASS, gearProfile.maxSpeedMs * 0.88);

    let accel = 0;
    if (input.throttle > 0) {
      const topCap = prev.onRoad ? roadTopCap : grassTopCap;
      const headroom = Math.max(0, 1 - Math.max(0, next.speed) / Math.max(1, topCap));
      accel += input.throttle * PEDAL_ACCEL * gearProfile.accelFactor * (0.3 + 0.7 * headroom);
      if (prev.onRoad && clampedDraft > 0) {
        accel += clampedDraft * 2.2;
      }
    }
    if (brakeDecel > 0 && next.speed > 0.1) {
      accel -= brakeDecel;
    }

    // Terrain gravity interaction scaled by Trainer Difficulty (e.g. 25% climb @ 50% rides like 12.5%)
    if (Math.abs(effectivePaceSlope) > 0.005) {
      const gravityFactor = !track.isClosedLoop ? 6.8 : 4.2;
      if (effectivePaceSlope > 0) {
        const climbResist = effectivePaceSlope * gravityFactor;
        const lowGearSupport =
          input.throttle > 0
            ? input.throttle * effectivePaceSlope * gravityFactor * 0.76 * gearProfile.climbEfficiency
            : 0;
        accel += lowGearSupport - climbResist;
      } else {
        // Gentle downhill roll-out
        accel += -effectivePaceSlope * 4.8;
      }
    }

    // Rolling resistance + aerodynamic drag (reduced up to 42% in peloton slipstream, scaled by rider profile when provided)
    const massRatio = totalMassKg / DEFAULT_RIDER_SYSTEM_MASS_KG;
    const cdaScale = profile ? ftmsCda / DEFAULT_FTMS_CDA : 1;
    const crrScale = profile ? roadCrr / DEFAULT_FTMS_CRR : 1;
    const baseDrag = prev.onRoad ? COAST_DRAG * crrScale : GRASS_DRAG;
    const aeroDragFactor = prev.onRoad ? (1 - clampedDraft * 0.42) * cdaScale : 1;
    const dragForce =
      (next.speed * (0.014 * aeroDragFactor * Math.abs(next.speed) + baseDrag * 0.18)) /
      Math.max(0.65, Math.min(1.5, Math.sqrt(massRatio)));
    accel -= dragForce;

    next.speed += accel * dt;

    // Forward-only bicycle: never roll backwards past standstill
    if (next.speed < 0) {
      next.speed = 0;
    }
    if (isBraking && next.speed < 0.25) {
      next.speed = 0;
    } else if (input.throttle === 0 && next.speed < 0.12 && roadBefore.slope >= -0.01) {
      next.speed = 0;
    }

    // Prevent stalling completely on steep climbs while pedaling, scaled by climbing efficiency
    if (input.throttle > 0 && effectivePaceSlope > 0.02) {
      const minClimbFloor = Math.max(1.4, 4.4 * gearProfile.climbEfficiency);
      if (next.speed < minClimbFloor && prev.speed >= minClimbFloor * 0.5) {
        next.speed = Math.max(next.speed, minClimbFloor);
      }
    }

    // Soft spin-out / top speed governor when pedaling above current gear's cadence ceiling
    const maxAllowedSpeed = prev.onRoad
      ? effectivePaceSlope < -0.02
        ? Math.max(roadTopCap, 24.5)
        : roadTopCap
      : grassTopCap;
    if (next.speed > maxAllowedSpeed) {
      next.speed += (maxAllowedSpeed - next.speed) * (1 - Math.exp(-3.8 * dt));
    }

    isPedaling = input.throttle > 0 && next.speed > 0.15;
    const gearReadout = computeGearAndRpm(next.speed, isPedaling, gearInfo.gear);
    targetCadenceRpm = gearReadout.cadenceRpm;
    targetNormRpm = gearReadout.rpm;

    if (isPedaling) {
      const roadWatts = computeResistiveRoadPowerWatts(
        next.speed,
        effectivePaceGradePercent,
        prev.onRoad ? roadCrr : Math.max(roadCrr * 5.5, 0.022),
        ftmsCda,
        0,
        totalMassKg,
        clampedDraft
      );
      const accelWatts = Math.max(0, accel) * totalMassKg * Math.max(next.speed, 1.5);
      const wheelWatts = roadWatts + accelWatts * 0.45;
      const crankWatts = profile ? wheelWatts / drivetrainEfficiency : wheelWatts;
      currentPowerWatts = Math.round(Math.max(65, Math.min(1250, crankWatts)));
      currentCrankTorqueNm =
        Math.round(computeCrankTorqueNm(currentPowerWatts, Math.max(18, targetCadenceRpm)) * 10) /
        10;
    }
  }

  // Crisp bicycle turning kinematics (wheelbase ~1.08m, scaled gently for stable highway feel)
  const effectiveWheelBase = !track.isClosedLoop ? 1.38 : 1.65;
  const angularVel = (next.speed / effectiveWheelBase) * Math.tan(next.steerAngle);
  next.heading += angularVel * dt;
  next.lateralSpeed = 0;

  const forwardX = Math.sin(next.heading);
  const forwardZ = Math.cos(next.heading);

  const moveX = forwardX * next.speed * dt;
  const moveZ = forwardZ * next.speed * dt;
  const stepDist = Math.hypot(moveX, moveZ);

  next.x += moveX;
  next.z += moveZ;
  next.distanceMeters += stepDist;
  if (!isPowerDriven) {
    const theta = Math.atan(roadGradePercent / 100);
    next.elevationGainMeters = (next.elevationGainMeters ?? 0) + Math.max(0, stepDist * Math.sin(theta));
    next.powerBreakdown = computeResistiveForcesAndPower(
      next.speed,
      effectivePaceGradePercent,
      effectivePbConfig
    ).powerBreakdown;
  }

  // Query road corridor for surface detection & Cotswold stone-wall containment
  const road = track.queryRoad(next.x, next.z);
  next.onRoad = road.onRoad;
  next.trackS = road.s;
  next.zoneName = road.zoneName;

  // Superelevation banking naturally helps carve the bike through tight 156° hairpin turns
  if (!track.isClosedLoop && Math.abs(road.bankAngle) > 0.005 && next.onRoad && next.speed > 0.5) {
    next.heading += Math.tan(road.bankAngle) * (next.speed / 13.5) * 0.36 * dt;
  }

  const edgeProfile = options?.roadsideEdgeProfile;
  const leftEdge = edgeProfile?.left[road.sampleIndex];
  const rightEdge = edgeProfile?.right[road.sampleIndex];

  const leftLimit = leftEdge
    ? leftEdge.mode === 'narrow-barrier'
      ? Math.max(ROAD_HALF_WIDTH + 0.08, leftEdge.offset - 0.45)
      : leftEdge.mode === 'wall'
        ? Math.max(ROAD_HALF_WIDTH + 0.25, leftEdge.offset - 0.85)
        : OUTER_DRIVE_LIMIT
    : road.hasStoneWallLeft
      ? WALL_OFFSET - 0.85
      : OUTER_DRIVE_LIMIT;

  const rightLimit = rightEdge
    ? rightEdge.mode === 'narrow-barrier'
      ? Math.max(ROAD_HALF_WIDTH + 0.08, rightEdge.offset - 0.45)
      : rightEdge.mode === 'wall'
        ? Math.max(ROAD_HALF_WIDTH + 0.25, rightEdge.offset - 0.85)
        : OUTER_DRIVE_LIMIT
    : road.hasStoneWallRight
      ? WALL_OFFSET - 0.85
      : OUTER_DRIVE_LIMIT;

  let hitWall = false;
  if (road.lateralOffset < -leftLimit) {
    const clampedLat = -leftLimit;
    next.x = road.centerX + road.rx * clampedLat;
    next.z = road.centerZ + road.rz * clampedLat;
    next.speed *= 0.7;
    const roadHeading = Math.atan2(road.tx, road.tz);
    const diff = Math.atan2(
      Math.sin(roadHeading - next.heading),
      Math.cos(roadHeading - next.heading)
    );
    next.heading += diff * 0.34;
    next.trauma = Math.min(1, next.trauma + 0.28);
    hitWall = true;
  } else if (road.lateralOffset > rightLimit) {
    const clampedLat = rightLimit;
    next.x = road.centerX + road.rx * clampedLat;
    next.z = road.centerZ + road.rz * clampedLat;
    next.speed *= 0.7;
    const roadHeading = Math.atan2(road.tx, road.tz);
    const diff = Math.atan2(
      Math.sin(roadHeading - next.heading),
      Math.cos(roadHeading - next.heading)
    );
    next.heading += diff * 0.34;
    next.trauma = Math.min(1, next.trauma + 0.28);
    hitWall = true;
  }

  // Smooth continuous ground elevation & symmetric road-grade pitch (zero bouncing!)
  const groundY = track.groundHeightAt(next.x, next.z);
  const aheadY = track.groundHeightAt(next.x + forwardX * 2.0, next.z + forwardZ * 2.0);
  const behindY = track.groundHeightAt(next.x - forwardX * 2.0, next.z - forwardZ * 2.0);
  const slopePitch = Math.atan2(aheadY - behindY, 4.0);
  next.y = groundY;
  next.pitch += (slopePitch - next.pitch) * (1 - Math.exp(-10 * dt));

  // Authentic bicycle lean INTO corners + superelevated hairpin banking roll
  const steerLean = Math.max(
    -0.34,
    Math.min(0.34, -angularVel * Math.min(1, next.speed / 10) * 0.28)
  );
  const bankRoll = !track.isClosedLoop ? -road.bankAngle * 0.72 : 0;
  const targetLean = Math.max(-0.55, Math.min(0.55, steerLean + bankRoll));
  next.roll += (targetLean - next.roll) * (1 - Math.exp(-9.5 * dt));

  // Smooth pedaling cadence & power telemetry
  next.rpm += (targetNormRpm - next.rpm) * (1 - Math.exp(-10 * dt));
  next.cadenceRpm = Math.round(
    next.cadenceRpm + (targetCadenceRpm - next.cadenceRpm) * (1 - Math.exp(-10 * dt))
  );
  next.powerWatts = currentPowerWatts;
  next.crankTorqueNm = currentCrankTorqueNm;

  // Checkpoint & Lap / Open-Stage Summit progression
  let passedCheckpoint = false;
  let completedLap = false;
  const targetCp = track.checkpoints[next.nextCheckpointIndex];
  const cpDist = Math.hypot(next.x - targetCp.x, next.z - targetCp.z);
  if (cpDist <= ROAD_HALF_WIDTH + 7.5) {
    passedCheckpoint = true;
    next.recentCheckpointName = `${targetCp.signLabel} · ${targetCp.name}`;
    next.recentCheckpointTimer = 2.6;
    const nextIdx = (next.nextCheckpointIndex + 1) % track.checkpoints.length;
    if (nextIdx === 0) {
      completedLap = true;
      if (next.bestLapTime === null || next.lapTime < next.bestLapTime) {
        next.bestLapTime = next.lapTime;
      }
      next.lap += 1;
      next.lapTime = 0;
      next.recentCheckpointName = track.isClosedLoop
        ? `Lap ${next.lap - 1} Complete`
        : `Summit Reached · Ascent ${next.lap - 1} Complete`;
      next.recentCheckpointTimer = 3.2;
    }
    next.nextCheckpointIndex = nextIdx;
  }

  // On open point-to-point procedural climb: reset cleanly to valley start once riding past the summit finish
  if (!track.isClosedLoop && road.sampleIndex >= track.points.length - 3) {
    completedLap = true;
    if (next.bestLapTime === null || next.lapTime < next.bestLapTime) {
      next.bestLapTime = next.lapTime;
    }
    next.x = track.spawnPoint.x;
    next.y = track.spawnPoint.y;
    next.z = track.spawnPoint.z;
    next.heading = track.spawnPoint.heading;
    next.nextCheckpointIndex = 0;
    next.lap += 1;
    next.lapTime = 0;
    next.recentCheckpointName = 'Summit Reached · Stage Complete';
    next.recentCheckpointTimer = 3.2;
  }

  // Emit FTMS-ready TrainerCommandState at the end of every physics tick
  const trainerCommand = computeTrainerCommandState({
    worldGradePercent: road.slope * 100,
    speedMs: next.speed,
    virtualGear: gearInfo.gear,
    gearRatio: gearInfo.ratio,
    isPedaling,
    riderPowerWatts: isPowerDriven ? options?.riderPowerWatts : currentPowerWatts,
    trainerDifficulty,
    crr: roadCrr,
    cda: ftmsCda,
    totalMassKg,
  });
  next.trainerCommand = trainerCommand;

  return { state: next, passedCheckpoint, completedLap, hitWall, trainerCommand };
}

/**
 * Smooth centerline pure-pursuit autopilot used on the live Title screen
 * so the cyclist rides naturally around the entire valley loop (or up the open procedural climb) without hitting walls.
 */
export function computeTitleAutopilotInput(
  state: VehicleState,
  track: TrackData
): DrivingInput {
  const road = track.queryRoad(state.x, state.z);
  const totalPts = track.points.length;
  const spacing = track.totalLength / Math.max(1, totalPts);
  const lookAheadMeters = !track.isClosedLoop
    ? 9.5 + Math.min(4.5, Math.max(0, state.speed) * 0.35)
    : 13 + Math.min(7, Math.max(0, state.speed) * 0.45);
  const lookAheadSteps = Math.max(2, Math.round(lookAheadMeters / Math.max(0.1, spacing)));
  const lookIdx = track.isClosedLoop
    ? (road.sampleIndex + lookAheadSteps) % totalPts
    : Math.min(totalPts - 1, road.sampleIndex + lookAheadSteps);
  const farLookIdx = track.isClosedLoop
    ? (road.sampleIndex + Math.round(lookAheadSteps * 1.8)) % totalPts
    : Math.min(totalPts - 1, road.sampleIndex + Math.round(lookAheadSteps * 1.8));
  const lookPt = track.points[lookIdx];
  const farPt = track.points[farLookIdx];

  const desiredHeading = Math.atan2(lookPt.x - state.x, lookPt.z - state.z);
  const headingErr = Math.atan2(
    Math.sin(desiredHeading - state.heading),
    Math.cos(desiredHeading - state.heading)
  );
  const steer = Math.max(-1, Math.min(1, headingErr * (!track.isClosedLoop ? 2.65 : 2.25)));

  // Ease cruising speed gently through sharper valley bends (~24-31 km/h scenic touring pace)
  const upcomingCurve = Math.max(Math.abs(lookPt.curvature), Math.abs(farPt.curvature));
  const targetSpeedMs = Math.max(6.2, 8.6 - upcomingCurve * 95);
  const speedErr = targetSpeedMs - state.speed;

  const throttle =
    speedErr > -0.35
      ? Math.max(0.28, Math.min(0.82, 0.36 + speedErr * 0.24))
      : 0.2;
  const brake = speedErr < -1.6 ? Math.min(0.35, (-speedErr - 1.6) * 0.2) : 0;

  return {
    throttle,
    brake,
    steer,
    handbrake: false,
  };
}
