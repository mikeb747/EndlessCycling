import { computeRoadSurfaceLift, ROAD_HALF_WIDTH, type TrackData } from './track';
import type { PelotonMiniDot, VehicleState } from './types';

export const PACELINE_GROUP_ID = 'pro-train-60';
export const PACELINE_SPEED_KMH = 60;
export const PACELINE_SPEED_MS = PACELINE_SPEED_KMH / 3.6;
export const PACELINE_SPACING_METERS = 2.35;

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
  /** Optional coordinated paceline group identifier */
  pacelineGroup?: string;
  /** 0-indexed position in paceline (0 = lead rider, 1..n = drafting in single file) */
  pacelineSlot?: number;
  /** Target wheel-to-wheel center gap behind the teammate directly ahead (m) */
  pacelineGapMeters?: number;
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
  pacelineGroup: string | null;
  pacelineSlot: number;
  pacelineGapMeters: number;
  /** True when actively tucked into a teammate's slipstream */
  isDrafting: boolean;
  /** Index of the AI teammate currently being drafted (-1 if not drafting) */
  draftingTargetIndex: number;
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
    startOffsetMeters: 74,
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
    startOffsetMeters: 108,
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
  // 4-Cyclist Pro Paceline Train: riding single-file in tight slipstream at 60 km/h
  {
    id: 'train-1',
    name: 'Mateo (60kph)',
    jerseyColor: '#f2c94c', // Pro race yellow-gold team kit
    accentColor: '#16213e',
    helmetColor: '#f8f9fa',
    frameColor: '#14181f',
    baseSpeedMs: PACELINE_SPEED_MS,
    preferredLane: -1.15,
    startOffsetMeters: 28,
    pacelineGroup: PACELINE_GROUP_ID,
    pacelineSlot: 0,
    pacelineGapMeters: PACELINE_SPACING_METERS,
  },
  {
    id: 'train-2',
    name: 'Sofia (60kph)',
    jerseyColor: '#f2c94c',
    accentColor: '#16213e',
    helmetColor: '#16213e',
    frameColor: '#14181f',
    baseSpeedMs: PACELINE_SPEED_MS,
    preferredLane: -1.15,
    startOffsetMeters: 28 - PACELINE_SPACING_METERS,
    pacelineGroup: PACELINE_GROUP_ID,
    pacelineSlot: 1,
    pacelineGapMeters: PACELINE_SPACING_METERS,
  },
  {
    id: 'train-3',
    name: 'Lucas (60kph)',
    jerseyColor: '#f2c94c',
    accentColor: '#16213e',
    helmetColor: '#f8f9fa',
    frameColor: '#14181f',
    baseSpeedMs: PACELINE_SPEED_MS,
    preferredLane: -1.15,
    startOffsetMeters: 28 - PACELINE_SPACING_METERS * 2,
    pacelineGroup: PACELINE_GROUP_ID,
    pacelineSlot: 2,
    pacelineGapMeters: PACELINE_SPACING_METERS,
  },
  {
    id: 'train-4',
    name: 'Elena (60kph)',
    jerseyColor: '#f2c94c',
    accentColor: '#16213e',
    helmetColor: '#16213e',
    frameColor: '#14181f',
    baseSpeedMs: PACELINE_SPEED_MS,
    preferredLane: -1.15,
    startOffsetMeters: 28 - PACELINE_SPACING_METERS * 3,
    pacelineGroup: PACELINE_GROUP_ID,
    pacelineSlot: 3,
    pacelineGapMeters: PACELINE_SPACING_METERS,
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
  const states: PelotonRiderState[] = PELOTON_ROSTER.map((spec, idx) => {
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
      pacelineGroup: spec.pacelineGroup ?? null,
      pacelineSlot: spec.pacelineSlot ?? -1,
      pacelineGapMeters: spec.pacelineGapMeters ?? PACELINE_SPACING_METERS,
      isDrafting: (spec.pacelineSlot ?? -1) > 0,
      draftingTargetIndex: -1,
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

  // Resolve initial draftingTargetIndex for paceline followers
  for (let i = 0; i < states.length; i++) {
    const r = states[i];
    if (r.pacelineGroup && r.pacelineSlot > 0) {
      const aheadIdx = states.findIndex(
        (o) => o.pacelineGroup === r.pacelineGroup && o.pacelineSlot === r.pacelineSlot - 1
      );
      r.draftingTargetIndex = aheadIdx;
      r.isDrafting = aheadIdx >= 0;
    }
  }

  return states;
}

/**
 * Advances all AI peloton cyclists deterministically along the closed circuit.
 * Includes hill-grade speed modulation, corner lean, tight single-file paceline drafting
 * for coordinated fast trains (60 km/h), gentle lateral spacing around fellow riders
 * and the player, and realistic crank/wheel rotation.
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

    const isPaceline = r.pacelineGroup !== null && r.pacelineSlot >= 0;
    let desiredSpeed: number;
    let desiredLat = r.preferredLane;
    let isDrafting = false;
    let draftingTargetIndex = -1;
    let speedResponse = 2.8;
    let latResponse = 3.2;

    if (isPaceline && r.pacelineSlot > 0) {
      // Paceline follower: stay locked directly on the wheel ahead in single-file slipstream
      const aheadIdx = riders.findIndex(
        (o) => o.pacelineGroup === r.pacelineGroup && o.pacelineSlot === r.pacelineSlot - 1
      );
      if (aheadIdx >= 0) {
        const ahead = riders[aheadIdx];
        const dsAhead = wrapSignedDeltaS(ahead.s - r.s, totalLen);
        const gapTarget = r.pacelineGapMeters || PACELINE_SPACING_METERS;
        const gapError = dsAhead - gapTarget;
        desiredSpeed = Math.max(8.0, Math.min(22.0, ahead.speed + Math.max(-3.0, Math.min(3.0, gapError * 2.8))));
        desiredLat = ahead.lateralOffset;
        speedResponse = 7.5;
        latResponse = 9.0;
        isDrafting =
          dsAhead > 1.1 &&
          dsAhead < 5.2 &&
          Math.abs(ahead.lateralOffset - r.lateralOffset) < 0.75;
        draftingTargetIndex = isDrafting ? aheadIdx : -1;
      } else {
        desiredSpeed = r.baseSpeedMs;
      }
    } else if (isPaceline && r.pacelineSlot === 0) {
      // Paceline lead rider: holds crisp 60 km/h tempo with subtle corner easing and clean passing
      const curveEase = Math.max(0.95, 1 - Math.abs(currSample.curvature) * 4.5);
      desiredSpeed = r.baseSpeedMs * curveEase;
      speedResponse = 4.5;
      latResponse = 4.2;

      // Pass slower solo riders smoothly without slowing the 60 km/h train
      for (let j = 0; j < riders.length; j++) {
        if (i === j) continue;
        const other = riders[j];
        if (other.pacelineGroup === r.pacelineGroup) continue;
        const ds = wrapSignedDeltaS(other.s - r.s, totalLen);
        if (ds > -2.0 && ds < 16.0) {
          const latGap = Math.abs(other.lateralOffset - r.lateralOffset);
          if (latGap < 1.45) {
            const passSign = other.lateralOffset >= 0 ? -1 : 1;
            desiredLat = passSign * Math.min(LANE_LIMIT, 1.55);
          }
        }
      }

      // Give the player smooth passing clearance when overtaking
      const dsToPlayer = wrapSignedDeltaS(playerRoad.s - r.s, totalLen);
      if (dsToPlayer > -2.5 && dsToPlayer < 12.0 && Math.abs(playerRoad.lateralOffset - r.lateralOffset) < 1.55) {
        const avoidSign = playerRoad.lateralOffset >= 0 ? -1 : 1;
        desiredLat = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, avoidSign * 1.9));
      }
    } else {
      // Solo peloton rider: modulate target cruising speed by road grade & upcoming corner curvature
      const gradeFactor = Math.max(0.68, Math.min(1.24, 1 - currSample.slope * 2.4));
      const curveFactor = Math.max(0.76, 1 - Math.abs(currSample.curvature) * 18);
      desiredSpeed = r.baseSpeedMs * gradeFactor * curveFactor;

      // Gentle spacing & passing relative to other peloton riders ahead
      for (let j = 0; j < riders.length; j++) {
        if (i === j) continue;
        const other = riders[j];
        const ds = wrapSignedDeltaS(other.s - r.s, totalLen);
        if (ds > 0 && ds < 10.5) {
          const latGap = Math.abs(other.lateralOffset - r.lateralOffset);
          if (latGap < 1.35) {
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
    }

    const nextSpeed = r.speed + (desiredSpeed - r.speed) * (1 - Math.exp(-speedResponse * dt));
    const nextLat =
      r.lateralOffset + (desiredLat - r.lateralOffset) * (1 - Math.exp(-latResponse * dt));
    const nextS = ((r.s + nextSpeed * dt) % totalLen + totalLen) % totalLen;

    const nextSample = track.sampleTrackAtS(nextS);
    const x = nextSample.x + nextSample.rx * nextLat;
    const z = nextSample.z + nextSample.rz * nextLat;
    const bankLift =
      nextSample.bankAngle !== 0 ? -nextLat * Math.tan(nextSample.bankAngle) : 0;
    const y = nextSample.y + bankLift + computeRoadSurfaceLift(Math.abs(nextLat));
    const heading = Math.atan2(nextSample.tx, nextSample.tz);
    const targetPitch = Math.atan(nextSample.slope);
    const nextPitch = r.pitch + (targetPitch - r.pitch) * (1 - Math.exp(-8 * dt));

    // Lean naturally into turns based on lateral centripetal acceleration + road superelevation banking
    const targetRoll = Math.max(
      -0.42,
      Math.min(
        0.42,
        -nextSample.curvature * nextSpeed * nextSpeed * 0.055 - nextSample.bankAngle * 0.72
      )
    );
    const nextRoll = r.roll + (targetRoll - r.roll) * (1 - Math.exp(-7 * dt));

    // Cadence scales with speed (~68..106 RPM; pro paceline spins briskly at 60 km/h)
    const cadenceRadPerSec =
      (6.2 + Math.min(5.2, nextSpeed * 0.29)) * (!isPaceline && nextSample.slope < -0.04 ? 0.25 : 1);
    const wheelRadius = 0.34;

    nextRiders[i] = {
      ...r,
      isDrafting,
      draftingTargetIndex,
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
