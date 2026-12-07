import React, { useState } from 'react';
import { Download, Settings } from 'lucide-react';
import { BIOME_CATALOG, ROUTE_IDS } from '../game/biomes';
import { formatExportSize, type ExportTargetId } from '../game/exporter';
import { GRAPHICS_PRESETS } from '../game/graphics';
import type {
  AdvancedGraphicsSettings,
  GraphicsQuality,
  HudSnapshot,
  RiderProfileSettings,
  RouteId,
} from '../game/types';
import { AdvancedGraphicsPanel } from './AdvancedGraphicsPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { RiderProfilePanel } from './RiderProfilePanel';

interface PauseModalProps {
  hud: HudSnapshot;
  routeId: RouteId;
  graphicsQuality: GraphicsQuality;
  advancedGraphics: AdvancedGraphicsSettings;
  riderProfile: RiderProfileSettings;
  activeWorkoutName: string;
  activeWorkoutMeta: string;
  onChangeRoute: (routeId: RouteId) => void;
  onOpenWorkouts: () => void;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onChangeAdvancedGraphics: (patch: Partial<AdvancedGraphicsSettings>) => void;
  onChangeRiderProfile: (patch: Partial<RiderProfileSettings>) => void;
  onResetRiderProfile?: () => void;
  onExportGlb: (
    target: ExportTargetId
  ) => Promise<{ filename: string; byteLength: number } | null>;
  onOpenPerfAnalyzer: () => void;
  onResume: () => void;
  onRestart: () => void;
  onEndRide: () => void;
  onBackToTitle: () => void;
}

const QUALITY_LABELS: Record<GraphicsQuality, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

const QUALITY_HINTS: Record<GraphicsQuality, string> = {
  low: 'No shadows · Simple walls · Light flora',
  medium: '1024px shadows · Cotswold walls · Smooth trees',
  high: '2048px shadows · Sculpted Cotswold walls · Full flora',
};

function formatClock(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = Math.floor(clamped % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  routeId,
  graphicsQuality,
  advancedGraphics,
  riderProfile,
  activeWorkoutName,
  activeWorkoutMeta,
  onChangeRoute,
  onOpenWorkouts,
  onChangeGraphics,
  onChangeAdvancedGraphics,
  onChangeRiderProfile,
  onResetRiderProfile,
  onExportGlb,
  onOpenPerfAnalyzer,
  onResume,
  onRestart,
  onEndRide,
  onBackToTitle,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'graphics' | 'rider'>('graphics');
  const [exportingTarget, setExportingTarget] = useState<ExportTargetId | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const activeBiome = BIOME_CATALOG[routeId];

  const handleExportClick = async (target: ExportTargetId) => {
    if (exportingTarget) return;
    setExportingTarget(target);
    setExportMessage('Preparing .glb file...');
    try {
      const res = await onExportGlb(target);
      if (res) {
        setExportMessage(`Saved ${res.filename} (${formatExportSize(res.byteLength)})`);
      } else {
        setExportMessage('Export unavailable right now.');
      }
    } catch {
      setExportMessage('Export failed — try switching to Medium quality for smaller worlds.');
    } finally {
      setExportingTarget(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(12,20,16,0.58)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
    >
      <div className="w-full max-w-md max-h-[92vh] flex flex-col rounded-2xl bg-[#18241d] border border-[rgba(246,243,232,0.22)] shadow-[0_18px_48px_rgba(0,0,0,0.55)] p-4 sm:p-5 text-[#f6f3e8]">
        <div className="shrink-0">
          <h2
            id="pause-modal-title"
            className="font-display text-2xl font-bold text-center text-[#f6f3e8]"
          >
            Ride Paused
          </h2>
          <p className="mt-0.5 text-center text-xs text-[#b7c5ba]">
            {hud.zoneName}
          </p>

          {/* 3 crisp tabular-nums run stats */}
          <div className="mt-2.5 grid grid-cols-3 gap-2 border-y border-[rgba(246,243,232,0.12)] py-2.5 text-center">
            <div>
              <div className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                LAP
              </div>
              <div className="mt-0.5 font-mono-num text-lg font-bold text-[#f6f3e8]">
                {hud.lap}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                TIME
              </div>
              <div className="mt-0.5 font-mono-num text-lg font-bold text-[#e9b44c]">
                {formatClock(hud.lapTime)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                DIST
              </div>
              <div className="mt-0.5 font-mono-num text-lg font-bold text-[#f6f3e8]">
                {hud.distanceKm.toFixed(1)} km
              </div>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          {/* Selectable Circuit / Biome */}
          <div className="mt-3 pb-2.5 border-b border-[rgba(246,243,232,0.12)]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                ROUTE &amp; BIOME
              </span>
              <span className="text-[11px] font-semibold text-[#e9b44c]">
                {activeBiome.name}
              </span>
            </div>
            <div
              data-testid="pause-route-selector"
              className="grid grid-cols-3 sm:grid-cols-4 gap-1 rounded-xl bg-[#111b15] p-1 border border-[rgba(246,243,232,0.1)]"
              role="group"
              aria-label="Route and Biome"
            >
              {ROUTE_IDS.map((id) => {
                const active = routeId === id;
                const biome = BIOME_CATALOG[id];
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`pause-route-${id}`}
                    aria-pressed={active}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeRoute(id);
                    }}
                    className={`h-8 rounded-lg px-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap truncate ${
                      active
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
                    }`}
                  >
                    {biome.shortName}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-center text-[11px] text-[#9db0a2]">
              {activeBiome.subtitle}
            </p>
          </div>

          {/* Structured Workout Switcher (Mid-ride stats preserved) */}
          <div className="mt-3 pb-2.5 border-b border-[rgba(246,243,232,0.12)]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                WORKOUT ROAD
              </span>
              <span className="text-[11px] font-mono-num text-[#b7c5ba]">
                {activeWorkoutMeta}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#111b15] px-3 py-2 border border-[rgba(246,243,232,0.1)]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#f6f3e8] truncate">
                  {activeWorkoutName}
                </div>
                <div className="text-[10px] text-[#9db0a2] truncate">
                  Keeps ride distance &amp; stats · Builds new road ahead
                </div>
              </div>
              <button
                type="button"
                data-testid="pause-change-workout-button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenWorkouts();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                Change Workout
              </button>
            </div>
          </div>

          {/* Graphics Quality Preset + Square Cog for Advanced Graphics Settings */}
          <div className={`mt-3 ${showAdvanced ? 'pb-3 border-b border-[rgba(246,243,232,0.12)]' : 'pb-1'}`}>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                GRAPHICS QUALITY
              </span>
              <span className="text-[11px] font-semibold text-[#e9b44c]">
                {QUALITY_LABELS[graphicsQuality]}
              </span>
            </div>
            <div className="flex items-center gap-1.5 rounded-xl bg-[#111b15] p-1 border border-[rgba(246,243,232,0.1)]">
              <div
                className="grid flex-1 grid-cols-3 gap-1.5"
                role="group"
                aria-label="Graphics Quality"
              >
                {GRAPHICS_PRESETS.map((preset) => {
                  const active = graphicsQuality === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={active}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeGraphics(preset);
                      }}
                      className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#e9b44c] text-[#16221b]'
                          : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
                      }`}
                    >
                      {QUALITY_LABELS[preset]}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                aria-label="Settings (Graphics & Rider Profile)"
                aria-expanded={showAdvanced}
                aria-controls="pause-advanced-graphics-panel"
                title="Settings (Graphics & Rider Profile)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowAdvanced((prev) => !prev);
                }}
                className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer border ${
                  showAdvanced
                    ? 'bg-[#e9b44c] text-[#16221b] border-[#e9b44c]'
                    : 'bg-[rgba(246,243,232,0.06)] text-[#c9d6cc] border-[rgba(246,243,232,0.12)] hover:bg-[rgba(246,243,232,0.12)] hover:text-[#f6f3e8]'
                }`}
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-[#9db0a2]">
              {QUALITY_HINTS[graphicsQuality]}
            </p>
          </div>

          {/* Expandable Settings (Graphics & Rider Profile tabs toggled via cog button) */}
          {showAdvanced && (
            <div
              id="pause-advanced-graphics-panel"
              className="mt-3 pb-2.5 border-b border-[rgba(246,243,232,0.12)]"
              role="region"
              aria-label="Settings"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                  SETTINGS
                </span>
                <div
                  role="tablist"
                  aria-label="Pause Settings Tabs"
                  className="grid grid-cols-2 gap-1 rounded-lg bg-[#111b15] p-0.5 border border-[rgba(246,243,232,0.1)]"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="pause-settings-tab-graphics"
                    aria-selected={settingsTab === 'graphics'}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setSettingsTab('graphics');
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      settingsTab === 'graphics'
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
                    }`}
                  >
                    Graphics
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="pause-settings-tab-rider"
                    aria-selected={settingsTab === 'rider'}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setSettingsTab('rider');
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      settingsTab === 'rider'
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
                    }`}
                  >
                    Rider Profile
                  </button>
                </div>
              </div>
              <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.1)] px-3.5 py-2.5">
                {settingsTab === 'graphics' ? (
                  <AdvancedGraphicsPanel
                    idPrefix="pause"
                    advancedGraphics={advancedGraphics}
                    onChangeAdvancedGraphics={onChangeAdvancedGraphics}
                    compact
                  />
                ) : (
                  <RiderProfilePanel
                    idPrefix="pause-rider"
                    riderProfile={riderProfile}
                    onChangeRiderProfile={onChangeRiderProfile}
                    onResetRiderProfile={onResetRiderProfile}
                    compact
                  />
                )}
              </div>
            </div>
          )}

          {/* Export 3D Models & Worlds (.GLB for Blender) */}
          <div
            data-testid="pause-export-section"
            className="mt-3 pt-2.5 border-t border-[rgba(246,243,232,0.12)] pb-1"
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
                EXPORT 3D (.GLB)
              </span>
              <span className="text-[11px] font-medium text-[#b7c5ba]">
                {advancedGraphics.bikeModel === 'white' ? 'Aero White' : 'Classic Red'} ·{' '}
                {advancedGraphics.riderModel === 'detailed' ? 'Pro Rider' : 'Classic Rider'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#111b15] p-1.5 border border-[rgba(246,243,232,0.1)]">
              <button
                type="button"
                data-testid="export-bike-rider-btn"
                disabled={exportingTarget !== null}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void handleExportClick('bike-rider');
                }}
                className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-semibold bg-[#203229] hover:bg-[#2a4236] disabled:opacity-50 text-[#f6f3e8] border border-[rgba(246,243,232,0.1)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#e9b44c] shrink-0" aria-hidden="true" />
                <span>{exportingTarget === 'bike-rider' ? 'Exporting...' : 'Bike & Rider'}</span>
              </button>
              <button
                type="button"
                data-testid="export-bike-only-btn"
                disabled={exportingTarget !== null}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void handleExportClick('bike-only');
                }}
                className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-semibold bg-[#203229] hover:bg-[#2a4236] disabled:opacity-50 text-[#f6f3e8] border border-[rgba(246,243,232,0.1)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#e9b44c] shrink-0" aria-hidden="true" />
                <span>{exportingTarget === 'bike-only' ? 'Exporting...' : 'Bike Only'}</span>
              </button>
              <button
                type="button"
                data-testid="export-world-btn"
                disabled={exportingTarget !== null}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void handleExportClick('world');
                }}
                className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-semibold bg-[#203229] hover:bg-[#2a4236] disabled:opacity-50 text-[#f6f3e8] border border-[rgba(246,243,232,0.1)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#e9b44c] shrink-0" aria-hidden="true" />
                <span>
                  {exportingTarget === 'world' ? 'Exporting...' : `${activeBiome.shortName} World`}
                </span>
              </button>
              <button
                type="button"
                data-testid="export-peloton-btn"
                disabled={exportingTarget !== null}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void handleExportClick('peloton');
                }}
                className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-semibold bg-[#203229] hover:bg-[#2a4236] disabled:opacity-50 text-[#f6f3e8] border border-[rgba(246,243,232,0.1)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#e9b44c] shrink-0" aria-hidden="true" />
                <span>{exportingTarget === 'peloton' ? 'Exporting...' : 'Peloton Riders'}</span>
              </button>
            </div>
            <p
              data-testid="export-status-text"
              className="mt-1.5 text-center text-[11px] text-[#9db0a2] truncate"
            >
              {exportMessage ??
                'Switch Route above or Bike/Rider in Settings to export any variant for Blender'}
            </p>
          </div>
        </div>

        <div className="shrink-0 mt-3 pt-3 border-t border-[rgba(246,243,232,0.12)] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResume();
            }}
            className="w-full py-2.5 rounded-xl bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] font-semibold text-sm cursor-pointer transition-colors"
          >
            Resume Riding
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPerfAnalyzer();
              }}
              className="w-full py-1.5 rounded-xl bg-[#203229] hover:bg-[#2a4236] text-[#d8e6dc] font-medium text-xs sm:text-sm border border-[rgba(246,243,232,0.14)] cursor-pointer transition-colors"
            >
              Perf Analyzer (F3)
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="w-full py-1.5 rounded-xl bg-[#24362c] hover:bg-[#2d4437] text-[#f6f3e8] font-medium text-xs sm:text-sm border border-[rgba(246,243,232,0.14)] cursor-pointer transition-colors"
            >
              Restart Circuit
            </button>
          </div>
          <PWAInstallButton variant="pause" />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="pause-end-ride-button"
              onClick={(e) => {
                e.currentTarget.blur();
                onEndRide();
              }}
              className="w-full py-1.5 rounded-xl bg-[rgba(145,48,42,0.28)] hover:bg-[rgba(145,48,42,0.45)] text-[#f7c8c0] font-semibold text-xs sm:text-sm border border-[rgba(240,122,106,0.32)] cursor-pointer transition-colors"
            >
              End Ride
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onBackToTitle();
              }}
              className="w-full py-1.5 rounded-xl bg-transparent hover:bg-[rgba(246,243,232,0.08)] text-[#c3d0c6] font-medium text-xs sm:text-sm cursor-pointer transition-colors"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
