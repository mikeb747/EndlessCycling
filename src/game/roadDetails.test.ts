import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrackData, ROAD_HALF_WIDTH } from './track';
import {
  CAT_EYE_COLORS,
  CAT_EYE_EDGE_LATERAL_OFFSET,
  CAT_EYE_HEADLIGHT_RANGE_METERS,
  CAT_EYE_INTERVAL_METERS,
  computeCatEyeRetroReflectiveIntensity,
  createCatEyeStudsSystem,
  createRoadVergeBlendSystem,
  generateCatEyePlacements,
  isCatEyeHeadlightGlowWindow,
  VERGE_BLEND_INNER_OFFSET,
  VERGE_BLEND_OUTER_OFFSET,
  VERGE_BLEND_PRIME_REPEATS,
} from './roadDetails';
import {
  createRoadsideShoulderDebrisSystem,
  generateRoadsideShoulderDebris,
  SHOULDER_MAX_LATERAL,
  SHOULDER_MIN_LATERAL,
} from './shoulderDebris';
import {
  attachRoadWetnessAndPuddleShader,
  createRoadPuddleShaderUniforms,
} from './puddles';

describe('Road markings, cat-eye studs & asphalt wear', () => {
  it('places centerline and left/right edge cat-eye studs at regular intervals across the full loop', () => {
    const track = createTrackData();
    const placements = generateCatEyePlacements(track, CAT_EYE_INTERVAL_METERS);

    const centers = placements.filter((p) => p.role === 'center');
    const lefts = placements.filter((p) => p.role === 'edgeLeft');
    const rights = placements.filter((p) => p.role === 'edgeRight');

    assert.ok(centers.length >= 100, `expected at least 100 centerline studs, got ${centers.length}`);
    assert.equal(centers.length, lefts.length);
    assert.equal(centers.length, rights.length);

    // Verify exact regular arc-length spacing along the closed loop
    for (let i = 1; i < centers.length; i++) {
      const ds = centers[i].s - centers[i - 1].s;
      assert.ok(
        Math.abs(ds - CAT_EYE_INTERVAL_METERS) < 1e-3,
        `expected spacing ${CAT_EYE_INTERVAL_METERS}m, got ${ds}`
      );
    }

    // Verify every stud stays strictly inside road tarmac ribbon and carries expected UK colors
    for (const p of placements) {
      assert.ok(Math.abs(p.lateralOffset) < ROAD_HALF_WIDTH);
      if (p.role === 'center') {
        assert.equal(p.lateralOffset, 0);
        assert.equal(p.colorHex, CAT_EYE_COLORS.center);
      } else if (p.role === 'edgeLeft') {
        assert.equal(p.lateralOffset, -CAT_EYE_EDGE_LATERAL_OFFSET);
        assert.equal(p.colorHex, CAT_EYE_COLORS.edgeLeft);
      } else {
        assert.equal(p.lateralOffset, CAT_EYE_EDGE_LATERAL_OFFSET);
        assert.equal(p.colorHex, CAT_EYE_COLORS.edgeRight);
      }
    }
  });

  it('activates cat-eye headlight glow strictly between 18:00 and 05:30 when the front light is on', () => {
    assert.equal(isCatEyeHeadlightGlowWindow(18.0), true);
    assert.equal(isCatEyeHeadlightGlowWindow(23.5), true);
    assert.equal(isCatEyeHeadlightGlowWindow(0.0), true);
    assert.equal(isCatEyeHeadlightGlowWindow(5.5), true);
    assert.equal(isCatEyeHeadlightGlowWindow(5.55), false);
    assert.equal(isCatEyeHeadlightGlowWindow(12.0), false);
    assert.equal(isCatEyeHeadlightGlowWindow(17.95), false);

    const dayWithLight = computeCatEyeRetroReflectiveIntensity(0.0, true, 12.0);
    const duskNoLight = computeCatEyeRetroReflectiveIntensity(0.45, false, 19.0);
    const duskWithLight = computeCatEyeRetroReflectiveIntensity(0.45, true, 19.0);
    const nightNoLight = computeCatEyeRetroReflectiveIntensity(1.0, false, 23.0);
    const nightWithLight = computeCatEyeRetroReflectiveIntensity(1.0, true, 23.0);
    const dawnEdgeWithLight = computeCatEyeRetroReflectiveIntensity(0.35, true, 5.4);

    assert.ok(dayWithLight < 0.15, 'daytime cat-eyes must not glow even if light is on');
    assert.ok(duskNoLight < 0.25 && nightNoLight < 0.25, 'light-off cat-eyes stay subtle passive glass');
    assert.ok(duskWithLight > duskNoLight + 0.7);
    assert.ok(nightWithLight > nightNoLight + 1.0);
    assert.ok(dawnEdgeWithLight > 0.9);
    assert.ok(CAT_EYE_HEADLIGHT_RANGE_METERS >= 50);
  });

  it('builds a lightweight cat-eye stud system with unobstructed proud lenses and night-only emissive halo', () => {
    const track = createTrackData();
    const system = createCatEyeStudsSystem(track, true);

    assert.equal(system.group.children.length, 2);
    assert.equal(system.baseMesh.count, system.placements.length);
    assert.equal(system.lensMesh.count, system.placements.length);
    assert.ok(system.baseMesh.boundingSphere !== null);
    assert.ok(system.lensMesh.boundingSphere !== null);

    // Ensure lens top stands cleanly proud above the housing base (never occluded inside the base mesh)
    system.baseMesh.geometry.computeBoundingBox();
    system.lensMesh.geometry.computeBoundingBox();
    assert.ok(
      system.lensMesh.geometry.boundingBox!.max.y > system.baseMesh.geometry.boundingBox!.max.y,
      'cat-eye reflective lens top must sit proud above the cast-iron housing'
    );

    const haloChild = system.lensMesh.children[0] as THREE.InstancedMesh | undefined;
    assert.ok(haloChild && haloChild.isInstancedMesh, 'expected night emissive halo InstancedMesh child');
    assert.equal(haloChild.visible, false, 'halo starts hidden before night light activation');

    // Daytime with light ON keeps halo hidden
    system.update(0.0, true, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 0, -1), 13.0);
    assert.equal(haloChild.visible, false);

    // Nighttime with light OFF keeps halo hidden
    system.update(1.0, false, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 0, -1), 22.75);
    assert.equal(haloChild.visible, false);

    // Nighttime with bike front Light ON enables the emissive halo
    system.update(
      0.95,
      true,
      new THREE.Vector3(0, 2, 0),
      new THREE.Vector3(0, 0, -1),
      22.75,
      new THREE.Vector3(0, 0.95, -0.5),
      new THREE.Vector3(0, -0.05, -1)
    );
    assert.equal(haloChild.visible, true);

    system.dispose();
  });

  it('builds a dual-side non-repeating multi-texture road dirt-to-grass verge blend ribbon', () => {
    const track = createTrackData();
    const dummyGrass = new THREE.DataTexture(new Uint8Array([80, 140, 45, 255]), 1, 1);
    const dummyDirt = new THREE.DataTexture(new Uint8Array([110, 78, 48, 255]), 1, 1);
    const dummyMoss = new THREE.DataTexture(new Uint8Array([92, 118, 52, 255]), 1, 1);

    const verge = createRoadVergeBlendSystem(
      track,
      {
        vergeBlendGrassMap: dummyGrass,
        vergeBlendDirtMap: dummyDirt,
        vergeBlendMossMap: dummyMoss,
      },
      true
    );

    assert.ok(VERGE_BLEND_INNER_OFFSET < ROAD_HALF_WIDTH);
    assert.ok(VERGE_BLEND_OUTER_OFFSET > ROAD_HALF_WIDTH);
    assert.equal(new Set(VERGE_BLEND_PRIME_REPEATS).size, 3);

    // Verify all computed normals point upward (+Y) on both left and right verge ribbons
    const normAttr = verge.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    assert.ok(normAttr.count > 0);
    for (let i = 0; i < normAttr.count; i++) {
      assert.ok(normAttr.getY(i) > 0.5, `expected upward normal at vertex ${i}, got ${normAttr.getY(i)}`);
    }

    // Verify shader compiles with all 3 verge blend texture samplers and world-space FBM warping
    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: `#include <common>\n#include <begin_vertex>\n#include <project_vertex>`,
      fragmentShader: `#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>`,
    };
    verge.material.onBeforeCompile(
      mockShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      {} as THREE.WebGLRenderer
    );
    assert.equal(mockShader.uniforms.uVergeGrassMap.value, dummyGrass);
    assert.equal(mockShader.uniforms.uVergeDirtMap.value, dummyDirt);
    assert.equal(mockShader.uniforms.uVergeMossMap.value, dummyMoss);
    assert.match(mockShader.fragmentShader, /vergeFbm/);
    assert.match(mockShader.fragmentShader, /uVergeGrassMap/);
    assert.match(mockShader.fragmentShader, /uVergeDirtMap/);
    assert.match(mockShader.fragmentShader, /uVergeMossMap/);

    verge.update(0.8);
    verge.dispose();
    dummyGrass.dispose();
    dummyDirt.dispose();
    dummyMoss.dispose();
  });

  it('scatters non-collidable autumn leaves, small stones, and twigs strictly along roadside shoulders', () => {
    const track = createTrackData();
    const scattered = generateRoadsideShoulderDebris(track);

    assert.ok(scattered.leaves.length > 100, 'should scatter rich autumn leaves along shoulders');
    assert.ok(scattered.stones.length > 80, 'should scatter small roadside stones');
    assert.ok(scattered.twigs.length > 50, 'should scatter snapped roadside twigs');

    const all = [...scattered.leaves, ...scattered.stones, ...scattered.twigs];
    for (const item of all) {
      const absLat = Math.abs(item.lateralOffset);
      assert.ok(
        absLat >= SHOULDER_MIN_LATERAL - 1e-4 && absLat <= SHOULDER_MAX_LATERAL + 1e-4,
        `shoulder debris lateralOffset ${absLat} must stay within roadside shoulder bounds`
      );
    }

    const system = createRoadsideShoulderDebrisSystem(track, true);
    assert.equal(system.group.children.length, 3);
    assert.equal(system.leafMesh.count, scattered.leaves.length);
    assert.equal(system.stoneMesh.count, scattered.stones.length);
    assert.equal(system.twigMesh.count, scattered.twigs.length);
    system.dispose();
  });

  it('injects randomized asphalt patch/crack wear map and retro-reflective lane paint into road shader', () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const dummyWear = new THREE.DataTexture(new Uint8Array([128, 0, 128, 255]), 1, 1);
    const uniforms = createRoadPuddleShaderUniforms(dummyWear, 0.95);
    attachRoadWetnessAndPuddleShader(mat, uniforms);

    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: `#include <common>\n#include <begin_vertex>\n#include <project_vertex>`,
      fragmentShader: `#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>`,
    };

    mat.onBeforeCompile(mockShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);

    assert.equal(mockShader.uniforms.uRoadWearMap, uniforms.uRoadWearMap);
    assert.equal(mockShader.uniforms.uWearIntensity.value, 0.95);
    assert.match(mockShader.fragmentShader, /uRoadWearMap/);
    assert.match(mockShader.fragmentShader, /lanePaintMask/);
    assert.match(mockShader.fragmentShader, /wearRoughDelta/);
    assert.match(mockShader.fragmentShader, /if \(hMode >= 0\.50\)/);
    assert.match(mockShader.fragmentShader, /if \(hMode < 0\.75\)/);
    assert.match(mockShader.fragmentShader, /0\.38/);

    dummyWear.dispose();
    mat.dispose();
  });

  it('injects procedural road aging map and per-vertex aRoadAging cracks, edge moss, and faded markings into road shader', () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const dummyWear = new THREE.DataTexture(new Uint8Array([128, 0, 128, 255]), 1, 1);
    const dummyAging = new THREE.DataTexture(new Uint8Array([200, 180, 90, 255]), 1, 1);
    const uniforms = createRoadPuddleShaderUniforms(dummyWear, 0.92, dummyAging, 1.0);
    attachRoadWetnessAndPuddleShader(mat, uniforms);

    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: `#include <common>\n#include <begin_vertex>\n#include <project_vertex>`,
      fragmentShader: `#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>`,
    };

    mat.onBeforeCompile(mockShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);

    assert.equal(mockShader.uniforms.uRoadAgingMap, uniforms.uRoadAgingMap);
    assert.equal(mockShader.uniforms.uAgingIntensity.value, 1.0);
    assert.match(mockShader.vertexShader, /attribute vec4 aRoadAging/);
    assert.match(mockShader.vertexShader, /vRoadAging = aRoadAging/);
    assert.match(mockShader.fragmentShader, /uRoadAgingMap/);
    assert.match(mockShader.fragmentShader, /agingCrackMask/);
    assert.match(mockShader.fragmentShader, /roadEdgeMossMask/);
    assert.match(mockShader.fragmentShader, /markingRetention/);

    dummyAging.dispose();
    dummyWear.dispose();
    mat.dispose();
  });
});

