import React, { useState } from 'react';
import {
  DEFAULT_FOV,
  GRAPHICS_PRESETS,
  MAX_FOV,
  MIN_FOV,
} from '../game/graphics';
import type { AdvancedGraphicsSettings, GraphicsQuality } from '../game/types';

interface TitleOverlayProps {
  graphicsQuality: GraphicsQuality;
  advancedGraphics: AdvancedGraphicsSettings;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onChangeAdvancedGraphics: (patch: Partial<AdvancedGraphicsSettings>) => void;
  onStart: () => void;
}

const QUALITY_LABELS: Record<GraphicsQuality, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  graphicsQuality,
  advancedGraphics,
  onChangeGraphics,
  onChangeAdvancedGraphics,
  onStart,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10">
      {/* Upper calm sky negative space: bespoke touring crest + start CTA + graphics options */}
      <div className="flex flex-col items-center text-center mt-2 sm:mt-4">
        {/* Custom inline SVG countryside touring emblem */}
        <svg
          viewBox="0 0 560 154"
          className="w-[min(500px,88vw)] h-auto drop-shadow-[0_6px_18px_rgba(14,24,18,0.42)]"
          role="img"
          aria-label="Dales Drive"
        >
          {/* Decorative touring crest arc */}
          <path
            d="M 185 36 Q 280 8 375 36"
            fill="none"
            stroke="#f6f3e8"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.9"
          />
          {/* Stylized hills & winding lane icon inside crest peak */}
          <path
            d="M 244 33 L 266 17 L 284 27 L 300 14 L 318 33 Z"
            fill="#4fa845"
            stroke="#18241d"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M 278 33 Q 282 25 275 21"
            fill="none"
            stroke="#f6f3e8"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Main Display Wordmark with dark silhouette stroke for crisp sky legibility */}
          <text
            x="280"
            y="104"
            textAnchor="middle"
            className="font-display"
            fontSize="66"
            fontWeight="700"
            letterSpacing="1.5"
            fill="#f7f4e9"
            stroke="#16221b"
            strokeWidth="9"
            paintOrder="stroke fill"
          >
            Dales Drive
          </text>

          {/* Subtle underline flourish */}
          <line
            x1="150"
            y1="124"
            x2="248"
            y2="124"
            stroke="#e9b44c"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="280" cy="124" r="4.5" fill="#e9b44c" stroke="#16221b" strokeWidth="2" />
          <line
            x1="312"
            y1="124"
            x2="410"
            y2="124"
            stroke="#e9b44c"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>

        <div className="mt-5 flex flex-col items-center gap-2.5 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-8 py-3.5 rounded-xl bg-[#18241d] hover:bg-[#223329] active:scale-[0.98] text-[#f6f3e8] font-semibold text-base tracking-wide border-2 border-[#e9b44c] shadow-[0_8px_24px_rgba(10,18,14,0.45)] transition-transform duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e9b44c]"
          >
            Start Riding
          </button>

          {/* Compact Graphics Quality Selector + Advanced Options Toggle */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div
              className="flex items-center gap-2 rounded-xl bg-[rgba(24,36,29,0.92)] border border-[rgba(246,243,232,0.2)] px-2.5 py-1.5 shadow-[0_6px_18px_rgba(10,18,14,0.35)]"
              role="group"
              aria-label="Graphics Quality"
            >
              <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba] px-1 whitespace-nowrap">
                GRAPHICS
              </span>
              <div className="flex items-center gap-1">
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
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#e9b44c] text-[#16221b]'
                          : 'text-[#d9e2db] hover:bg-[rgba(246,243,232,0.12)]'
                      }`}
                    >
                      {QUALITY_LABELS[preset]}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              aria-expanded={showAdvanced}
              aria-controls="advanced-graphics-panel"
              onClick={(e) => {
                e.currentTarget.blur();
                setShowAdvanced((prev) => !prev);
              }}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold border shadow-[0_6px_18px_rgba(10,18,14,0.35)] transition-colors cursor-pointer whitespace-nowrap ${
                showAdvanced
                  ? 'bg-[#23342a] text-[#e9b44c] border-[rgba(233,180,76,0.55)]'
                  : 'bg-[rgba(24,36,29,0.92)] text-[#d9e2db] border-[rgba(246,243,232,0.2)] hover:bg-[#223329]'
              }`}
            >
              <span>Advanced</span>
              <svg
                viewBox="0 0 12 12"
                className={`w-3 h-3 transition-transform duration-150 ${showAdvanced ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2.5 4.25 L6 7.75 L9.5 4.25" />
              </svg>
            </button>
          </div>

          {/* Expandable Advanced Graphics Options Panel */}
          {showAdvanced && (
            <div
              id="advanced-graphics-panel"
              className="w-[min(340px,88vw)] rounded-xl bg-[rgba(24,36,29,0.94)] border border-[rgba(246,243,232,0.22)] px-4 py-3 text-left shadow-[0_12px_28px_rgba(10,18,14,0.48)]"
              role="region"
              aria-label="Advanced Graphics Options"
            >
              {/* Field of View Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="title-fov-slider"
                    className="text-[11px] font-semibold tracking-wider uppercase text-[#c7d4ca]"
                  >
                    Field of View (FoV)
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-xs font-semibold text-[#e9b44c]">
                      {advancedGraphics.fov}°
                    </span>
                    {advancedGraphics.fov !== DEFAULT_FOV && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onChangeAdvancedGraphics({ fov: DEFAULT_FOV });
                        }}
                        className="text-[10px] font-semibold text-[#b7c5ba] hover:text-[#f6f3e8] underline underline-offset-2 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  id="title-fov-slider"
                  type="range"
                  min={MIN_FOV}
                  max={MAX_FOV}
                  step={1}
                  value={advancedGraphics.fov}
                  onChange={(e) =>
                    onChangeAdvancedGraphics({ fov: Number(e.target.value) })
                  }
                  className="dales-fov-slider w-full"
                  aria-label="Field of View degrees"
                />
                <div className="flex justify-between text-[10px] text-[#9eb0a3] font-mono-num">
                  <span>{MIN_FOV}° Narrow</span>
                  <span>{DEFAULT_FOV}° Default</span>
                  <span>{MAX_FOV}° Wide</span>
                </div>
              </div>

              {/* Speed Motion Blur Toggle */}
              <div className="mt-3 pt-2.5 border-t border-[rgba(246,243,232,0.12)] flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[#c7d4ca]">
                  Speed Motion Blur
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[rgba(14,22,18,0.65)] p-0.5 border border-[rgba(246,243,232,0.12)]">
                  <button
                    type="button"
                    aria-pressed={advancedGraphics.motionBlur}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ motionBlur: true });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      advancedGraphics.motionBlur
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    On
                  </button>
                  <button
                    type="button"
                    aria-pressed={!advancedGraphics.motionBlur}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ motionBlur: false });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      !advancedGraphics.motionBlur
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    Off
                  </button>
                </div>
              </div>

              {/* Wind & Ambient Particles Toggle */}
              <div className="mt-2.5 pt-2.5 border-t border-[rgba(246,243,232,0.12)] flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[#c7d4ca]">
                  Wind Particles
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[rgba(14,22,18,0.65)] p-0.5 border border-[rgba(246,243,232,0.12)]">
                  <button
                    type="button"
                    aria-pressed={advancedGraphics.particles}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ particles: true });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      advancedGraphics.particles
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    On
                  </button>
                  <button
                    type="button"
                    aria-pressed={!advancedGraphics.particles}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ particles: false });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      !advancedGraphics.particles
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    Off
                  </button>
                </div>
              </div>

              {/* Real-Time FPS Overlay Toggle (On by Default) */}
              <div className="mt-2.5 pt-2.5 border-t border-[rgba(246,243,232,0.12)] flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[#c7d4ca]">
                  FPS Overlay
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[rgba(14,22,18,0.65)] p-0.5 border border-[rgba(246,243,232,0.12)]">
                  <button
                    type="button"
                    aria-pressed={advancedGraphics.fpsOverlay}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ fpsOverlay: true });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      advancedGraphics.fpsOverlay
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    On
                  </button>
                  <button
                    type="button"
                    aria-pressed={!advancedGraphics.fpsOverlay}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({ fpsOverlay: false });
                    }}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      !advancedGraphics.fpsOverlay
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#b7c5ba] hover:text-[#f6f3e8]'
                    }`}
                  >
                    Off
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom safe-margin single flat borderless control hint line */}
      <div className="flex justify-center">
        <p className="text-xs sm:text-sm font-medium text-[#f6f3e8] hud-text-shadow tracking-wide whitespace-nowrap">
          WASD / Arrows Ride · Space Brake · C Camera · L Light · 1 Menu
        </p>
      </div>
    </div>
  );
};
