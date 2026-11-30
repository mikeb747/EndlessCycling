import React from 'react';
import { GRAPHICS_PRESETS } from '../game/graphics';
import type { AdvancedGraphicsSettings, GraphicsQuality, HudSnapshot } from '../game/types';
import { AdvancedGraphicsPanel } from './AdvancedGraphicsPanel';

interface PauseModalProps {
  hud: HudSnapshot;
  graphicsQuality: GraphicsQuality;
  advancedGraphics: AdvancedGraphicsSettings;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onChangeAdvancedGraphics: (patch: Partial<AdvancedGraphicsSettings>) => void;
  onOpenPerfAnalyzer: () => void;
  onResume: () => void;
  onRestart: () => void;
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
  graphicsQuality,
  advancedGraphics,
  onChangeGraphics,
  onChangeAdvancedGraphics,
  onOpenPerfAnalyzer,
  onResume,
  onRestart,
  onBackToTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(12,20,16,0.58)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-[#18241d] border border-[rgba(246,243,232,0.22)] shadow-[0_18px_48px_rgba(0,0,0,0.55)] p-5 sm:p-6 text-[#f6f3e8]">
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
        <div className="mt-3.5 grid grid-cols-3 gap-2 border-y border-[rgba(246,243,232,0.12)] py-3 text-center">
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

        {/* Graphics Quality Preset */}
        <div className="mt-3.5 pb-3.5 border-b border-[rgba(246,243,232,0.12)]">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold tracking-wider text-[#9db0a2]">
              GRAPHICS QUALITY
            </span>
            <span className="text-[11px] font-semibold text-[#e9b44c]">
              {QUALITY_LABELS[graphicsQuality]}
            </span>
          </div>
          <div
            className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#111b15] p-1 border border-[rgba(246,243,232,0.1)]"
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
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
          <p className="mt-1.5 text-center text-[11px] text-[#9db0a2]">
            {QUALITY_HINTS[graphicsQuality]}
          </p>
        </div>

        {/* Advanced Graphics Settings (FoV, Motion Blur Toggle & Intensity, Bloom, Particles, FPS) */}
        <div
          className="mt-3.5 pb-3.5 border-b border-[rgba(246,243,232,0.12)]"
          role="region"
          aria-label="Advanced Graphics Settings"
        >
          <div className="text-[11px] font-semibold tracking-wider text-[#9db0a2] mb-2">
            ADVANCED GRAPHICS SETTINGS
          </div>
          <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.1)] px-3.5 py-3">
            <AdvancedGraphicsPanel
              idPrefix="pause"
              advancedGraphics={advancedGraphics}
              onChangeAdvancedGraphics={onChangeAdvancedGraphics}
              compact
            />
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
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
              className="w-full py-2 rounded-xl bg-[#203229] hover:bg-[#2a4236] text-[#d8e6dc] font-medium text-xs sm:text-sm border border-[rgba(246,243,232,0.14)] cursor-pointer transition-colors"
            >
              Perf Analyzer (F3)
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="w-full py-2 rounded-xl bg-[#24362c] hover:bg-[#2d4437] text-[#f6f3e8] font-medium text-xs sm:text-sm border border-[rgba(246,243,232,0.14)] cursor-pointer transition-colors"
            >
              Restart Circuit
            </button>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onBackToTitle();
            }}
            className="w-full py-2 rounded-xl bg-transparent hover:bg-[rgba(246,243,232,0.08)] text-[#c3d0c6] font-medium text-xs sm:text-sm cursor-pointer transition-colors"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
};
