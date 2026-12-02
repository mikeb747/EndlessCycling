import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeShadowSoftnessParams,
  computeSnappedShadowRig,
  getShadowFrustumSpan,
  SHADOW_FORWARD_BIAS_METERS,
  SHADOW_FRUSTUM_SPAN_HIGH,
  SHADOW_FRUSTUM_SPAN_MEDIUM,
} from './shadowUtils.ts';

describe('shadowUtils', () => {
  it('returns tighter shadow frustum spans for high and medium presets', () => {
    assert.equal(getShadowFrustumSpan('high'), SHADOW_FRUSTUM_SPAN_HIGH);
    assert.equal(getShadowFrustumSpan('medium'), SHADOW_FRUSTUM_SPAN_MEDIUM);
    assert.ok(getShadowFrustumSpan('high') <= 28);
    assert.ok(getShadowFrustumSpan('medium') <= getShadowFrustumSpan('high'));
  });

  it('maps Shadow Softness monotonically across 0..100% and clamps out-of-range inputs', () => {
    const crisp = computeShadowSoftnessParams(0);
    const mid = computeShadowSoftnessParams(60);
    const soft = computeShadowSoftnessParams(100);

    assert.equal(crisp.radius, 1.0);
    assert.equal(soft.radius, 3.2);
    assert.ok(crisp.radius < mid.radius && mid.radius < soft.radius);
    assert.ok(crisp.normalBias < mid.normalBias && mid.normalBias < soft.normalBias);

    assert.deepEqual(computeShadowSoftnessParams(-50), crisp);
    assert.deepEqual(computeShadowSoftnessParams(250), soft);
    assert.deepEqual(computeShadowSoftnessParams(Number.NaN), mid);
  });

  it('shifts shadow anchor forward along camera heading and places light along sun direction', () => {
    const sunDir = { x: 0.4, y: 0.8, z: 0.4472136 };
    const rig = computeSnappedShadowRig(
      { x: 10, y: 2, z: 20 },
      { x: 0, z: 1 },
      sunDir,
      26,
      2048,
    );

    const expectedTexel = (26 * 2) / 2048;
    assert.ok(Math.abs(rig.texelSizeMeters - expectedTexel) < 1e-9);

    // Target should be ~12m ahead in +Z (within 1 texel of snapped displacement)
    assert.ok(Math.abs(rig.targetZ - (20 + SHADOW_FORWARD_BIAS_METERS)) < expectedTexel * 2);
    assert.ok(Math.abs(rig.targetX - 10) < expectedTexel * 2);

    // Vector from target to light should match normalized sunDir * sunDistance
    const dx = rig.lightX - rig.targetX;
    const dy = rig.lightY - rig.targetY;
    const dz = rig.lightZ - rig.targetZ;
    const dist = Math.hypot(dx, dy, dz);
    assert.ok(Math.abs(dist - 110) < 1e-6);
    assert.ok(Math.abs(dy / dist - sunDir.y / Math.hypot(sunDir.x, sunDir.y, sunDir.z)) < 1e-6);
  });

  it('prevents sub-texel lateral drift when rider moves less than half a shadow texel', () => {
    const sunDir = { x: 0.5, y: 0.72, z: -0.48 };
    const span = 26;
    const mapSize = 2048;
    const texel = (span * 2) / mapSize; // ~0.02539m

    const base = computeSnappedShadowRig(
      { x: 100, y: 5, z: -40 },
      { x: 0.6, z: 0.8 },
      sunDir,
      span,
      mapSize,
    );

    // Move by a tiny fraction of a texel along world X and Z
    const nudged = computeSnappedShadowRig(
      { x: 100 + texel * 0.1, y: 5, z: -40 + texel * 0.1 },
      { x: 0.6, z: 0.8 },
      sunDir,
      span,
      mapSize,
    );

    assert.equal(nudged.texelU, base.texelU);
    assert.equal(nudged.texelV, base.texelV);
  });

  it('steps texel indices cleanly when moving across multiple shadow texels and reuses output object', () => {
    const sunDir = { x: 0.3, y: 0.85, z: 0.43 };
    const out = {
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      lightX: 0,
      lightY: 0,
      lightZ: 0,
      texelU: 0,
      texelV: 0,
      texelSizeMeters: 0,
    };

    const a = computeSnappedShadowRig({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, sunDir, 22, 1024, out);
    assert.equal(a, out);
    const startU = a.texelU;
    const startV = a.texelV;

    const b = computeSnappedShadowRig({ x: 4, y: 0, z: 4 }, { x: 0, z: 1 }, sunDir, 22, 1024, out);
    assert.equal(b, out);
    assert.ok(b.texelU !== startU || b.texelV !== startV);
  });
});
