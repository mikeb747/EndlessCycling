import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  buildExportFilename,
  buildSanitizedExportRoot,
  formatExportSize,
} from './exporter';

test('buildExportFilename builds descriptive .glb names for every model and route variant', () => {
  assert.equal(
    buildExportFilename('bike-rider', {
      routeId: 'dales',
      bikeModel: 'classic',
      riderModel: 'detailed',
    }),
    'dales-drive-classic-red-pro-cyclist.glb'
  );
  assert.equal(
    buildExportFilename('bike-only', {
      routeId: 'coastal',
      bikeModel: 'white',
      riderModel: 'classic',
    }),
    'dales-drive-bike-aero-white.glb'
  );
  assert.equal(
    buildExportFilename('world', {
      routeId: 'highland',
      bikeModel: 'classic',
      riderModel: 'detailed',
    }),
    'dales-drive-world-highland.glb'
  );
  assert.equal(
    buildExportFilename('peloton', {
      routeId: 'autumn',
      bikeModel: 'white',
      riderModel: 'detailed',
    }),
    'dales-drive-peloton-autumn.glb'
  );
});

test('buildSanitizedExportRoot excludes hidden nodes, lights, ShaderMaterials, and userData exclusions without mutating live scene', () => {
  const liveRoot = new THREE.Group();
  liveRoot.position.set(120, 14, -85);
  liveRoot.rotation.set(0, 1.2, 0);

  const solidMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xff5500 })
  );
  solidMesh.name = 'FrameTube';

  const hiddenMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x00ff00 })
  );
  hiddenMesh.visible = false;

  const excludedGroup = new THREE.Group();
  excludedGroup.userData.excludeFromExport = true;
  excludedGroup.add(
    new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0x000000 }))
  );

  const shaderMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2, 8, 8),
    new THREE.ShaderMaterial({ vertexShader: '', fragmentShader: '' })
  );

  const spotLight = new THREE.SpotLight(0xffffff, 5);
  const inst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.5, 0.5, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x88aa44 }),
    3
  );
  inst.name = 'Trees';

  const emptyInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.5, 0.5, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x444444 }),
    0
  );

  liveRoot.add(solidMesh, hiddenMesh, excludedGroup, shaderMesh, spotLight, inst, emptyInst);

  const exported = buildSanitizedExportRoot([liveRoot], {
    resetRootTransform: true,
    rootName: 'BikeExport',
  });

  // Live scene stays completely untouched
  assert.equal(liveRoot.position.x, 120);
  assert.equal(liveRoot.children.length, 7);

  // Exported root resets top-level transform and keeps ONLY solidMesh + non-empty InstancedMesh
  assert.equal(exported.name, 'BikeExport');
  assert.equal(exported.children.length, 1);
  const clonedRoot = exported.children[0];
  assert.equal(clonedRoot.position.x, 0);
  assert.equal(clonedRoot.position.y, 0);
  assert.equal(clonedRoot.position.z, 0);
  assert.equal(clonedRoot.children.length, 2);
  assert.equal(clonedRoot.children[0].name, 'FrameTube');
  assert.equal(clonedRoot.children[1].name, 'Trees');
});

test('formatExportSize renders clean KB and MB labels', () => {
  assert.equal(formatExportSize(512), '1 KB');
  assert.equal(formatExportSize(245760), '240 KB');
  assert.equal(formatExportSize(3_145_728), '3.0 MB');
});
