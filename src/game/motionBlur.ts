import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  clampBloomIntensity,
  clampMotionBlurIntensity,
  DEFAULT_BLOOM_INTENSITY,
  DEFAULT_MOTION_BLUR_INTENSITY,
} from './graphics';
import type { CameraMode, GamePhase, GraphicsQuality } from './types';

export const MOTION_BLUR_MIN_SPEED_MS = 3.5; // ~12.6 km/h activation threshold
export const MOTION_BLUR_MAX_SPEED_MS = 19.5; // ~70.2 km/h aero sprint peak

export interface BloomTargetParams {
  enabled: boolean;
  strength: number;
  radius: number;
  threshold: number;
}

/**
 * Pure deterministic mapping from the user's Bloom Intensity slider (0..100%)
 * to UnrealBloomPass parameters calibrated strictly for high-luminance HDR peaks
 * (solar disk, bike light, night reflectors) so normal terrain, walls, and sky never glow.
 */
export function computeBloomParams(bloomIntensityPercent: number): BloomTargetParams {
  const clamped = clampBloomIntensity(bloomIntensityPercent);
  if (clamped <= 0) {
    return {
      enabled: false,
      strength: 0,
      radius: 0.24,
      threshold: 1.38,
    };
  }
  const norm = clamped / 100;
  return {
    enabled: true,
    // Subtle restrained glow curve so even higher settings never wash out or over-glow the scene
    strength: Math.pow(norm, 1.35) * 0.36,
    radius: 0.2 + norm * 0.2,
    // High linear-HDR threshold (>1.16) isolates only genuine bright emissive highlights
    threshold: 1.38 - norm * 0.22,
  };
}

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
  maxSpeedMs = MOTION_BLUR_MAX_SPEED_MS,
  intensityPercent = 100
): MotionBlurTargetParams {
  const isCockpitLike = cameraMode === 'cockpit' || cameraMode === 'knees';
  const baseCenterY =
    isCockpitLike ? 0.56 : cameraMode === 'hood' ? 0.53 : 0.50;
  const intensityScale = clampMotionBlurIntensity(intensityPercent) / 100;

  if (
    phase === 'title' ||
    cameraMode === 'showcase' ||
    cameraMode === 'orbit' ||
    intensityScale <= 0
  ) {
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

  // Responsive progressive ramp so cruising speeds (25-45 km/h) clearly convey speed up to 70 km/h sprint
  const cameraSpeedBoost = cameraMode === 'chase' ? 1.0 : 0.96;
  const strength = clamp(Math.pow(norm, 1.08) * cameraSpeedBoost * intensityScale, 0, 1.0);
  const centerX = 0.5 - clamp(steerAngle * 0.14, -0.09, 0.09);
  const turnShear = clamp(steerAngle, -0.6, 0.6) * norm * 0.30 * intensityScale;
  const chromaticAmount = smoothstep(0.24, 1.0, norm) * 0.0056 * intensityScale;
  const vignetteAmount = norm * norm * 0.15 * intensityScale;
  const cockpitProtect = isCockpitLike ? 1.0 : 0.0;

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

export const BIKE_MOTION_BLUR_SCALE = 0.4; // 40% blur on bike, handlebars, and rider arms vs world objects

/**
 * Custom Three.js post-processing shader for depth-aware speed-driven radial optical-flow motion blur.
 * Uses the WebGL2 scene depth buffer so:
 *  - Open sky, clouds, and distant horizon hills remain crystal-clear (depth-based skyClarityMask)
 *  - Close road signs, passing trees, and overhead arches get full motion blur even above the horizon
 *  - Bike frame, handlebars, computer, and rider arms receive 40% of surrounding world blur
 */
export const SpeedMotionBlurShader = {
  name: 'SpeedMotionBlurShader',
  defines: {
    BLUR_SAMPLES: 12,
  },
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uUseDepth: { value: 0.0 },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 900.0 },
    uCameraModeId: { value: 0.0 }, // 0 = cockpit, 1 = hood, 2 = chase
    uBikeBlurScale: { value: BIKE_MOTION_BLUR_SCALE },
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
    uniform sampler2D tDepth;
    uniform float uUseDepth;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uCameraModeId;
    uniform float uBikeBlurScale;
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

    float getLinearDepth(float depthSample, float nearZ, float farZ) {
      float zNdc = depthSample * 2.0 - 1.0;
      return (2.0 * nearZ * farZ) / max(0.0001, (farZ + nearZ - zNdc * (farZ - nearZ)));
    }

    // Guard against any non-finite HalfFloat texel poisoning the blur kernel or output
    vec3 sanitizeHdr(vec3 c) {
      vec3 safe = vec3(
        (c.r == c.r) ? c.r : 0.0,
        (c.g == c.g) ? c.g : 0.0,
        (c.b == c.b) ? c.b : 0.0
      );
      return clamp(safe, vec3(0.0), vec3(64.0));
    }

    float computeBikeMask(float linearDepth, vec2 uv, float modeId) {
      if (modeId < 0.5) {
        // First-person Rider view: bike frame, handlebars, computer, and translucent arms sit within 0.1..1.45m
        return 1.0 - smoothstep(1.32, 1.68, linearDepth);
      } else if (modeId < 1.5) {
        // Over-the-shoulder view: bike & rider sit within ~2.6m of camera
        float lateralBand = 1.0 - smoothstep(0.24, 0.46, abs(uv.x - 0.5));
        return (1.0 - smoothstep(2.25, 2.75, linearDepth)) * lateralBand;
      } else {
        // Chase cam: cyclist + bike sit ~3.1..4.7m ahead in center-lower silhouette (keep outer tarmac at 100%)
        float centerBand =
          (1.0 - smoothstep(0.13, 0.24, abs(uv.x - 0.5))) *
          (1.0 - smoothstep(0.48, 0.68, uv.y));
        return (1.0 - smoothstep(4.35, 4.95, linearDepth)) * centerBand;
      }
    }

    void main() {
      vec4 baseColor = texture2D(tDiffuse, vUv);
      vec3 finalCol = sanitizeHdr(baseColor.rgb);

      if (uStrength > 0.001) {
        vec2 delta = vUv - uCenter;
        // Aspect-corrected radial distance so focal clear zone is a smooth natural oval
        vec2 aspectDelta = vec2(delta.x * uAspect * 0.62, delta.y);
        float radialDist = length(aspectDelta);

        // Tight clear central focus protects vanishing point while trees, signs & overhead arches blur crisply
        float edgeMask = smoothstep(0.06, 0.36, radialDist);

        // Depth-aware masks: keep open sky & far hills crystal-clear while allowing close trees,
        // road signs, and overhead arches above the horizon to receive full motion blur!
        float linearDepth = 60.0;
        float skyClarityMask = 1.0 - smoothstep(uCenter.y + 0.015, uCenter.y + 0.18, vUv.y);
        float bikeMask = 0.0;
        float nearObjectBoost = 1.0;

        if (uUseDepth > 0.5) {
          float rawDepth = texture2D(tDepth, vUv).x;
          linearDepth = getLinearDepth(rawDepth, uCameraNear, uCameraFar);
          // Sky dome & far background hills (>200m) stay razor sharp; close trees/signs/arches (<185m) get full blur
          skyClarityMask = (rawDepth >= 0.9996) ? 0.0 : (1.0 - smoothstep(175.0, 290.0, linearDepth));
          bikeMask = computeBikeMask(linearDepth, vUv, uCameraModeId);
          // Close roadside objects (signs, trees, arches, walls within ~45m) move faster across view
          nearObjectBoost = 1.0 + (1.0 - smoothstep(6.0, 46.0, linearDepth)) * (1.0 - bikeMask) * 0.72;
        }

        // Emphasize ground-rush along lower peripheral road shoulders, dry-stone walls, and verges
        float groundRush = 1.0 + (1.0 - smoothstep(0.0, max(0.01, uCenter.y), vUv.y)) * 0.62;

        // Scale blur on bike, handlebars, and arms to 40% of surrounding world objects
        float protectFactor = 1.0;
        if (uUseDepth > 0.5) {
          protectFactor = mix(1.0, uBikeBlurScale, bikeMask);
        } else {
          float cockpitZone =
            (1.0 - smoothstep(0.08, 0.24, abs(vUv.x - 0.5))) *
            (1.0 - smoothstep(0.08, 0.32, vUv.y));
          protectFactor = mix(1.0, uBikeBlurScale, cockpitZone * uCockpitProtect);
        }

        // Ensure close overhead arches & signs still get strong radial blur even near upper center
        float upperObjectBoost =
          (uUseDepth > 0.5 && vUv.y > uCenter.y)
            ? (1.0 + (1.0 - smoothstep(8.0, 55.0, linearDepth)) * 0.55)
            : 1.0;

        float blurMask = edgeMask * groundRush * nearObjectBoost * upperObjectBoost * protectFactor * skyClarityMask;
        vec2 radialDir = delta;
        vec2 tangentDir = vec2(-delta.y, delta.x) * uTurnShear;
        vec2 velocity = (radialDir + tangentDir) * (uStrength * 0.22 * blurMask);

        // Skip multi-tap loop completely for open sky & central vanishing point
        if (dot(velocity, velocity) > 0.00000016) {
          float jitter = ign(gl_FragCoord.xy + vec2(fract(uTime * 1.37) * 59.0, fract(uTime * 2.11) * 43.0)) - 0.5;

          // Seed accumulator with already-fetched baseColor (t = 0) so we do 1 fewer texture lookup
          vec3 accum = baseColor.rgb;
          float totalWeight = 1.0;

          const int SAMPLES = BLUR_SAMPLES;
          float fSamples = float(SAMPLES);

          for (int i = 1; i < SAMPLES; i++) {
            // Sample inward toward the vanishing point for unmistakable forward radial speed streaking
            float t = (float(i) + 0.30 + jitter * 0.75) / fSamples;
            float w = 1.0 - t * 0.36;
            vec2 sampleUv = clamp(vUv - velocity * t, vec2(0.001), vec2(0.999));

            if (uUseDepth > 0.5) {
              float sRawDepth = texture2D(tDepth, sampleUv).x;
              float sLinearDepth = getLinearDepth(sRawDepth, uCameraNear, uCameraFar);
              float sBikeMask = computeBikeMask(sLinearDepth, sampleUv, uCameraModeId);
              // Prevent near-camera bike/bars from smearing dark halos over background world & vice versa
              if (bikeMask < 0.5 && sBikeMask > 0.5) {
                w *= 0.15;
              } else if (bikeMask > 0.5 && sBikeMask < 0.5) {
                w *= 0.35;
              }
            }

            accum += sanitizeHdr(texture2D(tDiffuse, sampleUv).rgb) * w;
            totalWeight += w;
          }

          finalCol = accum / totalWeight;

          // Subtle peripheral chromatic dispersion along world speed zone (reduced on bike, zero over sky)
          if (uChromatic > 0.0001 && skyClarityMask > 0.01) {
            vec2 caOffset = delta * uChromatic * edgeMask * protectFactor * skyClarityMask;
            float rChan = sanitizeHdr(texture2D(tDiffuse, clamp(vUv + caOffset, vec2(0.001), vec2(0.999))).rgb).r;
            float bChan = sanitizeHdr(texture2D(tDiffuse, clamp(vUv - caOffset, vec2(0.001), vec2(0.999))).rgb).b;
            finalCol.r = mix(finalCol.r, rChan, 0.42);
            finalCol.b = mix(finalCol.b, bChan, 0.42);
          }
        }

        // Subtle peripheral tunnel vignette to heighten sprint focus while keeping sky vivid and clear
        float vig = 1.0 - smoothstep(0.42, 1.05, radialDist) * uVignette * skyClarityMask;
        finalCol *= vig;
      }

      gl_FragColor = vec4(finalCol, baseColor.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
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
  setMotionBlurIntensity: (intensityPercent: number) => void;
  setBloomIntensity: (intensityPercent: number) => void;
  prewarm: () => void;
  getCurrentStrength: () => number;
  getBloomStrength: () => number;
  dispose: () => void;
}

function createSceneDepthTexture(width: number, height: number): THREE.DepthTexture {
  const depthTex = new THREE.DepthTexture(
    Math.max(1, width),
    Math.max(1, height),
    THREE.UnsignedIntType
  );
  depthTex.format = THREE.DepthFormat;
  depthTex.minFilter = THREE.NearestFilter;
  depthTex.magFilter = THREE.NearestFilter;
  depthTex.generateMipmaps = false;
  return depthTex;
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
  const rtW = Math.max(1, Math.floor(width * pixelRatio));
  const rtH = Math.max(1, Math.floor(height * pixelRatio));

  // Zero-MSAA HalfFloat render target eliminates costly 4x MSAA full-screen HDR buffer resolves
  const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    samples: 0,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  // Attach independent WebGL2 DepthTextures to both ping-pong buffers so RenderPass always writes
  // scene depth into readBuffer.depthTexture regardless of frame parity!
  const depthTex1 = createSceneDepthTexture(rtW, rtH);
  const depthTex2 = createSceneDepthTexture(rtW, rtH);
  composer.renderTarget1.depthTexture = depthTex1;
  composer.renderTarget2.depthTexture = depthTex2;

  composer.setPixelRatio(pixelRatio);
  composer.setSize(Math.max(1, width), Math.max(1, height));

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Compact 0.35x-resolution linear-HDR UnrealBloomPass for ultra-low GPU fillrate overhead
  const initialBloom = computeBloomParams(DEFAULT_BLOOM_INTENSITY);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.35)), Math.max(1, Math.floor(height * 0.35))),
    initialBloom.strength,
    initialBloom.radius,
    initialBloom.threshold
  );
  bloomPass.enabled = !isSoftwareGl && initialBloom.enabled;
  composer.addPass(bloomPass);

  const blurPass = new ShaderPass(SpeedMotionBlurShader);
  blurPass.material.toneMapped = true;
  blurPass.material.defines = {
    BLUR_SAMPLES:
      isSoftwareGl || initialQuality === 'low' ? 7 : initialQuality === 'medium' ? 10 : 12,
  };
  blurPass.material.needsUpdate = true;
  composer.addPass(blurPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Smoothly damped uniform state (zero allocations in per-frame update)
  let enabled = true;
  let motionBlurIntensity = DEFAULT_MOTION_BLUR_INTENSITY;
  let bloomParams: BloomTargetParams = initialBloom;
  let curStrength = 0;
  let curCenterX = 0.5;
  let curCenterY = 0.56;
  let curTurnShear = 0;
  let curChromatic = 0;
  let curVignette = 0;
  let curCockpitProtect = 1.0;
  let curCameraModeId = 0.0;

  function syncBloomPass() {
    const active = !isSoftwareGl && bloomParams.enabled && bloomParams.strength > 0.001;
    bloomPass.enabled = active;
    bloomPass.strength = active ? bloomParams.strength : 0;
    bloomPass.radius = bloomParams.radius;
    bloomPass.threshold = bloomParams.threshold;
  }
  syncBloomPass();

  function applyUniforms(elapsedSeconds: number, aspect: number) {
    const u = blurPass.uniforms;
    u.uStrength.value = curStrength;
    (u.uCenter.value as THREE.Vector2).set(curCenterX, curCenterY);
    u.uAspect.value = Math.max(0.5, aspect);
    u.uTurnShear.value = curTurnShear;
    u.uChromatic.value = curChromatic;
    u.uVignette.value = curVignette;
    u.uCockpitProtect.value = curCockpitProtect;
    u.uCameraModeId.value = curCameraModeId;
    u.uBikeBlurScale.value = BIKE_MOTION_BLUR_SCALE;
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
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
      curCameraModeId =
        cameraMode === 'cockpit' || cameraMode === 'knees'
          ? 0.0
          : cameraMode === 'hood'
            ? 1.0
            : 2.0;

      if (!enabled || motionBlurIntensity <= 0) {
        curStrength = 0;
        curTurnShear = 0;
        curChromatic = 0;
        curVignette = 0;
        curCockpitProtect = 0;
        blurPass.enabled = false;
        applyUniforms(elapsedSeconds, aspect);
        return;
      }
      const target = computeMotionBlurParams(
        speedMs,
        steerAngle,
        cameraMode,
        phase,
        MOTION_BLUR_MAX_SPEED_MS,
        motionBlurIntensity
      );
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
      const blurActive = enabled && motionBlurIntensity > 0 && curStrength > 0.003;
      const bloomActive = bloomPass.enabled && bloomPass.strength > 0.001;
      blurPass.enabled = blurActive;
      // When motion blur is active, blurPass outputs directly to screen with fused ACES + sRGB,
      // skipping the separate full-screen OutputPass completely!
      outputPass.enabled = !blurActive && bloomActive;

      // Bypass offscreen render target whenever both Bloom and Motion Blur are inactive
      if (!blurActive && !bloomActive) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      } else {
        // Bind the exact depth texture RenderPass will write into on this frame
        const activeDepthTex = composer.readBuffer.depthTexture ?? null;
        blurPass.uniforms.tDepth.value = activeDepthTex;
        blurPass.uniforms.uUseDepth.value = activeDepthTex ? 1.0 : 0.0;
        blurPass.uniforms.uCameraNear.value = camera.near;
        blurPass.uniforms.uCameraFar.value = camera.far;
        composer.render();
        blurPass.uniforms.tDepth.value = null;
      }
    },

    setSize: (nextW: number, nextH: number, nextPixelRatio: number) => {
      composer.setPixelRatio(nextPixelRatio);
      composer.setSize(Math.max(1, nextW), Math.max(1, nextH));
      bloomPass.setSize(
        Math.max(1, Math.floor(nextW * 0.35)),
        Math.max(1, Math.floor(nextH * 0.35))
      );
    },

    setQuality: (quality: GraphicsQuality) => {
      const nextBlurSamples =
        isSoftwareGl || quality === 'low' ? 7 : quality === 'medium' ? 10 : 12;
      if (blurPass.material.defines?.BLUR_SAMPLES !== nextBlurSamples) {
        blurPass.material.defines = { BLUR_SAMPLES: nextBlurSamples };
        blurPass.material.needsUpdate = true;
      }
    },

    setEnabled: (nextEnabled: boolean) => {
      enabled = nextEnabled;
      if (!enabled) {
        curStrength = 0;
        blurPass.enabled = false;
      }
    },

    setMotionBlurIntensity: (intensityPercent: number) => {
      motionBlurIntensity = clampMotionBlurIntensity(intensityPercent);
      if (motionBlurIntensity <= 0) {
        curStrength = 0;
        blurPass.enabled = false;
      }
    },

    setBloomIntensity: (intensityPercent: number) => {
      bloomParams = computeBloomParams(intensityPercent);
      syncBloomPass();
    },

    prewarm: () => {
      if (isSoftwareGl) return;
      try {
        const tmpScene = new THREE.Scene();
        const tmpCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const tmpGeo = new THREE.PlaneGeometry(2, 2);
        const blurQuad = new THREE.Mesh(tmpGeo, blurPass.material);
        const outQuad = new THREE.Mesh(tmpGeo, outputPass.material);
        tmpScene.add(blurQuad, outQuad);
        renderer.compile(tmpScene, tmpCam);
        tmpGeo.dispose();
      } catch {
        // Ignore if WebGL context is unavailable
      }
    },

    getCurrentStrength: () => curStrength,

    getBloomStrength: () => (bloomPass.enabled ? bloomPass.strength : 0),

    dispose: () => {
      bloomPass.dispose();
      blurPass.dispose();
      outputPass.dispose();
      renderPass.dispose();
      depthTex1.dispose();
      depthTex2.dispose();
      renderTarget.dispose();
      composer.dispose();
    },
  };
}

