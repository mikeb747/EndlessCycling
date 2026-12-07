import type { CameraMode } from './types';

export interface CameraModeOption {
  id: CameraMode;
  label: string;
  description: string;
}

export const CAMERA_MODE_OPTIONS: readonly CameraModeOption[] = [
  { id: 'cockpit', label: 'Rider', description: 'First-person handlebars' },
  { id: 'knees', label: 'Knees', description: 'Rider view with pedaling knees' },
  { id: 'hood', label: 'Shoulder', description: 'Over-the-shoulder view' },
  { id: 'chase', label: 'Chase', description: 'Follow behind cyclist' },
  { id: 'showcase', label: 'Showcase', description: 'Title screen scenic orbit' },
  { id: 'orbit', label: 'Free Orbit', description: 'Mouse drag & scroll zoom' },
] as const;

export const CAMERA_SEQUENCE: readonly CameraMode[] = CAMERA_MODE_OPTIONS.map((o) => o.id);

export function getCameraModeLabel(mode: CameraMode): string {
  const found = CAMERA_MODE_OPTIONS.find((o) => o.id === mode);
  return found ? found.label : 'Rider';
}

export interface CameraPose {
  posX: number;
  posY: number;
  posZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

/**
 * Pure deterministic scenic flyover camera used both on the Title Screen
 * and in-game when the player selects the "Showcase" camera mode.
 * Smoothly orbits around the cyclist while remaining strictly upright and safely above terrain.
 */
export function computeShowcaseCameraPose(
  vehicleX: number,
  vehicleY: number,
  vehicleZ: number,
  heading: number,
  elapsedSeconds: number,
  groundHeightAt?: (x: number, z: number) => number
): CameraPose {
  const fwdX = Math.sin(heading);
  const fwdZ = Math.cos(heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const orbitAngle = 0.44 + elapsedSeconds * 0.24;
  const alongRoad = -Math.cos(orbitAngle) * 5.2;
  const acrossRoad = Math.sin(orbitAngle) * 3.15;
  const bobY = Math.sin(elapsedSeconds * 0.42) * 0.26;

  const posX = vehicleX + fwdX * alongRoad + rightX * acrossRoad;
  let posY = vehicleY + 2.25 + bobY;
  const posZ = vehicleZ + fwdZ * alongRoad + rightZ * acrossRoad;

  if (groundHeightAt) {
    const terrainFloor = groundHeightAt(posX, posZ) + 0.65;
    if (Number.isFinite(terrainFloor) && posY < terrainFloor) {
      posY = terrainFloor;
    }
  }

  const behindBlend = Math.max(0, Math.cos(orbitAngle));
  const lookAhead = 1.6 + behindBlend * behindBlend * 17.5;
  const lookSide = Math.sin(orbitAngle) * 0.22;
  const lookHeight = 1.26 + behindBlend * 0.28;

  return {
    posX,
    posY,
    posZ,
    lookX: vehicleX + fwdX * lookAhead + rightX * lookSide,
    lookY: vehicleY + lookHeight,
    lookZ: vehicleZ + fwdZ * lookAhead + rightZ * lookSide,
  };
}

/**
 * Pure deterministic Chase camera pose directly behind the cyclist, clamped safely above terrain
 * so steep crests or roadside banks can never clip into the viewport.
 */
export function computeChaseCameraPose(
  vehicleX: number,
  vehicleY: number,
  vehicleZ: number,
  heading: number,
  shakeX = 0,
  shakeY = 0,
  groundHeightAt?: (x: number, z: number) => number
): CameraPose {
  const fwdX = Math.sin(heading);
  const fwdZ = Math.cos(heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const chaseDist = 3.85;
  const chaseHeight = 1.95;

  const posX = vehicleX - fwdX * chaseDist + rightX * shakeX;
  let posY = vehicleY + chaseHeight + shakeY;
  const posZ = vehicleZ - fwdZ * chaseDist + rightZ * shakeX;

  if (groundHeightAt) {
    const terrainFloor = groundHeightAt(posX, posZ) + 0.55;
    if (Number.isFinite(terrainFloor) && posY < terrainFloor) {
      posY = terrainFloor;
    }
  }

  return {
    posX,
    posY,
    posZ,
    lookX: vehicleX + fwdX * 12,
    lookY: vehicleY + 1.15,
    lookZ: vehicleZ + fwdZ * 12,
  };
}

export const MIN_ORBIT_PITCH = 0.06; // ~3.4° low dramatic road-level angle
export const MAX_ORBIT_PITCH = 1.32; // ~75.6° high overhead bird's-eye angle
export const MIN_ORBIT_DISTANCE = 1.45; // Close-up bike & rider inspection
export const MAX_ORBIT_DISTANCE = 14.0; // Wide scenic valley overview
export const DEFAULT_ORBIT_YAW = 0.52; // Hero 3/4 rear-right angle
export const DEFAULT_ORBIT_PITCH = 0.28; // Slight elevated framing
export const DEFAULT_ORBIT_DISTANCE = 4.2; // Comfortable full-rider framing

export interface OrbitCameraState {
  /** Current smoothed azimuth offset (rad) relative to bike heading (0 = directly behind) */
  yaw: number;
  /** Current smoothed vertical elevation angle (rad) */
  pitch: number;
  /** Current smoothed radial distance from cyclist center (m) */
  distance: number;
  /** Target azimuth offset (rad) driven by mouse/touch drag */
  targetYaw: number;
  /** Target elevation angle (rad) driven by mouse/touch drag */
  targetPitch: number;
  /** Target radial distance (m) driven by scroll wheel / pinch */
  targetDistance: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createDefaultOrbitCameraState(): OrbitCameraState {
  return {
    yaw: DEFAULT_ORBIT_YAW,
    pitch: DEFAULT_ORBIT_PITCH,
    distance: DEFAULT_ORBIT_DISTANCE,
    targetYaw: DEFAULT_ORBIT_YAW,
    targetPitch: DEFAULT_ORBIT_PITCH,
    targetDistance: DEFAULT_ORBIT_DISTANCE,
  };
}

/**
 * Applies mouse or touch drag pixel deltas to the Free Orbit camera targets.
 * Dragging right orbits clockwise around the cyclist; dragging down raises pitch.
 */
export function applyOrbitPointerDrag(
  state: OrbitCameraState,
  deltaX: number,
  deltaY: number,
  yawSensitivity = 0.0068,
  pitchSensitivity = 0.0056
): OrbitCameraState {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return state;
  return {
    ...state,
    targetYaw: state.targetYaw - deltaX * yawSensitivity,
    targetPitch: clamp(
      state.targetPitch + deltaY * pitchSensitivity,
      MIN_ORBIT_PITCH,
      MAX_ORBIT_PITCH
    ),
  };
}

/**
 * Applies scroll wheel deltaY (positive = zoom out, negative = zoom in) with
 * multiplicative scaling so close-up and wide zooms feel equally responsive.
 */
export function applyOrbitWheelZoom(
  state: OrbitCameraState,
  deltaY: number,
  zoomSensitivity = 0.00125
): OrbitCameraState {
  if (!Number.isFinite(deltaY) || deltaY === 0) return state;
  const clampedDelta = clamp(deltaY, -600, 600);
  const nextDistance = clamp(
    state.targetDistance * Math.exp(clampedDelta * zoomSensitivity),
    MIN_ORBIT_DISTANCE,
    MAX_ORBIT_DISTANCE
  );
  return {
    ...state,
    targetDistance: nextDistance,
  };
}

/**
 * Applies a two-finger pinch ratio (>1 zooms in, <1 zooms out) to the Free Orbit distance.
 */
export function applyOrbitPinchZoom(
  state: OrbitCameraState,
  scaleRatio: number
): OrbitCameraState {
  if (!Number.isFinite(scaleRatio) || scaleRatio <= 0) return state;
  const nextDistance = clamp(
    state.targetDistance / scaleRatio,
    MIN_ORBIT_DISTANCE,
    MAX_ORBIT_DISTANCE
  );
  return {
    ...state,
    targetDistance: nextDistance,
  };
}

/**
 * Exponentially damps current orbit coordinates toward their interactive targets.
 */
export function stepOrbitCameraState(
  state: OrbitCameraState,
  dt: number,
  dampLambda = 14
): OrbitCameraState {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const k = 1 - Math.exp(-dampLambda * safeDt);
  return {
    ...state,
    yaw: state.yaw + (state.targetYaw - state.yaw) * k,
    pitch: state.pitch + (state.targetPitch - state.pitch) * k,
    distance: state.distance + (state.targetDistance - state.distance) * k,
  };
}

/**
 * Computes world-space camera position & look-at target for the interactive Free Orbit camera,
 * clamping height cleanly above terrain so steep hillsides never clip the viewport.
 */
export function computeOrbitCameraPose(
  vehicleX: number,
  vehicleY: number,
  vehicleZ: number,
  heading: number,
  orbit: OrbitCameraState,
  groundHeightAt?: (x: number, z: number) => number
): CameraPose {
  const lookX = vehicleX;
  const lookY = vehicleY + 1.05;
  const lookZ = vehicleZ;

  // yaw = 0 places the camera directly behind the cyclist (-forward).
  // Rotating yaw orbits cleanly 360° around the cyclist relative to bike heading.
  const worldAzimuth = heading + Math.PI + orbit.yaw;
  const horizRadius = Math.cos(orbit.pitch) * orbit.distance;
  const vertOffset = Math.sin(orbit.pitch) * orbit.distance;

  const posX = lookX + Math.sin(worldAzimuth) * horizRadius;
  const posZ = lookZ + Math.cos(worldAzimuth) * horizRadius;
  let posY = lookY + vertOffset;

  const terrainFloor = groundHeightAt ? groundHeightAt(posX, posZ) + 0.35 : vehicleY + 0.25;
  const minY = Math.max(terrainFloor, vehicleY + 0.25);
  if (posY < minY) {
    posY = minY;
  }

  return {
    posX,
    posY,
    posZ,
    lookX,
    lookY,
    lookZ,
  };
}

// ---------------------------------------------------------------------------
// Free-Fly World Camera (Key '3'): fly freely anywhere around the 3D world
// ---------------------------------------------------------------------------

export interface FreeCamState {
  x: number;
  y: number;
  z: number;
  /** World azimuth in radians (0 = +Z, +PI/2 = +X) */
  yaw: number;
  /** Vertical look pitch in radians (-1.42 .. +1.42) */
  pitch: number;
  targetYaw: number;
  targetPitch: number;
  /** Base flight speed in meters per second */
  speed: number;
}

export interface FreeCamMoveInput {
  /** +1 = forward (W / Up), -1 = backward (S / Down) */
  forward: number;
  /** +1 = strafe right (D / Right), -1 = strafe left (A / Left) */
  right: number;
  /** +1 = ascend (Space / E), -1 = descend (Q / C / Ctrl) */
  up: number;
  /** True while Shift is held for fast scenic cruise */
  boost: boolean;
}

export const FREE_CAM_MIN_SPEED = 4;
export const FREE_CAM_MAX_SPEED = 140;
export const FREE_CAM_DEFAULT_SPEED = 24;
export const FREE_CAM_MAX_PITCH = 1.42;

/**
 * Initializes Free Cam seamlessly from the current rendered world camera position & look vector.
 */
export function createFreeCamStateFromPose(
  posX: number,
  posY: number,
  posZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  speed = FREE_CAM_DEFAULT_SPEED
): FreeCamState {
  const len = Math.hypot(dirX, dirY, dirZ) || 1;
  const nx = dirX / len;
  const ny = clamp(dirY / len, -0.985, 0.985);
  const nz = dirZ / len;
  const yaw = Math.atan2(nx, nz);
  const pitch = clamp(Math.asin(ny), -FREE_CAM_MAX_PITCH, FREE_CAM_MAX_PITCH);

  return {
    x: posX,
    y: posY,
    z: posZ,
    yaw,
    pitch,
    targetYaw: yaw,
    targetPitch: pitch,
    speed: clamp(speed, FREE_CAM_MIN_SPEED, FREE_CAM_MAX_SPEED),
  };
}

/**
 * Applies pointer drag deltas (CSS pixels) to smoothly look around in Free Cam.
 */
export function applyFreeCamPointerDrag(
  state: FreeCamState,
  deltaX: number,
  deltaY: number
): FreeCamState {
  const yawSens = 0.0045;
  const pitchSens = 0.0042;
  return {
    ...state,
    targetYaw: state.targetYaw - deltaX * yawSens,
    targetPitch: clamp(
      state.targetPitch - deltaY * pitchSens,
      -FREE_CAM_MAX_PITCH,
      FREE_CAM_MAX_PITCH
    ),
  };
}

/**
 * Adjusts Free Cam flight speed via mouse scroll wheel (scroll up = faster, scroll down = slower).
 */
export function applyFreeCamWheelSpeed(
  state: FreeCamState,
  deltaY: number
): FreeCamState {
  const step = Math.sign(deltaY) * Math.min(1, Math.abs(deltaY) / 100);
  const factor = Math.pow(0.86, step);
  return {
    ...state,
    speed: clamp(state.speed * factor, FREE_CAM_MIN_SPEED, FREE_CAM_MAX_SPEED),
  };
}

/**
 * Steps Free Cam smoothly through the 3D world with terrain-floor protection.
 */
export function stepFreeCamState(
  state: FreeCamState,
  move: FreeCamMoveInput,
  dt: number,
  groundHeightAt?: (x: number, z: number) => number
): FreeCamState {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const lookK = 1 - Math.exp(-18 * safeDt);
  const yaw = state.yaw + (state.targetYaw - state.yaw) * lookK;
  const pitch = state.pitch + (state.targetPitch - state.pitch) * lookK;

  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  // Full 3D look forward vector
  const fwdX = sinYaw * cosPitch;
  const fwdY = sinPitch;
  const fwdZ = cosYaw * cosPitch;

  // Screen-right horizontal vector in Three.js RH coordinates: forwardXZ × +Y = (-cosYaw, 0, sinYaw)
  const rightX = -cosYaw;
  const rightZ = sinYaw;

  let vx = fwdX * move.forward + rightX * move.right;
  let vy = fwdY * move.forward + move.up;
  let vz = fwdZ * move.forward + rightZ * move.right;

  const mag = Math.hypot(vx, vy, vz);
  if (mag > 1) {
    vx /= mag;
    vy /= mag;
    vz /= mag;
  }

  const effectiveSpeed = state.speed * (move.boost ? 2.25 : 1.0);
  const nextX = state.x + vx * effectiveSpeed * safeDt;
  const nextZ = state.z + vz * effectiveSpeed * safeDt;
  let nextY = state.y + vy * effectiveSpeed * safeDt;

  if (groundHeightAt) {
    const floor = groundHeightAt(nextX, nextZ) + 0.55;
    if (Number.isFinite(floor) && nextY < floor) {
      nextY = floor;
    }
  }
  nextY = Math.min(nextY, 480);

  return {
    ...state,
    x: nextX,
    y: nextY,
    z: nextZ,
    yaw,
    pitch,
  };
}

/**
 * Computes Three.js world position & look-at target for Free Cam.
 */
export function computeFreeCamPose(state: FreeCamState): CameraPose {
  const cosPitch = Math.cos(state.pitch);
  const sinPitch = Math.sin(state.pitch);
  const sinYaw = Math.sin(state.yaw);
  const cosYaw = Math.cos(state.yaw);

  const lookDist = 20;
  return {
    posX: state.x,
    posY: state.y,
    posZ: state.z,
    lookX: state.x + sinYaw * cosPitch * lookDist,
    lookY: state.y + sinPitch * lookDist,
    lookZ: state.z + cosYaw * cosPitch * lookDist,
  };
}

