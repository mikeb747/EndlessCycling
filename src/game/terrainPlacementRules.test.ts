import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrackData, ROAD_HALF_WIDTH, WALL_OFFSET } from './track';
import { buildConformedTerrainHeights } from './flora';
import { getGraphicsConfig } from './graphics';
import { generateCountrysidePlacements } from './kaykitForestLayer';
import {
  computeBoulderPlacement,
  computeRouteRoadsideEdgeProfile,
  evaluateRoadsideEdge,
  evaluateSmallFloraPlacement,
  MAX_BOULDER_TERRAIN_SLOPE,
  MAX_WALL_DROP_BELOW_ROAD,
  MAX_WALL_LATERAL_SLOPE,
  MIN_WALL_OFFSET,
  NARROW_BARRIER_OFFSET,
} from './terrainPlacementRules';

test('roadside wall rules permit longitudinal climbs/descents while moving closer or switching to narrow barriers on steep lateral drop-offs', () => {
  const samplePt = {
    x: 0,
    y: 10,
    z: 0,
    rx: 1,
    rz: 0,
    bankAngle: 0,
    hasStoneWallLeft: true,
    hasStoneWallRight: true,
  };

  // 1. Steep longitudinal 25% climb along Z with flat lateral shoulder along X -> standard full stone wall
  const longitudinalClimb = evaluateRoadsideEdge(samplePt, 1, (_x, z) => 10 + z * 0.25);
  assert.equal(longitudinalClimb.mode, 'wall');
  assert.equal(longitudinalClimb.offset, WALL_OFFSET);

  // 2. Shoulder flat up to x = 6.3m then drops steeply at x > 6.3m -> dry-stone wall shifts closer to road edge!
  const narrowShoulder = evaluateRoadsideEdge(samplePt, 1, (x) =>
    x <= 6.3 ? 10 : 10 - (x - 6.3) * 1.4
  );
  assert.equal(narrowShoulder.mode, 'wall');
  assert.ok(
    narrowShoulder.offset < WALL_OFFSET && narrowShoulder.offset >= MIN_WALL_OFFSET,
    `expected closer road-hugging wall offset in [${MIN_WALL_OFFSET}, ${WALL_OFFSET}), got ${narrowShoulder.offset}`
  );

  // 3. Sheer cliff drop starting right at tarmac edge (x > ROAD_HALF_WIDTH) -> narrow cliffside guard barrier!
  const sheerCliff = evaluateRoadsideEdge(samplePt, 1, (x) =>
    x <= ROAD_HALF_WIDTH ? 10 : 10 - (x - ROAD_HALF_WIDTH) * 1.15
  );
  assert.equal(sheerCliff.mode, 'narrow-barrier');
  assert.equal(sheerCliff.offset, NARROW_BARRIER_OFFSET);
});

test('procedural route automatically shifts walls inward or places narrow cliffside barriers where terrain drops steeply, while Dales retains flat dry-stone walls', () => {
  const proc = createTrackData('procedural');
  const procTerrain = buildConformedTerrainHeights(proc, 1040, 112);
  const procProfile = computeRouteRoadsideEdgeProfile(proc, procTerrain.sampleMeshHeight);

  let procWallStd = 0;
  let procWallCloser = 0;
  let procNarrow = 0;

  for (const sideArr of [procProfile.left, procProfile.right]) {
    for (const d of sideArr) {
      if (d.mode === 'narrow-barrier') {
        procNarrow++;
        assert.equal(d.offset, NARROW_BARRIER_OFFSET);
      } else if (d.mode === 'wall') {
        assert.ok(
          d.dropBelowRoad <= MAX_WALL_DROP_BELOW_ROAD + 0.05,
          `wall placed on steep drop: dropBelowRoad=${d.dropBelowRoad.toFixed(3)}`
        );
        assert.ok(
          d.lateralSlope <= MAX_WALL_LATERAL_SLOPE + 0.05,
          `wall placed on steep lateral slope: lateralSlope=${d.lateralSlope.toFixed(3)}`
        );
        if (d.offset < WALL_OFFSET - 0.1) procWallCloser++;
        else procWallStd++;
      }
    }
  }

  assert.ok(procWallStd > 50, `expected flat procedural stretches to keep standard walls, got ${procWallStd}`);
  assert.ok(procWallCloser > 20, `expected procedural shoulders to tighten wall offsets, got ${procWallCloser}`);
  assert.ok(procNarrow > 40, `expected procedural cliff drop-offs to switch to narrow barriers, got ${procNarrow}`);

  // Dales route has generous flat verges and should retain classic dry-stone walls
  const dales = createTrackData('dales');
  const dalesTerrain = buildConformedTerrainHeights(dales, 1040, 112);
  const dalesProfile = computeRouteRoadsideEdgeProfile(dales, dalesTerrain.sampleMeshHeight);
  let dalesNarrow = 0;
  let dalesWall = 0;
  for (const sideArr of [dalesProfile.left, dalesProfile.right]) {
    for (const d of sideArr) {
      if (d.mode === 'narrow-barrier') dalesNarrow++;
      if (d.mode === 'wall') dalesWall++;
    }
  }
  assert.ok(dalesWall > 400, `expected classic dry-stone walls on Dales, got ${dalesWall}`);
  assert.equal(dalesNarrow, 0, 'Dales flat verges should not trigger cliffside narrow barriers');
});

test('round boulder placement embeds deeply below lowest footprint height, tilts toward terrain slope, and rejects sheer cliffs', () => {
  // Sloped hillside: rises along +X at 30% grade
  const sloped = computeBoulderPlacement({
    x: 10,
    z: 20,
    yaw: 0.7,
    scale: 1.4,
    nominalHeight: 2.2,
    nominalRadius: 1.25,
    sampleHeight: (x) => x * 0.3,
  });
  assert.equal(sloped.valid, true);
  // Base must sit deeply buried below the LOWEST perimeter terrain height (never balancing on a point!)
  assert.ok(
    sloped.y < sloped.minFootprintY - 0.5,
    `expected boulder base (${sloped.y.toFixed(2)}) buried >=0.5m below lowest footprint (${sloped.minFootprintY.toFixed(2)})`
  );
  // Broadened base & slightly squatted height
  assert.ok(sloped.scaleX > sloped.scaleY, 'boulder should have broad grounded horizontal footprint');
  // Quaternion tilts local UP gently toward hillside normal (-X direction)
  const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(sloped.quaternion);
  assert.ok(localUp.x < -0.05 && localUp.y > 0.9, `expected gentle downhill settling tilt, got up=${localUp.toArray().map((n) => n.toFixed(3)).join(',')}`);

  // Sheer cliff (> MAX_BOULDER_TERRAIN_SLOPE) must be rejected so boulders never overhang
  const cliff = computeBoulderPlacement({
    x: 0,
    z: 0,
    yaw: 0,
    scale: 1.2,
    nominalHeight: 2.4,
    nominalRadius: 1.3,
    sampleHeight: (x) => x * (MAX_BOULDER_TERRAIN_SLOPE + 0.35),
  });
  assert.equal(cliff.valid, false);
  assert.equal(cliff.reason, 'too-steep');
});

test('small vegetation rules forbid grass/wildflowers and low bushes behind walls and cap Dales distance tightly', () => {
  // Micro vegetation (grass tufts) behind a stone wall -> FORBIDDEN
  const grassBehindWall = evaluateSmallFloraPlacement({
    assetClass: 'micro',
    routeId: 'dales',
    lateralDistance: WALL_OFFSET + 1.5,
    edgeMode: 'wall',
    edgeOffset: WALL_OFFSET,
  });
  assert.equal(grassBehindWall.allowed, false);
  assert.equal(grassBehindWall.reason, 'behind-wall');

  // Micro vegetation on visible road-side verge inside wall -> ALLOWED
  const grassOnVerge = evaluateSmallFloraPlacement({
    assetClass: 'micro',
    routeId: 'dales',
    lateralDistance: ROAD_HALF_WIDTH + 1.1,
    edgeMode: 'wall',
    edgeOffset: WALL_OFFSET,
  });
  assert.equal(grassOnVerge.allowed, true);

  // Micro vegetation far away in open Dales meadow -> FORBIDDEN
  const grassFarOpen = evaluateSmallFloraPlacement({
    assetClass: 'micro',
    routeId: 'dales',
    lateralDistance: ROAD_HALF_WIDTH + 7.5,
    edgeMode: 'none',
    edgeOffset: WALL_OFFSET,
  });
  assert.equal(grassFarOpen.allowed, false);
  assert.equal(grassFarOpen.reason, 'too-far-from-road');

  // Small bush behind a stone wall -> FORBIDDEN
  const smallBushBehindWall = evaluateSmallFloraPlacement({
    assetClass: 'small',
    routeId: 'dales',
    lateralDistance: WALL_OFFSET + 1.5,
    edgeMode: 'wall',
    edgeOffset: WALL_OFFSET,
    assetHeightMeters: 1.15,
  });
  assert.equal(smallBushBehindWall.allowed, false);
  assert.equal(smallBushBehindWall.reason, 'behind-wall');

  // Tall hedgerow bush tucked tightly behind a stone wall -> ALLOWED
  const tallHedgerow = evaluateSmallFloraPlacement({
    assetClass: 'hedgerow',
    routeId: 'dales',
    lateralDistance: WALL_OFFSET + 1.5,
    edgeMode: 'wall',
    edgeOffset: WALL_OFFSET,
    assetHeightMeters: 2.05,
  });
  assert.equal(tallHedgerow.allowed, true);
});

test('generated Dales KayKit placements never put grass tufts behind walls, never scatter small bushes far out, and ground all boulders', () => {
  const dales = createTrackData('dales');
  const terrain = buildConformedTerrainHeights(dales, 1040, 112);
  const edgeProfile = computeRouteRoadsideEdgeProfile(dales, terrain.sampleMeshHeight);
  const placements = generateCountrysidePlacements(
    dales,
    getGraphicsConfig('high'),
    terrain.sampleMeshHeight,
    edgeProfile
  );

  assert.ok(placements.grasses.length > 20, 'expected visible verge grass tufts on Dales');
  for (const g of placements.grasses) {
    const rq = dales.queryRoad(g.x, g.z);
    const absLat = Math.abs(rq.lateralOffset);
    const edge = rq.lateralOffset < 0
      ? edgeProfile.left[rq.sampleIndex]
      : edgeProfile.right[rq.sampleIndex];
    if (edge.mode === 'wall' || edge.mode === 'narrow-barrier') {
      assert.ok(
        absLat <= edge.offset - 0.45,
        `Dales grass tuft placed behind/inside wall: lat=${absLat.toFixed(2)} vs wall=${edge.offset.toFixed(2)}`
      );
    } else {
      assert.ok(
        absLat <= ROAD_HALF_WIDTH + 4.0,
        `Dales open-verge grass tuft placed too far from road: lat=${absLat.toFixed(2)}`
      );
    }
  }

  // Every Dales bush must stay tight near the road / wall crest (never 15-22m out in distant pastures)
  assert.ok(placements.bushes.length > 15, 'expected roadside hedgerow/verge bushes on Dales');
  for (const b of placements.bushes) {
    const rq = dales.queryRoad(b.x, b.z);
    const absLat = Math.abs(rq.lateralOffset);
    assert.ok(
      absLat <= WALL_OFFSET + 3.2,
      `Dales bush placed too far away from road: lat=${absLat.toFixed(2)}`
    );
  }

  // Every fallen log on Dales must sit on open wall-free verges (never behind stone walls or far away)
  for (const l of placements.logs) {
    const rq = dales.queryRoad(l.x, l.z);
    const absLat = Math.abs(rq.lateralOffset);
    assert.ok(
      absLat <= ROAD_HALF_WIDTH + 6.8,
      `Dales fallen log placed too far from road: lat=${absLat.toFixed(2)}`
    );
  }

  // Every boulder must carry a grounded quaternion and sit firmly buried below local terrain
  assert.ok(placements.rocks.length > 10, 'expected grounded boulders on Dales');
  for (const r of placements.rocks) {
    assert.ok(r.quaternion, 'boulder placement should carry terrain-settling quaternion');
    const centerGroundY = terrain.sampleMeshHeight(r.x, r.z);
    assert.ok(
      r.y < centerGroundY - 0.25,
      `boulder base (${r.y.toFixed(2)}) must embed solidly into ground (${centerGroundY.toFixed(2)})`
    );
  }
});
