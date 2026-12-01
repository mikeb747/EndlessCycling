import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_CATALOG,
  DEFAULT_ROUTE_ID,
  getBiomeDefinition,
  isRouteId,
  ROUTE_IDS,
} from './biomes';
import { createTrackData, ROAD_HALF_WIDTH } from './track';

test('all 4 routes/biomes are registered with valid metadata and distinct elevation profiles', () => {
  assert.deepEqual(ROUTE_IDS, ['dales', 'coastal', 'highland', 'autumn']);
  assert.equal(DEFAULT_ROUTE_ID, 'dales');
  assert.equal(isRouteId('coastal'), true);
  assert.equal(isRouteId('highland'), true);
  assert.equal(isRouteId('autumn'), true);
  assert.equal(isRouteId('desert'), false);

  const peaks: Record<string, number> = {};
  for (const id of ROUTE_IDS) {
    const biome = getBiomeDefinition(id);
    assert.equal(biome.id, id);
    assert.ok(biome.controlPoints.length >= 12);
    assert.ok(biome.checkpointLabels.length === 8);
    assert.ok(biome.palette.treeCanopies.length >= 5);

    const track = createTrackData(id);
    assert.equal(track.routeId, id);
    assert.ok(track.totalLength > 1200, `${id} loop should be > 1.2 km`);
    assert.equal(track.checkpoints.length, 8);
    assert.ok(track.bridgeSite.sampleIndex >= 0 && track.bridgeSite.sampleIndex < track.points.length);

    let maxY = -Infinity;
    for (const pt of track.points) {
      if (pt.y > maxY) maxY = pt.y;
    }
    peaks[id] = maxY;

    // Ground height must match road surface smoothly at every road centerline sample
    for (let i = 0; i < track.points.length; i += 16) {
      const p = track.points[i];
      const gy = track.groundHeightAt(p.x, p.z);
      assert.ok(
        Math.abs(gy - p.y) < 0.06,
        `${id} sample ${i}: groundHeightAt (${gy}) should match road y (${p.y})`
      );
      const q = track.queryRoad(p.x, p.z);
      assert.equal(q.onRoad, true);
      assert.ok(q.distance < ROAD_HALF_WIDTH);
    }
  }

  // Highland climb should reach noticeably higher elevation than Yorkshire Dales
  assert.ok(peaks.highland > peaks.dales + 12, 'highland pass should have dramatic climb');
  // Coastal cliff should also climb significantly above sea level
  assert.ok(peaks.coastal > peaks.dales + 6, 'coastal cliff lane should climb to headland');
});

test('coastal biome drops toward sea level on ocean flank and highland biome has a loch basin', () => {
  const coastal = createTrackData('coastal');
  assert.equal(BIOME_CATALOG.coastal.waterBody?.kind, 'ocean');
  const seaFloorY = coastal.baseValleyHeightAt(-280, -80);
  const inlandHillY = coastal.baseValleyHeightAt(380, -100);
  assert.ok(seaFloorY < -2.2, `coastal western ocean floor (${seaFloorY}) should lie below water level`);
  assert.ok(inlandHillY > 15, `coastal inland downs (${inlandHillY}) should rise above cliffs`);

  const highland = createTrackData('highland');
  assert.equal(BIOME_CATALOG.highland.waterBody?.kind, 'loch');
  const lochBedY = highland.baseValleyHeightAt(130, -25);
  const mountainPeakY = highland.baseValleyHeightAt(420, -280);
  assert.ok(lochBedY < 0.9, `highland loch basin (${lochBedY}) should sit below loch water level`);
  assert.ok(mountainPeakY > 40, `highland outer mountains (${mountainPeakY}) should tower high`);
});
