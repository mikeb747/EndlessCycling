import * as THREE from 'three';
import type { AtmosphereState, RgbColor, WeatherMode } from './types';
import { ART_TECHNIQUES } from './storybookStyle';

export interface DistanceFogParams {
  /** Mid-to-far aerial perspective haze color separating layered hills */
  aerialColor: RgbColor;
  /** Exact horizon dissolve color that hides the outer terrain & fell edge seamlessly */
  horizonColor: RgbColor;
  /** Directional atmospheric sun/morning/dusk in-scatter tint */
  sunScatterColor: RgbColor;
  /** Normalized sun direction for subtle forward scattering */
  sunDirection: { x: number; y: number; z: number };
  /** Distance-based exponential-squared aerial haze density */
  density: number;
  /** Radial distance (m) where terrain-edge horizon curtain begins */
  edgeStart: number;
  /** Radial distance (m) where terrain-edge horizon curtain reaches 100% sky blend */
  edgeEnd: number;
  /** Exponential vertical falloff so valley hollows gather slightly deeper mist */
  heightFalloff: number;
  /** Strength of directional sun/horizon glow in-scattering through distant mist */
  scatterStrength: number;
  /** Maximum fog opacity cap [0..1] so Sunny/Clear distant hills retain crisp silhouette & color */
  maxFogOpacity: number;
}

export interface DistanceFogUniforms {
  uAtmoFogColor: { value: THREE.Color };
  uAtmoFogHorizonColor: { value: THREE.Color };
  uAtmoFogSunColor: { value: THREE.Color };
  uAtmoFogSunDir: { value: THREE.Vector3 };
  /** x: density, y: edgeStart, z: edgeEnd, w: heightFalloff */
  uAtmoFogParams: { value: THREE.Vector4 };
  uAtmoFogScatterStrength: { value: number };
  uAtmoFogMaxOpacity: { value: number };
  uAtmoFogCameraY: { value: number };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  };
}

function circularBell(hour: number, center: number, width: number): number {
  const raw = Math.abs((((hour - center) % 24) + 24) % 24);
  const diff = Math.min(raw, 24 - raw);
  const norm = diff / Math.max(0.1, width);
  return Math.exp(-norm * norm);
}

/**
 * Pure deterministic mapping from atmosphere state, weather preset, and time of day
 * to custom distance-based atmospheric fog shader parameters.
 *
 * - Provides layered aerial perspective across rolling hills & distant fells.
 * - Guarantees a smooth horizon curtain fade before the terrain / fell mesh outer edge.
 * - Reflects morning orange cast, dusk pink cast, vivid sunny azure, and thick weather mists.
 */
export function computeDistanceFogParams(
  atmo: AtmosphereState,
  weather: WeatherMode,
  rawTimeOfDay: number
): DistanceFogParams {
  const hour = ((rawTimeOfDay % 24) + 24) % 24;
  const daylight = clamp(atmo.daylightFactor, 0, 1);
  const nightFactor = 1 - daylight;

  // Time-of-day atmospheric tints (subtle morning orange & dusk pink)
  const morningWeight = circularBell(hour, 6.8, 2.0);
  const duskWeight = circularBell(hour, 17.8, 1.9);

  // Weather baseline distance & density tuning
  // On Sunny and Clear, push edge dissolve well past the 430–720m distant mountain ring and cap
  // maxFogOpacity so distant hills stay crisp dark green/heather/slate-rock (never washed white!).
  let density = 0.00050;
  let edgeStart = 800;
  let edgeEnd = 1140;
  let heightFalloff = 0.015;
  let scatterStrength = 0.14;
  let maxFogOpacity = 0.48;

  if (weather === 'sunny') {
    density = 0.00042;
    edgeStart = 840;
    edgeEnd = 1180;
    heightFalloff = 0.016;
    scatterStrength = 0.15;
    maxFogOpacity = 0.38;
  } else if (weather === 'cloudy') {
    density = 0.00205;
    edgeStart = 275;
    edgeEnd = 545;
    heightFalloff = 0.0095;
    scatterStrength = 0.1;
    maxFogOpacity = 0.94;
  } else if (weather === 'rain') {
    density = 0.0041;
    edgeStart = 185;
    edgeEnd = 415;
    heightFalloff = 0.007;
    scatterStrength = 0.04;
    maxFogOpacity = 0.99;
  } else if (weather === 'fog') {
    density = 0.0132;
    edgeStart = 76;
    edgeEnd = 215;
    heightFalloff = 0.0045;
    scatterStrength = 0.09;
    maxFogOpacity = 1.0;
  } else if (weather === 'storm') {
    density = 0.0064;
    edgeStart = 145;
    edgeEnd = 345;
    heightFalloff = 0.006;
    scatterStrength = 0.02;
    maxFogOpacity = 1.0;
  }

  // Nocturnal air tightens horizon edge slightly so outer terrain edges melt seamlessly into night sky
  const isFairWeather = weather === 'sunny' || weather === 'clear';
  density *= 1 + nightFactor * 0.24 + (morningWeight + duskWeight) * (isFairWeather ? 0.04 : 0.08);
  edgeStart *= 1 - nightFactor * 0.12;
  edgeEnd *= 1 - nightFactor * 0.10;
  if (nightFactor > 0.4 && isFairWeather) {
    maxFogOpacity = lerp(maxFogOpacity, 0.82, clamp((nightFactor - 0.4) / 0.6, 0, 1));
  }

  // Aerial perspective haze color: cool mountain slate-blue on Sunny/Clear days (matching real
  // distant mountain photography — crisp silhouettes with cool blue depth, zero white-out),
  // subtle dusty twilight blue-warmth at dawn/dusk, and damp mist grey in rain/fog/storm.
  const crispMountainBlue: RgbColor = {
    r: lerp(0.08, weather === 'sunny' ? 0.34 : 0.40, daylight),
    g: lerp(0.12, weather === 'sunny' ? 0.50 : 0.56, daylight),
    b: lerp(0.24, weather === 'sunny' ? 0.72 : 0.75, daylight),
  };

  // Distance technique: mix far hills towards the sky colour — lighter,
  // greyer and bluer with distance (six greens: distant hills). The mix
  // target is the sky itself (mid/horizon blend), not just fog colour,
  // capped by ART_TECHNIQUES.distanceSkyMix so silhouettes stay readable.
  const skyMixTarget = lerpColor(atmo.skyMid, atmo.skyHorizon, 0.45);
  let aerialColor = isFairWeather
    ? lerpColor(
        crispMountainBlue,
        lerpColor(atmo.fogColor, skyMixTarget, 0.65),
        ART_TECHNIQUES.distanceSkyMix * daylight
      )
    : lerpColor(atmo.fogColor, skyMixTarget, ART_TECHNIQUES.distanceSkyMix * 0.5);

  const clearAirFactor = isFairWeather
    ? 0.42
    : weather === 'cloudy' || weather === 'fog'
      ? 0.45
      : 0.2;

  if (morningWeight > 0.01) {
    const morningHaze: RgbColor = isFairWeather
      ? { r: 0.52, g: 0.54, b: 0.64 }
      : { r: 0.96, g: 0.72, b: 0.48 };
    aerialColor = lerpColor(aerialColor, morningHaze, morningWeight * 0.34 * clearAirFactor);
  }
  if (duskWeight > 0.01) {
    const duskHaze: RgbColor = isFairWeather
      ? { r: 0.54, g: 0.46, b: 0.60 }
      : { r: 0.95, g: 0.64, b: 0.74 };
    aerialColor = lerpColor(aerialColor, duskHaze, duskWeight * 0.38 * clearAirFactor);
  }

  // Exact sky horizon color ensures zero seam at the terrain / distant mountain edge
  const horizonColor: RgbColor = lerpColor(atmo.skyHorizon, atmo.fogColor, weather === 'fog' ? 0.35 : 0.12);

  // Directional sun-scatter glow color
  let sunScatterColor: RgbColor = { ...atmo.sunColor };
  if (morningWeight > 0.01) {
    sunScatterColor = lerpColor(sunScatterColor, { r: 1.0, g: 0.68, b: 0.34 }, morningWeight * 0.55);
  } else if (duskWeight > 0.01) {
    sunScatterColor = lerpColor(sunScatterColor, { r: 1.0, g: 0.62, b: 0.74 }, duskWeight * 0.58);
  }

  scatterStrength *= clamp(daylight * 0.85 + (morningWeight + duskWeight) * 0.4, 0, 1.15);

  return {
    aerialColor,
    horizonColor,
    sunScatterColor,
    sunDirection: { ...atmo.sunDirection },
    density,
    edgeStart,
    edgeEnd,
    heightFalloff,
    scatterStrength,
    maxFogOpacity,
  };
}

export function createDistanceFogUniforms(): DistanceFogUniforms {
  return {
    uAtmoFogColor: { value: new THREE.Color(0x5a82b5) },
    uAtmoFogHorizonColor: { value: new THREE.Color(0xbce2fa) },
    uAtmoFogSunColor: { value: new THREE.Color(0xfff5d8) },
    uAtmoFogSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uAtmoFogParams: { value: new THREE.Vector4(0.00050, 800, 1140, 0.015) },
    uAtmoFogScatterStrength: { value: 0.14 },
    uAtmoFogMaxOpacity: { value: 0.40 },
    uAtmoFogCameraY: { value: 2.0 },
  };
}

export function syncDistanceFogUniforms(
  uniforms: DistanceFogUniforms,
  params: DistanceFogParams,
  cameraY: number
): void {
  uniforms.uAtmoFogColor.value.setRGB(
    params.aerialColor.r,
    params.aerialColor.g,
    params.aerialColor.b
  );
  uniforms.uAtmoFogHorizonColor.value.setRGB(
    params.horizonColor.r,
    params.horizonColor.g,
    params.horizonColor.b
  );
  uniforms.uAtmoFogSunColor.value.setRGB(
    params.sunScatterColor.r,
    params.sunScatterColor.g,
    params.sunScatterColor.b
  );
  uniforms.uAtmoFogSunDir.value
    .set(params.sunDirection.x, params.sunDirection.y, params.sunDirection.z)
    .normalize();
  uniforms.uAtmoFogParams.value.set(
    params.density,
    params.edgeStart,
    params.edgeEnd,
    params.heightFalloff
  );
  uniforms.uAtmoFogScatterStrength.value = params.scatterStrength;
  uniforms.uAtmoFogMaxOpacity.value = params.maxFogOpacity;
  uniforms.uAtmoFogCameraY.value = cameraY;
}

/**
 * Injects custom radial distance-based atmospheric fog with height attenuation,
 * hill-depth aerial perspective, directional sun scatter, and smooth terrain-edge
 * horizon dissolve into any Three.js material shader, preserving prior onBeforeCompile hooks.
 */
export function attachDistanceFogShader(
  material: THREE.Material,
  fogUniforms: DistanceFogUniforms
): void {
  const matAny = material as THREE.MeshStandardMaterial;
  if (matAny.fog === false || material.userData?.distanceFogAttached) {
    return;
  }
  // Skip custom ShaderMaterials and SpriteMaterials (SpriteMaterial vertex shader does not declare `transformed`)
  if (
    (material as THREE.ShaderMaterial).isShaderMaterial ||
    (material as THREE.SpriteMaterial).isSpriteMaterial
  ) {
    return;
  }

  material.userData = {
    ...material.userData,
    distanceFogAttached: true,
  };

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey =
    typeof material.customProgramCacheKey === 'function'
      ? material.customProgramCacheKey.bind(material)
      : null;

  material.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : 'std'}-distfog-v3`;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }

    shader.uniforms.uAtmoFogColor = fogUniforms.uAtmoFogColor;
    shader.uniforms.uAtmoFogHorizonColor = fogUniforms.uAtmoFogHorizonColor;
    shader.uniforms.uAtmoFogSunColor = fogUniforms.uAtmoFogSunColor;
    shader.uniforms.uAtmoFogSunDir = fogUniforms.uAtmoFogSunDir;
    shader.uniforms.uAtmoFogParams = fogUniforms.uAtmoFogParams;
    shader.uniforms.uAtmoFogScatterStrength = fogUniforms.uAtmoFogScatterStrength;
    shader.uniforms.uAtmoFogMaxOpacity = fogUniforms.uAtmoFogMaxOpacity;
    shader.uniforms.uAtmoFogCameraY = fogUniforms.uAtmoFogCameraY;

    const hasTransformed = shader.vertexShader.includes('#include <begin_vertex>');
    const localPosExpr = hasTransformed ? 'transformed' : 'position';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <fog_pars_vertex>',
        `#include <fog_pars_vertex>
         #ifdef USE_FOG
           varying float vAtmoDist;
           varying vec3 vAtmoWorldPos;
         #endif`
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
         #ifdef USE_FOG
           vAtmoDist = length( mvPosition.xyz );
           vec4 atmoWp = vec4( ${localPosExpr}, 1.0 );
           #ifdef USE_INSTANCING
             atmoWp = instanceMatrix * atmoWp;
           #endif
           atmoWp = modelMatrix * atmoWp;
           vAtmoWorldPos = atmoWp.xyz;
         #endif`
      );

    // Apply atmospheric distance fog in calibrated scene-linear HDR right after <opaque_fragment>
    // (before <tonemapping_fragment> and <colorspace_fragment>) so direct rendering (stationary)
    // and EffectComposer post-processing (moving >14 km/h) apply ACES tone mapping + sRGB encoding
    // identically and distant hills never wash out to white.
    const linearAtmoFogBlock = `#ifdef USE_FOG
           float atmoDist = vAtmoDist;
           float atmoDensity = uAtmoFogParams.x;
           float atmoEdgeStart = uAtmoFogParams.y;
           float atmoEdgeEnd = uAtmoFogParams.z;
           float atmoHeightFalloff = uAtmoFogParams.w;

           // 1. Height-modulated aerial perspective haze for crisp depth separation of distant hills
           float relHeight = max( 0.0, vAtmoWorldPos.y - ( uAtmoFogCameraY - 6.0 ) );
           float heightAtten = exp( -relHeight * atmoHeightFalloff );
           float effDist = atmoDist * mix( 0.65, 1.05, heightAtten );
           float aerialFactor = 1.0 - exp( -effDist * effDist * atmoDensity * atmoDensity );

           // 2. Smooth terrain-edge horizon dissolve curtain to hide outer terrain & fell edges cleanly
           float edgeFade = smoothstep( atmoEdgeStart, atmoEdgeEnd, atmoDist );
           edgeFade = edgeFade * edgeFade * ( 3.0 - 2.0 * edgeFade );

           float totalFog = clamp( max( aerialFactor, edgeFade ), 0.0, uAtmoFogMaxOpacity );

           // Keep mid-to-far mountains tinted with cool aerial slate-blue; only blend to bright sky horizon at world edge
           vec3 finalFogCol = mix(
             uAtmoFogColor,
             uAtmoFogHorizonColor,
             clamp( edgeFade * 0.88 + smoothstep( 0.55, 0.98, totalFog ) * 0.35, 0.0, 1.0 )
           );

           // Dual-lobe Mie directional morning-orange / dusk-pink / sunlight in-scattering
           vec3 atmoViewRay = normalize( vAtmoWorldPos - cameraPosition );
           float sunAlign = max( dot( atmoViewRay, normalize( uAtmoFogSunDir ) ), 0.0 );
           float horizonBand = 1.0 - smoothstep( 0.0, 0.58, abs( atmoViewRay.y ) );
           float mieBroadLobe = pow( sunAlign, 3.0 ) * 0.34;
           float mieRimLobe = pow( sunAlign, 14.0 ) * 0.65;
           float mieScatter = ( mieBroadLobe + mieRimLobe * ( 0.65 + 0.35 * horizonBand ) )
             * uAtmoFogScatterStrength
             * mix( 0.82, 1.15, heightAtten )
             * smoothstep( 24.0, 235.0, atmoDist );
           finalFogCol += uAtmoFogSunColor * mieScatter;

           // Match SKY_FRAG's exact sRGB -> calibrated scene-linear HDR transform so hills never whiten
           vec3 linearFogCol = pow( max( finalFogCol, vec3( 0.0 ) ), vec3( 2.2 ) ) * 0.88;
           gl_FragColor.rgb = mix( gl_FragColor.rgb, linearFogCol, totalFog );
         #endif`;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_pars_fragment>',
      `#include <fog_pars_fragment>
         #ifdef USE_FOG
           varying float vAtmoDist;
           varying vec3 vAtmoWorldPos;
           uniform vec3 uAtmoFogColor;
           uniform vec3 uAtmoFogHorizonColor;
           uniform vec3 uAtmoFogSunColor;
           uniform vec3 uAtmoFogSunDir;
           uniform vec4 uAtmoFogParams;
           uniform float uAtmoFogScatterStrength;
           uniform float uAtmoFogMaxOpacity;
           uniform float uAtmoFogCameraY;
         #endif`
    );

    if (shader.fragmentShader.includes('#include <opaque_fragment>')) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
           ${linearAtmoFogBlock}`
        )
        .replace(
          '#include <fog_fragment>',
          `/* atmospheric distance fog applied in scene-linear HDR before tone mapping */`
        );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        linearAtmoFogBlock
      );
    }
  };

  material.needsUpdate = true;
}

/**
 * Applies the custom distance-based atmospheric fog shader to every fog-enabled mesh material
 * inside an Object3D hierarchy (idempotent and safe for instanced and standard meshes).
 */
export function applyDistanceFogToObject(
  root: THREE.Object3D,
  fogUniforms: DistanceFogUniforms
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    if (Array.isArray(mesh.material)) {
      for (let i = 0; i < mesh.material.length; i++) {
        attachDistanceFogShader(mesh.material[i], fogUniforms);
      }
    } else {
      attachDistanceFogShader(mesh.material, fogUniforms);
    }
  });
}
