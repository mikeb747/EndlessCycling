import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeAtmosphere } from './atmosphere';
import { computeSkyCloudLayerParams } from './skyAndWeather';
import {
  attachDistanceTextureLod,
  computeBlurredFarColorFromPixels,
  getTextureLodDistances,
  patchShaderWithDistanceTextureLod,
  sharedLodFreezeUniforms,
  srgbChannelToLinear,
  syncFrozenLodCameraUniforms,
} from './textureLod';

test('sky shader cloud layers drift slowly in clear/fog weather and accelerate noticeably during storms', () => {
  const clearAtmo = computeAtmosphere(12.5, 'clear');
  const fogAtmo = computeAtmosphere(12.5, 'fog');
  const cloudyAtmo = computeAtmosphere(12.5, 'cloudy');
  const rainAtmo = computeAtmosphere(12.5, 'rain');
  const stormAtmo = computeAtmosphere(12.5, 'storm');

  const fog = computeSkyCloudLayerParams('fog', fogAtmo.windStrength, fogAtmo.cloudCoverage);
  const clear = computeSkyCloudLayerParams('clear', clearAtmo.windStrength, clearAtmo.cloudCoverage);
  const cloudy = computeSkyCloudLayerParams('cloudy', cloudyAtmo.windStrength, cloudyAtmo.cloudCoverage);
  const rain = computeSkyCloudLayerParams('rain', rainAtmo.windStrength, rainAtmo.cloudCoverage);
  const storm = computeSkyCloudLayerParams('storm', stormAtmo.windStrength, stormAtmo.cloudCoverage);

  assert.ok(fog.driftSpeed > 0 && fog.driftSpeed < clear.driftSpeed, 'fog clouds should drift slowest');
  assert.ok(clear.driftSpeed < cloudy.driftSpeed, 'cloudy drift should exceed clear drift');
  assert.ok(cloudy.driftSpeed < rain.driftSpeed, 'rain drift should exceed cloudy drift');
  assert.ok(
    storm.driftSpeed > clear.driftSpeed * 5,
    'storm cloud layers should move substantially faster than clear sky drift'
  );
  assert.ok(
    storm.driftSpeed > rain.driftSpeed * 2,
    'storm cloud layers should accelerate sharply over regular rain'
  );
  assert.ok(clear.layerOpacity > 0.15 && clear.layerOpacity <= 0.35, 'clear sky clouds should stay subtle');
  assert.ok(storm.layerOpacity > clear.layerOpacity, 'storm clouds should have fuller coverage');
  assert.equal(storm.stormIntensity, 1.0);
});

test('blurred far color matches exact linear-space optical average of close-up base color + texture', () => {
  // 2x2 texture: 2 black pixels (0,0,0) and 2 pure white pixels (255,255,255)
  const checkerRgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
  ]);
  const texAvg = computeBlurredFarColorFromPixels(checkerRgba);
  // True optical linear average of 50% black (0.0) and 50% white (1.0) is exactly 0.5 linear!
  assert.ok(Math.abs(texAvg.r - 0.5) < 1e-6);
  assert.ok(Math.abs(texAvg.g - 0.5) < 1e-6);
  assert.ok(Math.abs(texAvg.b - 0.5) < 1e-6);

  // Combine with a warm close-up base color and verify exact multiplicative match
  const baseColor = new THREE.Color('#c89d66');
  const combinedFar = computeBlurredFarColorFromPixels(checkerRgba, baseColor);
  assert.ok(Math.abs(combinedFar.r - baseColor.r * 0.5) < 1e-6);
  assert.ok(Math.abs(combinedFar.g - baseColor.g * 0.5) < 1e-6);
  assert.ok(Math.abs(combinedFar.b - baseColor.b * 0.5) < 1e-6);

  // Non-trivial sRGB pixels verify accurate sRGB->linear integration
  const oakRgba = new Uint8ClampedArray([
    102, 72, 48, 255,
    64, 44, 28, 255,
  ]);
  const expectedR = (srgbChannelToLinear(102 / 255) + srgbChannelToLinear(64 / 255)) * 0.5;
  const expectedG = (srgbChannelToLinear(72 / 255) + srgbChannelToLinear(44 / 255)) * 0.5;
  const expectedB = (srgbChannelToLinear(48 / 255) + srgbChannelToLinear(28 / 255)) * 0.5;
  const oakAvg = computeBlurredFarColorFromPixels(oakRgba);
  assert.ok(Math.abs(oakAvg.r - expectedR) < 1e-6);
  assert.ok(Math.abs(oakAvg.g - expectedG) < 1e-6);
  assert.ok(Math.abs(oakAvg.b - expectedB) < 1e-6);
});

test('distance texture LOD thresholds scale monotonically across quality tiers and preserve chained shaders', () => {
  for (const cat of ['ground', 'road', 'foliage', 'bark', 'prop'] as const) {
    const low = getTextureLodDistances('low', cat);
    const med = getTextureLodDistances('medium', cat);
    const high = getTextureLodDistances('high', cat);

    assert.ok(low.fadeStart < low.fadeEnd, `${cat} low fadeStart < fadeEnd`);
    assert.ok(med.fadeStart < med.fadeEnd, `${cat} medium fadeStart < fadeEnd`);
    assert.ok(high.fadeStart < high.fadeEnd, `${cat} high fadeStart < fadeEnd`);
    assert.ok(low.fadeEnd < med.fadeEnd && med.fadeEnd < high.fadeEnd, `${cat} scales monotonically`);
  }

  // Verify shader patch injects distance cutoff branch and preserves prior onBeforeCompile hook
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1),
    bumpMap: new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1),
  });

  let prevHookCalled = false;
  mat.customProgramCacheKey = () => 'custom-base';
  mat.onBeforeCompile = (shader) => {
    prevHookCalled = true;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n// custom-hook-marker'
    );
  };

  const meta = attachDistanceTextureLod(mat, 'medium', 'bark');
  assert.ok(meta !== null);
  assert.ok(mat.customProgramCacheKey().startsWith('custom-base-texlod-bark-'));

  const mockShader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: '',
    fragmentShader: `#include <common>
#include <map_fragment>
#include <color_fragment>
#include <normal_fragment_maps>`,
  };
  mat.onBeforeCompile(mockShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);

  assert.equal(prevHookCalled, true, 'existing onBeforeCompile hook must still execute');
  assert.ok(mockShader.fragmentShader.includes('// custom-hook-marker'));
  assert.ok(mockShader.fragmentShader.includes('if (vLodCamDist >= uLodTexFadeEnd)'));
  assert.ok(mockShader.fragmentShader.includes('if (vLodTexWeight > 0.001)'));
  assert.ok(mockShader.uniforms.uLodFarTexColor !== undefined);
  assert.equal(mockShader.uniforms.uLodTexFadeStart.value, meta!.fadeStart);
  assert.equal(mockShader.uniforms.uLodTexFadeEnd.value, meta!.fadeEnd);

  // Direct patch test
  const directShader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    fragmentShader: `#include <common>\n#include <map_fragment>\n#include <normal_fragment_maps>`,
  };
  patchShaderWithDistanceTextureLod(directShader, new THREE.Color(0.2, 0.3, 0.4), 50, 90);
  assert.equal(directShader.uniforms.uLodTexFadeStart.value, 50);
  assert.equal(directShader.uniforms.uLodTexFadeEnd.value, 90);

  // Chained shader that already declares uLodFrozenViewAnchor must not trigger GLSL redefinition
  const preDeclaredShader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    fragmentShader: `#include <common>
uniform vec3 uLodFrozenViewAnchor;
#include <map_fragment>
#include <normal_fragment_maps>`,
  };
  patchShaderWithDistanceTextureLod(preDeclaredShader, new THREE.Color(0.2, 0.3, 0.4), 50, 90);
  const declMatches = preDeclaredShader.fragmentShader.match(/uniform\s+vec3\s+uLodFrozenViewAnchor\s*;/g) ?? [];
  assert.equal(declMatches.length, 1, 'uLodFrozenViewAnchor must be declared exactly once');
});

test('syncFrozenLodCameraUniforms locks shader LOD distance to the frozen Noclip snapshot camera position', () => {
  const frozenPos = new THREE.Vector3(12, 3.5, -40);
  const distantTreeWorldPos = new THREE.Vector3(12, 3.5, 110); // 150m away from frozen camera
  const expectedFrozenDist = distantTreeWorldPos.distanceTo(frozenPos); // 150m

  // Noclip camera flies right up to 4m away from the distant tree and rotates
  const noclipCam = new THREE.PerspectiveCamera(70, 1.6, 0.1, 1000);
  noclipCam.position.set(14, 5, 106);
  noclipCam.lookAt(distantTreeWorldPos);
  noclipCam.updateMatrixWorld();

  syncFrozenLodCameraUniforms(true, noclipCam, frozenPos);
  assert.equal(sharedLodFreezeUniforms.uLodFreezeActive.value, 1);

  // In Three.js fragment shader: vViewPosition = - (viewMatrix * worldPos).xyz
  const mvPos = distantTreeWorldPos.clone().applyMatrix4(noclipCam.matrixWorldInverse);
  const vViewPosition = mvPos.clone().negate();

  // Shader evaluates length(vViewPosition + uLodFrozenViewAnchor)
  const shaderEvaluatedDist = vViewPosition
    .clone()
    .add(sharedLodFreezeUniforms.uLodFrozenViewAnchor.value)
    .length();

  assert.ok(
    Math.abs(shaderEvaluatedDist - expectedFrozenDist) < 1e-5,
    `Expected frozen LOD distance ${expectedFrozenDist}, got ${shaderEvaluatedDist}`
  );

  // Exiting Noclip resets uLodFrozenViewAnchor to (0,0,0) and uLodFreezeActive to 0
  syncFrozenLodCameraUniforms(false, noclipCam, frozenPos);
  assert.equal(sharedLodFreezeUniforms.uLodFreezeActive.value, 0);
  assert.equal(sharedLodFreezeUniforms.uLodFrozenViewAnchor.value.length(), 0);
});
