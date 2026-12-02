import * as THREE from 'three';
import { hash2D, type TrackData } from './track';
import type { AtmosphereState, GraphicsQuality, WeatherMode } from './types';

export type FlockFormation = 'v_formation' | 'sweeping_arc' | 'loose_murmuration';

export interface BirdFlockWeatherProfile {
  /** Normalized 0..1 ambient avian activity multiplier */
  activityFactor: number;
  /** Target number of concurrent distant flocks in the sky */
  targetFlockCount: number;
  /** Average seconds between spawning a new distant flock when under target */
  spawnIntervalSec: number;
  /** Multiplier on horizontal flight speed */
  flightSpeedScale: number;
  /** Altitude bonus (m) from fair-weather thermals */
  altitudeBoost: number;
  /** Wingbeat energy multiplier (soaring vs hurried flapping) */
  flapEnergy: number;
}

export interface DistantFlockBirdState {
  offsetRight: number;
  offsetBack: number;
  offsetY: number;
  scale: number;
  flapPhase: number;
  flapRate: number;
  glidePhase: number;
  wanderSeed: number;
}

export interface DistantFlockState {
  active: boolean;
  id: number;
  formation: FlockFormation;
  age: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  turnRate: number;
  speed: number;
  climbRate: number;
  wingColorShift: number;
  birds: DistantFlockBirdState[];
}

export interface DistantBirdFlockSystem {
  group: THREE.Group;
  update: (
    elapsed: number,
    dt: number,
    atmo: AtmosphereState,
    weather?: WeatherMode,
    focusPos?: { x: number; z: number }
  ) => void;
  getActiveFlockCount: () => number;
  dispose: () => void;
}

const MAX_BIRDS_PER_FLOCK = 11;
const FADE_IN_SEC = 2.4;
const FADE_OUT_SEC = 2.8;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Infers an approximate WeatherMode from AtmosphereState when callers do not pass
 * an explicit weather string (preserves backwards compatibility with 3-arg updates).
 */
export function inferWeatherFromAtmosphere(atmo: AtmosphereState): WeatherMode {
  if (atmo.rainIntensity >= 0.72) return 'storm';
  if (atmo.rainIntensity >= 0.25) return 'rain';
  if (atmo.fogDensity >= 0.0085) return 'fog';
  if (atmo.cloudCoverage >= 0.62) return 'cloudy';
  if (atmo.cloudCoverage <= 0.28) return 'sunny';
  return 'clear';
}

/**
 * Pure weather-to-flock-activity mapping:
 * - Sunny & clear daylight skies host frequent, high-soaring distant flocks.
 * - Cloudy skies reduce flock count and altitude moderately.
 * - Fog suppresses distant flocks substantially.
 * - Rain & storms cause birds to shelter (zero or rare hurried flocks).
 * - Deep night smoothly suppresses flocks while dawn/dusk retain active flights.
 */
export function computeBirdFlockWeatherProfile(
  weather: WeatherMode | undefined,
  atmo: AtmosphereState,
  quality: GraphicsQuality = 'high'
): BirdFlockWeatherProfile {
  const effectiveWeather = weather ?? inferWeatherFromAtmosphere(atmo);
  const daylightGate = smoothstep(0.06, 0.28, atmo.daylightFactor);

  let weatherBase = 0.85;
  let maxFlocksHigh = 5;
  let spawnIntervalSec = 5.5;
  let flightSpeedScale = 1.0;
  let altitudeBoost = 4;
  let flapEnergy = 1.0;

  switch (effectiveWeather) {
    case 'sunny':
      weatherBase = 1.0;
      maxFlocksHigh = 6;
      spawnIntervalSec = 4.2;
      flightSpeedScale = 1.04;
      altitudeBoost = 9;
      flapEnergy = 0.92;
      break;
    case 'clear':
      weatherBase = 0.92;
      maxFlocksHigh = 5;
      spawnIntervalSec = 5.2;
      flightSpeedScale = 1.0;
      altitudeBoost = 5;
      flapEnergy = 0.96;
      break;
    case 'cloudy':
      weatherBase = 0.54;
      maxFlocksHigh = 3;
      spawnIntervalSec = 9.5;
      flightSpeedScale = 0.95;
      altitudeBoost = -2;
      flapEnergy = 1.06;
      break;
    case 'fog':
      weatherBase = 0.18;
      maxFlocksHigh = 1;
      spawnIntervalSec = 17.5;
      flightSpeedScale = 0.86;
      altitudeBoost = -6;
      flapEnergy = 1.12;
      break;
    case 'rain':
      weatherBase = 0.08;
      maxFlocksHigh = 1;
      spawnIntervalSec = 26.0;
      flightSpeedScale = 1.12;
      altitudeBoost = -9;
      flapEnergy = 1.28;
      break;
    case 'storm':
      weatherBase = 0.0;
      maxFlocksHigh = 0;
      spawnIntervalSec = 45.0;
      flightSpeedScale = 1.22;
      altitudeBoost = -12;
      flapEnergy = 1.4;
      break;
  }

  // Subtle continuous modulation from rain/wind/cloud scalars in AtmosphereState
  const rainPenalty = 1 - clamp(atmo.rainIntensity * 0.75, 0, 0.75);
  const windPenalty = 1 - clamp(Math.max(0, atmo.windStrength - 0.55) * 0.65, 0, 0.35);
  const activityFactor = clamp(weatherBase * daylightGate * rainPenalty * windPenalty, 0, 1);

  const qualityScale = quality === 'low' ? 0.65 : quality === 'medium' ? 0.82 : 1.0;
  const rawTarget = maxFlocksHigh * qualityScale * daylightGate;
  const targetFlockCount =
    activityFactor < 0.04
      ? 0
      : Math.max(effectiveWeather === 'storm' ? 0 : 1, Math.round(rawTarget));

  return {
    activityFactor,
    targetFlockCount,
    spawnIntervalSec: spawnIntervalSec / Math.max(0.25, 0.4 + activityFactor * 0.6),
    flightSpeedScale,
    altitudeBoost,
    flapEnergy,
  };
}

/**
 * Computes smooth 0..1 visibility/scale envelope for a flock across its finite flight duration.
 */
export function computeFlockLifecycleEnvelope(age: number, duration: number): number {
  if (age <= 0 || age >= duration || duration <= 0) return 0;
  const fadeIn = smoothstep(0, Math.min(FADE_IN_SEC, duration * 0.3), age);
  const fadeOut = smoothstep(0, Math.min(FADE_OUT_SEC, duration * 0.3), duration - age);
  return fadeIn * fadeOut;
}

/**
 * Pure deterministic procedural distant flock generator.
 * Spawns flocks 120–295m out around the rider/valley at soaring altitudes (34–86m)
 * moving across a graceful banked sky arc across the countryside horizon.
 */
export function createProceduralDistantFlock(
  seed: number,
  anchorX: number,
  anchorZ: number,
  groundHeightAt: (x: number, z: number) => number,
  profile: BirdFlockWeatherProfile,
  initialAgeFraction = 0
): DistantFlockState {
  const formations: readonly FlockFormation[] = [
    'v_formation',
    'sweeping_arc',
    'loose_murmuration',
  ];
  const formation = formations[Math.floor(hash2D(seed, 11) * formations.length) % formations.length];

  // Pick a distant bearing around the horizon, subtly weighted toward the scenic sky hemisphere
  const bearing = hash2D(seed, 17) * Math.PI * 2;
  const spawnRadius = 130 + hash2D(seed, 23) * 155;
  const startX = anchorX + Math.sin(bearing) * spawnRadius;
  const startZ = anchorZ + Math.cos(bearing) * spawnRadius;

  // Fly tangentially / obliquely across the distant countryside rather than straight away
  const sideSign = hash2D(seed, 29) > 0.5 ? 1 : -1;
  const crossAngle = (Math.PI * 0.5 + (hash2D(seed, 31) - 0.5) * 0.68) * sideSign;
  const heading = bearing + Math.PI + crossAngle;

  const baseGroundY = Math.max(0, groundHeightAt(startX, startZ));
  const altitudeAboveGround = 34 + hash2D(seed, 37) * 42 + profile.altitudeBoost;
  const startY = Math.max(26, baseGroundY + altitudeAboveGround);

  const duration = 26 + hash2D(seed, 41) * 18;
  const speed = (11.5 + hash2D(seed, 43) * 5.8) * profile.flightSpeedScale;
  const turnRate = (hash2D(seed, 47) - 0.5) * 0.032;
  const climbRate = (hash2D(seed, 53) - 0.5) * 0.24;

  const birdCount = Math.min(
    MAX_BIRDS_PER_FLOCK,
    6 + Math.floor(hash2D(seed, 59) * (MAX_BIRDS_PER_FLOCK - 5))
  );

  const birds: DistantFlockBirdState[] = [];
  for (let b = 0; b < birdCount; b++) {
    let offsetRight = 0;
    let offsetBack = 0;
    let offsetY = 0;

    if (formation === 'v_formation') {
      if (b > 0) {
        const armRank = Math.ceil(b / 2);
        const armSide = b % 2 === 1 ? 1 : -1;
        offsetRight = armSide * armRank * 3.1 + (hash2D(seed + b, 61) - 0.5) * 0.9;
        offsetBack = -armRank * 2.75 + (hash2D(seed + b, 67) - 0.5) * 0.85;
        offsetY = (hash2D(seed + b, 71) - 0.5) * 1.4;
      }
    } else if (formation === 'sweeping_arc') {
      const frac = birdCount > 1 ? b / (birdCount - 1) - 0.5 : 0;
      offsetRight = frac * 24 + (hash2D(seed + b, 61) - 0.5) * 2.2;
      offsetBack = -Math.abs(frac) * 9.5 + (hash2D(seed + b, 67) - 0.5) * 2.6;
      offsetY = Math.sin(frac * Math.PI) * 2.8 + (hash2D(seed + b, 71) - 0.5) * 1.8;
    } else {
      // Loose organic murmuration cluster
      const a = hash2D(seed + b, 61) * Math.PI * 2;
      const r = 2.0 + Math.sqrt(hash2D(seed + b, 67)) * 12.5;
      offsetRight = Math.cos(a) * r;
      offsetBack = Math.sin(a) * r * 1.15;
      offsetY = (hash2D(seed + b, 71) - 0.5) * 5.2;
    }

    birds.push({
      offsetRight,
      offsetBack,
      offsetY,
      scale: 1.45 + hash2D(seed + b, 73) * 0.65,
      flapPhase: hash2D(seed + b, 79) * Math.PI * 2,
      flapRate: 4.8 + hash2D(seed + b, 83) * 2.1,
      glidePhase: hash2D(seed + b, 89) * Math.PI * 2,
      wanderSeed: hash2D(seed + b, 97) * 100,
    });
  }

  const flock: DistantFlockState = {
    active: true,
    id: seed,
    formation,
    age: 0,
    duration,
    x: startX,
    y: startY,
    z: startZ,
    heading,
    turnRate,
    speed,
    climbRate,
    wingColorShift: hash2D(seed, 101),
    birds,
  };

  // Optional initial advance so pre-seeded flocks start smoothly mid-flight across the sky
  const advanceSec = clamp(initialAgeFraction, 0, 0.72) * duration;
  if (advanceSec > 0.01) {
    stepFlockState(flock, advanceSec, profile);
  }

  return flock;
}

/**
 * Pure integration step for a single distant bird flock.
 */
export function stepFlockState(
  flock: DistantFlockState,
  dt: number,
  profile: BirdFlockWeatherProfile
): void {
  if (!flock.active || dt <= 0) return;

  flock.age += dt;
  if (flock.age >= flock.duration) {
    flock.active = false;
    return;
  }

  // Integrate smoothly in small substeps if dt is large (e.g., initial pre-seeding)
  const steps = dt > 1.5 ? Math.ceil(dt / 0.5) : 1;
  const subDt = dt / steps;
  const speedScale = 0.75 + 0.25 * profile.flightSpeedScale;

  for (let s = 0; s < steps; s++) {
    flock.heading += flock.turnRate * subDt;
    const stepDist = flock.speed * speedScale * subDt;
    flock.x += Math.sin(flock.heading) * stepDist;
    flock.z += Math.cos(flock.heading) * stepDist;
    flock.y += flock.climbRate * subDt;
  }
}

/**
 * Builds a sleek, swept silhouette wing geometry (single wing extending along +X)
 * so distant flocks read crisply as graceful birds against the countryside sky.
 */
function createSweptBirdWingGeometry(side: 1 | -1): THREE.BufferGeometry {
  const s = side;
  // 2-segment swept wing with gentle camber and pointed primary tip
  const vertices = new Float32Array([
    // Inner wing panel (root LE, root TE, mid LE, mid TE)
    0.04 * s, 0.02, 0.14,
    0.04 * s, -0.01, -0.14,
    0.58 * s, 0.05, 0.06,
    0.58 * s, 0.01, -0.13,
    // Outer primary tip (swept slightly back)
    1.18 * s, -0.02, -0.16,
  ]);

  const indices = side === 1
    ? [
        0, 1, 2,
        2, 1, 3,
        2, 3, 4,
      ]
    : [
        0, 2, 1,
        2, 3, 1,
        2, 4, 3,
      ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a streamlined bird fuselage + tail silhouette geometry pointing along +Z.
 */
function createDistantBirdBodyGeometry(): THREE.BufferGeometry {
  const vertices = new Float32Array([
    // Beak tip (+Z)
    0, 0.0, 0.44,
    // Chest top / bottom / left / right
    0, 0.075, 0.08,
    0, -0.065, 0.08,
    0.085, 0.0, 0.08,
    -0.085, 0.0, 0.08,
    // Tail fork left / center / right (-Z)
    0.15, 0.01, -0.44,
    0, 0.0, -0.32,
    -0.15, 0.01, -0.44,
  ]);

  const indices = [
    // Nose cone
    0, 3, 1,
    0, 1, 4,
    0, 4, 2,
    0, 2, 3,
    // Rear body taper to tail base
    1, 3, 6,
    1, 6, 4,
    2, 4, 6,
    2, 6, 3,
    // Forked tail fan
    6, 3, 5,
    6, 7, 4,
    6, 5, 7,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Instantiated GPU-friendly procedural distant bird flock system.
 * Spawns and animates weather-reactive bird flocks across the distant sky using
 * 3 InstancedMeshes (bodies, left wings, right wings) with zero per-frame allocations.
 */
export function createDistantBirdFlockSystem(
  track: TrackData,
  quality: GraphicsQuality
): DistantBirdFlockSystem {
  const group = new THREE.Group();
  group.name = 'distant-bird-flocks';

  const maxFlocks = quality === 'low' ? 4 : 6;
  const maxBirds = maxFlocks * MAX_BIRDS_PER_FLOCK;
  const disposables: Array<{ dispose: () => void }> = [];

  const bodyGeo = createDistantBirdBodyGeometry();
  const leftWingGeo = createSweptBirdWingGeometry(1);
  const rightWingGeo = createSweptBirdWingGeometry(-1);

  const palette = track.biome.palette;
  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdColor),
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdWingTipColor),
    roughness: 0.74,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  disposables.push(bodyGeo, leftWingGeo, rightWingGeo, bodyMat, wingMat);

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, maxBirds);
  const leftWingInst = new THREE.InstancedMesh(leftWingGeo, wingMat, maxBirds);
  const rightWingInst = new THREE.InstancedMesh(rightWingGeo, wingMat, maxBirds);

  // Dynamically moving flocks span 600m+ across the horizon — prevent stale frustum culling
  bodyInst.frustumCulled = false;
  leftWingInst.frustumCulled = false;
  rightWingInst.frustumCulled = false;
  bodyInst.castShadow = false;
  leftWingInst.castShadow = false;
  rightWingInst.castShadow = false;
  bodyInst.count = 0;
  leftWingInst.count = 0;
  rightWingInst.count = 0;

  group.add(bodyInst, leftWingInst, rightWingInst);

  // Compute route centroid as default anchor when player focusPos is omitted
  let routeCenterX = 0;
  let routeCenterZ = 0;
  for (let i = 0; i < track.points.length; i++) {
    routeCenterX += track.points[i].x;
    routeCenterZ += track.points[i].z;
  }
  routeCenterX /= Math.max(1, track.points.length);
  routeCenterZ /= Math.max(1, track.points.length);

  const flocks: DistantFlockState[] = [];
  let nextSeed = 4001 + track.routeId.length * 137;
  let spawnCooldown = 1.6;
  let seededInitial = false;

  // Scratch transform objects (zero GC inside update)
  const _birdPos = new THREE.Vector3();
  const _birdQuat = new THREE.Quaternion();
  const _birdEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _birdScale = new THREE.Vector3();
  const _birdMat = new THREE.Matrix4();
  const _wingLocalQuat = new THREE.Quaternion();
  const _wingLocalEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const _wingLocalPos = new THREE.Vector3();
  const _wingLocalScale = new THREE.Vector3(1, 1, 1);
  const _wingLocalMat = new THREE.Matrix4();
  const _wingWorldMat = new THREE.Matrix4();

  const update = (
    elapsed: number,
    dt: number,
    atmo: AtmosphereState,
    weather?: WeatherMode,
    focusPos?: { x: number; z: number }
  ): void => {
    const profile = computeBirdFlockWeatherProfile(weather, atmo, quality);
    const anchorX = focusPos ? focusPos.x * 0.65 + routeCenterX * 0.35 : routeCenterX;
    const anchorZ = focusPos ? focusPos.z * 0.65 + routeCenterZ * 0.35 : routeCenterZ;

    // Pre-seed initial distant flocks staggered mid-flight on the very first update
    if (!seededInitial) {
      seededInitial = true;
      const initialCount = Math.min(maxFlocks, profile.targetFlockCount);
      for (let i = 0; i < initialCount; i++) {
        const frac = 0.14 + (i / Math.max(1, initialCount)) * 0.52;
        flocks.push(
          createProceduralDistantFlock(
            nextSeed++,
            anchorX,
            anchorZ,
            track.groundHeightAt,
            profile,
            frac
          )
        );
      }
    }

    // Step existing flocks and cull expired ones
    if (dt > 0) {
      for (let i = flocks.length - 1; i >= 0; i--) {
        const flock = flocks[i];
        // If weather worsens abruptly (e.g. storm/night), gently accelerate flock departure
        const effectiveDt = profile.targetFlockCount === 0 ? dt * 2.2 : dt;
        stepFlockState(flock, effectiveDt, profile);
        if (!flock.active) {
          flocks.splice(i, 1);
        }
      }

      // Dynamically spawn new distant flocks based on current weather profile
      if (flocks.length < Math.min(maxFlocks, profile.targetFlockCount)) {
        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          flocks.push(
            createProceduralDistantFlock(
              nextSeed++,
              anchorX,
              anchorZ,
              track.groundHeightAt,
              profile,
              0
            )
          );
          const jitter = 0.72 + hash2D(nextSeed, 151) * 0.56;
          spawnCooldown = profile.spawnIntervalSec * jitter;
        }
      } else {
        spawnCooldown = Math.min(spawnCooldown, profile.spawnIntervalSec * 0.65);
      }
    }

    // Write instanced transforms for every bird across active distant flocks
    let instIdx = 0;
    for (let f = 0; f < flocks.length; f++) {
      const flock = flocks[f];
      if (!flock.active) continue;

      const env = computeFlockLifecycleEnvelope(flock.age, flock.duration);
      if (env <= 0.005) continue;

      const fwdX = Math.sin(flock.heading);
      const fwdZ = Math.cos(flock.heading);
      // Right vector in Three.js Y-up coordinate system (forward x up)
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const bankRoll = clamp(-flock.turnRate * 11.5, -0.34, 0.34);
      const pitch = clamp(-flock.climbRate * 0.08, -0.14, 0.14);

      for (let b = 0; b < flock.birds.length; b++) {
        if (instIdx >= maxBirds) break;
        const bird = flock.birds[b];

        // Gentle organic murmuration breathing & individual offset sway
        const swayRight = Math.sin(elapsed * 0.55 + bird.wanderSeed) * 1.15;
        const swayBack = Math.cos(elapsed * 0.42 + bird.wanderSeed * 1.3) * 0.9;
        const swayY = Math.sin(elapsed * 0.78 + bird.wanderSeed * 0.7) * 0.95;

        const rOff = bird.offsetRight + swayRight;
        const bOff = bird.offsetBack + swayBack;

        const bx = flock.x + rightX * rOff + fwdX * bOff;
        const bz = flock.z + rightZ * rOff + fwdZ * bOff;
        const by = flock.y + bird.offsetY + swayY;

        const birdScale = bird.scale * env;
        const yawJitter = Math.sin(elapsed * 0.6 + bird.wanderSeed) * 0.05;

        _birdPos.set(bx, by, bz);
        _birdEuler.set(pitch, flock.heading + yawJitter, bankRoll);
        _birdQuat.setFromEuler(_birdEuler);
        _birdScale.setScalar(birdScale);
        _birdMat.compose(_birdPos, _birdQuat, _birdScale);
        bodyInst.setMatrixAt(instIdx, _birdMat);

        // Alternate rhythmic wingbeats and level soaring glides
        const glideWave = Math.sin(elapsed * 0.62 + bird.glidePhase);
        const flapAmp = (glideWave > -0.22 ? 0.56 : 0.08) * profile.flapEnergy;
        const flapAngle =
          Math.sin(elapsed * bird.flapRate * profile.flapEnergy + bird.flapPhase) * flapAmp + 0.05;

        // Left wing (+X side)
        _wingLocalPos.set(0.03, 0.01, 0.02);
        _wingLocalEuler.set(0, 0, flapAngle);
        _wingLocalQuat.setFromEuler(_wingLocalEuler);
        _wingLocalMat.compose(_wingLocalPos, _wingLocalQuat, _wingLocalScale);
        _wingWorldMat.multiplyMatrices(_birdMat, _wingLocalMat);
        leftWingInst.setMatrixAt(instIdx, _wingWorldMat);

        // Right wing (-X side)
        _wingLocalPos.set(-0.03, 0.01, 0.02);
        _wingLocalEuler.set(0, 0, -flapAngle);
        _wingLocalQuat.setFromEuler(_wingLocalEuler);
        _wingLocalMat.compose(_wingLocalPos, _wingLocalQuat, _wingLocalScale);
        _wingWorldMat.multiplyMatrices(_birdMat, _wingLocalMat);
        rightWingInst.setMatrixAt(instIdx, _wingWorldMat);

        instIdx++;
      }
    }

    bodyInst.count = instIdx;
    leftWingInst.count = instIdx;
    rightWingInst.count = instIdx;
    if (instIdx > 0) {
      bodyInst.instanceMatrix.needsUpdate = true;
      leftWingInst.instanceMatrix.needsUpdate = true;
      rightWingInst.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    update,
    getActiveFlockCount: () => flocks.length,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
