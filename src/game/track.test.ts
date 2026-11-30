import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrackData, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, WALL_OFFSET } from './track';
import { buildConformedTerrainHeights } from './flora';

test('track forms a closed scenic loop with valid checkpoints and spawn', () => {
  const track = createTrackData();
  assert.ok(track.points.length >= 256, 'expected dense spline samples');
  assert.ok(track.totalLength > 1000 && track.totalLength < 2500, 'expected ~1.5km valley circuit');
  assert.equal(track.checkpoints.length, 8);

  // Verify closed continuity between last and first sample
  const first = track.points[0];
  const last = track.points[track.points.length - 1];
  const gap = Math.hypot(first.x - last.x, first.z - last.z);
  assert.ok(gap < 15, `expected closed loop seam < 15m, got ${gap}`);

  // Spawn must be centered on the tarmac road
  const spawnRoad = track.queryRoad(track.spawnPoint.x, track.spawnPoint.z);
  assert.equal(spawnRoad.onRoad, true);
  assert.ok(Math.abs(spawnRoad.lateralOffset) < 0.5);
});

test('groundHeightAt aligns seamlessly with road elevation on tarmac', () => {
  const track = createTrackData();
  for (let i = 0; i < track.points.length; i += 25) {
    const p = track.points[i];
    const hCenter = track.groundHeightAt(p.x, p.z);
    assert.ok(
      Math.abs(hCenter - p.y) < 0.2,
      `terrain height (${hCenter}) should match road height (${p.y}) at sample ${i}`
    );

    // Edge of tarmac should also remain level with roadbed
    const edgeX = p.x + p.rx * (ROAD_HALF_WIDTH - 0.5);
    const edgeZ = p.z + p.rz * (ROAD_HALF_WIDTH - 0.5);
    const hEdge = track.groundHeightAt(edgeX, edgeZ);
    assert.ok(Math.abs(hEdge - p.y) < 0.35);
  }
});

test('valley terrain rises into surrounding hills outside the playable loop', () => {
  const track = createTrackData();
  const valleyFloor = track.groundHeightAt(track.spawnPoint.x, track.spawnPoint.z);
  const distantEastFell = track.groundHeightAt(420, -120);
  const distantNorthFell = track.groundHeightAt(120, -480);
  assert.ok(distantEastFell > valleyFloor + 20, 'east fell should rise well above valley floor');
  assert.ok(distantNorthFell > valleyFloor + 20, 'north mountains should rise above valley floor');
});

test('procedural distance marker posts count down accurately to every checkpoint on the grassy verge', () => {
  const track = createTrackData();
  assert.ok(track.distanceMarkers.length >= track.checkpoints.length * 2, 'expected multiple countdown posts per checkpoint');

  // Every checkpoint should have at least 100m and 50m countdown markers
  for (const cp of track.checkpoints) {
    const forCp = track.distanceMarkers.filter((m) => m.checkpointIndex === cp.index);
    const dists = forCp.map((m) => m.remainingMeters);
    assert.ok(dists.includes(100), `checkpoint ${cp.signLabel} missing 100m marker`);
    assert.ok(dists.includes(50), `checkpoint ${cp.signLabel} missing 50m marker`);
  }

  for (const m of track.distanceMarkers) {
    const cp = track.checkpoints[m.checkpointIndex];
    const actualForwardDist =
      ((cp.s - m.s) % track.totalLength + track.totalLength) % track.totalLength;
    assert.ok(
      Math.abs(actualForwardDist - m.remainingMeters) < 1.5,
      `marker ${m.index} (${m.remainingMeters}m to ${m.checkpointLabel}) arc distance was ${actualForwardDist.toFixed(2)}m`
    );

    // Must sit off the tarmac road but cleanly inside the dry-stone wall corridor
    const road = track.queryRoad(m.x, m.z, m.sampleIndex);
    assert.equal(road.onRoad, false, 'distance marker must not sit on tarmac');
    assert.ok(
      Math.abs(road.lateralOffset) > ROAD_HALF_WIDTH + 0.5 &&
        Math.abs(road.lateralOffset) < WALL_OFFSET - 0.6,
      `marker lateral offset (${road.lateralOffset.toFixed(2)}m) should sit cleanly on verge`
    );

    // Grounded cleanly on terrain
    const gy = track.groundHeightAt(m.x, m.z);
    assert.ok(Math.abs(m.y - gy) < 0.05, 'marker base must be grounded on terrain');
  }
});

test('conformed terrain mesh stays strictly below raised road surface on all quality tiers (including Fell to Woods)', () => {
  const track = createTrackData();
  const latChecks = [
    -ROAD_HALF_WIDTH,
    -ROAD_HALF_WIDTH * 0.65,
    -ROAD_HALF_WIDTH * 0.3,
    0,
    ROAD_HALF_WIDTH * 0.3,
    ROAD_HALF_WIDTH * 0.65,
    ROAD_HALF_WIDTH,
  ];

  for (const segs of [72, 96, 112]) {
    const conformed = buildConformedTerrainHeights(track, 1040, segs);
    let maxIntrusion = -Infinity;
    let worstZone = '';
    let intrusions = 0;

    for (let i = 0; i < track.points.length; i++) {
      const p0 = track.points[i];
      const p1 = track.points[(i + 1) % track.points.length];

      for (const sub of [0, 0.5]) {
        const px = p0.x + (p1.x - p0.x) * sub;
        const py = p0.y + (p1.y - p0.y) * sub;
        const pz = p0.z + (p1.z - p0.z) * sub;
        const rx = p0.rx + (p1.rx - p0.rx) * sub;
        const rz = p0.rz + (p1.rz - p0.rz) * sub;
        const rLen = Math.hypot(rx, rz) || 1;
        const roadSurfaceY = py + ROAD_SURFACE_OFFSET;

        for (const lat of latChecks) {
          const x = px + (rx / rLen) * lat;
          const z = pz + (rz / rLen) * lat;
          const terrainY = conformed.sampleMeshHeight(x, z);
          const diff = terrainY - roadSurfaceY;
          if (diff > maxIntrusion) {
            maxIntrusion = diff;
            worstZone = p0.zoneName;
          }
          if (diff > -0.015) {
            intrusions++;
          }
        }
      }
    }

    assert.equal(
      intrusions,
      0,
      `segs=${segs}: found ${intrusions} terrain-to-road intrusions (worst ${maxIntrusion.toFixed(4)}m in ${worstZone})`
    );
  }
});
