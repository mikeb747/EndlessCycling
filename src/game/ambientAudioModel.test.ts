import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAtmosphere } from './atmosphere';
import {
  computeAmbientSoundscapeProfile,
  computeGustEnvelope,
  computeTimeOfDayBirdFactor,
  computeTimeOfDayWindFactor,
  pickSpatialBirdAnchor,
  pickWeightedBirdSpecies,
  selectSpatialWindCanopies,
  type AmbientTreeAnchor,
  type SpatialListenerPose,
} from './ambientAudioModel';

function profileFor(hour: number, weather: 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm', foliageDensity = 0.6) {
  const atmo = computeAtmosphere(hour, weather);
  return computeAmbientSoundscapeProfile({
    timeOfDay: hour,
    weather,
    windStrength: atmo.windStrength,
    rainIntensity: atmo.rainIntensity,
    daylightFactor: atmo.daylightFactor,
    foliageDensity,
  });
}

test('bird chirping intensity peaks at dawn and dusk, stays moderate at midday, and quiets at night', () => {
  const dawn = profileFor(6.2, 'clear');
  const midday = profileFor(12.5, 'clear');
  const dusk = profileFor(17.8, 'clear');
  const night = profileFor(23.2, 'clear');

  assert.ok(dawn.birdActivity > midday.birdActivity, 'dawn chorus should exceed midday birdsong');
  assert.ok(dusk.birdActivity > midday.birdActivity, 'dusk chorus should exceed midday birdsong');
  assert.ok(midday.birdActivity > night.birdActivity * 4, 'midday should have much more birdsong than midnight');
  assert.ok(dawn.birdChirpRateHz > midday.birdChirpRateHz, 'dawn chirp rate should exceed midday');
  assert.ok(night.birdChirpRateHz < 0.15, 'night vocalization rate should remain sparse');

  // Nocturnal owl dominates calm clear nights; songbirds dominate daylight
  assert.ok(night.birdSpeciesWeights.owl > night.birdSpeciesWeights.robin, 'owl should dominate nocturnal calm mix');
  assert.equal(midday.birdSpeciesWeights.owl, 0, 'owl should be silent at midday');
  assert.equal(pickWeightedBirdSpecies(night.birdSpeciesWeights, 0.9), 'owl');
  assert.notEqual(pickWeightedBirdSpecies(dawn.birdSpeciesWeights, 0.5), 'owl');

  // Wraparound time handling
  assert.ok(Math.abs(computeTimeOfDayBirdFactor(6.2) - computeTimeOfDayBirdFactor(30.2)) < 1e-6);
});

test('weather conditions modulate bird chirping from vibrant clear skies to near-silent storms', () => {
  const clear = profileFor(7.0, 'clear');
  const cloudy = profileFor(7.0, 'cloudy');
  const fog = profileFor(7.0, 'fog');
  const rain = profileFor(7.0, 'rain');
  const storm = profileFor(7.0, 'storm');

  assert.ok(clear.birdActivity > cloudy.birdActivity);
  assert.ok(cloudy.birdActivity > fog.birdActivity);
  assert.ok(fog.birdActivity > rain.birdActivity);
  assert.ok(rain.birdActivity > storm.birdActivity);
  assert.equal(storm.birdChirpRateHz, 0, 'birds should take shelter and fall silent in severe storms');
  assert.ok(clear.birdGain > rain.birdGain);
});

test('wind rustling intensity, spectral brightness, and gust dynamics vary by weather and time of day', () => {
  const fog = profileFor(14.5, 'fog');
  const clear = profileFor(14.5, 'clear');
  const cloudy = profileFor(14.5, 'cloudy');
  const rain = profileFor(14.5, 'rain');
  const storm = profileFor(14.5, 'storm');

  assert.ok(fog.windRustleIntensity < clear.windRustleIntensity, 'fog should be calmer than clear breeze');
  assert.ok(clear.windRustleIntensity < cloudy.windRustleIntensity);
  assert.ok(cloudy.windRustleIntensity < rain.windRustleIntensity);
  assert.ok(rain.windRustleIntensity < storm.windRustleIntensity);

  assert.ok(storm.windRustleGain > clear.windRustleGain * 2, 'storm leaf rustling should be much stronger');
  assert.ok(storm.windRustleFilterHz > fog.windRustleFilterHz + 600, 'storm wind rustle should sound brighter/more turbulent');
  assert.ok(storm.windGustRateHz > fog.windGustRateHz * 2, 'storm gusts should cycle faster than calm fog');

  // Diurnal thermal breeze: warm afternoon > calm pre-dawn
  const preDawnWind = computeTimeOfDayWindFactor(4.5);
  const afternoonWind = computeTimeOfDayWindFactor(14.8);
  assert.ok(afternoonWind > preDawnWind, 'afternoon thermals should boost wind rustling over pre-dawn calm');

  const clearPreDawn = profileFor(4.5, 'clear');
  const clearAfternoon = profileFor(14.8, 'clear');
  assert.ok(clearAfternoon.windRustleIntensity > clearPreDawn.windRustleIntensity);

  // Denser tree canopies boost leaf rustling richness
  const openMoor = profileFor(12.5, 'cloudy', 0.05);
  const denseWoodland = profileFor(12.5, 'cloudy', 0.95);
  assert.ok(denseWoodland.windRustleIntensity > openMoor.windRustleIntensity);
});

test('spatial canopy selection distributes left, right, and ahead 3D tree emitters and tracks woodland density', () => {
  const listener: SpatialListenerPose = {
    x: 0,
    y: 2,
    z: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1, // Looking North (-Z): right is +X, left is -X
    upX: 0,
    upY: 1,
    upZ: 0,
  };

  const leftTree: AmbientTreeAnchor = { x: -12, y: 7, z: -4, scale: 1.1, isWoodland: false };
  const rightTree: AmbientTreeAnchor = { x: 14, y: 7.5, z: -2, scale: 1.2, isWoodland: true };
  const aheadTree: AmbientTreeAnchor = { x: 3, y: 8, z: -26, scale: 1.3, isWoodland: true };
  const farTree: AmbientTreeAnchor = { x: 180, y: 10, z: -240, scale: 1.0, isWoodland: false };

  const selection = selectSpatialWindCanopies(listener, [leftTree, rightTree, aheadTree, farTree]);
  assert.equal(selection.canopies[0], leftTree, 'first emitter should anchor to nearest left canopy');
  assert.equal(selection.canopies[1], rightTree, 'second emitter should anchor to nearest right canopy');
  assert.equal(selection.canopies[2], aheadTree, 'third emitter should anchor to distinct ahead canopy');
  assert.ok(selection.foliageDensity > 0.25, 'nearby trees should register positive foliage density');

  const emptySelection = selectSpatialWindCanopies(listener, []);
  assert.equal(emptySelection.canopies.length, 3, 'fallback should still provide 3 valid spatial anchors');
  assert.ok(emptySelection.canopies[0].x < listener.x, 'fallback left canopy should lie on listener left');
  assert.ok(emptySelection.canopies[1].x > listener.x, 'fallback right canopy should lie on listener right');

  // Bird anchor selection picks within nearby audible range (not the 300m far tree)
  const pickedBirdAnchor = pickSpatialBirdAnchor(listener, [leftTree, rightTree, aheadTree, farTree], 0.42, 0.5);
  assert.notEqual(pickedBirdAnchor, farTree, 'bird calls should only originate from nearby canopies');
});

test('gust envelope stays bounded, positive, and sweeps smoothly across phase offsets', () => {
  const leftVal = computeGustEnvelope(3.2, 0.25, 0.45, 0.0);
  const rightVal = computeGustEnvelope(3.2, 0.25, 0.45, 1.85);
  assert.ok(leftVal >= 0.28 && leftVal <= 1.65);
  assert.ok(rightVal >= 0.28 && rightVal <= 1.65);
  assert.notEqual(leftVal, rightVal, 'phase-shifted emitters should produce distinct stereo gust sweeps');
});

test('insects shift between hot daytime cicadas/bees and nocturnal crickets, and quiet in rain/storm', () => {
  const sunnyNoonAtmo = computeAtmosphere(13.5, 'sunny');
  const sunnyNoon = computeAmbientSoundscapeProfile({
    timeOfDay: 13.5,
    weather: 'sunny',
    windStrength: sunnyNoonAtmo.windStrength,
    rainIntensity: sunnyNoonAtmo.rainIntensity,
    daylightFactor: sunnyNoonAtmo.daylightFactor,
    foliageDensity: 0.65,
  });
  const clearNight = profileFor(22.5, 'clear');
  const stormNoon = profileFor(13.5, 'storm');

  assert.ok(sunnyNoon.dayInsectMix > 0.7, 'hot sunny afternoon should have rich daytime cicada/meadow insect chorus');
  assert.ok(sunnyNoon.dayInsectMix > sunnyNoon.nightInsectMix);
  assert.ok(clearNight.nightInsectMix > 0.7, 'calm clear night should feature steady cricket chorus');
  assert.ok(clearNight.nightInsectMix > clearNight.dayInsectMix);
  assert.equal(stormNoon.insectActivity, 0, 'insects should fall silent during severe storms');
});

test('player speed dynamically boosts aerodynamic wind rush and gently ducks background birds & insects', () => {
  const atmo = computeAtmosphere(12.5, 'sunny');
  const resting = computeAmbientSoundscapeProfile({
    timeOfDay: 12.5,
    weather: 'sunny',
    windStrength: atmo.windStrength,
    rainIntensity: atmo.rainIntensity,
    daylightFactor: atmo.daylightFactor,
    foliageDensity: 0.6,
    speedMs: 0,
  });
  const sprinting = computeAmbientSoundscapeProfile({
    timeOfDay: 12.5,
    weather: 'sunny',
    windStrength: atmo.windStrength,
    rainIntensity: atmo.rainIntensity,
    daylightFactor: atmo.daylightFactor,
    foliageDensity: 0.6,
    speedMs: 18.5,
  });

  assert.equal(resting.speedWindGain, 0);
  assert.ok(sprinting.speedWindGain > 0.2, 'high speed should generate prominent ear-wind rush');
  assert.ok(sprinting.speedWindFilterHz > resting.speedWindFilterHz + 900, 'speed wind cutoff should brighten with velocity');
  assert.equal(resting.speedAmbientDuck, 1.0);
  assert.ok(sprinting.speedAmbientDuck < 0.6, 'fast riding should gently duck distant birds & insects under rushing air');

  // Looping ambient bird & tree-wind bed responds dynamically to riding speed
  assert.ok(resting.ambientLoopBirdGain > 0, 'looping bird ambience should be audible when resting on a sunny day');
  assert.ok(sprinting.ambientLoopBirdGain < resting.ambientLoopBirdGain, 'looping bird ambience should subtly soften at high speed');
  assert.ok(resting.ambientLoopTreeWindGain > 0, 'looping tree-wind ambience should be present at rest');
  assert.ok(sprinting.ambientLoopTreeWindGain > resting.ambientLoopTreeWindGain, 'looping wind rustling through trees should swell with riding speed');
});


