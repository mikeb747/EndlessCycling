import * as THREE from 'three';
import type { AtmosphereState, RgbColor, WeatherMode } from './types';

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
}

export interface DistanceFogUniforms {
  uAtmoFogColor: { value: THREE.Color };
  uAtmoFogHorizonColor: { value: THREE.Color };
  uAtmoFogSunColor: { value: THREE.Color };
  uAtmoFogSunDir: { value: THREE.Vector3 };
  /** x: density, y: edgeStart, z: edgeEnd, w: heightFalloff */
  uAtmoFogParams: { value: THREE.Vector4 };
  uAtmoFogScatterStrength: { value: number };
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
  let density = 0.00078;
  let edgeStart = 395;
  let edgeEnd = 650;
  let heightFalloff = 0.0125;
  let scatterStrength = 0.22;

  if (weather === 'sunny') {
    density = 0.00072;
    edgeStart = 405;
    edgeEnd = 655;
    heightFalloff = 0.012;
    scatterStrength = 0.28;
  } else if (weather === 'cloudy') {
    density = 0.00205;
    edgeStart = 275;
    edgeEnd = 545;
    heightFalloff = 0.0095;
    scatterStrength = 0.1;
  } else if (weather === 'rain') {
    density = 0.0041;
    edgeStart = 185;
    edgeEnd = 415;
    heightFalloff = 0.007;
    scatterStrength = 0.04;
  } else if (weather === 'fog') {
    density = 0.0132;
    edgeStart = 76;
    edgeEnd = 215;
    heightFalloff = 0.0045;
    scatterStrength = 0.09;
  } else if (weather === 'storm') {
    density = 0.0064;
    edgeStart = 145;
    edgeEnd = 345;
    heightFalloff = 0.006;
    scatterStrength = 0.02;
  }

  // Nocturnal air tightens horizon edge slightly so outer terrain edges melt seamlessly into night sky
  density *= 1 + nightFactor * 0.24 + (morningWeight + duskWeight) * 0.08;
  edgeStart *= 1 - nightFactor * 0.12;
  edgeEnd *= 1 - nightFactor * 0.10;

  // Aerial perspective haze color: slightly deeper cool-blue separation on clear/sunny midday hills,
  // warm orange-tinted haze in morning, soft rosy-pink haze at dusk, damp grey in rain/fog/storm.
  const crispBlueHillHaze: RgbColor = {
    r: lerp(0.10, weather === 'sunny' ? 0.44 : 0.58, daylight),
    g: lerp(0.15, weather === 'sunny' ? 0.70 : 0.80, daylight),
    b: lerp(0.28, weather === 'sunny' ? 0.98 : 0.97, daylight),
  };

  let aerialColor =
    weather === 'sunny' || weather === 'clear'
      ? lerpColor(atmo.fogColor, crispBlueHillHaze, daylight * (weather === 'sunny' ? 0.52 : 0.34))
      : { ...atmo.fogColor };

  const clearAirFactor =
    weather === 'sunny' || weather === 'clear'
      ? 1.0
      : weather === 'cloudy' || weather === 'fog'
        ? 0.45
        : 0.2;

  if (morningWeight > 0.01) {
    const morningOrangeHaze: RgbColor = { r: 0.96, g: 0.72, b: 0.48 };
    aerialColor = lerpColor(aerialColor, morningOrangeHaze, morningWeight * 0.36 * clearAirFactor);
  }
  if (duskWeight > 0.01) {
    const duskPinkHaze: RgbColor = { r: 0.95, g: 0.64, b: 0.74 };
    aerialColor = lerpColor(aerialColor, duskPinkHaze, duskWeight * 0.42 * clearAirFactor);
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

  scatterStrength *= clamp(daylight * 0.85 + (morningWeight + duskWeight) * 0.55, 0, 1.25);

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
  };
}

export function createDistanceFogUniforms(): DistanceFogUniforms {
  return {
    uAtmoFogColor: { value: new THREE.Color(0x98c9f5) },
    uAtmoFogHorizonColor: { value: new THREE.Color(0xbce2fa) },
    uAtmoFogSunColor: { value: new THREE.Color(0xfff5d8) },
    uAtmoFogSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uAtmoFogParams: { value: new THREE.Vector4(0.00135, 335, 605, 0.0115) },
    uAtmoFogScatterStrength: { value: 0.22 },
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
  // Skip custom ShaderMaterials that do not include Three.js built-in fog chunks
  if ((material as THREE.ShaderMaterial).isShaderMaterial) {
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
    `${prevCacheKey ? prevCacheKey() : 'std'}-distfog-v2`;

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
    shader.uniforms.uAtmoFogCameraY = fogUniforms.uAtmoFogCameraY;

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
           vec4 atmoWp = vec4( transformed, 1.0 );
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
    // identically and distant hills never wash out to white while moving.
    const linearAtmoFogBlock = `#ifdef USE_FOG
           float atmoDist = vAtmoDist;
           float atmoDensity = uAtmoFogParams.x;
           float atmoEdgeStart = uAtmoFogParams.y;
           float atmoEdgeEnd = uAtmoFogParams.z;
           float atmoHeightFalloff = uAtmoFogParams.w;

           // 1. Height-modulated aerial perspective haze for crisp depth separation of distant hills
           float relHeight = max( 0.0, vAtmoWorldPos.y - ( uAtmoFogCameraY - 6.0 ) );
           float heightAtten = exp( -relHeight * atmoHeightFalloff );
           float effDist = atmoDist * mix( 0.68, 1.08, heightAtten );
           float aerialFactor = 1.0 - exp( -effDist * effDist * atmoDensity * atmoDensity );

           // 2. Smooth terrain-edge horizon dissolve curtain to hide outer terrain & fell edges cleanly
           float edgeFade = smoothstep( atmoEdgeStart, atmoEdgeEnd, atmoDist );
           edgeFade = edgeFade * edgeFade * ( 3.0 - 2.0 * edgeFade );

           float totalFog = clamp( max( aerialFactor, edgeFade ), 0.0, 1.0 );

           // Transition smoothly from hill-depth aerial haze color into exact sky horizon color at edge
           vec3 finalFogCol = mix(
             uAtmoFogColor,
             uAtmoFogHorizonColor,
             clamp( edgeFade * 0.88 + aerialFactor * 0.34, 0.0, 1.0 )
           );

           // Dual-lobe Mie directional morning-orange / dusk-pink / sunlight in-scattering:
           // combines a broad warm atmospheric forward-scatter aura with a focused solar-horizon rim
           vec3 atmoViewRay = normalize( vAtmoWorldPos - cameraPosition );
           float sunAlign = max( dot( atmoViewRay, normalize( uAtmoFogSunDir ) ), 0.0 );
           float horizonBand = 1.0 - smoothstep( 0.0, 0.58, abs( atmoViewRay.y ) );
           float mieBroadLobe = pow( sunAlign, 3.0 ) * 0.42;
           float mieRimLobe = pow( sunAlign, 14.0 ) * 0.78;
           float mieScatter = ( mieBroadLobe + mieRimLobe * ( 0.65 + 0.35 * horizonBand ) )
             * uAtmoFogScatterStrength
             * mix( 0.85, 1.18, heightAtten )
             * smoothstep( 24.0, 235.0, atmoDist );
           finalFogCol += uAtmoFogSunColor * mieScatter;

           // Match SKY_FRAG's exact sRGB -> calibrated scene-linear HDR transform so hills match sky & never whiten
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
