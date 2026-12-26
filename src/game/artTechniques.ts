import * as THREE from 'three';
import type { AtmosphereState } from './types';
import { ART_TECHNIQUES, computeNightCompression } from './storybookStyle';

/**
 * Painterly art-techniques shader pass (Mike's reference cards):
 *
 * - Six greens / sunlight / open shade: lit greens shift towards yellow,
 *   shade shifts towards blue sky colour, deep shade greys off, backlit
 *   canopies glow yellower when looking towards the sun.
 * - Night: colours are compressed towards a common deep blue (warm
 *   bright areas — headlight pool, lamps — resist, keeping contrast).
 *
 * Injected into standard materials by chaining onBeforeCompile (the same
 * pattern as distanceFog.ts) and applied to outgoingLight just before
 * <opaque_fragment>, so the distance-fog aerial perspective still blends
 * over the result. Strengths live in ART_TECHNIQUES (storybookStyle.ts);
 * the pure colour maths there mirrors this GLSL and is unit-tested.
 */

export interface PainterlyUniforms {
  uArtSunDir: { value: THREE.Vector3 };
  uArtSkyColor: { value: THREE.Color };
  /** x: daylight, y: night compression amount, z: per-material strength */
  uArtParams: { value: THREE.Vector3 };
  /** x: sunlit yellow, y: shade blue, z: deep-shade grey, w: backlit */
  uArtStrengths: { value: THREE.Vector4 };
}

export function createPainterlyUniforms(): PainterlyUniforms {
  return {
    uArtSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uArtSkyColor: { value: new THREE.Color(0x8fd6ff) },
    uArtParams: { value: new THREE.Vector3(1, 0, 1) },
    uArtStrengths: {
      value: new THREE.Vector4(
        ART_TECHNIQUES.sunlitYellowShift,
        ART_TECHNIQUES.shadeBlueShift,
        ART_TECHNIQUES.deepShadeGrey,
        ART_TECHNIQUES.backlitGlow
      ),
    },
  };
}

export function syncPainterlyUniforms(
  uniforms: PainterlyUniforms,
  atmo: AtmosphereState
): void {
  uniforms.uArtSunDir.value
    .set(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z)
    .normalize();
  // Open shade is coloured by the sky: hemisphere sky colour is the
  // atmosphere system's sky-ambient tint for this time/weather.
  uniforms.uArtSkyColor.value.setRGB(
    atmo.hemiSkyColor.r,
    atmo.hemiSkyColor.g,
    atmo.hemiSkyColor.b
  );
  uniforms.uArtParams.value.x = atmo.daylightFactor;
  uniforms.uArtParams.value.y = computeNightCompression(atmo.daylightFactor);
  const extra = (uniforms as unknown as { _extraParams?: THREE.Vector3[] })._extraParams;
  if (extra) {
    for (const v of extra) {
      v.x = uniforms.uArtParams.value.x;
      v.y = uniforms.uArtParams.value.y;
    }
  }
}

const PAINTERLY_GLSL = /* glsl */ `
  {
    vec3 artN = normalize( vArtWorldNormal );
    // Faceted look: use the screen-space derivative normal where it is
    // sane so hue shifts follow the flat facets, not smooth interpolation.
    vec3 artDpdx = dFdx( vArtWorldPos );
    vec3 artDpdy = dFdy( vArtWorldPos );
    vec3 artFacetN = cross( artDpdx, artDpdy );
    float artFacetLen = length( artFacetN );
    if ( artFacetLen > 0.00001 ) {
      artFacetN /= artFacetLen;
      if ( dot( artFacetN, artN ) < 0.0 ) artFacetN = -artFacetN;
      artN = artFacetN;
    }
    float artDaylight = uArtParams.x;
    float artStrength = uArtParams.z;
    vec3 artAlbedo = diffuseColor.rgb;
    float artGreen = clamp( ( artAlbedo.g - max( artAlbedo.r, artAlbedo.b ) ) * 3.2, 0.0, 1.0 );
    float artLit = clamp( dot( artN, uArtSunDir ) * 0.5 + 0.5, 0.0, 1.0 );
    artLit = artLit * artLit * ( 3.0 - 2.0 * artLit );

    // Six greens: sunlit -> yellow, open shade -> blue sky, deep -> grey.
    float artW = artGreen * artDaylight * artStrength;
    float artSun = artLit * uArtStrengths.x * artW;
    float artShade = ( 1.0 - artLit ) * uArtStrengths.y * artW;
    float artDeep = ( 1.0 - artLit ) * ( 1.0 - artLit ) * uArtStrengths.z * artW;
    outgoingLight *= vec3(
      ( 1.0 + artSun * 0.55 ) * ( 1.0 - artShade * 0.28 ),
      ( 1.0 + artSun * 0.16 ) * ( 1.0 - artShade * 0.06 ),
      ( 1.0 - artSun * 0.60 ) * ( 1.0 + artShade * 0.55 )
    );
    // Blue sky ambient settling into the shade side of foliage/terrain.
    outgoingLight += uArtSkyColor * artAlbedo * artShade * 0.10;
    float artLum = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
    outgoingLight = mix( outgoingLight, vec3( artLum ), artDeep * 0.6 );

    // Backlit: looking towards the sun through a canopy, leaves glow
    // yellower and more vivid. Up-facing ground is excluded by normal.y.
    vec3 artViewRay = normalize( vArtWorldPos - cameraPosition );
    float artTowardSun = pow( max( dot( artViewRay, uArtSunDir ), 0.0 ), 3.0 );
    float artBacklit = artTowardSun
      * ( 0.5 - 0.5 * dot( artN, uArtSunDir ) )
      * ( 1.0 - smoothstep( 0.55, 0.85, artN.y ) )
      * uArtStrengths.w * artW;
    outgoingLight += artAlbedo * vec3( 1.15, 1.05, 0.35 ) * artBacklit * 0.55;

    // Night: bring different colours closer together towards deep blue,
    // keeping luminance; warm bright pools (headlight, lamps) resist.
    float artNight = uArtParams.y * ${ART_TECHNIQUES.nightCompression.toFixed(3)} * artStrength;
    if ( artNight > 0.001 ) {
      float artNightLum = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
      float artWarmMask = clamp( ( outgoingLight.r - outgoingLight.b ) * 2.4, 0.0, 1.0 )
        * clamp( artNightLum * 2.2, 0.0, 1.0 );
      float artK = artNight * ( 1.0 - artWarmMask * 0.8 );
      vec3 artNightCol = vec3( 0.05, 0.09, 0.20 ) + artNightLum * vec3( 0.35, 0.50, 0.85 );
      outgoingLight = mix( outgoingLight, artNightCol, artK );
    }
  }
`;

/**
 * Attach the painterly pass to one material, preserving any existing
 * onBeforeCompile hook (wind sway, water, texture LOD, distance fog…).
 * `strength` scales the whole effect (rider/peloton use ~0.45 so kit
 * colours stay readable at night).
 */
export function attachPainterlyShader(
  material: THREE.Material,
  uniforms: PainterlyUniforms,
  strength = 1
): void {
  const m = material as THREE.MeshStandardMaterial;
  if (
    !m.isMeshStandardMaterial ||
    material.userData?.painterlyAttached ||
    material.transparent
  ) {
    return;
  }
  material.userData = { ...material.userData, painterlyAttached: true };

  // Strength 1 shares the synced params vector; other strengths get a
  // clone whose x/y are mirrored by syncPainterlyUniforms.
  const params =
    strength === 1
      ? uniforms.uArtParams
      : { value: new THREE.Vector3(1, 0, strength) };
  if (strength !== 1) {
    (uniforms as unknown as { _extraParams?: THREE.Vector3[] })._extraParams ??= [];
    (uniforms as unknown as { _extraParams: THREE.Vector3[] })._extraParams.push(
      params.value
    );
  }

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey =
    typeof material.customProgramCacheKey === 'function'
      ? material.customProgramCacheKey.bind(material)
      : null;
  material.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : 'std'}-painterly-v1`;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);
    shader.uniforms.uArtSunDir = uniforms.uArtSunDir;
    shader.uniforms.uArtSkyColor = uniforms.uArtSkyColor;
    shader.uniforms.uArtParams = params;
    shader.uniforms.uArtStrengths = uniforms.uArtStrengths;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vArtWorldPos;
         varying vec3 vArtWorldNormal;`
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
         vec4 artWp = vec4( transformed, 1.0 );
         vec3 artNrm = objectNormal;
         #ifdef USE_INSTANCING
           artWp = instanceMatrix * artWp;
           artNrm = mat3( instanceMatrix ) * artNrm;
         #endif
         artWp = modelMatrix * artWp;
         vArtWorldPos = artWp.xyz;
         vArtWorldNormal = normalize( mat3( modelMatrix ) * artNrm );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vArtWorldPos;
         varying vec3 vArtWorldNormal;
         uniform vec3 uArtSunDir;
         uniform vec3 uArtSkyColor;
         uniform vec3 uArtParams;
         uniform vec4 uArtStrengths;`
      )
      .replace(
        '#include <opaque_fragment>',
        `${PAINTERLY_GLSL}
         #include <opaque_fragment>`
      );
  };
  material.needsUpdate = true;
}

/** Apply to every eligible material in a hierarchy (idempotent). */
export function applyPainterlyToObject(
  root: THREE.Object3D,
  uniforms: PainterlyUniforms,
  strength = 1
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    if (Array.isArray(mesh.material)) {
      for (const mat of mesh.material) attachPainterlyShader(mat, uniforms, strength);
    } else {
      attachPainterlyShader(mesh.material, uniforms, strength);
    }
  });
}
