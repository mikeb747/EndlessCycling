import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { CameraMode, GamePhase, GraphicsQuality } from './types';

export const MOTION_BLUR_MIN_SPEED_MS = 3.5; // ~12.6 km/h activation threshold
export const MOTION_BLUR_MAX_SPEED_MS = 19.5; // ~70.2 km/h aero sprint peak

export interface MotionBlurTargetParams {
  /** Normalized speed-driven radial motion blur intensity (0..1) */
  strength: number;
  /** Dynamic optical vanishing point X in UV space (0..1) */
  centerX: number;
  /** Dynamic optical vanishing point Y in UV space (0..1) */
  centerY: number;
  /** Subtle tangential cornering velocity shear (-0.3..+0.3) */
  turnShear: number;
  /** Subtle peripheral chromatic dispersion at high sprint pace */
  chromaticAmount: number;
  /** Subtle dynamic speed tunnel vignette at high sprint pace */
  vignetteAmount: number;
  /** Cockpit bottom-center handlebar/computer clarity protection (0..1) */
  cockpitProtect: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Pure deterministic mapping from cyclist telemetry & camera mode to post-processing
 * motion blur shader uniforms. Zero blur on title screen or below ~12.6 km/h, ramping
 * smoothly into exhilarating peripheral streaks toward 70 km/h aero sprint pace.
 */
export function computeMotionBlurParams(
  speedMs: number,
  steerAngle: number,
  cameraMode: CameraMode,
  phase: GamePhase,
  maxSpeedMs = MOTION_BLUR_MAX_SPEED_MS
): MotionBlurTargetParams {
  const baseCenterY =
    cameraMode === 'cockpit' ? 0.56 : cameraMode === 'hood' ? 0.53 : 0.50;

  if (phase === 'title') {
    return {
      strength: 0,
      centerX: 0.5,
      centerY: baseCenterY,
      turnShear: 0,
      chromaticAmount: 0,
      vignetteAmount: 0,
      cockpitProtect: 0,
    };
  }

  const absSpeed = Math.abs(speedMs);
  const norm = clamp(
    (absSpeed - MOTION_BLUR_MIN_SPEED_MS) /
      Math.max(1e-3, maxSpeedMs - MOTION_BLUR_MIN_SPEED_MS),
    0,
    1
  );

  // Smooth progressive ramp: tactile peripheral flow at cruise (35-45 km/h), intense rush at sprint (60-70 km/h)
  const strength = Math.pow(norm, 1.55) * 0.92;
  const centerX = 0.5 - clamp(steerAngle * 0.14, -0.09, 0.09);
  const turnShear = clamp(steerAngle, -0.6, 0.6) * norm * 0.26;
  const chromaticAmount = smoothstep(0.32, 1.0, norm) * 0.0042;
  const vignetteAmount = norm * norm * 0.16;
  const cockpitProtect = cameraMode === 'cockpit' ? 1.0 : 0.0;

  return {
    strength,
    centerX,
    centerY: baseCenterY,
    turnShear,
    chromaticAmount,
    vignetteAmount,
    cockpitProtect,
  };
}

/**
 * Custom Three.js post-processing shader for speed-driven radial optical-flow motion blur.
 * Keeps the central horizon vanishing point crisp so upcoming bends, checkpoints, and roadside
 * distance marker posts remain readable while peripheral tarmac, walls, and trees streak dynamically.
 */
export const SpeedMotionBlurShader = {
  name: 'SpeedMotionBlurShader',
  defines: {
    BLUR_SAMPLES: 12,
  },
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.56) },
    uAspect: { value: 16 / 9 },
    uTurnShear: { value: 0.0 },
    uChromatic: { value: 0.0 },
    uVignette: { value: 0.0 },
    uCockpitProtect: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCenter;
    uniform float uAspect;
    uniform float uTurnShear;
    uniform float uChromatic;
    uniform float uVignette;
    uniform float uCockpitProtect;
    uniform float uTime;
    varying vec2 vUv;

    // Interleaved gradient noise removes sample stepping/ghosting cleanly
    float ign(vec2 p) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(p, magic.xy)));
    }

    void main() {
      vec4 baseColor = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) {
        gl_FragColor = baseColor;
        return;
      }

      vec2 delta = vUv - uCenter;
      // Aspect-corrected radial distance so focal clear zone is a smooth natural oval
      vec2 aspectDelta = vec2(delta.x * uAspect * 0.62, delta.y);
      float radialDist = length(aspectDelta);

      // Sharp central focal ellipse protects road ahead & upcoming signage, ramping into strong peripheral blur
      float edgeMask = smoothstep(0.15, 0.68, radialDist);

      // Emphasize ground-rush slightly in the lower peripheral road shoulders
      float groundRush = 1.0 + smoothstep(uCenter.y, 0.0, vUv.y) * 0.38;

      // Gently preserve the bottom-center bike computer & handlebar stem in first-person Rider view
      float cockpitZone =
        smoothstep(0.24, 0.07, abs(vUv.x - 0.5)) *
        smoothstep(0.32, 0.08, vUv.y);
      float protectFactor = 1.0 - cockpitZone * uCockpitProtect * 0.72;

      float blurMask = edgeMask * groundRush * protectFactor;

      // Combine outward radial zoom vector with subtle tangential cornering shear
      vec2 radialDir = delta;
      vec2 tangentDir = vec2(-delta.y, delta.x) * uTurnShear;
      vec2 velocity = (radialDir + tangentDir) * (uStrength * 0.095 * blurMask);

      float jitter = ign(gl_FragCoord.xy + vec2(fract(uTime * 1.37) * 59.0, fract(uTime * 2.11) * 43.0)) - 0.5;

      vec3 accum = vec3(0.0);
      float totalWeight = 0.0;

      const int SAMPLES = BLUR_SAMPLES;
      float fSamples = float(SAMPLES);

      for (int i = 0; i < SAMPLES; i++) {
        // Sample predominantly inward toward the vanishing point for authentic forward motion streaking
        float t = (float(i) + 0.5 + jitter * 0.85) / fSamples;
        float w = 1.0 - t * 0.68; // Tapered streak weight (crisp leading edge, soft trailing streak)
        vec2 sampleUv = clamp(vUv - velocity * t, vec2(0.001), vec2(0.999));
        accum += texture2D(tDiffuse, sampleUv).rgb * w;
        totalWeight += w;
      }

      vec3 blurred = accum / max(totalWeight, 1e-4);

      // Subtle peripheral chromatic dispersion at high aero sprint pace
      if (uChromatic > 0.0001) {
        vec2 caOffset = delta * uChromatic * edgeMask * protectFactor;
        float rChan = texture2D(tDiffuse, clamp(vUv + caOffset, vec2(0.001), vec2(0.999))).r;
        float bChan = texture2D(tDiffuse, clamp(vUv - caOffset, vec2(0.001), vec2(0.999))).b;
        blurred.r = mix(blurred.r, rChan, 0.42);
        blurred.b = mix(blurred.b, bChan, 0.42);
      }

      // Subtle peripheral tunnel vignette to heighten sprint focus without darkening sky/foliage colors
      float vig = 1.0 - smoothstep(0.38, 1.05, radialDist) * uVignette;
      blurred *= vig;

      gl_FragColor = vec4(blurred, baseColor.a);
    }
  `,
};

export interface MotionBlurPostProcessor {
  update: (
    dt: number,
    speedMs: number,
    steerAngle: number,
    cameraMode: CameraMode,
    phase: GamePhase,
    elapsedSeconds: number,
    aspect: number
  ) => void;
  render: () => void;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  setQuality: (quality: GraphicsQuality) => void;
  setEnabled: (enabled: boolean) => void;
  getCurrentStrength: () => number;
  dispose: () => void;
}

export function createMotionBlurPostProcessor(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  isSoftwareGl: boolean,
  initialQuality: GraphicsQuality
): MotionBlurPostProcessor {
  const pixelRatio = renderer.getPixelRatio();
  const initialSamples =
    isSoftwareGl || initialQuality === 'low' ? 0 : initialQuality === 'medium' ? 2 : 4;

  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(width * pixelRatio)),
    Math.max(1, Math.floor(height * pixelRatio)),
    {
      type: THREE.HalfFloatType,
      samples: initialSamples,
    }
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(Math.max(1, width), Math.max(1, height));

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const blurPass = new ShaderPass(SpeedMotionBlurShader);
  blurPass.material.defines = {
    BLUR_SAMPLES:
      isSoftwareGl || initialQuality === 'low' ? 6 : initialQuality === 'medium' ? 8 : 10,
  };
  blurPass.material.needsUpdate = true;
  composer.addPass(blurPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Smoothly damped uniform state (zero allocations in per-frame update)
  let enabled = true;
  let curStrength = 0;
  let curCenterX = 0.5;
  let curCenterY = 0.56;
  let curTurnShear = 0;
  let curChromatic = 0;
  let curVignette = 0;
  let curCockpitProtect = 1.0;

  function applyUniforms(elapsedSeconds: number, aspect: number) {
    const u = blurPass.uniforms;
    u.uStrength.value = curStrength;
    (u.uCenter.value as THREE.Vector2).set(curCenterX, curCenterY);
    u.uAspect.value = Math.max(0.5, aspect);
    u.uTurnShear.value = curTurnShear;
    u.uChromatic.value = curChromatic;
    u.uVignette.value = curVignette;
    u.uCockpitProtect.value = curCockpitProtect;
    u.uTime.value = elapsedSeconds;
  }

  return {
    update: (
      dt: number,
      speedMs: number,
      steerAngle: number,
      cameraMode: CameraMode,
      phase: GamePhase,
      elapsedSeconds: number,
      aspect: number
    ) => {
      if (!enabled) {
        curStrength = 0;
        curTurnShear = 0;
        curChromatic = 0;
        curVignette = 0;
        curCockpitProtect = 0;
        blurPass.enabled = false;
        applyUniforms(elapsedSeconds, aspect);
        return;
      }
      const target = computeMotionBlurParams(speedMs, steerAngle, cameraMode, phase);
      if (phase === 'title') {
        curStrength = 0;
        curCenterX = target.centerX;
        curCenterY = target.centerY;
        curTurnShear = 0;
        curChromatic = 0;
        curVignette = 0;
        curCockpitProtect = 0;
      } else if (dt > 0) {
        const dampRate = target.strength < curStrength ? 10.5 : 7.5;
        curStrength = THREE.MathUtils.damp(curStrength, target.strength, dampRate, dt);
        curCenterX = THREE.MathUtils.damp(curCenterX, target.centerX, 8.0, dt);
        curCenterY = THREE.MathUtils.damp(curCenterY, target.centerY, 8.0, dt);
        curTurnShear = THREE.MathUtils.damp(curTurnShear, target.turnShear, 8.5, dt);
        curChromatic = THREE.MathUtils.damp(curChromatic, target.chromaticAmount, 8.0, dt);
        curVignette = THREE.MathUtils.damp(curVignette, target.vignetteAmount, 7.5, dt);
        curCockpitProtect = THREE.MathUtils.damp(curCockpitProtect, target.cockpitProtect, 10.0, dt);
      }
      blurPass.enabled = curStrength > 0.002;
      applyUniforms(elapsedSeconds, aspect);
    },

    render: () => {
      // Bypass offscreen render target + MSAA resolve + OutputPass whenever motion blur is inactive
      // (title screen, standstill, slow cruise, or user-disabled) for maximum FPS on all GPUs.
      if (!enabled || curStrength <= 0.003) {
        renderer.render(scene, camera);
      } else {
        composer.render();
      }
    },

    setSize: (nextW: number, nextH: number, nextPixelRatio: number) => {
      composer.setPixelRatio(nextPixelRatio);
      composer.setSize(Math.max(1, nextW), Math.max(1, nextH));
    },

    setQuality: (quality: GraphicsQuality) => {
      const nextBlurSamples =
        isSoftwareGl || quality === 'low' ? 6 : quality === 'medium' ? 8 : 10;
      if (blurPass.material.defines?.BLUR_SAMPLES !== nextBlurSamples) {
        blurPass.material.defines = { BLUR_SAMPLES: nextBlurSamples };
        blurPass.material.needsUpdate = true;
      }
      const nextMsaa = isSoftwareGl || quality === 'low' ? 0 : quality === 'medium' ? 2 : 4;
      if (renderTarget.samples !== nextMsaa) {
        renderTarget.samples = nextMsaa;
        renderTarget.dispose();
        if (composer.renderTarget2 && composer.renderTarget2 !== renderTarget) {
          composer.renderTarget2.samples = nextMsaa;
          composer.renderTarget2.dispose();
        }
      }
    },

    setEnabled: (nextEnabled: boolean) => {
      enabled = nextEnabled;
      if (!enabled) {
        curStrength = 0;
        blurPass.enabled = false;
      }
    },

    getCurrentStrength: () => curStrength,

    dispose: () => {
      blurPass.dispose();
      outputPass.dispose();
      renderPass.dispose();
      renderTarget.dispose();
      composer.dispose();
    },
  };
}
