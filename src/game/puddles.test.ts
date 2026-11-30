import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAtmosphere } from './atmosphere';
import {
  computeTargetPuddleLevel,
  createInitialPuddleSimulationState,
  createRoadPuddleShaderUniforms,
  generateRoadPuddlePlacements,
  stepPuddleState,
  syncRoadPuddleUniforms,
} from './puddles';
import { createTrackData, ROAD_HALF_WIDTH } from './track';

test('puddles stay absent in clear, cloudy, and fog weather and appear when weather is set to rain', () => {
  assert.equal(computeTargetPuddleLevel('clear'), 0);
  assert.equal(computeTargetPuddleLevel('cloudy'), 0);
  assert.equal(computeTargetPuddleLevel('fog'), 0);
  assert.ok(computeTargetPuddleLevel('rain') > 0.8, 'rain weather should produce prominent puddles');
  assert.equal(computeTargetPuddleLevel('storm'), 1.0);
});

test('dynamic puddles accumulate on the road when switched to rain and dry out when returning to clear', () => {
  let state = createInitialPuddleSimulationState();
  assert.equal(state.puddleLevel, 0);
  assert.equal(state.wetReflectionStrength, 0);

  const rainAtmo = computeAtmosphere(12.5, 'rain');
  // First step into rain immediately seeds visible puddle film and wet reflection
  state = stepPuddleState(state, 'rain', rainAtmo.roadWetness, rainAtmo.rainIntensity, 0.05);
  assert.ok(state.puddleLevel >= 0.36, 'puddles should appear immediately upon switching to rain');
  assert.ok(state.wetReflectionStrength > 0.1, 'wet asphalt reflection should activate in rain');
  assert.ok(state.puddleReflectionStrength > 0.25, 'puddle reflection should activate in rain');
  assert.ok(state.rippleActivity > 0.3, 'raindrop ripples should be active on puddles during rain');

  // Advance 1.5 seconds of rain to reach steady-state dynamic puddle coverage
  const firstLevel = state.puddleLevel;
  for (let i = 0; i < 30; i++) {
    state = stepPuddleState(state, 'rain', rainAtmo.roadWetness, rainAtmo.rainIntensity, 0.05);
  }
  assert.ok(state.puddleLevel > firstLevel, 'puddles should dynamically expand during rain');
  assert.ok(state.puddleLevel > 0.85, 'puddles should approach full rain target level');
  assert.ok(
    state.asphaltRoughness < 0.35,
    'wet asphalt roughness should drop substantially compared to dry tarmac (0.84)'
  );
  assert.ok(
    state.puddleRoughness < 0.12,
    'standing puddle water surface should have mirror-low roughness'
  );

  // Switch back to clear weather and verify puddles smoothly evaporate
  const clearAtmo = computeAtmosphere(12.5, 'clear');
  for (let i = 0; i < 60; i++) {
    state = stepPuddleState(state, 'clear', clearAtmo.roadWetness, clearAtmo.rainIntensity, 0.1);
  }
  assert.equal(state.puddleLevel, 0, 'puddles should evaporate completely after sustained dry weather');
  assert.equal(state.wetReflectionStrength, 0);
  assert.equal(state.rippleActivity, 0);
});

test('procedural road puddle placements lie strictly on paved tarmac along the track loop', () => {
  const track = createTrackData();
  const placements = generateRoadPuddlePlacements(track);

  assert.ok(placements.length >= 25, 'track should contain a rich set of road puddle basins');
  for (const p of placements) {
    const outerEdge = Math.abs(p.lateralOffset) + p.width * 0.5;
    assert.ok(
      outerEdge <= ROAD_HALF_WIDTH - 0.5,
      `puddle ${p.index} outer edge (${outerEdge.toFixed(2)}m) should remain on paved road surface`
    );
    assert.ok(p.length >= 2.5 && p.length <= 7.5, 'puddle length should be realistic');
  }
});

test('syncRoadPuddleUniforms updates reflection sky colors, sun direction, and puddle level', () => {
  const uniforms = createRoadPuddleShaderUniforms();
  const rainAtmo = computeAtmosphere(17.2, 'rain');
  const state = stepPuddleState(
    createInitialPuddleSimulationState(),
    'rain',
    rainAtmo.roadWetness,
    rainAtmo.rainIntensity,
    0 // instant sync
  );

  syncRoadPuddleUniforms(uniforms, state, 14.5, rainAtmo.rainIntensity, 0.4, rainAtmo);

  assert.equal(uniforms.uPuddleTime.value, 14.5);
  assert.ok(uniforms.uPuddleLevel.value > 0.85);
  assert.ok(uniforms.uRoadWetness.value > 0.85);
  assert.ok(uniforms.uWetReflection.value > 0.5);
  assert.ok(uniforms.uPuddleReflection.value > 0.6);
  assert.ok(Math.abs(uniforms.uSunDirection.value.length() - 1) < 1e-5);
});
