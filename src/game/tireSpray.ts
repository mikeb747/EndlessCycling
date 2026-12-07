import * as THREE from 'three';
import type { AtmosphereState, RouteId, WeatherMode } from './types';

export type TireSprayMode = 'none' | 'water' | 'dirt' | 'mud' | 'snow';

export interface TireSprayProfileInput {
  speedMs: number;
  weather: WeatherMode;
  roadWetness: number;
  rainIntensity: number;
  onRoad: boolean;
  distanceFromRoadCenter: number;
  daylightFactor?: number;
  routeId?: RouteId;
}

export interface TireSprayColorRgb {
  r: number;
  g: number;
  b: number;
}

export interface TireSprayProfile {
  mode: TireSprayMode;
  /** Overall normalized spray intensity in [0, 1] */
  intensity: number;
  /** Droplet / grit particles emitted per second (combined rear + front) */
  dropletRate: number;
  /** Soft volumetric mist / dust puffs emitted per second */
  mistRate: number;
  /** Upward + backward launch speed scale (m/s) */
  launchSpeed: number;
  /** Lateral spray cone spread (m/s) */
  spread: number;
  /** Base droplet particle scale */
  dropletScale: number;
  /** Base mist / dust puff scale */
  mistScale: number;
  /** Peak alpha of mist / dust puffs */
  mistOpacity: number;
  /** Droplet linear/sRGB tint */
  dropletColor: TireSprayColorRgb;
  /** Mist/dust linear/sRGB tint */
  mistColor: TireSprayColorRgb;
  /** Specular glint factor (1 for water, 0.35 for mud, 0 for dry dirt) */
  wetSheen: number;
}

const ROAD_ASPHALT_HALF_WIDTH = 3.35;
const DIRT_SHOULDER_OUTER_EDGE = 4.65;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure deterministic calculation of tire spray behavior (water, dirt, or mud)
 * scaled continuously by vehicle speed, road/shoulder/off-road surface, and weather condition.
 */
export function computeTireSprayProfile(input: TireSprayProfileInput): TireSprayProfile {
  const absSpeed = Math.abs(input.speedMs);
  const daylight = clamp(input.daylightFactor ?? 1.0, 0, 1);

  // Below ~3.2 km/h (0.9 m/s) tires roll too slowly to kick up visible spray
  const speedNorm = clamp((absSpeed - 0.9) / 14.0, 0, 1);
  if (speedNorm <= 0.001) {
    return {
      mode: 'none',
      intensity: 0,
      dropletRate: 0,
      mistRate: 0,
      launchSpeed: 0,
      spread: 0,
      dropletScale: 0,
      mistScale: 0,
      mistOpacity: 0,
      dropletColor: { r: 0.85, g: 0.9, b: 0.95 },
      mistColor: { r: 0.85, g: 0.9, b: 0.95 },
      wetSheen: 0,
    };
  }

  const speedCurve = Math.pow(speedNorm, 1.15);
  const dist = Math.abs(input.distanceFromRoadCenter);
  const isDirtShoulder = dist >= ROAD_ASPHALT_HALF_WIDTH && dist <= DIRT_SHOULDER_OUTER_EDGE;
  const isOffRoad = !input.onRoad || dist > DIRT_SHOULDER_OUTER_EDGE;
  const isLooseGround = isDirtShoulder || isOffRoad;

  const wetness = clamp(
    Math.max(
      input.roadWetness,
      input.rainIntensity,
      input.weather === 'storm' ? 1.0 : input.weather === 'rain' ? 0.88 : input.weather === 'fog' ? 0.28 : 0
    ),
    0,
    1
  );
  const isWet = wetness >= 0.16;

  // Ambient brightness multiplier keeps spray readable at night/dusk without glowing unnaturally
  const lightLift = lerp(0.38, 1.0, daylight);

  // 0. Alpine Winter route -> crisp white powder snow & frosty slush spray along verges or damp winter tarmac
  if (input.routeId === 'winter') {
    const nearFrostEdge = dist >= ROAD_ASPHALT_HALF_WIDTH - 0.55;
    if (isLooseGround || nearFrostEdge || isWet) {
      const snowBoost = isOffRoad ? 1.0 : isDirtShoulder ? 0.92 : nearFrostEdge ? 0.68 : 0.52 + wetness * 0.42;
      const intensity = clamp(speedCurve * snowBoost, 0, 1);
      const snowLightLift = lerp(0.56, 1.0, daylight);
      return {
        mode: 'snow',
        intensity,
        dropletRate: lerp(24, 155, intensity),
        mistRate: lerp(14, 52, intensity),
        launchSpeed: lerp(1.35, 4.9, speedNorm) * (0.82 + snowBoost * 0.22),
        spread: lerp(0.32, 0.96, intensity),
        dropletScale: lerp(0.82, 1.42, intensity),
        mistScale: lerp(0.28, 0.66, intensity),
        mistOpacity: lerp(0.2, 0.48, intensity),
        dropletColor: {
          r: 0.92 * snowLightLift,
          g: 0.96 * snowLightLift,
          b: 1.0 * snowLightLift,
        },
        mistColor: {
          r: 0.88 * snowLightLift,
          g: 0.94 * snowLightLift,
          b: 1.0 * snowLightLift,
        },
        wetSheen: 0.48,
      };
    }
  }

  // 1. Wet off-road / wet dirt shoulder -> muddy slurry + earthy water spray
  if (isLooseGround && isWet) {
    const weatherMult =
      input.weather === 'storm'
        ? 1.0
        : input.weather === 'rain'
          ? 0.86
          : clamp(0.45 + wetness * 0.5, 0.35, 0.85);
    const surfaceBoost = isOffRoad ? 1.0 : 0.88;
    const intensity = clamp(speedCurve * weatherMult * surfaceBoost, 0, 1);

    return {
      mode: 'mud',
      intensity,
      dropletRate: lerp(26, 150, intensity),
      mistRate: lerp(10, 42, intensity),
      launchSpeed: lerp(1.4, 5.2, speedNorm) * (0.78 + weatherMult * 0.26),
      spread: lerp(0.32, 0.92, intensity),
      dropletScale: lerp(0.85, 1.45, intensity),
      mistScale: lerp(0.24, 0.56, intensity),
      mistOpacity: lerp(0.18, 0.44, intensity),
      dropletColor: {
        r: 0.36 * lightLift,
        g: 0.27 * lightLift,
        b: 0.18 * lightLift,
      },
      mistColor: {
        r: 0.52 * lightLift,
        g: 0.44 * lightLift,
        b: 0.36 * lightLift,
      },
      wetSheen: 0.42,
    };
  }

  // 2. Dry dirt shoulder or dry off-road grass/verge -> dry dirt grit + dusty ochre plume
  if (isLooseGround) {
    const weatherDryMult =
      input.weather === 'sunny' ? 1.0 : input.weather === 'clear' ? 0.92 : 0.82;
    const surfaceBoost = isOffRoad ? 0.96 : 0.84;
    const intensity = clamp(speedCurve * weatherDryMult * surfaceBoost, 0, 1);

    return {
      mode: 'dirt',
      intensity,
      dropletRate: lerp(22, 128, intensity),
      mistRate: lerp(12, 46, intensity),
      launchSpeed: lerp(1.25, 4.4, speedNorm),
      spread: lerp(0.34, 0.98, intensity),
      dropletScale: lerp(0.8, 1.35, intensity),
      mistScale: lerp(0.28, 0.68, intensity),
      mistOpacity: lerp(0.16, 0.42, intensity),
      dropletColor: {
        r: 0.49 * lightLift,
        g: 0.37 * lightLift,
        b: 0.23 * lightLift,
      },
      mistColor: {
        r: 0.72 * lightLift,
        g: 0.61 * lightLift,
        b: 0.45 * lightLift,
      },
      wetSheen: 0.0,
    };
  }

  // 3. Wet tarmac (rain, storm, or damp fog) -> cool sparkling water spray + mist rooster tail
  if (isWet) {
    const weatherMult =
      input.weather === 'storm'
        ? 1.0
        : input.weather === 'rain'
          ? 0.84
          : input.weather === 'fog'
            ? 0.38
            : clamp(wetness * 0.85, 0.2, 0.9);
    const intensity = clamp(speedCurve * weatherMult, 0, 1);

    // Water mist catches bike light & sky reflection cleanly even at night
    const waterLightLift = lerp(0.52, 1.0, daylight);
    return {
      mode: 'water',
      intensity,
      dropletRate: lerp(24, 165, intensity),
      mistRate: lerp(10, 44, intensity),
      launchSpeed: lerp(1.5, 5.8, speedNorm) * (0.75 + weatherMult * 0.3),
      spread: lerp(0.24, 0.78, intensity),
      dropletScale: lerp(0.75, 1.32, intensity),
      mistScale: lerp(0.22, 0.58, intensity),
      mistOpacity: lerp(0.15, 0.44, intensity),
      dropletColor: {
        r: 0.84 * waterLightLift,
        g: 0.91 * waterLightLift,
        b: 0.98 * waterLightLift,
      },
      mistColor: {
        r: 0.82 * waterLightLift,
        g: 0.88 * waterLightLift,
        b: 0.95 * waterLightLift,
      },
      wetSheen: 1.0,
    };
  }

  // 4. Dry clean tarmac -> no water or dirt spray
  return {
    mode: 'none',
    intensity: 0,
    dropletRate: 0,
    mistRate: 0,
    launchSpeed: 0,
    spread: 0,
    dropletScale: 0,
    mistScale: 0,
    mistOpacity: 0,
    dropletColor: { r: 0.85, g: 0.9, b: 0.95 },
    mistColor: { r: 0.85, g: 0.9, b: 0.95 },
    wetSheen: 0,
  };
}

export interface TireSprayUpdateParams {
  dt: number;
  vehicleX: number;
  vehicleY: number;
  vehicleZ: number;
  heading: number;
  speedMs: number;
  steerAngle: number;
  onRoad: boolean;
  distanceFromRoadCenter: number;
  weather: WeatherMode;
  atmo: AtmosphereState;
  cameraQuaternion: THREE.Quaternion;
  active: boolean;
  routeId?: RouteId;
}

export interface TireSpraySystem {
  group: THREE.Group;
  setEnabled: (enabled: boolean) => void;
  reset: () => void;
  update: (params: TireSprayUpdateParams) => void;
  dispose: () => void;
}

const MAX_DROPLETS = 260;
const MAX_MIST_PUFFS = 110;

// Bicycle tire contact points in vehicle local space (+Z forward, +Y up, +X left)
const REAR_TIRE_Z = -0.62;
const FRONT_TIRE_Z = 0.52;

const DROPLET_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSheen;
  varying float vAlpha;
  varying float vSheen;
  varying vec3 vColor;
  varying vec3 vNormalView;

  void main() {
    vAlpha = aAlpha;
    vSheen = aSheen;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.85, 0.9, 0.96);
    #endif
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const DROPLET_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vSheen;
  varying vec3 vColor;
  varying vec3 vNormalView;

  void main() {
    if (vAlpha <= 0.004) discard;
    // Soft directional rim & sky highlight so water droplets sparkle while dirt stays matte
    float upLight = clamp(vNormalView.y * 0.5 + 0.65, 0.35, 1.15);
    float rim = pow(1.0 - abs(vNormalView.z), 2.0) * vSheen * 0.45;
    vec3 col = vColor * upLight + vec3(rim);
    gl_FragColor = vec4(col, clamp(vAlpha, 0.0, 0.92));
  }
`;

const MIST_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSpin;
  varying float vAlpha;
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.82, 0.88, 0.94);
    #endif
    // Rotate UVs around puff center for organic billowing variety
    vec2 centered = uv - 0.5;
    float c = cos(aSpin);
    float s = sin(aSpin);
    vUv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;

    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MIST_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    if (vAlpha <= 0.003) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 >= 1.0) discard;

    // Multi-lobe soft wispy puff profile (never a sharp circle or square quad)
    float angle = atan(p.y, p.x);
    float wisp = 0.84 + 0.10 * sin(angle * 3.0 + 0.7) + 0.06 * cos(angle * 5.0 - 1.2);
    float radial = clamp(1.0 - sqrt(r2) / wisp, 0.0, 1.0);
    float softMask = radial * radial * (3.0 - 2.0 * radial);

    float alpha = softMask * vAlpha;
    if (alpha <= 0.003) discard;
    // Slight vertical gradient so puff crown catches sky light softly
    float crown = 0.90 + 0.14 * vUv.y;
    gl_FragColor = vec4(vColor * crown, alpha);
  }
`;

/**
 * Pooled, zero-GC 3D Tire Water, Dirt & Mud Spray Particle System.
 * Renders ballistic elongated spray droplets/grit + soft expanding mist/dust plumes
 * behind the rear (primary) and front (secondary) bicycle tires.
 */
export function createTireSpraySystem(): TireSpraySystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  let enabled = true;
  let dropletSpawnAccum = 0;
  let mistSpawnAccum = 0;
  let dropletCursor = 0;
  let mistCursor = 0;

  // Deterministic lightweight LCG PRNG (fast, zero allocations)
  let rngState = 0x51a7c3d1;
  function rand(): number {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  // --- Layer 1: Ballistic Droplets & Grit InstancedMesh ---
  const dropletGeo = new THREE.SphereGeometry(0.022, 6, 5);
  const dropletAlphas = new Float32Array(MAX_DROPLETS);
  const dropletSheens = new Float32Array(MAX_DROPLETS);
  const dropletAlphaAttr = new THREE.InstancedBufferAttribute(dropletAlphas, 1);
  const dropletSheenAttr = new THREE.InstancedBufferAttribute(dropletSheens, 1);
  dropletAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  dropletSheenAttr.setUsage(THREE.DynamicDrawUsage);
  dropletGeo.setAttribute('aAlpha', dropletAlphaAttr);
  dropletGeo.setAttribute('aSheen', dropletSheenAttr);

  const dropletMat = new THREE.ShaderMaterial({
    vertexShader: DROPLET_VERT,
    fragmentShader: DROPLET_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });

  const dropletMesh = new THREE.InstancedMesh(dropletGeo, dropletMat, MAX_DROPLETS);
  dropletMesh.frustumCulled = false;
  dropletMesh.renderOrder = 4;
  group.add(dropletMesh);
  disposables.push(dropletGeo, dropletMat);

  // Flat SoA particle buffers for droplets
  const dActive = new Uint8Array(MAX_DROPLETS);
  const dPos = new Float32Array(MAX_DROPLETS * 3);
  const dVel = new Float32Array(MAX_DROPLETS * 3);
  const dAge = new Float32Array(MAX_DROPLETS);
  const dMaxAge = new Float32Array(MAX_DROPLETS);
  const dSize = new Float32Array(MAX_DROPLETS);
  const dDrag = new Float32Array(MAX_DROPLETS);
  const dFloorY = new Float32Array(MAX_DROPLETS);

  // --- Layer 2: Soft Volumetric Mist & Dust Plume Billboards ---
  const mistGeo = new THREE.PlaneGeometry(1, 1);
  const mistAlphas = new Float32Array(MAX_MIST_PUFFS);
  const mistSpins = new Float32Array(MAX_MIST_PUFFS);
  const mistAlphaAttr = new THREE.InstancedBufferAttribute(mistAlphas, 1);
  const mistSpinAttr = new THREE.InstancedBufferAttribute(mistSpins, 1);
  mistAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  mistSpinAttr.setUsage(THREE.DynamicDrawUsage);
  mistGeo.setAttribute('aAlpha', mistAlphaAttr);
  mistGeo.setAttribute('aSpin', mistSpinAttr);

  const mistMat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });

  const mistMesh = new THREE.InstancedMesh(mistGeo, mistMat, MAX_MIST_PUFFS);
  mistMesh.frustumCulled = false;
  mistMesh.renderOrder = 3;
  group.add(mistMesh);
  disposables.push(mistGeo, mistMat);

  // Flat SoA particle buffers for mist/dust puffs
  const mActive = new Uint8Array(MAX_MIST_PUFFS);
  const mPos = new Float32Array(MAX_MIST_PUFFS * 3);
  const mVel = new Float32Array(MAX_MIST_PUFFS * 3);
  const mAge = new Float32Array(MAX_MIST_PUFFS);
  const mMaxAge = new Float32Array(MAX_MIST_PUFFS);
  const mStartSize = new Float32Array(MAX_MIST_PUFFS);
  const mEndSize = new Float32Array(MAX_MIST_PUFFS);
  const mPeakAlpha = new Float32Array(MAX_MIST_PUFFS);
  const mSpinVel = new Float32Array(MAX_MIST_PUFFS);

  // Pre-allocated scratch math (zero GC per frame)
  const _pos = new THREE.Vector3();
  const _scale = new THREE.Vector3();
  const _velDir = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _mat = new THREE.Matrix4();
  const _color = new THREE.Color();
  const _upY = new THREE.Vector3(0, 1, 0);
  const _hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

  function initializeHiddenPools() {
    _color.setRGB(0.85, 0.9, 0.95);
    for (let i = 0; i < MAX_DROPLETS; i++) {
      dActive[i] = 0;
      dropletAlphas[i] = 0;
      dropletSheens[i] = 0;
      dropletMesh.setMatrixAt(i, _hiddenMat);
      dropletMesh.setColorAt(i, _color);
    }
    dropletMesh.instanceMatrix.needsUpdate = true;
    if (dropletMesh.instanceColor) dropletMesh.instanceColor.needsUpdate = true;
    dropletAlphaAttr.needsUpdate = true;
    dropletSheenAttr.needsUpdate = true;

    for (let i = 0; i < MAX_MIST_PUFFS; i++) {
      mActive[i] = 0;
      mistAlphas[i] = 0;
      mistSpins[i] = 0;
      mistMesh.setMatrixAt(i, _hiddenMat);
      mistMesh.setColorAt(i, _color);
    }
    mistMesh.instanceMatrix.needsUpdate = true;
    if (mistMesh.instanceColor) mistMesh.instanceColor.needsUpdate = true;
    mistAlphaAttr.needsUpdate = true;
    mistSpinAttr.needsUpdate = true;
  }

  initializeHiddenPools();

  function spawnDroplet(
    profile: TireSprayProfile,
    params: TireSprayUpdateParams,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number,
    isRear: boolean
  ) {
    const idx = dropletCursor;
    dropletCursor = (dropletCursor + 1) % MAX_DROPLETS;

    const dirSign = params.speedMs >= 0 ? 1 : -1;
    const wheelZ = isRear ? REAR_TIRE_Z : FRONT_TIRE_Z;
    // Kick from behind the contact patch along the tire's lower-back arc
    const arcBack = (isRear ? -0.18 : -0.14) * dirSign;
    const lateralJitter = (rand() - 0.5) * 0.09;
    const steerKick = isRear ? 0 : Math.sin(params.steerAngle) * 0.25;

    const sx =
      params.vehicleX + fwdX * (wheelZ + arcBack) + rightX * (lateralJitter + steerKick * 0.2);
    const sy = params.vehicleY + 0.03 + rand() * (isRear ? 0.16 : 0.11);
    const sz =
      params.vehicleZ + fwdZ * (wheelZ + arcBack) + rightZ * (lateralJitter + steerKick * 0.2);

    const i3 = idx * 3;
    dPos[i3] = sx;
    dPos[i3 + 1] = sy;
    dPos[i3 + 2] = sz;

    // Velocity in world space: spray inherits partial bike velocity and launches backward & upward
    const kickScale = isRear ? 1.0 : 0.62;
    const backVel = -dirSign * (profile.launchSpeed * (0.45 + rand() * 0.65) * kickScale);
    const bikeCarry = params.speedMs * (isRear ? 0.24 : 0.35);
    const netFwdVel = bikeCarry + backVel;

    // Fan laterally outward from tire centerline (slightly wider for front tire during steering)
    const sideSpread = (rand() - 0.5) * 2.0 * profile.spread * (isRear ? 1.0 : 1.18) + steerKick * 1.4;
    const upVel =
      profile.launchSpeed * (isRear ? 0.38 + rand() * 0.42 : 0.26 + rand() * 0.34) * kickScale;

    dVel[i3] = fwdX * netFwdVel + rightX * sideSpread + params.atmo.windStrength * 0.45;
    dVel[i3 + 1] = upVel;
    dVel[i3 + 2] = fwdZ * netFwdVel + rightZ * sideSpread + params.atmo.windStrength * 0.22;

    dActive[idx] = 1;
    dAge[idx] = 0;
    dMaxAge[idx] = (isRear ? 0.34 : 0.26) + rand() * 0.28;
    dSize[idx] = profile.dropletScale * (0.65 + rand() * 0.75) * (isRear ? 1.0 : 0.8);
    dDrag[idx] = profile.mode === 'water' ? 2.4 : 1.65;
    dFloorY[idx] = params.vehicleY + 0.012;

    // Slight per-particle brightness variation for natural organic spray texture
    const shade = 0.84 + rand() * 0.28;
    _color.setRGB(
      clamp(profile.dropletColor.r * shade, 0, 1.15),
      clamp(profile.dropletColor.g * shade, 0, 1.15),
      clamp(profile.dropletColor.b * shade, 0, 1.15)
    );
    dropletMesh.setColorAt(idx, _color);
    dropletSheens[idx] = profile.wetSheen;
  }

  function spawnMistPuff(
    profile: TireSprayProfile,
    params: TireSprayUpdateParams,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number,
    isRear: boolean
  ) {
    const idx = mistCursor;
    mistCursor = (mistCursor + 1) % MAX_MIST_PUFFS;

    const dirSign = params.speedMs >= 0 ? 1 : -1;
    const wheelZ = isRear ? REAR_TIRE_Z - 0.16 * dirSign : FRONT_TIRE_Z - 0.14 * dirSign;
    const lateralJitter = (rand() - 0.5) * (isRear ? 0.14 : 0.16);

    const i3 = idx * 3;
    mPos[i3] = params.vehicleX + fwdX * wheelZ + rightX * lateralJitter;
    mPos[i3 + 1] = params.vehicleY + 0.12 + rand() * 0.14;
    mPos[i3 + 2] = params.vehicleZ + fwdZ * wheelZ + rightZ * lateralJitter;

    const kickScale = isRear ? 1.0 : 0.6;
    const netFwdVel =
      params.speedMs * 0.18 - dirSign * profile.launchSpeed * (0.18 + rand() * 0.24) * kickScale;
    const sideDrift = (rand() - 0.5) * profile.spread * 0.85;
    const riseVel = (0.45 + rand() * 0.65) * (0.65 + profile.intensity * 0.5) * kickScale;

    mVel[i3] = fwdX * netFwdVel + rightX * sideDrift + params.atmo.windStrength * 0.75;
    mVel[i3 + 1] = riseVel;
    mVel[i3 + 2] = fwdZ * netFwdVel + rightZ * sideDrift + params.atmo.windStrength * 0.35;

    mActive[idx] = 1;
    mAge[idx] = 0;
    mMaxAge[idx] = (profile.mode === 'dirt' ? 0.62 : 0.48) + rand() * 0.38;
    const baseS = profile.mistScale * (isRear ? 1.0 : 0.72) * (0.8 + rand() * 0.4);
    mStartSize[idx] = baseS;
    mEndSize[idx] = baseS * (profile.mode === 'dirt' ? 3.1 : 2.55);
    mPeakAlpha[idx] = profile.mistOpacity * (isRear ? 1.0 : 0.65) * (0.82 + rand() * 0.32);
    mistSpins[idx] = rand() * Math.PI * 2;
    mSpinVel[idx] = (rand() - 0.5) * 1.9;

    const shade = 0.88 + rand() * 0.22;
    _color.setRGB(
      clamp(profile.mistColor.r * shade, 0, 1.1),
      clamp(profile.mistColor.g * shade, 0, 1.1),
      clamp(profile.mistColor.b * shade, 0, 1.1)
    );
    mistMesh.setColorAt(idx, _color);
  }

  function reset() {
    dropletSpawnAccum = 0;
    mistSpawnAccum = 0;
    initializeHiddenPools();
  }

  function setEnabled(nextEnabled: boolean) {
    if (enabled === nextEnabled) return;
    enabled = nextEnabled;
    group.visible = enabled;
    if (!enabled) {
      reset();
    }
  }

  function update(params: TireSprayUpdateParams) {
    if (!enabled) {
      group.visible = false;
      return;
    }
    group.visible = true;

    const dt = params.dt;
    if (dt <= 0) return;

    const profile = params.active
      ? computeTireSprayProfile({
          speedMs: params.speedMs,
          weather: params.weather,
          roadWetness: params.atmo.roadWetness,
          rainIntensity: params.atmo.rainIntensity,
          onRoad: params.onRoad,
          distanceFromRoadCenter: params.distanceFromRoadCenter,
          daylightFactor: params.atmo.daylightFactor,
          routeId: params.routeId,
        })
      : computeTireSprayProfile({
          speedMs: 0,
          weather: params.weather,
          roadWetness: 0,
          rainIntensity: 0,
          onRoad: true,
          distanceFromRoadCenter: 0,
          routeId: params.routeId,
        });

    const fwdX = Math.sin(params.heading);
    const fwdZ = Math.cos(params.heading);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    let dropletColorDirty = false;
    let mistColorDirty = false;

    // 1. Spawn new droplets & mist puffs scaled continuously by speed & weather
    if (profile.mode !== 'none' && profile.intensity > 0.005) {
      dropletSpawnAccum = Math.min(dropletSpawnAccum + profile.dropletRate * dt, 18);
      const dropSpawns = Math.floor(dropletSpawnAccum);
      dropletSpawnAccum -= dropSpawns;
      for (let s = 0; s < dropSpawns; s++) {
        // 74% rear wheel rooster-tail, 26% front wheel kick-up (visible in cockpit & chase cams)
        const isRear = rand() < 0.74;
        spawnDroplet(profile, params, fwdX, fwdZ, rightX, rightZ, isRear);
        dropletColorDirty = true;
      }

      mistSpawnAccum = Math.min(mistSpawnAccum + profile.mistRate * dt, 6);
      const mistSpawns = Math.floor(mistSpawnAccum);
      mistSpawnAccum -= mistSpawns;
      for (let s = 0; s < mistSpawns; s++) {
        const isRear = rand() < 0.72;
        spawnMistPuff(profile, params, fwdX, fwdZ, rightX, rightZ, isRear);
        mistColorDirty = true;
      }
    } else {
      dropletSpawnAccum = 0;
      mistSpawnAccum = 0;
    }

    // 2. Simulate active ballistic droplets & streaks
    let anyDropletActive = false;
    for (let i = 0; i < MAX_DROPLETS; i++) {
      if (!dActive[i]) continue;
      const age = dAge[i] + dt;
      const maxAge = dMaxAge[i];
      if (age >= maxAge) {
        dActive[i] = 0;
        dropletAlphas[i] = 0;
        dropletMesh.setMatrixAt(i, _hiddenMat);
        continue;
      }

      anyDropletActive = true;
      dAge[i] = age;
      const t = age / maxAge;
      const i3 = i * 3;

      const dragFactor = Math.exp(-dDrag[i] * dt);
      dVel[i3] *= dragFactor;
      dVel[i3 + 2] *= dragFactor;
      dVel[i3 + 1] -= 9.8 * dt;

      dPos[i3] += dVel[i3] * dt;
      dPos[i3 + 1] += dVel[i3 + 1] * dt;
      dPos[i3 + 2] += dVel[i3 + 2] * dt;

      // Ground bounce / settle
      const floorY = dFloorY[i];
      if (dPos[i3 + 1] < floorY) {
        dPos[i3 + 1] = floorY;
        dVel[i3 + 1] *= -0.18;
        dVel[i3] *= 0.65;
        dVel[i3 + 2] *= 0.65;
      }

      _pos.set(dPos[i3], dPos[i3 + 1], dPos[i3 + 2]);
      _velDir.set(dVel[i3], dVel[i3 + 1], dVel[i3 + 2]);
      const spd = _velDir.length();
      if (spd > 0.05) {
        _velDir.divideScalar(spd);
        _quat.setFromUnitVectors(_upY, _velDir);
      } else {
        _quat.identity();
      }

      // Elongate droplets along velocity for fast water spray streaks; keep dirt clods rounder
      const baseScale = dSize[i] * (1.0 - t * 0.42);
      const stretch = 1.0 + clamp(spd * 0.24, 0, 2.2) * (0.35 + dropletSheens[i] * 0.65);
      _scale.set(baseScale, baseScale * stretch, baseScale);
      _mat.compose(_pos, _quat, _scale);
      dropletMesh.setMatrixAt(i, _mat);

      // Quick fade-in, smooth fade-out
      const fadeIn = clamp(t / 0.12, 0, 1);
      const fadeOut = 1.0 - t * t;
      dropletAlphas[i] = fadeIn * fadeOut * 0.88;
    }

    dropletMesh.visible = anyDropletActive || dropletColorDirty;
    if (anyDropletActive || dropletColorDirty) {
      dropletMesh.instanceMatrix.needsUpdate = true;
      dropletAlphaAttr.needsUpdate = true;
      dropletSheenAttr.needsUpdate = true;
      if (dropletColorDirty && dropletMesh.instanceColor) {
        dropletMesh.instanceColor.needsUpdate = true;
      }
    }

    // 3. Simulate active volumetric mist & dust plume puffs (camera-facing billboards)
    let anyMistActive = false;
    const camQuat = params.cameraQuaternion;
    for (let i = 0; i < MAX_MIST_PUFFS; i++) {
      if (!mActive[i]) continue;
      const age = mAge[i] + dt;
      const maxAge = mMaxAge[i];
      if (age >= maxAge) {
        mActive[i] = 0;
        mistAlphas[i] = 0;
        mistMesh.setMatrixAt(i, _hiddenMat);
        continue;
      }

      anyMistActive = true;
      mAge[i] = age;
      const t = age / maxAge;
      const i3 = i * 3;

      const drag = Math.exp(-2.8 * dt);
      mVel[i3] *= drag;
      mVel[i3 + 2] *= drag;
      mVel[i3 + 1] = mVel[i3 + 1] * Math.exp(-1.9 * dt) + 0.08 * dt;

      mPos[i3] += mVel[i3] * dt;
      mPos[i3 + 1] += mVel[i3 + 1] * dt;
      mPos[i3 + 2] += mVel[i3 + 2] * dt;
      mistSpins[i] += mSpinVel[i] * dt;

      const curSize = lerp(mStartSize[i], mEndSize[i], Math.pow(t, 0.72));
      _pos.set(mPos[i3], mPos[i3 + 1], mPos[i3 + 2]);
      _scale.set(curSize, curSize, 1);
      _mat.compose(_pos, camQuat, _scale);
      mistMesh.setMatrixAt(i, _mat);

      const fadeIn = clamp(t / 0.16, 0, 1);
      const fadeOut = Math.pow(1.0 - t, 1.45);
      mistAlphas[i] = fadeIn * fadeOut * mPeakAlpha[i];
    }

    mistMesh.visible = anyMistActive || mistColorDirty;
    if (anyMistActive || mistColorDirty) {
      mistMesh.instanceMatrix.needsUpdate = true;
      mistAlphaAttr.needsUpdate = true;
      mistSpinAttr.needsUpdate = true;
      if (mistColorDirty && mistMesh.instanceColor) {
        mistMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  return {
    group,
    setEnabled,
    reset,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
