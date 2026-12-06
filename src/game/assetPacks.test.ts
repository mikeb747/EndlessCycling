import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeNormalizedPivotScale,
  createStylizedForestFallbackGeometries,
  isAssetPropCategory,
  normalizeAssetPackManifest,
  resolvePackAssetUrl,
} from './assetPacks';
import { computeDowntownBuildingSlots } from './downtownCity';
import { generateSheepPlacements, getCoastalLighthousePlacement } from './ambientLife';
import { createTrackData, ROAD_HALF_WIDTH } from './track';

test('normalizeAssetPackManifest sanitizes valid entries, strips invalid files, and deduplicates IDs', () => {
  const normalized = normalizeAssetPackManifest(
    {
      packId: 'kaykit-forest',
      label: 'Custom Forest',
      license: 'CC0 1.0',
      basePath: 'assets/packs/kaykit-forest',
      sharedTexture: 'forest_texture.png',
      entries: [
        { id: 'bush-1', category: 'bush', file: 'Bush_1.gltf', targetHeight: 1.5 },
        { id: 'bush-1', category: 'bush', file: 'Bush_dup.gltf', targetHeight: 1.5 },
        { id: 'bad-ext', category: 'rock', file: 'Rock_1.obj', targetHeight: 1.0 },
        { id: 'bad-cat', category: 'spaceship', file: 'Ship.glb', targetHeight: 5.0 },
        { id: 'giant-rock', category: 'rock', file: 'Rock_Big.glb', targetHeight: 999 },
        { id: 'tiny-grass', category: 'grass', file: 'Grass_Tiny.gltf', targetHeight: 0.01 },
      ],
    },
    'kaykit-forest'
  );

  assert.equal(normalized.packId, 'kaykit-forest');
  assert.equal(normalized.basePath, 'assets/packs/kaykit-forest/');
  assert.equal(normalized.sharedTexture, 'forest_texture.png');
  assert.equal(normalized.entries.length, 3);
  assert.equal(normalized.entries[0].id, 'bush-1');
  assert.equal(normalized.entries[1].targetHeight, 65);
  assert.equal(normalized.entries[2].targetHeight, 0.15);

  const fallback = normalizeAssetPackManifest(null, 'downtown-city');
  assert.equal(fallback.packId, 'downtown-city');
  assert.equal(fallback.basePath, 'assets/packs/downtown-city/');
  assert.deepEqual(fallback.entries, []);

  assert.equal(isAssetPropCategory('bush'), true);
  assert.equal(isAssetPropCategory('buildingTall'), true);
  assert.equal(isAssetPropCategory('invalidCategory'), false);
});

test('computeNormalizedPivotScale grounds bottom-center at origin and scales height accurately', () => {
  const t = computeNormalizedPivotScale(-1, 2, -3, 3, 6, 5, 2.0);
  // Raw width = 4, height = 4, depth = 8 -> uniformScale = 2.0 / 4 = 0.5
  assert.equal(t.uniformScale, 0.5);
  assert.equal(t.offsetX, -1); // -( -1 + 3 ) * 0.5
  assert.equal(t.offsetY, -2); // -minY
  assert.equal(t.offsetZ, -1); // -( -3 + 5 ) * 0.5
  assert.equal(t.normalizedWidth, 2.0);
  assert.equal(t.normalizedHeight, 2.0);
  assert.equal(t.normalizedDepth, 4.0);
});

test('resolvePackAssetUrl handles root, empty basePath, and subpath Vite BASE_URL cleanly', () => {
  assert.equal(
    resolvePackAssetUrl('/', '', 'assets/packs/kaykit-forest/manifest.json'),
    '/assets/packs/kaykit-forest/manifest.json'
  );
  assert.equal(
    resolvePackAssetUrl('/', 'assets/packs/kaykit-forest/', 'Bush_4_B_Color1.gltf'),
    '/assets/packs/kaykit-forest/Bush_4_B_Color1.gltf'
  );
  assert.equal(
    resolvePackAssetUrl('/endless-cycling/', '/assets/packs/downtown-city/', 'manifest.json'),
    '/endless-cycling/assets/packs/downtown-city/manifest.json'
  );
  assert.equal(
    resolvePackAssetUrl('/endless-cycling/', '', 'assets/packs/kaykit-forest/manifest.json'),
    '/endless-cycling/assets/packs/kaykit-forest/manifest.json'
  );
});

test('stylized forest fallback geometries build grounded non-empty meshes', () => {
  const geoms = createStylizedForestFallbackGeometries();
  const entries = Object.entries(geoms);
  assert.equal(entries.length, 7);
  for (const [name, g] of entries) {
    g.computeBoundingBox();
    assert.ok(g.boundingBox, `${name} should have a valid bounding box`);
    const posCount = g.getAttribute('position')?.count ?? 0;
    assert.ok(posCount >= 36, `${name} should contain triangles (got ${posCount} verts)`);
    assert.ok(
      g.boundingBox.min.y >= -0.2 && g.boundingBox.max.y > 0.4,
      `${name} should sit above ground (minY=${g.boundingBox.min.y.toFixed(2)}, maxY=${g.boundingBox.max.y.toFixed(2)})`
    );
    g.dispose();
  }
});

test('staged KayKit Forest and Downtown manifests exist on disk with zero missing referenced assets', () => {
  const root = process.cwd();
  const kaykitDir = path.join(root, 'public', 'assets', 'packs', 'kaykit-forest');
  const kaykitRaw = JSON.parse(fs.readFileSync(path.join(kaykitDir, 'manifest.json'), 'utf8'));
  const kaykitManifest = normalizeAssetPackManifest(kaykitRaw, 'kaykit-forest');

  assert.equal(kaykitManifest.entries.length, 20, 'expected 20 curated KayKit Forest GLTF entries');
  assert.ok(kaykitManifest.sharedTexture, 'KayKit manifest should declare shared forest_texture.png');
  assert.equal(
    fs.existsSync(path.join(kaykitDir, kaykitManifest.sharedTexture!)),
    true,
    'shared forest_texture.png must exist in public/assets/packs/kaykit-forest/'
  );

  for (const entry of kaykitManifest.entries) {
    const gltfPath = path.join(kaykitDir, entry.file);
    assert.equal(fs.existsSync(gltfPath), true, `missing staged GLTF: ${entry.file}`);
    const gltfJson = JSON.parse(fs.readFileSync(gltfPath, 'utf8')) as {
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    for (const buf of gltfJson.buffers ?? []) {
      if (buf.uri && !buf.uri.startsWith('data:')) {
        assert.equal(
          fs.existsSync(path.join(kaykitDir, buf.uri)),
          true,
          `missing binary buffer ${buf.uri} referenced by ${entry.file}`
        );
      }
    }
    for (const img of gltfJson.images ?? []) {
      if (img.uri && !img.uri.startsWith('data:')) {
        assert.equal(
          fs.existsSync(path.join(kaykitDir, img.uri)),
          true,
          `missing texture ${img.uri} referenced by ${entry.file}`
        );
      }
    }
  }

  const downtownDir = path.join(root, 'public', 'assets', 'packs', 'downtown-city');
  const downtownRaw = JSON.parse(fs.readFileSync(path.join(downtownDir, 'manifest.json'), 'utf8'));
  const downtownManifest = normalizeAssetPackManifest(downtownRaw, 'downtown-city');
  assert.equal(downtownManifest.packId, 'downtown-city');
});

test('downtown route creates dense urban building lots strictly clear of tarmac and spawns no rural sheep', () => {
  const downtown = createTrackData('downtown');
  assert.equal(generateSheepPlacements(downtown, 'high').length, 0);
  assert.equal(getCoastalLighthousePlacement(downtown), null);

  const highSlots = computeDowntownBuildingSlots(downtown, 'high');
  const lowSlots = computeDowntownBuildingSlots(downtown, 'low');

  assert.ok(highSlots.length >= 60, `expected dense urban block slots on high, got ${highSlots.length}`);
  assert.ok(lowSlots.length > 25 && lowSlots.length < highSlots.length);

  const archetypes = new Set(highSlots.map((s) => s.archetype));
  assert.ok(archetypes.has('brickLoft'));
  assert.ok(archetypes.has('limestone'));
  assert.ok(archetypes.has('brownstone'));
  assert.ok(archetypes.has('tower'));

  for (const slot of highSlots) {
    const rq = downtown.queryRoad(slot.x, slot.z);
    assert.ok(
      rq.distance > ROAD_HALF_WIDTH + 6.0,
      `downtown building at (${slot.x.toFixed(1)}, ${slot.z.toFixed(1)}) intrudes too close to road (${rq.distance.toFixed(1)}m)`
    );
  }
});
