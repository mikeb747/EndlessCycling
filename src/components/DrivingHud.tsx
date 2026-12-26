import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatTimeOfDay, getTimeLabel } from '../game/atmosphere';
import { CAMERA_MODE_OPTIONS, getCameraModeLabel } from '../game/cameraModel';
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
  onSelectCamera: (mode: CameraMode) => void;
  onActivateNoclip?: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onSkipWorkoutInterval?: (delta: -1 | 1) => void;
  onToggleWorkoutErg?: (enabled: boolean) => void;
  onOpenWorkouts?: () => void;
  onToggleMute: () => void;
  onResetToRoad: () => void;
  onPause: () => void;
  onEndRide: () => void;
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
  onSelectCamera,
  onActivateNoclip,
  onShiftUp,
  onShiftDown,
  onSkipWorkoutInterval,
  onToggleWorkoutErg,
  onOpenWorkouts,
  onToggleMute,
  onResetToRoad,
  onPause,
  onEndRide,
}) => {
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const cameraSelectorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!cameraMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (
        cameraSelectorRef.current &&
        !cameraSelectorRef.current.contains(e.target as Node)
      ) {
        setCameraMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.code === 'Escape') {
        setCameraMenuOpen(false);
      }
    }
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cameraMenuOpen]);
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

    const ptsForMap = track.points.filter(
      (_, idx) => idx % 4 === 0 || idx === track.points.length - 1
    );
    const d =
      ptsForMap
        .map((p, idx) => {
          const { mx, my } = toMap(p.x, p.z);
          return `${idx === 0 ? 'M' : 'L'} ${mx.toFixed(1)} ${my.toFixed(1)}`;
        })
        .join(' ') + (track.isClosedLoop ? ' Z' : '');

    const checkpoints = track.checkpoints.map((cp) => toMap(cp.x, cp.z));
    return { size, d, checkpoints, toMap };
  }, [track]);

  const playerMapPos = minimapData.toMap(hud.playerX, hud.playerZ);
  // heading=0 means +Z (down on map); rotate arrow cleanly
  const playerArrowDeg = 180 - (hud.playerHeading * 180) / Math.PI;
  const nextCpMapPos = minimapData.checkpoints[hud.nextCheckpointIndex];

  const cameraLabel = getCameraModeLabel(cameraMode);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top-Center Compact Touring Telemetry Cluster + Transient Checkpoint Banner */}
      <div className="fixed top-4 sm:top-5 inset-x-0 mx-auto w-fit max-w-[calc(100vw-2rem)] pointer-events-none flex flex-col items-center gap-2">
        <div
          data-testid="telemetry-cluster"
          className="pointer-events-auto rounded-xl bg-[rgba(20,31,25,0.88)] border border-[rgba(246,243,232,0.18)] shadow-[0_6px_20px_rgba(8,14,10,0.4)] px-4 py-2.5 text-[#f6f3e8] hud-enter-top-center"
        >
          <div className="flex items-center justify-center gap-3.5 sm:gap-4">
            <div className="flex flex-col leading-none">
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
              <span
                data-testid="speed-mph-value"
                className="mt-0.5 font-mono-num text-[10px] font-medium text-[#95a899]"
              >
                {hud.speedMph.toFixed(1)} mph
              </span>
            </div>

            <div className="h-7 w-px bg-[rgba(246,243,232,0.16)]" aria-hidden="true" />

            {/* 24-Speed Virtual Shifter + 52/36 x 11-36 Ring/Cassette Readout */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                data-testid="shift-down-button"
                aria-label="Shift gear down"
                title="Shift down [- or ↓]"
                disabled={hud.virtualGear <= 1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onShiftDown();
                }}
                className="w-6 h-6 rounded-md bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.18)] disabled:opacity-35 border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] text-xs font-bold leading-none flex items-center justify-center cursor-pointer disabled:cursor-default transition-colors"
              >
                −
              </button>
              <div className="flex flex-col items-center leading-none min-w-[54px]">
                <div className="flex items-baseline gap-0.5">
                  <span className="text-[10px] font-semibold tracking-wider text-[#b7c5ba] mr-0.5">
                    G
                  </span>
                  <span
                    data-testid="gear-value"
                    className="font-mono-num text-xl font-bold leading-none text-[#e9b44c]"
                  >
                    {hud.gear}
                  </span>
                  <span className="font-mono-num text-[11px] font-medium text-[#8ba090]">
                    /24
                  </span>
                </div>
                <span
                  data-testid="drivetrain-label"
                  className="mt-0.5 font-mono-num text-[10px] font-semibold text-[#9fc7b0] tracking-tight"
                >
                  {hud.drivetrainLabel}
                </span>
              </div>
              <button
                type="button"
                tabIndex={-1}
                data-testid="shift-up-button"
                aria-label="Shift gear up"
                title="Shift up [= or ↑]"
                disabled={hud.virtualGear >= 24}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onShiftUp();
                }}
                className="w-6 h-6 rounded-md bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.18)] disabled:opacity-35 border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] text-xs font-bold leading-none flex items-center justify-center cursor-pointer disabled:cursor-default transition-colors"
              >
                +
              </button>
            </div>

            <div className="hidden sm:block h-7 w-px bg-[rgba(246,243,232,0.16)]" aria-hidden="true" />

            {/* Live Cadence (RPM) & Simulated/Trainer Output (W) */}
            <div className="hidden sm:flex items-baseline gap-2.5">
              <div className="flex items-baseline gap-1">
                <span
                  data-testid="cadence-value"
                  className="font-mono-num text-lg font-bold leading-none text-[#9fe2ff]"
                >
                  {hud.cadenceRpm}
                </span>
                <span className="text-[10px] font-semibold tracking-wider text-[#8fa8b2]">
                  RPM
                </span>
              </div>
              <div className="flex items-baseline gap-1">
                <span
                  data-testid="power-value"
                  className="font-mono-num text-lg font-bold leading-none text-[#8be39a]"
                >
                  {hud.powerWatts}
                </span>
                <span className="text-[10px] font-semibold tracking-wider text-[#8ba893]">
                  W
                </span>
              </div>
            </div>
          </div>

          {/* Unboxed metadata line with typographic separators (no static pills) */}
          <div className="mt-1.5 flex items-center justify-center gap-2 text-xs text-[#ced8cf] whitespace-nowrap">
            <span className="font-mono-num">
              {hud.workout
                ? `Sec ${hud.workout.sectionIndex + 1}/${hud.workout.totalSections}`
                : track.isClosedLoop
                  ? `Lap ${hud.lap}`
                  : `Ascent ${hud.lap}`}
            </span>
            <span aria-hidden="true" className="text-[#7e9183]">·</span>
            <span className="font-mono-num">{formatLapClock(hud.lapTime)}</span>
            <span aria-hidden="true" className="text-[#7e9183]">·</span>
            <span data-testid="distance-value" className="font-mono-num">
              {hud.distanceKm.toFixed(2)} km
            </span>
            <span aria-hidden="true" className="text-[#7e9183]">·</span>
            <span data-testid="elevation-gain-value" className="font-mono-num text-[#c7d6ca]">
              +{hud.elevationGainM} m
            </span>
            {typeof hud.gradePercent === 'number' &&
              (!track.isClosedLoop || Math.abs(hud.gradePercent) >= 1) && (
                <>
                  <span aria-hidden="true" className="text-[#7e9183]">·</span>
                  <span
                    data-testid="grade-value"
                    className={`font-mono-num font-semibold ${
                      hud.gradePercent >= 15
                        ? 'text-[#f07a6a]'
                        : hud.gradePercent >= 4
                          ? 'text-[#ff9b54]'
                          : hud.gradePercent <= -2
                            ? 'text-[#7fe6ff]'
                            : 'text-[#d9e5dc]'
                    }`}
                  >
                    {hud.gradePercent > 0 ? `+${hud.gradePercent.toFixed(0)}` : hud.gradePercent.toFixed(0)}% Grade
                  </span>
                </>
              )}
            {!track.isClosedLoop &&
              !hud.workout &&
              typeof hud.bankAngleDeg === 'number' &&
              Math.abs(hud.bankAngleDeg) >= 2 && (
                <>
                  <span aria-hidden="true" className="text-[#7e9183]">·</span>
                  <span
                    data-testid="bank-value"
                    className="font-mono-num font-semibold text-[#38d3ff]"
                  >
                    {Math.abs(hud.bankAngleDeg)}° Bank
                  </span>
                </>
              )}
            {!hud.workout && (
              <>
                <span aria-hidden="true" className="text-[#7e9183]">·</span>
                <span className="text-[#e9b44c] font-medium">{hud.zoneName}</span>
              </>
            )}
          </div>

          {/* Martin et al. Resistive Power Breakdown (Aero · Rolling · Gravity) */}
          {(hud.speedKmh > 0 || Boolean(hud.workout)) && (
            <div
              data-testid="power-breakdown"
              className="mt-1 pt-1 border-t border-[rgba(246,243,232,0.1)] flex items-center justify-center gap-2.5 text-[10px] text-[#9fb1a3] font-mono-num whitespace-nowrap"
            >
              <span>
                Aero <strong className="text-[#9fe2ff] font-semibold">{Math.round(hud.powerBreakdown.aeroWatts)}W</strong>
              </span>
              <span aria-hidden="true" className="text-[#5e7163]">·</span>
              <span>
                Roll <strong className="text-[#d6e0d8] font-semibold">{Math.round(hud.powerBreakdown.rollingWatts)}W</strong>
              </span>
              <span aria-hidden="true" className="text-[#5e7163]">·</span>
              <span>
                Grav <strong className={hud.powerBreakdown.gravityWatts > 1 ? 'text-[#ff9b54] font-semibold' : hud.powerBreakdown.gravityWatts < -1 ? 'text-[#7ee288] font-semibold' : 'text-[#d6e0d8] font-semibold'}>
                  {hud.powerBreakdown.gravityWatts > 0 ? '+' : ''}
                  {Math.round(hud.powerBreakdown.gravityWatts)}W
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Straight FTP Workout Test Route Interval Telemetry Strip */}
        {hud.workout && (
          <div
            data-testid="workout-hud-bar"
            className="pointer-events-auto rounded-xl bg-[rgba(20,31,25,0.9)] border border-[rgba(246,243,232,0.18)] shadow-[0_6px_20px_rgba(8,14,10,0.42)] px-3.5 py-2 text-[#f6f3e8] w-fit max-w-[min(680px,calc(100vw-2rem))]"
          >
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  data-testid="workout-zone-label"
                  className="font-mono-num text-xs font-bold tracking-wide shrink-0"
                  style={{ color: hud.workout.zoneColor }}
                >
                  {hud.workout.zoneId}
                </span>
                <span aria-hidden="true" className="text-[#697c6e]">·</span>
                <span className="text-xs font-semibold text-[#f6f3e8] truncate">
                  {hud.workout.sectionTitle}
                </span>
                {hud.workout.repLabel && (
                  <>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span className="font-mono-num text-[11px] font-medium text-[#b7c5ba] whitespace-nowrap shrink-0">
                      {hud.workout.repLabel}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenWorkouts && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="workout-switch-button"
                    aria-label="Switch or edit workout"
                    title={`Active: ${hud.workout.workoutName} — Switch or edit workout`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenWorkouts();
                    }}
                    className="px-2 py-0.5 rounded-md bg-[rgba(233,180,76,0.16)] hover:bg-[#e9b44c] border border-[rgba(233,180,76,0.45)] text-[11px] font-semibold text-[#f3cf7a] hover:text-[#16221b] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    Workouts
                  </button>
                )}
                {onSkipWorkoutInterval && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="workout-prev-button"
                      aria-label="Previous workout section"
                      disabled={hud.workout.sectionIndex <= 0}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSkipWorkoutInterval(-1);
                      }}
                      className="px-2 py-0.5 rounded-md bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.18)] disabled:opacity-35 border border-[rgba(246,243,232,0.16)] text-[11px] font-semibold text-[#e6eee7] cursor-pointer disabled:cursor-default whitespace-nowrap shrink-0 transition-colors"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="workout-next-button"
                      aria-label="Next workout section"
                      disabled={hud.workout.sectionIndex >= hud.workout.totalSections - 1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSkipWorkoutInterval(1);
                      }}
                      className="px-2 py-0.5 rounded-md bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.18)] disabled:opacity-35 border border-[rgba(246,243,232,0.16)] text-[11px] font-semibold text-[#e6eee7] cursor-pointer disabled:cursor-default whitespace-nowrap shrink-0 transition-colors"
                    >
                      Next
                    </button>
                  </>
                )}
                {onToggleWorkoutErg && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="workout-erg-toggle"
                    aria-pressed={hud.workout.ergAutoEnabled}
                    title="Auto-hold workout target watts (ERG mode) or pedal manually with W"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleWorkoutErg(!hud.workout!.ergAutoEnabled);
                    }}
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      hud.workout.ergAutoEnabled
                        ? 'bg-[#e9b44c] border-[#e9b44c] text-[#16221b]'
                        : 'bg-[rgba(246,243,232,0.08)] border-[rgba(246,243,232,0.18)] text-[#ced8cf] hover:text-white'
                    }`}
                  >
                    {hud.workout.ergAutoEnabled ? 'ERG Auto' : 'Manual'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono-num text-[#ced8cf] whitespace-nowrap">
              <div className="flex items-center gap-2">
                <span className="text-[#8be39a] font-semibold">
                  {hud.workout.targetWatts} W ({hud.workout.targetFtpPct}% FTP)
                </span>
                <span aria-hidden="true" className="text-[#697c6e]">·</span>
                <span>
                  {hud.workout.targetGradePercent > 0 ? `+${hud.workout.targetGradePercent}%` : '0%'} Grade
                </span>
                <span aria-hidden="true" className="text-[#697c6e]">·</span>
                <span className="text-[#f6f3e8]">
                  {formatLapClock(hud.workout.intervalRemainingSec)} left
                </span>
              </div>
              <div className="flex items-center gap-2 text-[#a7b9ab]">
                <span>
                  Est {hud.workout.predictedSpeedKmh.toFixed(1)} km/h ({hud.workout.predictedSpeedMph.toFixed(1)} mph)
                </span>
                <span aria-hidden="true" className="text-[#697c6e]">·</span>
                <span>
                  Seg {hud.workout.predictedIntervalDistKm.toFixed(2)} km
                </span>
              </div>
            </div>

            <div className="mt-1.5 h-1 w-full rounded-full bg-[rgba(246,243,232,0.12)] overflow-hidden">
              <div
                className="h-full transition-[width] duration-150"
                style={{
                  width: `${Math.round(
                    Math.min(
                      1,
                      hud.workout.elapsedSec / Math.max(1, hud.workout.totalDurationSec)
                    ) * 100
                  )}%`,
                  backgroundColor: hud.workout.zoneColor,
                }}
              />
            </div>
          </div>
        )}

        {/* Active Slipstream Drafting Indicator (positioned cleanly beneath centered speed box) */}
        {hud.draftStrength > 0.1 && hud.draftTargetName && (
          <div
            data-testid="slipstream-meter"
            className="px-3.5 py-1.5 rounded-lg bg-[rgba(16,28,26,0.92)] border border-[#38d3ff] text-[#f6f3e8] shadow-[0_6px_18px_rgba(8,14,10,0.45)] flex items-center gap-2.5 whitespace-nowrap"
          >
            <span className="text-[11px] font-bold tracking-wider uppercase text-[#7fe6ff]">
              SLIPSTREAM
            </span>
            <div className="w-20 h-1.5 rounded-full bg-[rgba(246,243,232,0.16)] overflow-hidden">
              <div
                className="h-full bg-[#38d3ff] transition-[width] duration-100"
                style={{ width: `${Math.round(Math.min(1, hud.draftStrength) * 100)}%` }}
              />
            </div>
            <span className="text-[11px] font-medium text-[#d5e4de]">
              {hud.draftTargetName}
            </span>
          </div>
        )}

        {/* Transient Checkpoint / Lap Banner (positioned directly beneath centered speed box) */}
        {hud.recentCheckpointName && (
          <div className="px-5 py-2 rounded-lg bg-[rgba(20,31,25,0.9)] border border-[#e9b44c] text-[#f6f3e8] shadow-[0_6px_18px_rgba(8,14,10,0.45)] text-sm font-semibold tracking-wide whitespace-nowrap">
            {hud.recentCheckpointName}
          </div>
        )}
      </div>

      {/* Bottom-Left Reset, Pause & Mute Controls */}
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

        <button
          type="button"
          tabIndex={-1}
          data-testid="mute-button"
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          title={muted ? 'Unmute [M]' : 'Mute [M]'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="w-10 h-10 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] flex items-center justify-center cursor-pointer shadow-[0_6px_18px_rgba(8,14,10,0.38)] focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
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

        <button
          type="button"
          tabIndex={-1}
          data-testid="end-ride-button"
          aria-label="End ride"
          title="End ride and view stats"
          onClick={(e) => {
            e.currentTarget.blur();
            onEndRide();
          }}
          className="h-10 px-3 rounded-lg bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(145,48,42,0.92)] border border-[rgba(246,243,232,0.18)] hover:border-[rgba(240,122,106,0.65)] text-[#f6f3e8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_6px_18px_rgba(8,14,10,0.38)] transition-colors focus-visible:outline-2 focus-visible:outline-[#e9b44c]"
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
          <span>End Ride</span>
        </button>
      </div>

      {/* Bottom-Right Camera Select (Above) + Valley Loop Minimap (Below) */}
      <div
        data-testid="bottom-right-controls"
        className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 flex flex-col items-end gap-2 hud-enter-bottom-right"
      >
        <div
          ref={cameraSelectorRef}
          data-testid="camera-selector"
          className="relative pointer-events-auto flex flex-col items-end gap-1.5"
        >
          {cameraMode === 'orbit' && !cameraMenuOpen && (
            <div
              data-testid="orbit-hint"
              className="pointer-events-none px-2.5 py-1 rounded-md bg-[rgba(20,31,25,0.84)] border border-[rgba(233,180,76,0.35)] text-[11px] font-medium text-[#e9dfc5] shadow-[0_4px_12px_rgba(8,14,10,0.34)] whitespace-nowrap"
            >
              Drag to orbit · Scroll to zoom
            </div>
          )}

          {cameraMenuOpen && (
            <div
              data-testid="camera-menu"
              role="menu"
              aria-label="Camera views"
              className="absolute bottom-full right-0 mb-2 w-52 rounded-xl bg-[rgba(20,31,25,0.96)] border border-[rgba(246,243,232,0.22)] shadow-[0_12px_28px_rgba(8,14,10,0.55)] p-1.5 flex flex-col gap-0.5"
            >
              {CAMERA_MODE_OPTIONS.map((option) => {
                const active = cameraMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    aria-label={`${option.label} camera`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectCamera(option.id);
                      setCameraMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#e8efe9] hover:bg-[rgba(246,243,232,0.1)]'
                    }`}
                  >
                    <div className="flex flex-col leading-tight">
                      <span className="text-xs font-semibold">{option.label}</span>
                      <span
                        className={`text-[10px] ${
                          active ? 'text-[#24362c]' : 'text-[#a5b5a8]'
                        }`}
                      >
                        {option.description}
                      </span>
                    </div>
                    {active && (
                      <span className="text-xs font-bold" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
              {onActivateNoclip && (
                <>
                  <div className="my-0.5 border-t border-[rgba(246,243,232,0.14)]" />
                  <button
                    type="button"
                    role="menuitem"
                    aria-label="Noclip camera"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onActivateNoclip();
                      setCameraMenuOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between gap-2 text-[#e8efe9] hover:bg-[rgba(246,243,232,0.1)]"
                  >
                    <div className="flex flex-col leading-tight">
                      <span className="text-xs font-semibold">Noclip</span>
                      <span className="text-[10px] text-[#a5b5a8]">
                        Freeze game &amp; details [4]
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-[#e9b44c]">4</span>
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="camera-button"
            aria-haspopup="menu"
            aria-expanded={cameraMenuOpen}
            aria-label={`Select camera view (currently ${cameraLabel})`}
            title={`Camera: ${cameraLabel} (click to choose, [C] to cycle)`}
            onClick={(e) => {
              e.currentTarget.blur();
              setCameraMenuOpen((prev) => !prev);
            }}
            className={`h-10 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_6px_18px_rgba(8,14,10,0.38)] focus-visible:outline-2 focus-visible:outline-[#e9b44c] transition-colors ${
              cameraMenuOpen
                ? 'bg-[rgba(32,49,39,0.96)] border-[#e9b44c] text-[#e9b44c]'
                : 'bg-[rgba(20,31,25,0.88)] hover:bg-[rgba(32,49,39,0.94)] border-[rgba(246,243,232,0.18)] text-[#f6f3e8]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 8h3l2-2h6l2 2h3v10H4V8z" strokeLinejoin="round" />
              <circle cx="12" cy="13" r="3" />
            </svg>
            <span>{cameraLabel}</span>
            <svg
              viewBox="0 0 20 20"
              className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                cameraMenuOpen ? 'rotate-180' : ''
              }`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M6 12l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <div
          data-testid="minimap"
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
            {hud.pelotonDots.map((dot, idx) => {
              const p = minimapData.toMap(dot.x, dot.z);
              return (
                <circle
                  key={idx}
                  cx={p.mx}
                  cy={p.my}
                  r="2.9"
                  fill={dot.color}
                  stroke="#101a14"
                  strokeWidth="1.1"
                />
              );
            })}
            <g transform={`translate(${playerMapPos.mx.toFixed(1)}, ${playerMapPos.my.toFixed(1)}) rotate(${playerArrowDeg.toFixed(1)})`}>
              {!track.isClosedLoop && (
                <polygon
                  points="0,0 -21.6,-23.6 0,-32 21.6,-23.6"
                  fill="rgba(79,195,255,0.2)"
                  stroke="rgba(79,195,255,0.55)"
                  strokeWidth="0.9"
                />
              )}
              <polygon points="0,-6.5 4.8,5.5 0,2.8 -4.8,5.5" fill="#4fc3ff" stroke="#101a14" strokeWidth="1.3" />
            </g>
          </svg>
        </div>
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

