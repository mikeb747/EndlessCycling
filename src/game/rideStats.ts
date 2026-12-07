import { getBiomeDefinition } from './biomes';
import type { RouteId } from './types';

export interface RideStatsSnapshot {
  routeId: RouteId;
  routeName: string;
  elapsedSeconds: number;
  totalDistanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  elevationGainM: number;
  avgPowerWatts: number;
  maxPowerWatts: number;
  avgCadenceRpm: number;
  lapsCompleted: number;
  checkpointsPassed: number;
  estimatedCalories: number;
}

export interface RideStatsStepInput {
  dt: number;
  speedMs: number;
  distanceMeters: number;
  altitudeY: number;
  powerWatts: number;
  cadenceRpm: number;
  passedCheckpoint: boolean;
  completedLap: boolean;
}

export interface RideStatsAccumulator {
  recordStep: (input: RideStatsStepInput) => void;
  reset: (routeId: RouteId) => void;
  /** Updates the active route label without clearing cumulative ride distance, time, elevation, or power stats */
  setRouteContext: (nextRouteId: RouteId, resetAltitudeAnchor?: boolean) => void;
  getSnapshot: () => RideStatsSnapshot;
}

/**
 * Pure session ride statistics tracker used for the End Ride summary screen.
 * Measures real distance, riding duration, speed, positive elevation climbed,
 * power/cadence averages, checkpoints/laps, and cycling calorie estimate (kJ ≈ kcal).
 */
export function createRideStatsAccumulator(initialRouteId: RouteId): RideStatsAccumulator {
  let routeId: RouteId = initialRouteId;
  let elapsedSeconds = 0;
  let totalDistanceMeters = 0;
  let maxSpeedKmh = 0;
  let elevationGainM = 0;
  let lastAltitudeY: number | null = null;
  let powerTimeSum = 0;
  let powerActiveSeconds = 0;
  let maxPowerWatts = 0;
  let cadenceTimeSum = 0;
  let cadenceActiveSeconds = 0;
  let totalEnergyJoules = 0;
  let lapsCompleted = 0;
  let checkpointsPassed = 0;

  function reset(nextRouteId: RouteId) {
    routeId = nextRouteId;
    elapsedSeconds = 0;
    totalDistanceMeters = 0;
    maxSpeedKmh = 0;
    elevationGainM = 0;
    lastAltitudeY = null;
    powerTimeSum = 0;
    powerActiveSeconds = 0;
    maxPowerWatts = 0;
    cadenceTimeSum = 0;
    cadenceActiveSeconds = 0;
    totalEnergyJoules = 0;
    lapsCompleted = 0;
    checkpointsPassed = 0;
  }

  function setRouteContext(nextRouteId: RouteId, resetAltitudeAnchor = true) {
    routeId = nextRouteId;
    if (resetAltitudeAnchor) {
      lastAltitudeY = null;
    }
  }

  function recordStep(input: RideStatsStepInput) {
    const dt = Number.isFinite(input.dt) && input.dt > 0 ? Math.min(input.dt, 0.25) : 0;
    if (dt <= 0) return;

    elapsedSeconds += dt;
    totalDistanceMeters = Math.max(totalDistanceMeters, Math.max(0, input.distanceMeters));

    const speedKmh = Math.max(0, Math.abs(input.speedMs) * 3.6);
    if (speedKmh > maxSpeedKmh) {
      maxSpeedKmh = speedKmh;
    }

    if (Number.isFinite(input.altitudeY)) {
      if (lastAltitudeY !== null) {
        const deltaY = input.altitudeY - lastAltitudeY;
        // Count realistic continuous climbing (ignore instant reset teleports > 3.5m/tick)
        if (deltaY > 0.002 && deltaY < 3.5) {
          elevationGainM += deltaY;
        }
      }
      lastAltitudeY = input.altitudeY;
    }

    const watts = Math.max(0, Number.isFinite(input.powerWatts) ? input.powerWatts : 0);
    if (watts > maxPowerWatts) {
      maxPowerWatts = watts;
    }
    if (watts > 0.5 || speedKmh > 1.5) {
      powerTimeSum += watts * dt;
      powerActiveSeconds += dt;
      totalEnergyJoules += watts * dt;
    }

    const cadence = Math.max(0, Number.isFinite(input.cadenceRpm) ? input.cadenceRpm : 0);
    if (cadence > 5) {
      cadenceTimeSum += cadence * dt;
      cadenceActiveSeconds += dt;
    }

    if (input.passedCheckpoint) {
      checkpointsPassed++;
    }
    if (input.completedLap) {
      lapsCompleted++;
    }
  }

  function getSnapshot(): RideStatsSnapshot {
    const totalDistanceKm = totalDistanceMeters / 1000;
    const avgSpeedKmh =
      elapsedSeconds > 0.5 ? (totalDistanceMeters / elapsedSeconds) * 3.6 : 0;
    const avgPowerWatts =
      powerActiveSeconds > 0.25 ? Math.round(powerTimeSum / powerActiveSeconds) : 0;
    const avgCadenceRpm =
      cadenceActiveSeconds > 0.25 ? Math.round(cadenceTimeSum / cadenceActiveSeconds) : 0;
    // Cycling energy heuristic: ~24% gross metabolic efficiency => 1 kJ mechanical work ≈ 1 kcal burned
    const estimatedCalories = Math.round(totalEnergyJoules / 1000);

    return {
      routeId,
      routeName: getBiomeDefinition(routeId).name,
      elapsedSeconds,
      totalDistanceKm,
      avgSpeedKmh,
      maxSpeedKmh,
      elevationGainM,
      avgPowerWatts,
      maxPowerWatts: Math.round(maxPowerWatts),
      avgCadenceRpm,
      lapsCompleted,
      checkpointsPassed,
      estimatedCalories,
    };
  }

  return {
    recordStep,
    reset,
    setRouteContext,
    getSnapshot,
  };
}
