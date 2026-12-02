import * as THREE from 'three';
import type { AtmosphereState, GraphicsQuality } from './types';

export interface DalesPlanePose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface DalesPlaneSystem {
  group: THREE.Group;
  update: (elapsed: number, dt: number, atmo: AtmosphereState) => void;
  getTrailConfig: () => { lifetimeSec: number; activePuffs: number };
  dispose: () => void;
}

/** Short-lasting contrail lifetime in seconds (fades out cleanly ~140m behind the plane) */
export const DALES_PLANE_TRAIL_LIFETIME_SEC = 3.8;
const TRAIL_EMIT_INTERVAL_SEC = 0.055;
const TRAIL_POOL_SIZE = 76;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Pure opacity envelope for the Dales aircraft's short-lasting trail:
 * - Soft smooth ramp-in right behind the tail (0..0.18s)
 * - Smooth fade-out to zero opacity at age >= lifetimeSec (~3.8s)
 */
export function computePlaneTrailOpacity(
  ageSec: number,
  lifetimeSec: number = DALES_PLANE_TRAIL_LIFETIME_SEC
): number {
  if (ageSec <= 0 || ageSec >= lifetimeSec || lifetimeSec <= 0) return 0;
  const fadeIn = smoothstep(0, Math.min(0.22, lifetimeSec * 0.1), ageSec);
  const t = clamp(ageSec / lifetimeSec, 0, 1);
  const fadeOut = Math.pow(1 - t, 1.85);
  return fadeIn * fadeOut;
}

/**
 * Evaluates raw 3D position along the scenic looping Yorkshire Dales flight path.
 * Sweeps across the Dales valley (Stonegate Lane, Meadow Valley, Fellside, Bracken Ridge)
 * with initial phase chosen so the plane crosses prominently in view right from the start line.
 */
function evalDalesFlightPosition(elapsed: number, out: { x: number; y: number; z: number }): void {
  // Complete scenic Yorkshire Dales valley patrol loop every 40 seconds (~25-35 m/s steady cruise)
  const omega = (Math.PI * 2) / 40.0;
  // Initial phase frames the plane crossing smoothly across the forward valley sky right from start
  const t = elapsed * omega - 0.55;

  const centerX = 112;
  const centerZ = -58;
  const spanX = 185;
  const spanZ = 175;

  out.x = centerX + Math.sin(t) * spanX + Math.sin(t * 2) * 18;
  out.z = centerZ - Math.cos(t) * spanZ;
  out.y = 74 + Math.sin(t * 2 + 0.5) * 9.5 + Math.cos(t) * 4.5;
}

const _pPrev = { x: 0, y: 0, z: 0 };
const _pNow = { x: 0, y: 0, z: 0 };
const _pNext = { x: 0, y: 0, z: 0 };

/**
 * Pure deterministic aircraft pose along the Yorkshire Dales overhead patrol route,
 * including analytic heading, climb pitch, and coordinated-turn banking roll.
 */
export function sampleDalesPlanePose(elapsed: number): DalesPlanePose {
  const h = 0.06;
  evalDalesFlightPosition(elapsed - h, _pPrev);
  evalDalesFlightPosition(elapsed, _pNow);
  evalDalesFlightPosition(elapsed + h, _pNext);

  const vx = (_pNext.x - _pPrev.x) / (2 * h);
  const vy = (_pNext.y - _pPrev.y) / (2 * h);
  const vz = (_pNext.z - _pPrev.z) / (2 * h);
  const horizSpeed = Math.max(0.001, Math.hypot(vx, vz));
  const speed = Math.hypot(vx, vy, vz);

  // Horizontal acceleration for physically grounded coordinated banking into turns
  const ax = (_pNext.x - 2 * _pNow.x + _pPrev.x) / (h * h);
  const az = (_pNext.z - 2 * _pNow.z + _pPrev.z) / (h * h);

  const fwdX = vx / horizSpeed;
  const fwdZ = vz / horizSpeed;
  // Right vector in Three.js Y-up coordinate space: forward x up = (-fwdZ, 0, fwdX)
  const rightX = -fwdZ;
  const rightZ = fwdX;
  const lateralAccel = ax * rightX + az * rightZ;

  const yaw = Math.atan2(vx, vz);
  const pitch = clamp(-Math.atan2(vy, horizSpeed), -0.26, 0.26);
  // Bank smoothly into the turn (positive right turn tilts right wing down)
  const roll = clamp(Math.atan2(lateralAccel, 9.81) * 0.92, -0.52, 0.52);

  return {
    x: _pNow.x,
    y: _pNow.y,
    z: _pNow.z,
    vx,
    vy,
    vz,
    speed,
    yaw,
    pitch,
    roll,
  };
}

const TRAIL_VERT = /* glsl */ `
  attribute vec3 aOrigin;
  attribute float aAge;
  attribute float aSeed;
  attribute float aBaseSize;

  uniform float uLifetime;
  uniform vec2 uWindDrift;

  varying vec2 vUv;
  varying float vLifeFrac;
  varying float vAge;
  varying float vSeed;

  void main() {
    vUv = uv;
    vAge = aAge;
    vSeed = aSeed;
    float lifeFrac = clamp(aAge / max(0.001, uLifetime), 0.0, 1.0);
    vLifeFrac = lifeFrac;

    // Hide inactive/expired puffs outside clip volume
    if (aAge <= 0.0 || aAge >= uLifetime) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // Gentle downwind drift & thermal buoyancy as the wispy trail ages
    vec3 drift = vec3(
      uWindDrift.x * aAge * 1.6 + sin(aSeed * 19.3 + aAge * 1.3) * 0.35 * lifeFrac,
      aAge * 0.42 + cos(aSeed * 13.7 + aAge * 1.1) * 0.22 * lifeFrac,
      uWindDrift.y * aAge * 1.6 + cos(aSeed * 23.1 + aAge * 1.2) * 0.35 * lifeFrac
    );
    vec3 worldCenter = aOrigin + drift;

    // Expand smoothly from tight exhaust core to airy dissipating wisp
    float radius = aBaseSize * (0.65 + pow(lifeFrac, 0.72) * 3.1);

    // Camera-facing billboard quad offset in view space
    vec4 mvCenter = modelViewMatrix * vec4(worldCenter, 1.0);
    float rot = aSeed * 6.28318 + aAge * 0.35;
    float c = cos(rot);
    float s = sin(rot);
    vec2 rotated = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
    mvCenter.xy += rotated * radius;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const TRAIL_FRAG = /* glsl */ `
  uniform vec3 uTrailColor;
  uniform float uTrailAlpha;
  uniform float uLifetime;

  varying vec2 vUv;
  varying float vLifeFrac;
  varying float vAge;
  varying float vSeed;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;

    // Soft organic wispy puff radial profile with subtle angular fluffiness
    float ang = atan(p.y, p.x);
    float fluff = 0.86 + 0.14 * sin(ang * 3.0 + vSeed * 21.0) * cos(ang * 2.0 - vSeed * 11.0);
    float radial = smoothstep(1.0, 0.12, r / fluff);
    radial = radial * radial;

    // Smooth emission ramp-in + short-lasting cubic dissipation
    float fadeIn = smoothstep(0.0, min(0.22, uLifetime * 0.1), vAge);
    float fadeOut = pow(1.0 - vLifeFrac, 1.85);
    float alpha = radial * fadeIn * fadeOut * uTrailAlpha;

    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uTrailColor, alpha);
  }
`;

/**
 * Builds the composite procedural touring light aircraft (Yorkshire Dales route)
 * paired with a GPU-efficient billboarded short-lasting vapour trail.
 */
export function createDalesPlaneSystem(quality: GraphicsQuality): DalesPlaneSystem {
  const group = new THREE.Group();
  group.name = 'dales-overhead-plane';
  const disposables: Array<{ dispose: () => void }> = [];

  // =========================================================================
  // 1. COMPOSITE PROCEDURAL TOURING PROPELLER AIRCRAFT (12 parts)
  // =========================================================================
  const planeRoot = new THREE.Group();
  planeRoot.name = 'dales-plane-airframe';
  // Slightly upscaled (~1.45x real touring aircraft) for crisp visual silhouette at 75m altitude
  planeRoot.scale.setScalar(1.45);

  const fuselageWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf4f1e8,
    roughness: 0.34,
    metalness: 0.12,
  });
  const crimsonStripeMat = new THREE.MeshStandardMaterial({
    color: 0xb82422,
    roughness: 0.36,
    metalness: 0.18,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xc8ced4,
    roughness: 0.28,
    metalness: 0.72,
  });
  const canopyGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2e3d,
    roughness: 0.12,
    metalness: 0.45,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262b30,
    roughness: 0.48,
    metalness: 0.65,
  });
  const portLightMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: new THREE.Color(0xff2a1f),
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const starboardLightMat = new THREE.MeshStandardMaterial({
    color: 0x2fd65a,
    emissive: new THREE.Color(0x26e055),
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const propBlurMat = new THREE.MeshBasicMaterial({
    color: 0xd8dde2,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(
    fuselageWhiteMat,
    crimsonStripeMat,
    alloyMat,
    canopyGlassMat,
    darkMetalMat,
    portLightMat,
    starboardLightMat,
    propBlurMat
  );

  // Forward is +Z so yaw = atan2(vx, vz) aligns nose directly with velocity vector
  // 1a. Nose engine cowling
  const cowlGeo = new THREE.CylinderGeometry(0.46, 0.58, 1.45, 14);
  cowlGeo.rotateX(Math.PI / 2);
  const cowlMesh = new THREE.Mesh(cowlGeo, alloyMat);
  cowlMesh.position.set(0, -0.02, 2.65);
  planeRoot.add(cowlMesh);

  // 1b. Main cabin fuselage
  const cabinGeo = new THREE.CylinderGeometry(0.58, 0.54, 2.75, 14);
  cabinGeo.rotateX(Math.PI / 2);
  const cabinMesh = new THREE.Mesh(cabinGeo, fuselageWhiteMat);
  cabinMesh.position.set(0, 0, 0.62);
  planeRoot.add(cabinMesh);

  // 1c. Tapered rear tailcone
  const tailBoomGeo = new THREE.CylinderGeometry(0.52, 0.16, 3.65, 12);
  tailBoomGeo.rotateX(Math.PI / 2);
  const tailBoomMesh = new THREE.Mesh(tailBoomGeo, fuselageWhiteMat);
  tailBoomMesh.position.set(0, 0.04, -2.55);
  planeRoot.add(tailBoomMesh);

  // 1d. Classic crimson fuselage cheatline stripe
  const stripeGeo = new THREE.BoxGeometry(1.18, 0.16, 5.2);
  const stripeMesh = new THREE.Mesh(stripeGeo, crimsonStripeMat);
  stripeMesh.position.set(0, -0.04, 0.15);
  planeRoot.add(stripeMesh);

  // 1e. Tinted cockpit canopy greenhouse
  const canopyGeo = new THREE.BoxGeometry(0.92, 0.52, 1.85);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyGlassMat);
  canopyMesh.position.set(0, 0.36, 0.92);
  planeRoot.add(canopyMesh);

  // 1f. High-mounted tapered wings with subtle upward dihedral & crimson wingtips
  const wingGeo = new THREE.BoxGeometry(4.65, 0.13, 1.32);
  const wingTipGeo = new THREE.BoxGeometry(0.68, 0.12, 1.04);

  const leftWing = new THREE.Group();
  leftWing.position.set(0.32, 0.48, 0.72);
  leftWing.rotation.z = 0.055;
  const leftWingPanel = new THREE.Mesh(wingGeo, fuselageWhiteMat);
  leftWingPanel.position.set(2.32, 0, 0);
  const leftTip = new THREE.Mesh(wingTipGeo, crimsonStripeMat);
  leftTip.position.set(4.92, 0, -0.06);
  leftWing.add(leftWingPanel, leftTip);

  const rightWing = new THREE.Group();
  rightWing.position.set(-0.32, 0.48, 0.72);
  rightWing.rotation.z = -0.055;
  const rightWingPanel = new THREE.Mesh(wingGeo, fuselageWhiteMat);
  rightWingPanel.position.set(-2.32, 0, 0);
  const rightTip = new THREE.Mesh(wingTipGeo, crimsonStripeMat);
  rightTip.position.set(-4.92, 0, -0.06);
  rightWing.add(rightWingPanel, rightTip);
  planeRoot.add(leftWing, rightWing);

  // 1g. Underwing diagonal struts (signature silhouette detail from the ground)
  const strutGeo = new THREE.CylinderGeometry(0.032, 0.032, 2.35, 6);
  const leftStrut = new THREE.Mesh(strutGeo, darkMetalMat);
  leftStrut.position.set(1.48, -0.02, 0.76);
  leftStrut.rotation.z = -1.16;
  const rightStrut = new THREE.Mesh(strutGeo, darkMetalMat);
  rightStrut.position.set(-1.48, -0.02, 0.76);
  rightStrut.rotation.z = 1.16;
  planeRoot.add(leftStrut, rightStrut);

  // 1h. Wingtip navigation lights (port = left/+X when looking along +Z? In Y-up +Z forward:
  // right is -X, left is +X! So port (red) is +X and starboard (green) is -X.)
  const navLightGeo = new THREE.SphereGeometry(0.1, 8, 8);
  const portLight = new THREE.Mesh(navLightGeo, portLightMat);
  portLight.position.set(5.26, 0.02, 0.14);
  leftWing.add(portLight);
  const starboardLight = new THREE.Mesh(navLightGeo, starboardLightMat);
  starboardLight.position.set(-5.26, 0.02, 0.14);
  rightWing.add(starboardLight);

  // 1i. Horizontal tailplane stabilizer & swept vertical fin
  const hStabGeo = new THREE.BoxGeometry(3.35, 0.09, 0.82);
  const hStabMesh = new THREE.Mesh(hStabGeo, fuselageWhiteMat);
  hStabMesh.position.set(0, 0.14, -4.05);
  planeRoot.add(hStabMesh);

  const vFinGeo = new THREE.BoxGeometry(0.11, 1.48, 0.96);
  const vFinMesh = new THREE.Mesh(vFinGeo, fuselageWhiteMat);
  vFinMesh.position.set(0, 0.84, -3.98);
  vFinMesh.rotation.x = -0.22;
  planeRoot.add(vFinMesh);

  const vFinCapGeo = new THREE.BoxGeometry(0.12, 0.42, 0.72);
  const vFinCapMesh = new THREE.Mesh(vFinCapGeo, crimsonStripeMat);
  vFinCapMesh.position.set(0, 1.42, -4.16);
  vFinCapMesh.rotation.x = -0.22;
  planeRoot.add(vFinCapMesh);

  // 1j. Fixed landing gear legs & wheel spats underneath
  const gearLegGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.95, 6);
  const wheelSpatGeo = new THREE.SphereGeometry(0.24, 10, 8);
  wheelSpatGeo.scale(0.55, 0.72, 1.55);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(gearLegGeo, darkMetalMat);
    leg.position.set(sx * 0.64, -0.78, 1.05);
    leg.rotation.z = sx * 0.34;
    const spat = new THREE.Mesh(wheelSpatGeo, crimsonStripeMat);
    spat.position.set(sx * 0.82, -1.14, 1.05);
    planeRoot.add(leg, spat);
  }

  // 1k. Spinning nose spinner, 2-blade propeller & translucent prop-blur disc
  const propSpinnerGroup = new THREE.Group();
  propSpinnerGroup.position.set(0, -0.02, 3.45);
  const spinnerGeo = new THREE.ConeGeometry(0.22, 0.48, 10);
  spinnerGeo.rotateX(Math.PI / 2);
  const spinnerMesh = new THREE.Mesh(spinnerGeo, crimsonStripeMat);
  spinnerMesh.position.z = 0.14;

  const bladeGeo = new THREE.BoxGeometry(1.75, 0.14, 0.035);
  const bladeMesh = new THREE.Mesh(bladeGeo, darkMetalMat);

  const propDiscGeo = new THREE.CircleGeometry(0.88, 18);
  const propDiscMesh = new THREE.Mesh(propDiscGeo, propBlurMat);
  propDiscMesh.position.z = -0.01;

  propSpinnerGroup.add(spinnerMesh, bladeMesh, propDiscMesh);
  planeRoot.add(propSpinnerGroup);

  group.add(planeRoot);

  disposables.push(
    cowlGeo,
    cabinGeo,
    tailBoomGeo,
    stripeGeo,
    canopyGeo,
    wingGeo,
    wingTipGeo,
    strutGeo,
    navLightGeo,
    hStabGeo,
    vFinGeo,
    vFinCapGeo,
    gearLegGeo,
    wheelSpatGeo,
    spinnerGeo,
    bladeGeo,
    propDiscGeo
  );

  // =========================================================================
  // 2. SHORT-LASTING PROCEDURAL BILLBOARDED VAPOUR TRAIL (1 DRAW CALL)
  // =========================================================================
  const poolSize = quality === 'low' ? 52 : TRAIL_POOL_SIZE;
  const emitInterval =
    quality === 'low'
      ? DALES_PLANE_TRAIL_LIFETIME_SEC / (poolSize - 4)
      : TRAIL_EMIT_INTERVAL_SEC;

  const baseQuad = new THREE.PlaneGeometry(2, 2);
  const trailGeo = new THREE.InstancedBufferGeometry();
  trailGeo.index = baseQuad.index;
  trailGeo.attributes.position = baseQuad.attributes.position;
  trailGeo.attributes.uv = baseQuad.attributes.uv;
  trailGeo.instanceCount = poolSize;

  const origins = new Float32Array(poolSize * 3);
  const ages = new Float32Array(poolSize);
  const seeds = new Float32Array(poolSize);
  const baseSizes = new Float32Array(poolSize);

  // Mark all slots inactive initially
  ages.fill(-1);
  for (let i = 0; i < poolSize; i++) {
    seeds[i] = ((i * 0.6180339887) % 1 + 1) % 1;
    baseSizes[i] = 1.15 + ((i * 17) % 10) * 0.045;
  }

  const originAttr = new THREE.InstancedBufferAttribute(origins, 3);
  originAttr.setUsage(THREE.DynamicDrawUsage);
  const ageAttr = new THREE.InstancedBufferAttribute(ages, 1);
  ageAttr.setUsage(THREE.DynamicDrawUsage);
  const seedAttr = new THREE.InstancedBufferAttribute(seeds, 1);
  const sizeAttr = new THREE.InstancedBufferAttribute(baseSizes, 1);

  trailGeo.setAttribute('aOrigin', originAttr);
  trailGeo.setAttribute('aAge', ageAttr);
  trailGeo.setAttribute('aSeed', seedAttr);
  trailGeo.setAttribute('aBaseSize', sizeAttr);

  const trailUniforms = {
    uLifetime: { value: DALES_PLANE_TRAIL_LIFETIME_SEC },
    uWindDrift: { value: new THREE.Vector2(0.5, 0.2) },
    uTrailColor: { value: new THREE.Color(0xf6f8fb) },
    uTrailAlpha: { value: 0.42 },
  };

  const trailMat = new THREE.ShaderMaterial({
    uniforms: trailUniforms,
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.name = 'dales-plane-short-trail';
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 3;
  group.add(trailMesh);

  disposables.push(baseQuad, trailGeo, trailMat);

  let writeIdx = 0;
  let emitAccum = 0;
  let activePuffs = 0;
  let prewarmed = false;

  const _planeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _planeQuat = new THREE.Quaternion();
  const _tailOffset = new THREE.Vector3(0, 0.05, -6.5);
  const _emitPos = new THREE.Vector3();

  const emitPuffAtPose = (pose: DalesPlanePose, initialAge: number): void => {
    _planeEuler.set(pose.pitch, pose.yaw, pose.roll);
    _planeQuat.setFromEuler(_planeEuler);
    _emitPos.copy(_tailOffset).applyQuaternion(_planeQuat);
    const i3 = writeIdx * 3;
    origins[i3] = pose.x + _emitPos.x;
    origins[i3 + 1] = pose.y + _emitPos.y;
    origins[i3 + 2] = pose.z + _emitPos.z;
    ages[writeIdx] = initialAge;
    writeIdx = (writeIdx + 1) % poolSize;
  };

  const prewarmTrail = (elapsed: number): void => {
    const count = Math.min(
      poolSize - 2,
      Math.floor(DALES_PLANE_TRAIL_LIFETIME_SEC / emitInterval)
    );
    for (let i = count; i >= 1; i--) {
      const age = i * emitInterval;
      const pastPose = sampleDalesPlanePose(elapsed - age);
      emitPuffAtPose(pastPose, age);
    }
    originAttr.needsUpdate = true;
    ageAttr.needsUpdate = true;
  };

  const update = (elapsed: number, dt: number, atmo: AtmosphereState): void => {
    if (!prewarmed) {
      prewarmed = true;
      prewarmTrail(elapsed);
    }

    const pose = sampleDalesPlanePose(elapsed);
    planeRoot.position.set(pose.x, pose.y, pose.z);
    _planeEuler.set(pose.pitch, pose.yaw, pose.roll);
    planeRoot.quaternion.setFromEuler(_planeEuler);

    // Spin propeller rapidly while running
    if (dt > 0) {
      propSpinnerGroup.rotation.z += dt * 44;
    }

    // Subtle nav-light boost at dusk/night
    const duskBoost = 1 - atmo.daylightFactor;
    const navEmissive = 1.15 + duskBoost * 2.2;
    portLightMat.emissiveIntensity = navEmissive;
    starboardLightMat.emissiveIntensity = navEmissive;

    // Tint the short-lasting contrail harmoniously with sky & sun light
    const day = clamp(atmo.daylightFactor, 0, 1);
    const r = clamp(
      0.32 + day * 0.56 + atmo.sunColor.r * 0.14 * day + atmo.skyHorizon.r * 0.12,
      0.16,
      1.0
    );
    const g = clamp(
      0.35 + day * 0.54 + atmo.sunColor.g * 0.13 * day + atmo.skyHorizon.g * 0.12,
      0.18,
      1.0
    );
    const b = clamp(
      0.42 + day * 0.5 + atmo.sunColor.b * 0.11 * day + atmo.skyHorizon.b * 0.12,
      0.22,
      1.0
    );
    trailUniforms.uTrailColor.value.setRGB(r, g, b);

    // Gently reduce trail visibility inside dense fog/heavy rain so it blends into overcast sky
    const weatherFade = 1 - clamp(atmo.fogDensity * 55 + atmo.rainIntensity * 0.35, 0, 0.55);
    trailUniforms.uTrailAlpha.value = (0.28 + day * 0.24) * weatherFade;
    trailUniforms.uWindDrift.value.set(
      0.45 + atmo.windStrength * 1.6,
      0.18 + atmo.windStrength * 0.7
    );

    if (dt > 0) {
      // Advance existing puff ages & expire anything past the short-lasting lifetime
      let live = 0;
      for (let i = 0; i < poolSize; i++) {
        if (ages[i] > 0) {
          ages[i] += dt;
          if (ages[i] >= DALES_PLANE_TRAIL_LIFETIME_SEC) {
            ages[i] = -1;
          } else {
            live++;
          }
        }
      }

      // Emit new trail puffs cleanly behind the plane's tail
      emitAccum += dt;
      while (emitAccum >= emitInterval) {
        emitAccum -= emitInterval;
        const backTime = Math.min(dt, emitAccum);
        const emitPose = backTime > 0.005 ? sampleDalesPlanePose(elapsed - backTime) : pose;
        emitPuffAtPose(emitPose, Math.max(0.001, backTime));
        live++;
      }

      activePuffs = Math.min(poolSize, live);
      originAttr.needsUpdate = true;
      ageAttr.needsUpdate = true;
    }
  };

  return {
    group,
    update,
    getTrailConfig: () => ({
      lifetimeSec: DALES_PLANE_TRAIL_LIFETIME_SEC,
      activePuffs,
    }),
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
