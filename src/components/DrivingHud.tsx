import React, { useMemo } from 'react';
import { formatTimeOfDay, getTimeLabel } from '../game/atmosphere';
import type { TrackData } from '../game/track';
import type {
  CameraMode,
  EnvironmentSettings,
  HudSnapshot,
  WeatherMode,
} from '../game/types';
import { TelemetryGraph, type TelemetrySample } from './TelemetryGraph';

interface DrivingHudProps {
  hud: HudSnapshot;
  env: EnvironmentSettings;
  cameraMode: CameraMode;
  muted: boolean;
  dockExpanded: boolean;
  graphOpen: boolean;
  telemetryHistory: TelemetrySample[];
  track: TrackData;
  onUpdateEnv: (patch: Partial<EnvironmentSettings>) => void;
  onToggleDock: () => void;
  onToggleGraph: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onResetToRoad: () => void;
  onPause: () => void;
}

function formatLapClock(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = Math.floor(clamped % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const WEATHER_OPTIONS: Array<{ id: WeatherMode; label: string }> = [
  { id: 'sunny', label: 'Sunny' },
  { id: 'clear', label: 'Clear' },
  { id: 'cloudy', label: 'Cloudy' },
  { id: 'rain', label: 'Rain' },
  { id: 'fog', label: 'Fog' },
  { id: 'storm', label: 'Storm' },
];

const TIME_PRESETS: Array<{ label: string; hour: number }> = [
  { label: 'Dawn', hour: 6.2 },
  { label: 'Day', hour: 12.5 },
  { label: 'Dusk', hour: 17.6 },
  { label: 'Night', hour: 22.8 },
];

export const DrivingHud: React.FC<DrivingHudProps> = ({
  hud,
  env,
  cameraMode,
  muted,
  dockExpanded,
  graphOpen,
  telemetryHistory,
  track,
  onUpdateEnv,
  onToggleDock,
  onToggleGraph,
  onCycleCamera,
  onToggleMute,
  onResetToRoad,
  onPause,
}) => {
  // Precompute SVG minimap path from actual closed-loop track geometry
  const minimapData = useMemo(() => {
    const pad = 16;
    const size = 104;
    const spanX = Math.max(1, track.bounds.maxX - track.bounds.minX);
    const spanZ = Math.max(1, track.bounds.maxZ - track.bounds.minZ);
    const scale = (size - pad * 2) / Math.max(spanX, spanZ);
    const offsetX = (size - spanX * scale) * 0.5;
    const offsetZ = (size - spanZ * scale) * 0.5;

    const toMap = (x: number, z: number) => ({
      mx: offsetX + (x - track.bounds.minX) * scale,
      my: offsetZ + (z - track.bounds.minZ) * scale,
    });

    const d =
      track.points
        .filter((_, idx) => idx % 4 === 0)
        .map((p, idx) => {
          const { mx, my } = toMap(p.x, p.z);
          return `${idx === 0 ? 'M' : 'L'} ${mx.toFixed(1)} ${my.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    const checkpoints = track.checkpoints.map((cp) => toMap(cp.x, cp.z));
    return { size, d, checkpoints, toMap };
  }, [track]);

  const playerMapPos = minimapData.toMap(hud.playerX, hud.playerZ);
  // heading=0 means +Z (down on map); rotate arrow cleanly
  const playerArrowDeg = 180 - (hud.playerHeading * 180) / Math.PI;
  const nextCpMapPos = minimapData.checkpoints[hud.nextCheckpointIndex];

  const cameraLabel =
    cameraMode === 'cockpit' ? 'Rider' : cameraMode === 'hood' ? 'Shoulder' : 'Chase';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top-Left Compact Touring Telemetry Cluster */}
      <div
        data-testid="telemetry-cluster"
        className="fixed top-4 left-4 sm:top-5 sm:left-5 pointer-events-auto rounded-xl bg-[rgba(20,31,25,0.88)] border border-[rgba(246,243,232,0.18)] shadow-[0_6px_20px_rgba(8,14,10,0.4)] px-4 py-3 text-[#f6f3e8] hud-enter-top-left"
      >
        <div className="flex items-baseline gap-4">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="speed-value"
              className="font-mono-num text-3xl sm:text-4xl font-bold leading-none text-[#f6f3e8]"
            >
              {hud.speedKmh}
            </span>
            <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba]">
              KM/H
            </span>
          </div>

          <div className="h-7 w-px bg-[rgba(246,243,232,0.16)]" aria-hidden="true" />

          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba]">
              GEAR
            </span>
            <span
              data-testid="gear-value"
              className="font-mono-num text-xl font-bold leading-none text-[#e9b44c]"
            >
              {hud.gear}
            </span>
            <span className="font-mono-num text-[11px] font-medium text-[#8ba090]">
              /22
            </span>
          </div>
        </div>

        {/* Unboxed metadata line with typographic separators (no static pills) */}
        <div className="mt-2 flex items-center gap-2 text-xs text-[#ced8cf] whitespace-nowrap">
          <span className="font-mono-num">Lap {hud.lap}</span>
          <span aria-hidden="true" className="text-[#7e9183]">·</span>
          <span className="font-mono-num">{formatLapClock(hud.lapTime)}</span>
          <span aria-hidden="true" className="text-[#7e9183]">·</span>
          <span data-testid="distance-value" className="font-mono-num">
            {hud.distanceKm.toFixed(1)} km
          </span>
          <span aria-hidden="true" className="text-[#7e9183]">·</span>
          <span className="text-[#e9b44c] font-medium">{hud.zoneName}</span>
        </div>
      </div>

      {/* Transient Checkpoint / Lap Banner */}
      {hud.recentCheckpointName && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 px-5 py-2 rounded-lg bg-[rgba(20,31,25,0.9)] border border-[#e9b44c] text-[#f6f3e8] shadow-[0_6px_18px_rgba(8,14,10,0.45)] text-sm font-semibold tracking-wide whitespace-nowrap">
          {hud.recentCheckpointName}
        </div>
      )}

      {/* Top-Right Compact Mute Button */}
      <div className="fixed top-4 right-4 sm:top-5 sm:right-5 pointer-events-auto flex items-center gap-2 hud-enter-top-right">
        <button
          type="button"
          tabIndex={-1}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          title={muted ? 'Unmute [M]' : 'Mute [M]'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="w-10 h-10 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
        >
          {muted ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 5L6 9H3v6h3l5 4V5z" strokeLinejoin="round" />
              <path d="M22 9l-6 6M16 9l6 6" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 5L6 9H3v6h3l5 4V5z" strokeLinejoin="round" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
            </svg>
          )}
        </button>
      </div>

      {/* Bottom-Left Reset & Pause Controls */}
      <div
        data-testid="bottom-left-controls"
        className="fixed bottom-4 left-4 sm:bottom-5 sm:left-5 pointer-events-auto flex items-center gap-2 hud-enter-bottom-left"
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label="Reset vehicle to road"
          title="Reset to road [R]"
          onClick={(e) => {
            e.currentTarget.blur();
            onResetToRoad();
          }}
          className="w-10 h-10 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] flex items-center justify-center cursor-pointer shadow-[0_6px_18px_rgba(8,14,10,0.38)] focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 4v4.5h4.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          aria-label="Open menu"
          title="Menu / Pause [1]"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="w-10 h-10 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] flex items-center justify-center cursor-pointer shadow-[0_6px_18px_rgba(8,14,10,0.38)] focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        </button>
      </div>

      {/* Bottom-Right Valley Loop Minimap + Camera Position Switcher */}
      <div
        data-testid="bottom-right-controls"
        className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 flex flex-col items-end gap-2 hud-enter-bottom-right"
      >
        <div
          className="hidden md:block rounded-xl bg-[rgba(20,31,25,0.84)] border border-[rgba(246,243,232,0.16)] p-2 shadow-[0_6px_18px_rgba(8,14,10,0.38)]"
          aria-hidden="true"
        >
          <svg width={minimapData.size} height={minimapData.size} viewBox={`0 0 ${minimapData.size} ${minimapData.size}`}>
            <path
              d={minimapData.d}
              fill="none"
              stroke="rgba(246,243,232,0.28)"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            <path
              d={minimapData.d}
              fill="none"
              stroke="#c6d4c8"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {nextCpMapPos && (
              <circle
                cx={nextCpMapPos.mx}
                cy={nextCpMapPos.my}
                r="4"
                fill="#e9b44c"
                stroke="#16221b"
                strokeWidth="1.5"
              />
            )}
            <g transform={`translate(${playerMapPos.mx.toFixed(1)}, ${playerMapPos.my.toFixed(1)}) rotate(${playerArrowDeg.toFixed(1)})`}>
              <polygon points="0,-6.5 4.8,5.5 0,2.8 -4.8,5.5" fill="#4fc3ff" stroke="#101a14" strokeWidth="1.3" />
            </g>
          </svg>
        </div>

        <button
          type="button"
          tabIndex={-1}
          data-testid="camera-button"
          aria-label={`Switch camera view (currently ${cameraLabel})`}
          title={`Camera: ${cameraLabel} [C]`}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          className="pointer-events-auto h-10 px-3 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_6px_18px_rgba(8,14,10,0.38)] focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 8h3l2-2h6l2 2h3v10H4V8z" strokeLinejoin="round" />
            <circle cx="12" cy="13" r="3" />
          </svg>
          <span>{cameraLabel}</span>
        </button>
      </div>

      {/* Bottom-Center Flush Collapsible Dock: Time & Weather + Graph Tabs (Zero bottom padding when hidden) */}
      <div
        data-testid="bottom-center-dock"
        className="fixed bottom-0 inset-x-0 mx-auto w-fit max-w-[min(980px,92vw)] pointer-events-none flex flex-col items-center"
      >
        <div className="hud-enter-bottom-center flex flex-col items-center max-w-full">
          {/* Smoothly animated Graph drawer (slides open and closed cleanly) */}
          <div
            data-testid="graph-drawer"
            data-open={graphOpen ? 'true' : 'false'}
            aria-hidden={!graphOpen}
            className="dock-drawer justify-items-center max-w-full"
          >
            <div className="dock-drawer-inner max-w-full">
              <TelemetryGraph samples={telemetryHistory} />
            </div>
          </div>

          {/* Smoothly animated Time & Weather drawer (slides open and closed cleanly) */}
          <div
            data-testid="environment-drawer"
            data-open={dockExpanded ? 'true' : 'false'}
            aria-hidden={!dockExpanded}
            className="dock-drawer justify-items-center max-w-full"
          >
            <div className="dock-drawer-inner max-w-full">
              <div
                data-testid="environment-dock"
                className="w-fit max-w-full rounded-xl bg-[rgba(20,31,25,0.92)] border border-[rgba(246,243,232,0.2)] shadow-[0_8px_24px_rgba(8,14,10,0.48)] px-3 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-[#f6f3e8]"
              >
                {/* Time of Day Continuous Slider & Presets */}
                <div className="flex items-center gap-2">
                  <label htmlFor="time-of-day-slider" className="font-mono-num font-semibold text-[#f6f3e8] whitespace-nowrap">
                    {formatTimeOfDay(env.timeOfDay)}
                  </label>
                  <span className="text-[#a5b5a8] whitespace-nowrap hidden xl:inline">
                    {getTimeLabel(env.timeOfDay)}
                  </span>
                  <input
                    id="time-of-day-slider"
                    type="range"
                    min={0}
                    max={23.95}
                    step={0.1}
                    tabIndex={dockExpanded ? 0 : -1}
                    value={env.timeOfDay}
                    aria-label="Time of day"
                    onChange={(e) => {
                      onUpdateEnv({
                        timeOfDay: parseFloat(e.target.value),
                        autoCycleTime: false,
                      });
                    }}
                    className="dales-slider w-20 sm:w-24"
                  />
                  <div className="flex items-center gap-0.5 bg-[rgba(12,19,15,0.65)] p-0.5 rounded-lg">
                    {TIME_PRESETS.map((preset) => {
                      const active = Math.abs(env.timeOfDay - preset.hour) < 1.3;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            onUpdateEnv({ timeOfDay: preset.hour, autoCycleTime: false });
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#e9b44c] text-[#16221b]'
                              : 'text-[#cfd9d1] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-pressed={env.autoCycleTime}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onUpdateEnv({ autoCycleTime: !env.autoCycleTime });
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        env.autoCycleTime
                          ? 'bg-[#4fa845] text-[#f6f3e8]'
                          : 'text-[#a5b5a8] hover:text-white'
                      }`}
                    >
                      Cycle
                    </button>
                  </div>
                </div>

                <div className="hidden lg:block h-4 w-px bg-[rgba(246,243,232,0.16)]" aria-hidden="true" />

                {/* Weather Controls */}
                <div className="flex items-center gap-0.5 bg-[rgba(12,19,15,0.65)] p-0.5 rounded-lg" role="group" aria-label="Weather controls">
                  {WEATHER_OPTIONS.map((w) => {
                    const active = env.weather === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        tabIndex={-1}
                        aria-pressed={active}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateEnv({ weather: w.id });
                        }}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#3b9eff] text-[#0f1a15]'
                            : 'text-[#cfd9d1] hover:text-white'
                        }`}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>

                <div className="hidden lg:block h-4 w-px bg-[rgba(246,243,232,0.16)]" aria-hidden="true" />

                {/* Single Central Bike Light Toggle */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-pressed={hud.lightActive}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onUpdateEnv({ lightOverride: !hud.lightActive });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      hud.lightActive
                        ? 'bg-[#e9b44c] text-[#16221b] border-[#e9b44c]'
                        : 'bg-[rgba(12,19,15,0.55)] text-[#cfd9d1] border-[rgba(246,243,232,0.16)] hover:text-white'
                    }`}
                  >
                    Light {hud.lightActive ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Side-by-side Flush Bottom Tabs: Time & Weather | Graph */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              data-testid="time-weather-tab"
              aria-expanded={dockExpanded}
              aria-label={dockExpanded ? 'Hide Time and Weather controls' : 'Show Time and Weather controls'}
              title="Time & Weather [H]"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleDock();
              }}
              className={`px-3 py-1 rounded-t-lg border border-b-0 text-[11px] font-semibold tracking-wide flex items-center gap-1.5 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#e9b44c] transition-colors ${
                dockExpanded
                  ? 'bg-[rgba(30,46,37,0.96)] border-[rgba(233,180,76,0.5)] text-[#e9b44c]'
                  : 'bg-[rgba(20,31,25,0.92)] hover:bg-[rgba(30,46,37,0.96)] border-[rgba(246,243,232,0.18)] text-[#dbe4dc]'
              }`}
            >
              <span>{dockExpanded ? '▾ Time & Weather' : '▴ Time & Weather'}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="graph-tab"
              aria-expanded={graphOpen}
              aria-label={graphOpen ? 'Hide Speed and Gear Graph' : 'Show Speed and Gear Graph'}
              title="Speed & Gear Graph [G]"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleGraph();
              }}
              className={`px-3 py-1 rounded-t-lg border border-b-0 text-[11px] font-semibold tracking-wide flex items-center gap-1.5 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#e9b44c] transition-colors ${
                graphOpen
                  ? 'bg-[rgba(30,46,37,0.96)] border-[rgba(56,211,255,0.55)] text-[#38d3ff]'
                  : 'bg-[rgba(20,31,25,0.92)] hover:bg-[rgba(30,46,37,0.96)] border-[rgba(246,243,232,0.18)] text-[#dbe4dc]'
              }`}
            >
              <span>{graphOpen ? '▾ Graph' : '▴ Graph'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

