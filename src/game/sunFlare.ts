import * as THREE from 'three';
import type { AtmosphereState, WeatherMode } from './types';

export interface SunFlareState {
  visible: boolean;
  /** Subtle normalized optical flare intensity in [0, 1] */
  intensity: number;
  /** Projected sun screen-space UV X in [0, 1] */
  sunUvX: number;
  /** Projected sun screen-space UV Y in [0, 1] */
  sunUvY: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Pure deterministic optical flare visibility & intensity evaluator.
 * Activates ONLY in 'sunny' weather when the sun is low in the sky (early morning / late afternoon
 * golden hour, roughly sunDir.y in 0.02..0.44) AND projected inside the active camera screen.
 */
export function computeSunFlareState(
  weather: WeatherMode,
  sunDirection: { x: number; y: number; z: number },
  sunDiskOpacity: number,
  ndcX: number,
  ndcY: number,
  inFrontOfCamera: boolean
): SunFlareState {
  if (weather !== 'sunny' || !inFrontOfCamera || sunDiskOpacity <= 0.05) {
    return { visible: false, intensity: 0, sunUvX: 0.5, sunUvY: 0.5 };
  }

  // Low-sun elevation window:
  // - Rises smoothly above the valley fell ridge (~0.02..0.09)
  // - Peaks around low golden-hour elevation (~0.10..0.24)
  // - Fades smoothly out before high midday sun (~0.28..0.44)
  const aboveHorizon = smoothstep(0.02, 0.09, sunDirection.y);
  const lowInSky = 1 - smoothstep(0.26, 0.44, sunDirection.y);
  const elevationFactor = aboveHorizon * lowInSky;
  if (elevationFactor <= 0.004) {
    return { visible: false, intensity: 0, sunUvX: 0.5, sunUvY: 0.5 };
  }

  // Must lie on-screen (with smooth fade right near the viewport edges so turning never pops)
  const edgeDist = Math.max(Math.abs(ndcX), Math.abs(ndcY));
  if (edgeDist >= 1.06) {
    return { visible: false, intensity: 0, sunUvX: 0.5, sunUvY: 0.5 };
  }
  const onScreenFactor = 1 - smoothstep(0.78, 1.06, edgeDist);
  const intensity = clamp(elevationFactor * onScreenFactor * sunDiskOpacity, 0, 1);

  if (intensity <= 0.005) {
    return { visible: false, intensity: 0, sunUvX: 0.5, sunUvY: 0.5 };
  }

  return {
    visible: true,
    intensity,
    sunUvX: ndcX * 0.5 + 0.5,
    sunUvY: ndcY * 0.5 + 0.5,
  };
}

const SUN_FLARE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const SUN_FLARE_FRAG = /* glsl */ `
  uniform vec2 uSunUv;
  uniform float uIntensity;
  uniform float uAspect;
  uniform vec3 uSunColor;

  varying vec2 vUv;

  float softDisc(vec2 uv, vec2 center, float radius, float aspect) {
    vec2 d = (uv - center) * vec2(aspect, 1.0);
    float dist = length(d);
    return smoothstep(radius, radius * 0.12, dist);
  }

  float softRing(vec2 uv, vec2 center, float radius, float width, float aspect) {
    vec2 d = (uv - center) * vec2(aspect, 1.0);
    float dist = length(d);
    return exp(-pow((dist - radius) / max(0.001, width), 2.0));
  }

  void main() {
    if (uIntensity <= 0.004) discard;

    vec2 delta = (vUv - uSunUv) * vec2(uAspect, 1.0);
    float dist = length(delta);
    float angle = atan(delta.y, delta.x);

    // 1. Subtle warm solar core halo + delicate 6-ray star glint
    float halo = exp(-dist * 7.5) * 0.22 + exp(-dist * 24.0) * 0.26;
    float rays = pow(abs(cos(angle * 3.0)), 14.0) * exp(-dist * 11.0) * 0.14;

    // 2. Subtle thin horizontal warm anamorphic streak across sun
    float streakX = exp(-abs(delta.x) * 3.2);
    float streakY = exp(-abs(delta.y) * 58.0);
    float streak = streakX * streakY * 0.16;

    // 3. Delicate optical lens ghosts along the axis through screen center (0.5, 0.5)
    vec2 axis = vec2(0.5) - uSunUv;
    vec2 g1Pos = uSunUv + axis * 0.58;
    vec2 g2Pos = uSunUv + axis * 1.36;
    vec2 g3Pos = uSunUv + axis * 1.76;

    float ghost1 = softDisc(vUv, g1Pos, 0.042, uAspect) * 0.065;
    float ghost2 =
      softDisc(vUv, g2Pos, 0.068, uAspect) * 0.042 +
      softRing(vUv, g2Pos, 0.066, 0.008, uAspect) * 0.055;
    float ghost3 = softDisc(vUv, g3Pos, 0.028, uAspect) * 0.052;

    vec3 warmGold = mix(vec3(1.0, 0.86, 0.58), uSunColor, 0.55);
    vec3 peachTint = vec3(1.0, 0.72, 0.46);
    vec3 coolGhost = vec3(0.76, 0.90, 1.0);

    vec3 flareCol =
      warmGold * (halo + rays + streak) +
      peachTint * (ghost1 + ghost3) +
      mix(warmGold, coolGhost, 0.35) * ghost2;

    // Keep overall contribution restrained ("a small amount of sun flare")
    gl_FragColor = vec4(flareCol * uIntensity * 0.74, 1.0);
  }
`;

export interface SunFlareSystem {
  mesh: THREE.Mesh;
  update: (
    weather: WeatherMode,
    atmo: AtmosphereState,
    camera: THREE.PerspectiveCamera,
    aspect: number
  ) => void;
  dispose: () => void;
}

/**
 * Lightweight screen-space optical sun flare rendered ONLY in Sunny mode when
 * the sun is low in the sky and visible on screen. Zero GPU cost when inactive.
 */
export function createSunFlareSystem(): SunFlareSystem {
  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
      uIntensity: { value: 0 },
      uAspect: { value: 16 / 9 },
      uSunColor: { value: new THREE.Color(1, 0.88, 0.62) },
    },
    vertexShader: SUN_FLARE_VERT,
    fragmentShader: SUN_FLARE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  mesh.visible = false;

  const _camPos = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const _sunDir = new THREE.Vector3();
  const _sunWorld = new THREE.Vector3();

  function update(
    weather: WeatherMode,
    atmo: AtmosphereState,
    camera: THREE.PerspectiveCamera,
    aspect: number
  ) {
    if (weather !== 'sunny' || atmo.sunDiskOpacity <= 0.05) {
      mesh.visible = false;
      return;
    }

    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_camFwd);
    _sunDir.set(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z).normalize();

    const inFront = _sunDir.dot(_camFwd) > 0.12;
    _sunWorld.copy(_camPos).addScaledVector(_sunDir, 800);
    _sunWorld.project(camera);

    const state = computeSunFlareState(
      weather,
      atmo.sunDirection,
      atmo.sunDiskOpacity,
      _sunWorld.x,
      _sunWorld.y,
      inFront && _sunWorld.z < 1.0
    );

    mesh.visible = state.visible;
    if (!state.visible) return;

    (mat.uniforms.uSunUv.value as THREE.Vector2).set(state.sunUvX, state.sunUvY);
    mat.uniforms.uIntensity.value = state.intensity;
    mat.uniforms.uAspect.value = Math.max(0.5, aspect);
    (mat.uniforms.uSunColor.value as THREE.Color).setRGB(
      atmo.sunColor.r,
      atmo.sunColor.g,
      atmo.sunColor.b
    );
  }

  return {
    mesh,
    update,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
