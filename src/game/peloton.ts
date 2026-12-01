import { computeRoadSurfaceLift, ROAD_HALF_WIDTH, type TrackData } from './track';
import type { PelotonMiniDot, VehicleState } from './types';

export interface PelotonRiderSpec {
  id: string;
  name: string;
  jerseyColor: string;
  accentColor: string;
  helmetColor: string;
  frameColor: string;
  /** Target cruising speed on flat tarmac in m/s */
  baseSpeedMs: number;
  /** Preferred signed lateral offset from centerline (m) */
  preferredLane: number;
  /** Initial arc-length offset ahead of player spawn (m) */
  startOffsetMeters: number;
}

export interface PelotonRiderState {
  id: string;
  name: string;
  jerseyColor: string;
  accentColor: string;
  helmetColor: string;
  frameColor: string;
  baseSpeedMs: number;
  preferredLane: number;
  s: number;
  lateralOffset: number;
  targetLateralOffset: number;
  speed: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  crankAngle: number;
  wheelAngle: number;
}

export interface DraftingState {
  /** Normalized slipstream strength in [0, 1] */
  draftStrength: number;
  /** ID of the drafted rider (null when not drafting) */
  targetRiderId: string | null;
  /** Display name of the drafted rider (null when not drafting) */
  targetRiderName: string | null;
  /** Index into peloton rider array (-1 when not drafting) */
  targetIndex: number;
  /** Longitudinal gap behind target rider in meters */
  distanceMeters: number;
}

export const PELOTON_ROSTER: readonly PelotonRiderSpec[] = [
  {
    id: 'claire',
    name: 'Claire',
    jerseyColor: '#e63946', // Crimson club jersey
    accentColor: '#f8f9fa',
    helmetColor: '#f4f4f2',
    frameColor: '#1d242b',
    baseSpeedMs: 11.4,
    preferredLane: 1.15,
    startOffsetMeters: 24,
  },
  {
    id: 'tom',
    name: 'Tom',
    jerseyColor: '#1d84b5', // Cobalt blue kit
    accentColor: '#ffd166',
    helmetColor: '#1b263b',
    frameColor: '#e9ecef',
    baseSpeedMs: 12.2,
    preferredLane: -1.1,
    startOffsetMeters: 48,
  },
  {
    id: 'priya',
    name: 'Priya',
    jerseyColor: '#f4a261', // Warm amber jersey
    accentColor: '#1d2b24',
    helmetColor: '#264653',
    frameColor: '#2a9d8f',
    baseSpeedMs: 13.0,
    preferredLane: 0.85,
    startOffsetMeters: 78,
  },
  {
    id: 'liam',
    name: 'Liam',
    jerseyColor: '#2a9d8f', // Emerald teal kit
    accentColor: '#f1faee',
    helmetColor: '#f6f3e8',
    frameColor: '#222831',
    baseSpeedMs: 11.8,
    preferredLane: -0.95,
    startOffsetMeters: 310,
  },
  {
    id: 'hannah',
    name: 'Hannah',
    jerseyColor: '#9b5de5', // Violet climber kit
    accentColor: '#fee440',
    helmetColor: '#f8f9fa',
    frameColor: '#3a0ca3',
    baseSpeedMs: 12.6,
    preferredLane: 1.25,
    startOffsetMeters: 640,
  },
  {
    id: 'owen',
    name: 'Owen',
    jerseyColor: '#e76f51', // Terracotta touring kit
    accentColor: '#f6f3e8',
    helmetColor: '#2b2d42',
    frameColor: '#d9d9d9',
    baseSpeedMs: 10.9,
    preferredLane: -1.25,
    startOffsetMeters: 980,
  },
] as const;

const LANE_LIMIT = ROAD_HALF_WIDTH - 1.2;

function wrapSignedDeltaS(delta: number, totalLength: number): number {
  let d = delta % totalLength;
  if (d > totalLength * 0.5) d -= totalLength;
  if (d < -totalLength * 0.5) d += totalLength;
  return d;
}

export function createInitialPeloton(track: TrackData): PelotonRiderState[] {
  const spawnS = track.points[2]?.s ?? 0;
  return PELOTON_ROSTER.map((spec, idx) => {
    const s = ((spawnS + spec.startOffsetMeters) % track.totalLength + track.totalLength) % track.totalLength;
    const sample = track.sampleTrackAtS(s);
    const lat = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, spec.preferredLane));
    const x = sample.x + sample.rx * lat;
    const z = sample.z + sample.rz * lat;
    const y = sample.y + computeRoadSurfaceLift(Math.abs(lat));

    return {
      id: spec.id,
      name: spec.name,
      jerseyColor: spec.jerseyColor,
      accentColor: spec.accentColor,
      helmetColor: spec.helmetColor,
      frameColor: spec.frameColor,
      baseSpeedMs: spec.baseSpeedMs,
      preferredLane: lat,
      s,
      lateralOffset: lat,
      targetLateralOffset: lat,
      speed: spec.baseSpeedMs,
      x,
      y,
      z,
      heading: Math.atan2(sample.tx, sample.tz),
      pitch: Math.atan(sample.slope),
      roll: 0,
      crankAngle: idx * 1.15,
      wheelAngle: idx * 0.7,
    };
  });
}

/**
 * Advances all AI peloton cyclists deterministically along the closed circuit.
 * Includes hill-grade speed modulation, corner lean, gentle lateral spacing around
 * fellow riders and the player, and realistic crank/wheel rotation.
 */
export function stepPeloton(
  riders: PelotonRiderState[],
  track: TrackData,
  rawDt: number,
  player: Pick<VehicleState, 'x' | 'z' | 'trackS' | 'speed'>
): PelotonRiderState[] {
  const dt = Math.max(0, Math.min(rawDt, 0.05));
  if (dt === 0) return riders;

  const totalLen = track.totalLength;
  const playerRoad = track.queryRoad(player.x, player.z);
  const nextRiders: PelotonRiderState[] = new Array(riders.length);

  for (let i = 0; i < riders.length; i++) {
    const r = riders[i];
    const currSample = track.sampleTrackAtS(r.s);

    // Modulate target cruising speed by road grade & upcoming corner curvature
    const gradeFactor = Math.max(0.68, Math.min(1.24, 1 - currSample.slope * 2.4));
    const curveFactor = Math.max(0.76, 1 - Math.abs(currSample.curvature) * 18);
    let desiredSpeed = r.baseSpeedMs * gradeFactor * curveFactor;
    let desiredLat = r.preferredLane;

    // Gentle spacing & passing relative to other peloton riders ahead
    for (let j = 0; j < riders.length; j++) {
      if (i === j) continue;
      const other = riders[j];
      const ds = wrapSignedDeltaS(other.s - r.s, totalLen);
      if (ds > 0 && ds < 10.5) {
        const latGap = Math.abs(other.lateralOffset - r.lateralOffset);
        if (latGap < 1.35) {
          // Shift smoothly to the opposite side of the lane to pass cleanly
          const passSign = other.lateralOffset >= 0 ? -1 : 1;
          desiredLat = passSign * Math.min(LANE_LIMIT, 1.55);
          if (ds < 4.0) {
            desiredSpeed = Math.min(desiredSpeed, Math.max(6.0, other.speed * 0.96));
          }
        }
      }
    }

    // Give the player comfortable breathing room if passing closely alongside
    const dsToPlayer = wrapSignedDeltaS(playerRoad.s - r.s, totalLen);
    if (Math.abs(dsToPlayer) < 6.0 && Math.abs(playerRoad.lateralOffset - r.lateralOffset) < 1.5) {
      const avoidSign = playerRoad.lateralOffset >= 0 ? -1 : 1;
      desiredLat = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, avoidSign * 1.95));
    }

    const nextSpeed = r.speed + (desiredSpeed - r.speed) * (1 - Math.exp(-2.8 * dt));
    const nextLat =
      r.lateralOffset + (desiredLat - r.lateralOffset) * (1 - Math.exp(-3.2 * dt));
    const nextS = ((r.s + nextSpeed * dt) % totalLen + totalLen) % totalLen;

    const nextSample = track.sampleTrackAtS(nextS);
    const x = nextSample.x + nextSample.rx * nextLat;
    const z = nextSample.z + nextSample.rz * nextLat;
    const y = nextSample.y + computeRoadSurfaceLift(Math.abs(nextLat));
    const heading = Math.atan2(nextSample.tx, nextSample.tz);
    const targetPitch = Math.atan(nextSample.slope);
    const nextPitch = r.pitch + (targetPitch - r.pitch) * (1 - Math.exp(-8 * dt));

    // Lean naturally into turns based on lateral centripetal acceleration
    const targetRoll = Math.max(
      -0.28,
      Math.min(0.28, -nextSample.curvature * nextSpeed * nextSpeed * 0.055)
    );
    const nextRoll = r.roll + (targetRoll - r.roll) * (1 - Math.exp(-7 * dt));

    // Cadence scales with speed (~68..96 RPM)
    const cadenceRadPerSec = (6.2 + Math.min(4.2, nextSpeed * 0.25)) * (nextSample.slope < -0.04 ? 0.25 : 1);
    const wheelRadius = 0.34;

    nextRiders[i] = {
      ...r,
      s: nextS,
      lateralOffset: nextLat,
      targetLateralOffset: desiredLat,
      speed: nextSpeed,
      x,
      y,
      z,
      heading,
      pitch: nextPitch,
      roll: nextRoll,
      crankAngle: (r.crankAngle + cadenceRadPerSec * dt) % (Math.PI * 2),
      wheelAngle: (r.wheelAngle + (nextSpeed / wheelRadius) * dt) % (Math.PI * 2),
    };
  }

  return nextRiders;
}

/**
 * Evaluates aerodynamic drafting slipstream behind the closest AI peloton cyclist ahead.
 * Sweet spot is 2.0m..12.8m behind a rider within ±1.38m laterally while riding >= 3.8 m/s.
 */
export function computeDraftingState(
  player: Pick<VehicleState, 'x' | 'z' | 'heading' | 'speed' | 'onRoad'>,
  riders: readonly PelotonRiderState[]
): DraftingState {
  if (!player.onRoad || player.speed < 3.8) {
    return {
      draftStrength: 0,
      targetRiderId: null,
      targetRiderName: null,
      targetIndex: -1,
      distanceMeters: Infinity,
    };
  }

  const pFwdX = Math.sin(player.heading);
  const pFwdZ = Math.cos(player.heading);

  let bestStrength = 0;
  let bestIdx = -1;
  let bestDist = Infinity;

  for (let i = 0; i < riders.length; i++) {
    const r = riders[i];
    const rFwdX = Math.sin(r.heading);
    const rFwdZ = Math.cos(r.heading);

    // Must be riding in roughly the same direction
    const alignDot = pFwdX * rFwdX + pFwdZ * rFwdZ;
    if (alignDot < 0.72) continue;

    // Vector from player to AI rider
    const dx = r.x - player.x;
    const dz = r.z - player.z;
    const forwardDist = dx * rFwdX + dz * rFwdZ;
    if (forwardDist < 2.0 || forwardDist > 12.8) continue;

    const rRightX = -rFwdZ;
    const rRightZ = rFwdX;
    const lateralGap = Math.abs(dx * rRightX + dz * rRightZ);
    if (lateralGap > 1.38) continue;

    // Peak slipstream between 3m and 6.5m, tapering smoothly toward 12.8m and lateral edge
    const distScore =
      forwardDist < 3.2
        ? 0.78 + ((forwardDist - 2.0) / 1.2) * 0.22
        : Math.max(0, 1 - (forwardDist - 3.2) / 9.6);
    const latScore = Math.max(0, 1 - Math.pow(lateralGap / 1.38, 1.65));
    const speedFactor = Math.min(1, (player.speed - 3.5) / 5.5);
    const strength = Math.max(0, Math.min(1, distScore * latScore * speedFactor));

    if (strength > bestStrength) {
      bestStrength = strength;
      bestIdx = i;
      bestDist = forwardDist;
    }
  }

  if (bestIdx < 0 || bestStrength <= 0.02) {
    return {
      draftStrength: 0,
      targetRiderId: null,
      targetRiderName: null,
      targetIndex: -1,
      distanceMeters: Infinity,
    };
  }

  return {
    draftStrength: bestStrength,
    targetRiderId: riders[bestIdx].id,
    targetRiderName: riders[bestIdx].name,
    targetIndex: bestIdx,
    distanceMeters: bestDist,
  };
}

/**
 * Soft elastic separation so the player bike never clips straight through an AI cyclist.
 */
export function resolvePelotonPlayerSeparation(
  player: VehicleState,
  riders: readonly PelotonRiderState[]
): VehicleState {
  const minSeparation = 1.05;
  let px = player.x;
  let pz = player.z;
  let speed = player.speed;
  let nudged = false;

  for (let i = 0; i < riders.length; i++) {
    const r = riders[i];
    const dx = px - r.x;
    const dz = pz - r.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minSeparation * minSeparation && distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      const push = (minSeparation - dist) * 0.65;
      px += (dx / dist) * push;
      pz += (dz / dist) * push;
      speed = Math.min(speed, Math.max(4.5, r.speed * 0.96));
      nudged = true;
    }
  }

  if (!nudged) return player;
  return {
    ...player,
    x: px,
    z: pz,
    speed,
  };
}

export function buildPelotonMiniDots(riders: readonly PelotonRiderState[]): PelotonMiniDot[] {
  return riders.map((r) => ({
    x: r.x,
    z: r.z,
    color: r.jerseyColor,
  }));
}
