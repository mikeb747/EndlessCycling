import * as THREE from 'three';
import { hash2D, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, WALL_OFFSET, type TrackData } from './track';
import type { AtmosphereState, GraphicsConfig } from './types';
import type { ProceduralTextureSet } from './textures';

export interface AmbientLifeSystem {
  group: THREE.Group;
  update: (elapsed: number, dt: number, atmo: AtmosphereState) => void;
  dispose: () => void;
}

interface SheepInstance {
  headPivot: THREE.Group;
  phase: number;
  grazeSpeed: number;
  basePitch: number;
}

interface BirdInstance {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  centerX: number;
  centerZ: number;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  altitude: number;
  angularSpeed: number;
  phase: number;
  flapSpeed: number;
  glideOffset: number;
}

interface WaterUniformSet {
  uWaterTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uShallowCol: { value: THREE.Color };
  uDeepCol: { value: THREE.Color };
  uSkyCol: { value: THREE.Color };
}

/**
 * Injects animated multi-directional surface ripples, sun specular glints,
 * and Fresnel sky tinting into a PBR MeshStandardMaterial for brooks, lochs & coastal sea.
 */
function attachFlowingWaterShader(
  material: THREE.MeshStandardMaterial,
  uniforms: WaterUniformSet,
  flowSpeed: number,
  waveScale: number
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunCol = uniforms.uSunCol;
    shader.uniforms.uShallowCol = uniforms.uShallowCol;
    shader.uniforms.uDeepCol = uniforms.uDeepCol;
    shader.uniforms.uSkyCol = uniforms.uSkyCol;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPosTmp = modelMatrix * vec4(transformed, 1.0);
        float swell = sin(wPosTmp.x * ${(waveScale * 0.22).toFixed(4)} + uWaterTime * ${(flowSpeed * 1.1).toFixed(3)}) * 0.045
                    + cos(wPosTmp.z * ${(waveScale * 0.28).toFixed(4)} - uWaterTime * ${(flowSpeed * 0.9).toFixed(3)}) * 0.035;
        transformed.y += swell;
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform vec3 uShallowCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSkyCol;
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float r1 = sin(vWaterWorldPos.x * ${(waveScale * 1.35).toFixed(3)} + vWaterWorldPos.z * ${(waveScale * 0.95).toFixed(3)} + uWaterTime * ${(flowSpeed * 2.6).toFixed(3)});
        float r2 = cos(vWaterWorldPos.x * ${(waveScale * 0.85).toFixed(3)} - vWaterWorldPos.z * ${(waveScale * 1.45).toFixed(3)} - uWaterTime * ${(flowSpeed * 2.1).toFixed(3)});
        float ripple = 0.5 + 0.25 * (r1 + r2);
        vec3 viewDirW = normalize(cameraPosition - vWaterWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDirW, vec3(0.0, 1.0, 0.0)), 0.0), 3.4);
        vec3 baseWater = mix(uDeepCol, uShallowCol, clamp(ripple * 0.65 + 0.24, 0.0, 1.0));
        baseWater = mix(baseWater, uSkyCol, clamp(fresnel * 0.3, 0.0, 0.36));
        float foamCrest = smoothstep(0.82, 0.97, ripple);
        baseWater += vec3(0.24, 0.3, 0.34) * foamCrest;
        vec3 halfVec = normalize(normalize(uSunDir) + viewDirW);
        vec3 rippleNormal = normalize(vec3(r1 * 0.14, 1.0, r2 * 0.14));
        float glint = pow(max(dot(rippleNormal, halfVec), 0.0), 44.0);
        baseWater += uSunCol * glint * 0.9;
        diffuseColor.rgb = baseWater;`
      );
  };
  material.customProgramCacheKey = () => `water-${flowSpeed.toFixed(2)}-${waveScale.toFixed(2)}`;
}

/**
 * Builds gentle countryside ambient life & water features tailored to the active biome:
 * - Grazing sheep flocks in open valley meadows
 * - Wheeling birds in flight overhead (gulls on Coastal, moor birds in Highlands, swifts in Dales/Autumn)
 * - Scenic stone brook bridge with a shimmering flowing water stream passing beneath the road
 * - Biome water bodies (Coastal turquoise ocean / Highland valley loch)
 */
export function createAmbientLifeSystem(
  track: TrackData,
  textures: ProceduralTextureSet,
  graphics: GraphicsConfig
): AmbientLifeSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const biome = track.biome;
  const palette = biome.palette;
  const waterBody = biome.waterBody;
  const minLandY = waterBody ? waterBody.waterLevelY + 1.15 : -100;

  const waterUniforms: WaterUniformSet = {
    uWaterTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
    uSunCol: { value: new THREE.Color(0xfff4d8) },
    uShallowCol: { value: new THREE.Color(palette.waterShallow) },
    uDeepCol: { value: new THREE.Color(palette.waterDeep) },
    uSkyCol: { value: new THREE.Color(0x9bd3f5) },
  };

  // =========================================================================
  // 1. GRAZING SHEEP FLOCKS IN MEADOWS OUTSIDE STONE WALLS
  // =========================================================================
  const sheepInstances: SheepInstance[] = [];
  if (biome.sheepFlockCount > 0) {
    const woolMainGeo = new THREE.SphereGeometry(0.36, 10, 8);
    woolMainGeo.scale(0.86, 0.82, 1.24);
    const woolPuffGeo = new THREE.SphereGeometry(0.24, 8, 6);
    const sheepHeadGeo = new THREE.CapsuleGeometry(0.1, 0.16, 5, 8);
    sheepHeadGeo.rotateX(Math.PI / 2);
    const sheepEarGeo = new THREE.BoxGeometry(0.11, 0.045, 0.06);
    const sheepLegGeo = new THREE.CylinderGeometry(0.036, 0.028, 0.42, 6);
    const sheepTailGeo = new THREE.SphereGeometry(0.09, 6, 5);
    const sheepShadowGeo = new THREE.CircleGeometry(0.48, 10);
    sheepShadowGeo.rotateX(-Math.PI / 2);
    sheepShadowGeo.scale(0.75, 1, 1.25);

    const woolMat = new THREE.MeshStandardMaterial({
      color: 0xf4f0e4,
      roughness: 0.94,
      metalness: 0.0,
    });
    const woolWarmMat = new THREE.MeshStandardMaterial({
      color: 0xe6dfd0,
      roughness: 0.95,
      metalness: 0.0,
    });
    const darkFaceMat = new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.86,
      metalness: 0.02,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0f1a12,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    disposables.push(
      woolMainGeo,
      woolPuffGeo,
      sheepHeadGeo,
      sheepEarGeo,
      sheepLegGeo,
      sheepTailGeo,
      sheepShadowGeo,
      woolMat,
      woolWarmMat,
      darkFaceMat,
      shadowMat
    );

    const flockCount = biome.sheepFlockCount;
    const totalPts = track.points.length;

    // Place first flock close to the opening valley stretch so players spot sheep early!
    for (let f = 0; f < flockCount; f++) {
      const sampleFrac = f === 0 ? 0.055 : (0.14 + (f / flockCount) * 0.78) % 1;
      const pt = track.points[Math.floor(sampleFrac * totalPts) % totalPts];
      const side = f === 0 ? 1 : hash2D(f, 31) < 0.5 ? -1 : 1;
      const flockDist = WALL_OFFSET + 8.5 + hash2D(f, 37) * 11.5;
      const centerX = pt.x + pt.rx * side * flockDist;
      const centerZ = pt.z + pt.rz * side * flockDist;

      const flockSize = graphics.quality === 'low' ? 3 : 5;
      for (let s = 0; s < flockSize; s++) {
        const ang = (s / flockSize) * Math.PI * 2 + hash2D(f * 13 + s, 41) * 0.9;
        const rad = 1.6 + hash2D(f * 13 + s, 43) * 4.8;
        const sx = centerX + Math.cos(ang) * rad;
        const sz = centerZ + Math.sin(ang) * rad;

        if (track.queryRoad(sx, sz).distance < WALL_OFFSET + 4.2) continue;
        const sy = track.groundHeightAt(sx, sz);
        if (sy < minLandY || sy > 36) continue;

        const sheep = new THREE.Group();
        const sc = 0.88 + hash2D(f * 17 + s, 47) * 0.26;
        sheep.position.set(sx, sy, sz);
        sheep.rotation.y = hash2D(f * 17 + s, 53) * Math.PI * 2;
        sheep.scale.setScalar(sc);

        const bodyMat = s % 3 === 0 ? woolWarmMat : woolMat;

        const sh = new THREE.Mesh(sheepShadowGeo, shadowMat);
        sh.position.y = 0.02;
        sheep.add(sh);

        const body = new THREE.Mesh(woolMainGeo, bodyMat);
        body.position.set(0, 0.56, 0);
        body.castShadow = graphics.shadowsEnabled;
        body.receiveShadow = graphics.shadowsEnabled;
        sheep.add(body);

        // Fluffy wool puffs around shoulders and rump for organic silhouette
        const puffFront = new THREE.Mesh(woolPuffGeo, bodyMat);
        puffFront.position.set(0, 0.62, 0.25);
        const puffBack = new THREE.Mesh(woolPuffGeo, bodyMat);
        puffBack.position.set(0, 0.59, -0.26);
        const tail = new THREE.Mesh(sheepTailGeo, bodyMat);
        tail.position.set(0, 0.5, -0.45);
        sheep.add(puffFront, puffBack, tail);

        // 4 slender dark legs
        const legOffsets = [
          [-0.14, 0.21, 0.22],
          [0.14, 0.21, 0.22],
          [-0.14, 0.21, -0.22],
          [0.14, 0.21, -0.22],
        ];
        for (const [lx, ly, lz] of legOffsets) {
          const leg = new THREE.Mesh(sheepLegGeo, darkFaceMat);
          leg.position.set(lx, ly, lz);
          sheep.add(leg);
        }

        // Animated grazing head pivot
        const headPivot = new THREE.Group();
        headPivot.position.set(0, 0.6, 0.36);
        const headMesh = new THREE.Mesh(sheepHeadGeo, darkFaceMat);
        headMesh.position.set(0, -0.02, 0.14);
        const leftEar = new THREE.Mesh(sheepEarGeo, darkFaceMat);
        leftEar.position.set(0.11, 0.02, 0.06);
        leftEar.rotation.z = -0.35;
        const rightEar = new THREE.Mesh(sheepEarGeo, darkFaceMat);
        rightEar.position.set(-0.11, 0.02, 0.06);
        rightEar.rotation.z = 0.35;
        headPivot.add(headMesh, leftEar, rightEar);
        sheep.add(headPivot);

        group.add(sheep);
        sheepInstances.push({
          headPivot,
          phase: hash2D(f * 19 + s, 59) * Math.PI * 2,
          grazeSpeed: 0.45 + hash2D(f * 19 + s, 61) * 0.4,
          basePitch: 0.35 + hash2D(f * 19 + s, 67) * 0.3,
        });
      }
    }
  }

  // =========================================================================
  // 2. BIRDS IN FLIGHT OVERHEAD (3 WHEELING FLOCKS)
  // =========================================================================
  const birdInstances: BirdInstance[] = [];
  const birdTotal = Math.max(8, Math.round(biome.birdCount * (graphics.quality === 'low' ? 0.65 : 1)));

  const birdBodyGeo = new THREE.ConeGeometry(0.11, 0.62, 6);
  birdBodyGeo.rotateX(Math.PI / 2);
  const birdWingGeo = new THREE.BoxGeometry(0.58, 0.03, 0.22);
  birdWingGeo.translate(0.29, 0, 0);
  const birdTipGeo = new THREE.BoxGeometry(0.32, 0.024, 0.15);
  birdTipGeo.translate(0.71, 0, -0.02);

  const birdBodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdColor),
    roughness: 0.7,
    metalness: 0.05,
  });
  const birdTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.birdWingTipColor),
    roughness: 0.72,
    metalness: 0.05,
  });
  disposables.push(birdBodyGeo, birdWingGeo, birdTipGeo, birdBodyMat, birdTipMat);

  const flockCenters = [
    { x: track.spawnPoint.x + 12, z: track.spawnPoint.z - 88, rx: 52, rz: 44, alt: 24 },
    { x: 145, z: -135, rx: 78, rz: 64, alt: 34 },
    { x: 95, z: 85, rx: 66, rz: 54, alt: 28 },
  ];

  for (let i = 0; i < birdTotal; i++) {
    const fc = flockCenters[i % flockCenters.length];
    const root = new THREE.Group();
    const scale = 0.85 + hash2D(i, 91) * 0.55;
    root.scale.setScalar(scale);

    const body = new THREE.Mesh(birdBodyGeo, birdBodyMat);
    root.add(body);

    const leftWing = new THREE.Group();
    leftWing.position.set(0.05, 0.01, 0.02);
    leftWing.add(new THREE.Mesh(birdWingGeo, birdBodyMat));
    leftWing.add(new THREE.Mesh(birdTipGeo, birdTipMat));

    const rightWing = new THREE.Group();
    rightWing.position.set(-0.05, 0.01, 0.02);
    rightWing.scale.x = -1;
    rightWing.add(new THREE.Mesh(birdWingGeo, birdBodyMat));
    rightWing.add(new THREE.Mesh(birdTipGeo, birdTipMat));

    root.add(leftWing, rightWing);
    group.add(root);

    birdInstances.push({
      root,
      leftWing,
      rightWing,
      centerX: fc.x + (hash2D(i, 97) - 0.5) * 28,
      centerZ: fc.z + (hash2D(i, 101) - 0.5) * 28,
      orbitRadiusX: fc.rx * (0.72 + hash2D(i, 103) * 0.52),
      orbitRadiusZ: fc.rz * (0.72 + hash2D(i, 107) * 0.52),
      altitude: fc.alt + (hash2D(i, 109) - 0.5) * 12,
      angularSpeed: (0.11 + hash2D(i, 113) * 0.08) * (i % 2 === 0 ? 1 : -1),
      phase: hash2D(i, 127) * Math.PI * 2,
      flapSpeed: 5.2 + hash2D(i, 131) * 2.2,
      glideOffset: hash2D(i, 137) * Math.PI * 2,
    });
  }

  // =========================================================================
  // 3. SCENIC STONE BROOK BRIDGE & FLOWING WATER STREAM UNDERNEATH
  // =========================================================================
  const bs = track.bridgeSite;
  const bridgeGroup = new THREE.Group();
  bridgeGroup.position.set(bs.x, bs.y, bs.z);
  bridgeGroup.rotation.y = bs.heading;

  const bridgeStoneMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.stoneWallTint),
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.24 * graphics.bumpScaleMultiplier,
    roughness: 0.9,
    metalness: 0.03,
  });
  const bridgeCopingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.stoneWallTint),
    map: textures.copingStoneMap,
    bumpMap: textures.copingStoneBump,
    bumpScale: 0.18 * graphics.bumpScaleMultiplier,
    roughness: 0.88,
    metalness: 0.03,
  });
  const darkArchMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f2e,
    roughness: 0.96,
    metalness: 0.0,
  });

  const parapetLen = 14.5;
  const parapetOffset = ROAD_HALF_WIDTH + 0.85;
  const parapetWallGeo = new THREE.BoxGeometry(0.68, 1.35, parapetLen);
  const parapetCapGeo = new THREE.BoxGeometry(0.84, 0.2, parapetLen + 0.4);
  const endPierGeo = new THREE.BoxGeometry(1.02, 1.72, 1.02);
  const abutmentGeo = new THREE.BoxGeometry(1.1, 2.5, 4.2);
  const archCulvertGeo = new THREE.CylinderGeometry(2.05, 2.05, parapetOffset * 2 + 1.4, 16, 1, false, 0, Math.PI);
  archCulvertGeo.rotateZ(Math.PI / 2);

  disposables.push(
    bridgeStoneMat,
    bridgeCopingMat,
    darkArchMat,
    parapetWallGeo,
    parapetCapGeo,
    endPierGeo,
    abutmentGeo,
    archCulvertGeo
  );

  for (const side of [-1, 1] as const) {
    const px = side * parapetOffset;
    const wall = new THREE.Mesh(parapetWallGeo, bridgeStoneMat);
    wall.position.set(px, 0.55 + ROAD_SURFACE_OFFSET, 0);
    wall.castShadow = graphics.shadowsEnabled;
    wall.receiveShadow = graphics.shadowsEnabled;

    const cap = new THREE.Mesh(parapetCapGeo, bridgeCopingMat);
    cap.position.set(px, 1.28 + ROAD_SURFACE_OFFSET, 0);
    cap.castShadow = graphics.shadowsEnabled;
    cap.receiveShadow = graphics.shadowsEnabled;

    // 2 stone end piers per parapet
    for (const zSign of [-1, 1] as const) {
      const pier = new THREE.Mesh(endPierGeo, bridgeStoneMat);
      pier.position.set(px, 0.65 + ROAD_SURFACE_OFFSET, zSign * (parapetLen * 0.5 + 0.2));
      pier.castShadow = graphics.shadowsEnabled;
      pier.receiveShadow = graphics.shadowsEnabled;
      bridgeGroup.add(pier);

      const abutment = new THREE.Mesh(abutmentGeo, bridgeStoneMat);
      abutment.position.set(px + side * 0.2, -1.05, zSign * 4.4);
      bridgeGroup.add(abutment);
    }

    bridgeGroup.add(wall, cap);
  }

  // Stone culvert arch mouth visible from side / chase / orbit / showcase cameras
  const archVault = new THREE.Mesh(archCulvertGeo, darkArchMat);
  archVault.position.set(0, -1.75, 0);
  bridgeGroup.add(archVault);

  // Flowing brook stream passing cleanly underneath the bridge perpendicular to the road
  const brookGeo = new THREE.PlaneGeometry(86, 7.2, 28, 4);
  brookGeo.rotateX(-Math.PI / 2);
  // Gently bend stream into a natural S-curve across the valley meadows
  const brookPos = brookGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < brookPos.count; i++) {
    const bx = brookPos.getX(i);
    const bz = brookPos.getZ(i);
    const meander = Math.sin(bx * 0.085) * 2.8 * Math.min(1, Math.abs(bx) / 14);
    brookPos.setZ(i, bz + meander);
  }
  brookGeo.computeVertexNormals();

  const brookMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.waterShallow),
    roughness: 0.14,
    metalness: 0.22,
    transparent: true,
    opacity: 0.9,
  });
  attachFlowingWaterShader(brookMat, waterUniforms, 1.85, 0.85);
  disposables.push(brookGeo, brookMat);

  const brookMesh = new THREE.Mesh(brookGeo, brookMat);
  brookMesh.position.set(0, -1.05, 0);
  brookMesh.receiveShadow = graphics.shadowsEnabled;
  bridgeGroup.add(brookMesh);

  // Mossy river boulders lining the brook banks outside the bridge
  const boulderGeo = new THREE.DodecahedronGeometry(0.65, 1);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x6f756a,
    roughness: 0.92,
    metalness: 0.02,
  });
  disposables.push(boulderGeo, boulderMat);
  for (let b = 0; b < 14; b++) {
    const side = b % 2 === 0 ? -1 : 1;
    const bankZ = (b % 4 < 2 ? -1 : 1) * (2.6 + hash2D(b, 173) * 1.6);
    const alongStream = side * (ROAD_HALF_WIDTH + 3.2 + hash2D(b, 179) * 24);
    const meander = Math.sin(alongStream * 0.085) * 2.8;
    const rock = new THREE.Mesh(boulderGeo, boulderMat);
    const s = 0.65 + hash2D(b, 181) * 0.95;
    rock.position.set(alongStream, -1.05, bankZ + meander);
    rock.scale.set(s * 1.25, s * 0.68, s);
    rock.rotation.set(hash2D(b, 191), hash2D(b, 193) * Math.PI, 0);
    bridgeGroup.add(rock);
  }

  group.add(bridgeGroup);

  // =========================================================================
  // 4. OPTIONAL BIOME WATER BODY (COASTAL OCEAN / HIGHLAND LOCH)
  // =========================================================================
  if (waterBody) {
    const segsX = waterBody.kind === 'ocean' ? 32 : 24;
    const segsZ = waterBody.kind === 'ocean' ? 40 : 24;
    const bodyGeo = new THREE.PlaneGeometry(waterBody.width, waterBody.depth, segsX, segsZ);
    bodyGeo.rotateX(-Math.PI / 2);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.waterDeep),
      roughness: 0.16,
      metalness: 0.24,
      transparent: true,
      opacity: 0.94,
    });
    attachFlowingWaterShader(
      bodyMat,
      waterUniforms,
      waterBody.kind === 'ocean' ? 1.25 : 0.65,
      waterBody.kind === 'ocean' ? 0.22 : 0.34
    );
    disposables.push(bodyGeo, bodyMat);

    const waterMesh = new THREE.Mesh(bodyGeo, bodyMat);
    waterMesh.position.set(waterBody.centerX, waterBody.waterLevelY, waterBody.centerZ);
    waterMesh.receiveShadow = graphics.shadowsEnabled;
    group.add(waterMesh);
  }

  return {
    group,
    update: (elapsed, _dt, atmo) => {
      // Update flowing water shader uniforms
      waterUniforms.uWaterTime.value = elapsed;
      waterUniforms.uSunDir.value.set(
        atmo.sunDirection.x,
        Math.max(0.1, atmo.sunDirection.y),
        atmo.sunDirection.z
      );
      waterUniforms.uSunCol.value.setRGB(atmo.sunColor.r, atmo.sunColor.g, atmo.sunColor.b);
      waterUniforms.uSkyCol.value.setRGB(
        atmo.skyHorizon.r,
        atmo.skyHorizon.g,
        atmo.skyHorizon.b
      );

      // Animate grazing sheep nodding smoothly down to nibble pasture grass
      for (let i = 0; i < sheepInstances.length; i++) {
        const s = sheepInstances[i];
        const cycle = Math.sin(elapsed * s.grazeSpeed + s.phase);
        const nibble = Math.sin(elapsed * 3.6 + s.phase) * 0.08 * Math.max(0, cycle);
        s.headPivot.rotation.x = s.basePitch + cycle * 0.42 + nibble;
        s.headPivot.rotation.y = Math.sin(elapsed * s.grazeSpeed * 0.55 + s.phase) * 0.18;
      }

      // Animate circling birds overhead with alternating flapping & soaring glides
      for (let i = 0; i < birdInstances.length; i++) {
        const b = birdInstances[i];
        const ang = b.phase + elapsed * b.angularSpeed;
        const x = b.centerX + Math.cos(ang) * b.orbitRadiusX;
        const z = b.centerZ + Math.sin(ang) * b.orbitRadiusZ;
        const y = b.altitude + Math.sin(elapsed * 0.65 + b.phase) * 2.2;

        // Analytic orbital tangent for crisp forward orientation & bank angle
        const dx = -Math.sin(ang) * b.orbitRadiusX * b.angularSpeed;
        const dz = Math.cos(ang) * b.orbitRadiusZ * b.angularSpeed;
        const yaw = Math.atan2(dx, dz);

        b.root.position.set(x, y, z);
        b.root.rotation.set(0, yaw, b.angularSpeed > 0 ? -0.22 : 0.22);

        // Alternate between gentle wingbeats and level soaring glides
        const glideWave = Math.sin(elapsed * 0.8 + b.glideOffset);
        const flapAmp = glideWave > -0.15 ? 0.58 : 0.07;
        const wingAngle = Math.sin(elapsed * b.flapSpeed + b.phase) * flapAmp + 0.06;
        b.leftWing.rotation.z = wingAngle;
        b.rightWing.rotation.z = -wingAngle;
      }
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
