import React from 'react';
import {
  PERF_FEATURES,
  type PerfFeatureKey,
  type PerfSnapshot,
} from '../game/perfProfiler';

interface PerformanceAnalyzerProps {
  snapshot: PerfSnapshot | null;
  onToggleFeature: (key: PerfFeatureKey, enabled: boolean) => void;
  onResetFeatures: () => void;
  onRunBenchmark: () => void;
  onToggleFlickerDebug: (enabled: boolean) => void;
  onClose: () => void;
}

function formatTris(tris: number): string {
  if (tris >= 1_000_000) return `${(tris / 1_000_000).toFixed(2)}M`;
  if (tris >= 1_000) return `${(tris / 1_000).toFixed(1)}K`;
  return String(tris);
}

export const PerformanceAnalyzer: React.FC<PerformanceAnalyzerProps> = ({
  snapshot,
  onToggleFeature,
  onResetFeatures,
  onRunBenchmark,
  onToggleFlickerDebug,
  onClose,
}) => {
  const cpuRows = snapshot
    ? [
        { label: 'Render & Submit', ms: snapshot.cpu.renderMs, color: 'bg-[#e9b44c]' },
        { label: 'Flora & Road', ms: snapshot.cpu.floraMs, color: 'bg-[#7ee288]' },
        { label: 'Physics & Bike', ms: snapshot.cpu.physicsMs, color: 'bg-[#63c5ff]' },
        { label: 'Sky & Weather', ms: snapshot.cpu.skyMs, color: 'bg-[#a695ff]' },
        { label: 'Tire Spray', ms: snapshot.cpu.sprayMs, color: 'bg-[#5ee0d0]' },
        { label: 'Audio', ms: snapshot.cpu.audioMs, color: 'bg-[#f58c78]' },
      ]
    : [];

  const maxCpuMs = Math.max(1, ...cpuRows.map((r) => r.ms));
  const anyDisabled = snapshot
    ? Object.values(snapshot.toggles).some((enabled) => !enabled)
    : false;

  return (
    <aside
      data-testid="performance-analyzer"
      aria-label="Performance Analyzer"
      className="fixed top-4 right-4 z-40 w-[min(370px,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl bg-[rgba(17,27,21,0.96)] border border-[rgba(246,243,232,0.2)] shadow-[0_18px_48px_rgba(0,0,0,0.58)] text-[#f6f3e8] p-4 select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[rgba(246,243,232,0.12)]">
        <div>
          <h2 className="font-display text-sm font-bold tracking-wide text-[#f6f3e8]">
            Performance Analyzer
          </h2>
          <p className="text-[11px] text-[#9db0a2]">
            Live GPU/CPU profiler · Press F3 to toggle
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onClose();
          }}
          className="px-2.5 py-1 rounded-lg bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.16)] text-xs font-semibold text-[#d6e2d9] cursor-pointer transition-colors"
        >
          Close
        </button>
      </div>

      {!snapshot ? (
        <div className="py-6 text-center text-xs text-[#9db0a2]">
          Collecting live frame metrics…
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {/* 1. Headline Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.08)] p-2.5 text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9db0a2]">
                Avg FPS
              </div>
              <div
                className={`mt-0.5 font-mono-num text-lg font-bold ${
                  snapshot.avgFps >= 50
                    ? 'text-[#7ee288]'
                    : snapshot.avgFps >= 30
                      ? 'text-[#e9b44c]'
                      : 'text-[#f07a6a]'
                }`}
              >
                {snapshot.avgFps}
              </div>
              <div className="text-[10px] text-[#8ca092] font-mono-num">
                1% low: {snapshot.onePercentLowFps}
              </div>
            </div>

            <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.08)] p-2.5 text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9db0a2]">
                Frame Time
              </div>
              <div className="mt-0.5 font-mono-num text-lg font-bold text-[#f6f3e8]">
                {snapshot.frameTimeMs.toFixed(1)}
                <span className="text-[11px] font-normal text-[#9db0a2]">ms</span>
              </div>
              <div className="text-[10px] text-[#8ca092] font-mono-num">
                CPU: {snapshot.cpu.totalCpuMs.toFixed(1)}ms
              </div>
            </div>

            <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.08)] p-2.5 text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9db0a2]">
                Draw Calls
              </div>
              <div className="mt-0.5 font-mono-num text-lg font-bold text-[#e9b44c]">
                {snapshot.renderer.drawCalls}
              </div>
              <div className="text-[10px] text-[#8ca092] font-mono-num">
                {formatTris(snapshot.renderer.triangles)} tris
              </div>
            </div>
          </div>

          {/* Renderer Surface Summary */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-[rgba(246,243,232,0.04)] px-3 py-2 text-[11px] text-[#b7c5ba] font-mono-num">
            <span>
              {snapshot.renderer.width}×{snapshot.renderer.height} @{snapshot.renderer.pixelRatio.toFixed(2)}×
            </span>
            <span>
              {snapshot.renderer.programs} shaders · {snapshot.renderer.textures} tex
            </span>
            {snapshot.renderer.cloudLod && (
              <span className="w-full pt-1 border-t border-[rgba(246,243,232,0.08)] flex items-center justify-between text-[10px] text-[#9db0a2]">
                <span>
                  Cloud TAA {Math.round(snapshot.renderer.cloudLod.rawResolutionScale * 100)}%→
                  {Math.round(snapshot.renderer.cloudLod.taaResolutionScale * 100)}% ·{' '}
                  {snapshot.renderer.cloudLod.marchSteps} steps
                  {snapshot.renderer.cloudLod.updateInterval > 1
                    ? ` · 1/${snapshot.renderer.cloudLod.updateInterval}× rate`
                    : ''}
                </span>
                <span
                  className={
                    snapshot.renderer.cloudLod.tier === 0
                      ? 'text-[#7ee288]'
                      : snapshot.renderer.cloudLod.tier === 1
                        ? 'text-[#e9b44c]'
                        : 'text-[#f07a6a]'
                  }
                >
                  LOD {snapshot.renderer.cloudLod.tier}
                </span>
              </span>
            )}
          </div>

          {/* 2. Automated Real Feature Cost Scan */}
          <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.1)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#d6e2d9]">
                  GPU + CPU Feature Cost Scan
                </div>
                <div className="text-[10px] text-[#8ca092]">
                  Isolates each feature live on your GPU (~3.5s)
                </div>
              </div>
              <button
                type="button"
                disabled={snapshot.benchmarkRunning}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRunBenchmark();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                  snapshot.benchmarkRunning
                    ? 'bg-[#2c3f34] text-[#9db0a2] cursor-wait'
                    : 'bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] cursor-pointer'
                }`}
              >
                {snapshot.benchmarkRunning ? 'Scanning…' : 'Scan Costs'}
              </button>
            </div>

            {snapshot.benchmarkRunning && (
              <div className="mt-2.5">
                <div className="flex items-center justify-between text-[10px] text-[#c9d6cc] mb-1">
                  <span>{snapshot.benchmarkStepLabel ?? 'Measuring…'}</span>
                  <span className="font-mono-num">{Math.round(snapshot.benchmarkProgress * 100)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#24362c] overflow-hidden">
                  <div
                    className="h-full bg-[#e9b44c] transition-all duration-150"
                    style={{ width: `${Math.round(snapshot.benchmarkProgress * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {snapshot.benchmarkResults.length > 0 && !snapshot.benchmarkRunning && (
              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-[#9db0a2]">
                  <span>Ranked highest cost first</span>
                  <span className="font-mono-num">
                    Base: {snapshot.benchmarkBaselineMs?.toFixed(1)}ms
                  </span>
                </div>
                {snapshot.benchmarkResults.map((res, idx) => (
                  <div key={res.key} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#f6f3e8] truncate pr-2">
                        {idx + 1}. {res.label}
                      </span>
                      <span className="font-mono-num text-[#e9b44c] shrink-0">
                        {res.savedMs.toFixed(2)}ms ({res.costPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#203027] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          idx === 0
                            ? 'bg-[#f07a6a]'
                            : idx === 1
                              ? 'bg-[#e9b44c]'
                              : 'bg-[#7ee288]'
                        }`}
                        style={{ width: `${Math.max(3, Math.min(100, res.costPct * 1.4))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[#8ca092]">
                      <span>{res.costType}</span>
                      <span className="font-mono-num">
                        {res.drawCallsSaved > 0 ? `-${res.drawCallsSaved} calls` : 'shader/pass'}
                        {res.trianglesSaved > 0 ? ` · -${formatTris(res.trianglesSaved)} tris` : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2b. Z-Fight & Flicker Inspector */}
          <div
            data-testid="flicker-inspector"
            className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.1)] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#d6e2d9]">
                  Z-Fight &amp; Flicker Diagnostics
                </div>
                <div className="text-[10px] text-[#8ca092] font-mono-num">
                  Near {snapshot.flickerAudit.cameraNear.toFixed(2)}m / Far {snapshot.flickerAudit.cameraFar}m ·
                  Min gap {snapshot.flickerAudit.minClearanceMm}mm
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                  snapshot.flickerAudit.allLayersClear
                    ? 'bg-[rgba(126,226,136,0.18)] text-[#7ee288]'
                    : 'bg-[rgba(240,122,106,0.22)] text-[#f07a6a]'
                }`}
              >
                {snapshot.flickerAudit.allLayersClear ? 'PASS' : 'WARN'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[rgba(246,243,232,0.04)] px-2.5 py-1.5 text-[10px] text-[#b7c5ba] font-mono-num">
              <span>
                Shadow ±{snapshot.flickerAudit.shadowSpanMeters}m ({snapshot.flickerAudit.shadowTexelCm.toFixed(2)}cm/texel)
              </span>
              <span>Softness {snapshot.flickerAudit.shadowSoftness}%</span>
            </div>

            <button
              type="button"
              data-testid="toggle-flicker-highlight"
              aria-pressed={snapshot.flickerAudit.highlightEnabled}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFlickerDebug(!snapshot.flickerAudit.highlightEnabled);
              }}
              className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left border transition-colors cursor-pointer ${
                snapshot.flickerAudit.highlightEnabled
                  ? 'bg-[rgba(0,229,255,0.14)] border-[rgba(0,229,255,0.45)] text-[#f6f3e8]'
                  : 'bg-[rgba(246,243,232,0.05)] border-[rgba(246,243,232,0.14)] hover:bg-[rgba(246,243,232,0.09)] text-[#d6e2d9]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold">Highlight Coplanar Layers</div>
                <div className="text-[10px] text-[#9db0a2]">
                  Tints verge, leaf decals, debris &amp; cat-eyes
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                  snapshot.flickerAudit.highlightEnabled
                    ? 'bg-[#00e5ff] text-[#0d1c1e]'
                    : 'bg-[rgba(246,243,232,0.12)] text-[#c7d4ca]'
                }`}
              >
                {snapshot.flickerAudit.highlightEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <div className="space-y-1">
              <div className="grid grid-cols-[1fr_52px_48px_36px] gap-1.5 px-1 text-[9px] font-semibold uppercase tracking-wider text-[#8ca092]">
                <span>Road Layer</span>
                <span className="text-right">Height</span>
                <span className="text-right">Offset</span>
                <span className="text-right">Check</span>
              </div>
              {snapshot.flickerAudit.layers.map((layer) => (
                <div
                  key={layer.id}
                  className="grid grid-cols-[1fr_52px_48px_36px] items-center gap-1.5 rounded-lg bg-[rgba(246,243,232,0.03)] px-1.5 py-1 text-[10px] font-mono-num"
                >
                  <span className="flex items-center gap-1.5 font-sans text-[11px] text-[#e6eee8] truncate">
                    <span
                      className="inline-block w-2 h-2 rounded-sm shrink-0 border border-[rgba(246,243,232,0.25)]"
                      style={{ backgroundColor: layer.highlightHex ?? '#525b56' }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{layer.label}</span>
                  </span>
                  <span className="text-right text-[#d6e2d9]">+{layer.elevationMm}mm</span>
                  <span className="text-right text-[#9db0a2]">{layer.polygonOffset}</span>
                  <span
                    className={`text-right font-bold ${
                      layer.status === 'ok' ? 'text-[#7ee288]' : 'text-[#f07a6a]'
                    }`}
                  >
                    {layer.status === 'ok' ? 'OK' : 'WARN'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Live CPU Subsystem Breakdown */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9db0a2] mb-2">
              Live CPU Breakdown (ms / frame)
            </div>
            <div className="space-y-1.5">
              {cpuRows.map((row) => (
                <div key={row.label} className="grid grid-cols-[105px_1fr_46px] items-center gap-2 text-[11px]">
                  <span className="text-[#c9d6cc] truncate">{row.label}</span>
                  <div className="h-1.5 rounded-full bg-[#203027] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.color}`}
                      style={{ width: `${Math.max(2, Math.min(100, (row.ms / maxCpuMs) * 100))}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-right text-[#d6e2d9]">
                    {row.ms.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 4. Interactive Feature Isolator Toggles */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9db0a2]">
                Live Feature Isolator
              </span>
              {anyDisabled && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onResetFeatures();
                  }}
                  className="text-[11px] font-semibold text-[#e9b44c] hover:text-[#f5c96e] cursor-pointer"
                >
                  Reset All On
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {PERF_FEATURES.map((feat) => {
                const active = snapshot.toggles[feat.key];
                return (
                  <button
                    key={feat.key}
                    type="button"
                    disabled={snapshot.benchmarkRunning}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleFeature(feat.key, !active);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left border transition-colors ${
                      active
                        ? 'bg-[rgba(246,243,232,0.05)] border-[rgba(246,243,232,0.12)] hover:bg-[rgba(246,243,232,0.09)]'
                        : 'bg-[rgba(240,122,106,0.08)] border-[rgba(240,122,106,0.3)] hover:bg-[rgba(240,122,106,0.14)]'
                    } ${snapshot.benchmarkRunning ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#f6f3e8] truncate">
                        {feat.label}
                      </div>
                      <div className="text-[10px] text-[#8ca092] truncate">
                        {feat.detail}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                        active
                          ? 'bg-[rgba(126,226,136,0.18)] text-[#7ee288]'
                          : 'bg-[rgba(240,122,106,0.22)] text-[#f07a6a]'
                      }`}
                    >
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
