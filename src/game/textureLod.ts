import * as THREE from 'three';
import type { GraphicsQuality } from './types';

export type TextureLodCategory = 'ground' | 'road' | 'foliage' | 'bark' | 'prop';

export interface TextureLodDistances {
  /** Camera distance (meters) where texture begins smoothly fading into blurred far color */
  fadeStart: number;
  /** Camera distance (meters) beyond which textures & bump maps are skipped entirely */
  fadeEnd: number;
}

export interface TextureLodMetadata {
  category: TextureLodCategory;
  fadeStart: number;
  fadeEnd: number;
  /** Blurred average of the texture alone in linear RGB space */
  textureAverageLinear: THREE.Color;
  /** Combined close-up base color * blurred texture color in linear RGB space */
  farColorLinear: THREE.Color;
}

/**
 * Exact IEC 61966-2-1 sRGB [0..1] to linear light conversion so blurred texture averages
 * match the GPU's linear-space lighting and produce zero luminance/hue shift at transition.
 */
export function srgbChannelToLinear(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

/**
 * Computes the optical blurred average color of an RGBA sRGB pixel buffer in linear space,
 * optionally combined with a close-up base color (`material.color`) in linear space.
 */
export function computeBlurredFarColorFromPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  baseColorLinear?: { r: number; g: number; b: number },
  stridePixels = 1
): THREE.Color {
  const step = Math.max(1, Math.floor(stridePixels)) * 4;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let weightSum = 0;

  for (let i = 0; i + 3 < rgba.length; i += step) {
    const a = rgba[i + 3] / 255;
    if (a <= 0.001) continue;
    rSum += srgbChannelToLinear(rgba[i] / 255) * a;
    gSum += srgbChannelToLinear(rgba[i + 1] / 255) * a;
    bSum += srgbChannelToLinear(rgba[i + 2] / 255) * a;
    weightSum += a;
  }

  let avgR = weightSum > 0 ? rSum / weightSum : 1;
  let avgG = weightSum > 0 ? gSum / weightSum : 1;
  let avgB = weightSum > 0 ? bSum / weightSum : 1;

  if (baseColorLinear) {
    avgR *= baseColorLinear.r;
    avgG *= baseColorLinear.g;
    avgB *= baseColorLinear.b;
  }

  const out = new THREE.Color();
  out.setRGB(avgR, avgG, avgB, THREE.LinearSRGBColorSpace);
  return out;
}

/**
 * Extracts and caches the exact linear-space blurred average color of a procedural CanvasTexture.
 * Equivalent to blurring the full close-up texture to a uniform far-field color with zero pop-in.
 */
export function computeTextureBlurredAverage(texture: THREE.Texture): THREE.Color {
  const cached = texture.userData?.blurredAverageLinearColor as THREE.Color | undefined;
  if (cached) {
    return cached.clone();
  }

  const img = texture.image as HTMLCanvasElement | undefined;
  if (img && typeof img.getContext === 'function') {
    const ctx = img.getContext('2d', { willReadFrequently: true });
    if (ctx && img.width > 0 && img.height > 0) {
      const imageData = ctx.getImageData(0, 0, img.width, img.height);
      // Sample every 2nd pixel on 512px textures (65k samples) for instant & exact linear integration
      const stride = img.width * img.height >= 262144 ? 2 : 1;
      const avg = computeBlurredFarColorFromPixels(imageData.data, undefined, stride);
      texture.userData = {
        ...texture.userData,
        blurredAverageLinearColor: avg.clone(),
      };
      return avg;
    }
  }

  const fallback = new THREE.Color(1, 1, 1);
  return fallback;
}

/**
 * Computes the combined far-field solid color for a close-up material by combining its
 * linear base color with the linear blurred average of its albedo texture.
 */
export function computeFarMaterialColor(
  baseColor: THREE.Color,
  texture: THREE.Texture | null
): THREE.Color {
  if (!texture) {
    return baseColor.clone();
  }
  const texAvg = computeTextureBlurredAverage(texture);
  return baseColor.clone().multiply(texAvg);
}

/**
 * Distance thresholds (in meters from camera) per quality tier and object category.
 * Wide transition bands (30–60m) eliminate visual pop-in while skipping distant texture fetches.
 */
export function getTextureLodDistances(
  quality: GraphicsQuality,
  category: TextureLodCategory
): TextureLodDistances {
  const table: Record<GraphicsQuality, Record<TextureLodCategory, TextureLodDistances>> = {
    low: {
      ground: { fadeStart: 42, fadeEnd: 76 },
      road: { fadeStart: 60, fadeEnd: 102 },
      foliage: { fadeStart: 42, fadeEnd: 72 },
      bark: { fadeStart: 38, fadeEnd: 66 },
      prop: { fadeStart: 42, fadeEnd: 72 },
    },
    medium: {
      ground: { fadeStart: 62, fadeEnd: 108 },
      road: { fadeStart: 82, fadeEnd: 132 },
      foliage: { fadeStart: 58, fadeEnd: 94 },
      bark: { fadeStart: 52, fadeEnd: 86 },
      prop: { fadeStart: 58, fadeEnd: 96 },
    },
    high: {
      ground: { fadeStart: 86, fadeEnd: 144 },
      road: { fadeStart: 102, fadeEnd: 164 },
      foliage: { fadeStart: 78, fadeEnd: 124 },
      bark: { fadeStart: 70, fadeEnd: 112 },
      prop: { fadeStart: 78, fadeEnd: 126 },
    },
  };

  return table[quality][category];
}

/**
 * Shared uniforms across all distance-LOD materials so Noclip mode (Key '4') can freeze
 * texture & procedural detail evaluation at the snapshot camera position without compiling
 * separate shader programs or adding extra vertex varyings.
 */
export const sharedLodFreezeUniforms = {
  /** View-space vector from current camera to the frozen snapshot camera ((0,0,0) when not frozen) */
  uLodFrozenViewAnchor: { value: new THREE.Vector3(0, 0, 0) },
  /** 1.0 when Noclip LOD freeze is active, 0.0 otherwise */
  uLodFreezeActive: { value: 0 },
  /** World-space camera position captured when Noclip was activated */
  uLodFrozenWorldPos: { value: new THREE.Vector3(0, 0, 0) },
};

/**
 * Updates the shared frozen LOD camera uniforms for the current frame.
 * When `frozen` is true (Noclip mode), `vViewPosition + uLodFrozenViewAnchor` has the exact
 * Euclidean length of the fragment's distance to `frozenWorldPos`.
 */
export function syncFrozenLodCameraUniforms(
  frozen: boolean,
  camera: THREE.Camera,
  frozenWorldPos: THREE.Vector3
): void {
  sharedLodFreezeUniforms.uLodFreezeActive.value = frozen ? 1 : 0;
  if (frozen) {
    sharedLodFreezeUniforms.uLodFrozenWorldPos.value.copy(frozenWorldPos);
    camera.updateMatrixWorld();
    sharedLodFreezeUniforms.uLodFrozenViewAnchor.value
      .copy(frozenWorldPos)
      .applyMatrix4(camera.matrixWorldInverse);
  } else {
    sharedLodFreezeUniforms.uLodFrozenViewAnchor.value.set(0, 0, 0);
  }
}

/**
 * Injects distance-based texture cutoff and seamless blurred far-color blending into a
 * Three.js standard/physical shader program. Beyond `fadeEnd`, texture2D(map) and bumpMap
 * fetches are skipped completely and replaced by the precomputed blurred linear texture color.
 */
export function patchShaderWithDistanceTextureLod(
  shader: {
    uniforms: Record<string, THREE.IUniform>;
    fragmentShader: string;
  },
  textureAverageLinear: THREE.Color,
  fadeStart: number,
  fadeEnd: number
): void {
  shader.uniforms.uLodFarTexColor = { value: textureAverageLinear.clone() };
  shader.uniforms.uLodTexFadeStart = { value: fadeStart };
  shader.uniforms.uLodTexFadeEnd = { value: fadeEnd };
  shader.uniforms.uLodFrozenViewAnchor = sharedLodFreezeUniforms.uLodFrozenViewAnchor;

  const needsFrozenAnchorDecl = !shader.fragmentShader.includes('uLodFrozenViewAnchor');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
       uniform vec3 uLodFarTexColor;
       uniform float uLodTexFadeStart;
       uniform float uLodTexFadeEnd;${
         needsFrozenAnchorDecl ? '\n       uniform vec3 uLodFrozenViewAnchor;' : ''
       }`
    )
    .replace(
      '#include <map_fragment>',
      `float vLodCamDist = length(vViewPosition + uLodFrozenViewAnchor);
       float vLodTexWeight = 1.0 - smoothstep(uLodTexFadeStart, uLodTexFadeEnd, vLodCamDist);
       #ifdef USE_MAP
         vec4 sampledDiffuseColor;
         if (vLodCamDist >= uLodTexFadeEnd) {
           sampledDiffuseColor = vec4(uLodFarTexColor, 1.0);
         } else if (vLodCamDist <= uLodTexFadeStart) {
           sampledDiffuseColor = texture2D(map, vMapUv);
         } else {
           vec4 lodCloseTex = texture2D(map, vMapUv);
           sampledDiffuseColor = vec4(mix(uLodFarTexColor, lodCloseTex.rgb, vLodTexWeight), lodCloseTex.a);
         }
         diffuseColor *= sampledDiffuseColor;
       #endif`
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#ifdef USE_NORMALMAP_OBJECTSPACE
         normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
         #ifdef FLIP_SIDED
           normal = - normal;
         #endif
         #ifdef DOUBLE_SIDED
           normal = normal * faceDirection;
         #endif
         normal = normalize( normalMatrix * normal );
       #elif defined( USE_NORMALMAP_TANGENTSPACE )
         if (vLodTexWeight > 0.001) {
           vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
           #if defined( USE_PACKED_NORMALMAP )
             mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
           #endif
           mapN.xy *= normalScale * vLodTexWeight;
           normal = normalize( tbn * mapN );
         }
       #elif defined( USE_BUMPMAP )
         if (vLodTexWeight > 0.001) {
           normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd() * vLodTexWeight, faceDirection );
         }
       #endif`
    );
}

/**
 * Composable material enhancer that attaches distance-based texture LOD fading and
 * blurred far-color matching onto any MeshStandardMaterial / MeshPhysicalMaterial,
 * preserving any previously attached `onBeforeCompile` shader hooks.
 */
export function attachDistanceTextureLod(
  material: THREE.MeshStandardMaterial,
  quality: GraphicsQuality,
  category: TextureLodCategory
): TextureLodMetadata | null {
  if (!material.map && !material.bumpMap && !material.normalMap) {
    return null;
  }

  const { fadeStart, fadeEnd } = getTextureLodDistances(quality, category);
  const textureAverageLinear = material.map
    ? computeTextureBlurredAverage(material.map)
    : new THREE.Color(1, 1, 1);
  const farColorLinear = computeFarMaterialColor(material.color, material.map);

  const meta: TextureLodMetadata = {
    category,
    fadeStart,
    fadeEnd,
    textureAverageLinear,
    farColorLinear,
  };
  material.userData.textureLod = meta;

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey =
    typeof material.customProgramCacheKey === 'function'
      ? material.customProgramCacheKey.bind(material)
      : null;

  material.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : 'std'}-texlod-${category}-${fadeStart}-${fadeEnd}`;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }
    patchShaderWithDistanceTextureLod(shader, textureAverageLinear, fadeStart, fadeEnd);
  };

  return meta;
}
