import {
  OUTER_DRIVE_LIMIT,
  ROAD_HALF_WIDTH,
  WALL_OFFSET,
  type TrackData,
} from './track';
import type { DrivingInput, VehicleState, WeatherMode } from './types';

export const TOTAL_FORWARD_GEARS = 22;

const MAX_SPEED_ROAD = 19.5; // ~70 km/h aero racing sprint pace down the dales
const MAX_SPEED_GRASS = 11.0; // ~40 km/h on grassy verges
const PEDAL_ACCEL = 9.2;
const BRAKE_DECEL = 16.5;
const COAST_DRAG = 0.85;
const GRASS_DRAG = 4.2;
const MAX_STEER_RAD = 0.54;

export function createInitialVehicleState(track: TrackData): VehicleState {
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
    gear: '1',
    onRoad: true,
    distanceMeters: 0,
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
 * Authentic 2x11 (22-speed) road bicycle drivetrain mapping.
 * Returns forward gear '1' through '22', normalized cadence effort (0..1),
 * and speed-scaled pedaling cadence in RPM (0..115 RPM) so pedaling starts
 * smoothly at low speed and spins up naturally with vehicle speed.
 */
export function computeGearAndRpm(
  speedMs: number,
  isPedaling = true
): { gear: string; rpm: number; cadenceRpm: number } {
  const spd = Math.max(0, speedMs);
  if (spd < 0.15) {
    return { gear: '1', rpm: 0, cadenceRpm: 0 };
  }

  const kmh = spd * 3.6;
  const maxKmh = MAX_SPEED_ROAD * 3.6; // ~70.2 km/h across 22 forward gears
  const spanPerGear = maxKmh / TOTAL_FORWARD_GEARS;
  const gearIdx = Math.max(
    1,
    Math.min(TOTAL_FORWARD_GEARS, Math.floor(kmh / spanPerGear) + 1)
  );

  // Dynamically scale base cadence with vehicle speed (smooth ~22 RPM launch -> ~106 RPM sprint)
  // plus a subtle per-gear band rise (+9 RPM) before each upshift.
  const speedFrac = Math.min(1, spd / MAX_SPEED_ROAD);
  const gearFloor = (gearIdx - 1) * spanPerGear;
  const inBand = Math.max(0, Math.min(1, (kmh - gearFloor) / Math.max(0.5, spanPerGear)));
  const speedScaledCadence = 22 + Math.pow(speedFrac, 0.72) * 84 + inBand * 9;
  const activeCadence = isPedaling
    ? Math.round(Math.max(20, Math.min(115, speedScaledCadence)))
    : 0;
  const normRpm = isPedaling ? Math.max(0.18, Math.min(1, activeCadence / 115)) : 0;

  return {
    gear: String(gearIdx),
    rpm: normRpm,
    cadenceRpm: activeCadence,
  };
}

export interface StepVehicleResult {
  state: VehicleState;
  passedCheckpoint: boolean;
  completedLap: boolean;
  hitWall: boolean;
}

/**
 * Pure deterministic 22-speed road cyclist dynamics step.
 * Uses continuous dual-segment road height + symmetric slope pitch so the rider
 * glides smoothly on flat and rolling tarmac with zero vertical bouncing.
 */
export function stepVehicle(
  prev: VehicleState,
  input: DrivingInput,
  track: TrackData,
  weather: WeatherMode,
  rawDt: number,
  draftStrength = 0
): StepVehicleResult {
  const dt = Math.max(0, Math.min(rawDt, 0.05));
  if (dt === 0) {
    return { state: prev, passedCheckpoint: false, completedLap: false, hitWall: false };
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

  const grip = getWeatherGripMultiplier(weather) * (prev.onRoad ? 1.0 : 0.74);
  const speedRatio = Math.min(1, Math.max(0, next.speed) / MAX_SPEED_ROAD);

  // Speed-sensitive bicycle handlebar steering (nimble at low speed, steady at aero sprint pace)
  const targetSteer = input.steer * MAX_STEER_RAD * (1 - speedRatio * 0.62);
  const steerDamp = 1 - Math.exp(-11.5 * dt);
  next.steerAngle += (targetSteer - next.steerAngle) * steerDamp;

  // Visual handlebar turn angle (mirrors fork steer directly)
  next.wheelTurn = next.steerAngle;

  // Longitudinal forces: pedaling power, slipstream drafting aero savings, rolling + aero drag, front/rear braking
  const roadTopCap = MAX_SPEED_ROAD + clampedDraft * 2.6;
  let accel = 0;
  if (input.throttle > 0) {
    const topCap = prev.onRoad ? roadTopCap : MAX_SPEED_GRASS;
    const headroom = Math.max(0, 1 - Math.max(0, next.speed) / topCap);
    accel += input.throttle * PEDAL_ACCEL * (0.32 + 0.68 * headroom);
    if (prev.onRoad && clampedDraft > 0) {
      accel += clampedDraft * 2.2;
    }
  }
  if (input.brake > 0 || input.handbrake) {
    const brakeForce = input.handbrake ? BRAKE_DECEL * 1.15 : input.brake * BRAKE_DECEL;
    if (next.speed > 0.1) {
      accel -= brakeForce * grip;
    }
  }

  // Rolling resistance + aerodynamic drag (quadratic in speed, reduced up to 42% in a peloton slipstream)
  const baseDrag = prev.onRoad ? COAST_DRAG : GRASS_DRAG;
  const aeroDragFactor = prev.onRoad ? 1 - clampedDraft * 0.42 : 1;
  const dragForce = next.speed * (0.014 * aeroDragFactor * Math.abs(next.speed) + baseDrag * 0.18);
  accel -= dragForce;

  next.speed += accel * dt;

  // Forward-only bicycle: never roll backwards past standstill
  if (next.speed < 0) {
    next.speed = 0;
  }
  if (input.throttle === 0 && next.speed < 0.12) {
    next.speed = 0;
  }

  const maxAllowedSpeed = prev.onRoad ? roadTopCap : MAX_SPEED_GRASS;
  if (next.speed > maxAllowedSpeed) {
    next.speed += (maxAllowedSpeed - next.speed) * (1 - Math.exp(-3.5 * dt));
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

  next.x += moveX;
  next.z += moveZ;
  next.distanceMeters += Math.hypot(moveX, moveZ);

  // Query road corridor for surface detection & Cotswold stone-wall containment
  const road = track.queryRoad(next.x, next.z);
  next.onRoad = road.onRoad;
  next.trackS = road.s;
  next.zoneName = road.zoneName;

  // On procedural climb route: apply 25% climb gradient resistance + low-gear climbing torque & banked hairpin turn support
  if (!track.isClosedLoop) {
    if (road.slope > 0.005 && next.speed > 0) {
      const climbGravityDecel = road.slope * 6.8;
      const lowGearClimbTorque = input.throttle > 0 ? input.throttle * road.slope * 5.2 : 0;
      next.speed = Math.max(
        input.throttle > 0 ? 4.2 : 0,
        next.speed + (lowGearClimbTorque - climbGravityDecel) * dt
      );
    }
    if (Math.abs(road.bankAngle) > 0.005 && next.onRoad && next.speed > 0.5) {
      // Superelevation banking naturally helps carve the bike through tight 156° hairpin turns
      next.heading += Math.tan(road.bankAngle) * (next.speed / 13.5) * 0.36 * dt;
    }
  }

  const leftLimit = road.hasStoneWallLeft ? WALL_OFFSET - 0.85 : OUTER_DRIVE_LIMIT;
  const rightLimit = road.hasStoneWallRight ? WALL_OFFSET - 0.85 : OUTER_DRIVE_LIMIT;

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
  const steerLean = Math.max(-0.34, Math.min(0.34, -angularVel * Math.min(1, next.speed / 10) * 0.28));
  const bankRoll = !track.isClosedLoop ? -road.bankAngle * 0.72 : 0;
  const targetLean = Math.max(-0.55, Math.min(0.55, steerLean + bankRoll));
  next.roll += (targetLean - next.roll) * (1 - Math.exp(-9.5 * dt));

  // 22-gear drivetrain & pedaling cadence
  const isPedaling = input.throttle > 0 && next.speed > 0.15;
  const { gear, rpm, cadenceRpm } = computeGearAndRpm(next.speed, isPedaling);
  next.gear = gear;
  next.rpm += (rpm - next.rpm) * (1 - Math.exp(-10 * dt));
  next.cadenceRpm = Math.round(
    next.cadenceRpm + (cadenceRpm - next.cadenceRpm) * (1 - Math.exp(-10 * dt))
  );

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

  return { state: next, passedCheckpoint, completedLap, hitWall };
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

