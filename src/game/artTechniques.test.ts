import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  applyPainterlyToObject,
  attachPainterlyShader,
  createPainterlyUniforms,
  syncPainterlyUniforms,
} from './artTechniques';
import { computeAtmosphere } from './atmosphere';

function mockShader() {
  return {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader:
      '#include <common>\n#include <begin_vertex>\n#include <beginnormal_vertex>\n#include <fog_vertex>',
    fragmentShader: '#include <common>\n#include <opaque_fragment>\n#include <fog_fragment>',
  };
}

test('painterly shader chains prior hooks and injects six-greens + night', () => {
  let priorCalled = false;
  const mat = new THREE.MeshStandardMaterial({ color: 0x448833 });
  mat.onBeforeCompile = () => {
    priorCalled = true;
  };
  attachPainterlyShader(mat, createPainterlyUniforms());
  const shader = mockShader();
  mat.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer
  );
  assert.equal(priorCalled, true, 'prior onBeforeCompile hook preserved');
  assert.ok(shader.fragmentShader.includes('uArtStrengths'));
  assert.ok(shader.fragmentShader.includes('artBacklit'), 'backlit term injected');
  assert.ok(shader.fragmentShader.includes('artNightCol'), 'night compression injected');
  assert.ok(
    shader.fragmentShader.indexOf('artNightCol') <
      shader.fragmentShader.indexOf('#include <opaque_fragment>'),
    'painterly pass runs before opaque output (fog blends over it)'
  );
  assert.ok(shader.vertexShader.includes('vArtWorldNormal'));
  mat.dispose();
});

test('painterly skips transparent and non-standard materials, idempotent', () => {
  const uniforms = createPainterlyUniforms();
  const glass = new THREE.MeshStandardMaterial({ transparent: true });
  attachPainterlyShader(glass, uniforms);
  assert.equal(glass.userData.painterlyAttached, undefined);
  const basic = new THREE.MeshBasicMaterial();
  attachPainterlyShader(basic as unknown as THREE.Material, uniforms);
  assert.equal(basic.userData.painterlyAttached, undefined);

  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial()
  );
  group.add(mesh);
  applyPainterlyToObject(group, uniforms, 0.45);
  const key = (mesh.material as THREE.Material).customProgramCacheKey();
  applyPainterlyToObject(group, uniforms, 0.45);
  assert.equal((mesh.material as THREE.Material).customProgramCacheKey(), key);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  glass.dispose();
  basic.dispose();
});

test('uniform sync follows atmosphere day/night', () => {
  const uniforms = createPainterlyUniforms();
  syncPainterlyUniforms(uniforms, computeAtmosphere(12.5, 'clear'));
  assert.ok(uniforms.uArtParams.value.x > 0.9, 'midday daylight');
  assert.equal(uniforms.uArtParams.value.y, 0, 'no night compression at midday');
  syncPainterlyUniforms(uniforms, computeAtmosphere(0.5, 'clear'));
  assert.ok(uniforms.uArtParams.value.y > 0.9, 'full night compression at midnight');
});
