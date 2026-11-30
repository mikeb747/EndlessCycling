import React from 'react';
import {
  DEFAULT_BLOOM_INTENSITY,
  DEFAULT_FOV,
  DEFAULT_MOTION_BLUR_INTENSITY,
  MAX_BLOOM_INTENSITY,
  MAX_FOV,
  MAX_MOTION_BLUR_INTENSITY,
  MIN_BLOOM_INTENSITY,
  MIN_FOV,
  MIN_MOTION_BLUR_INTENSITY,
} from '../game/graphics';
import type { AdvancedGraphicsSettings } from '../game/types';

interface AdvancedGraphicsPanelProps {
  idPrefix: string;
  advancedGraphics: AdvancedGraphicsSettings;
  onChangeAdvancedGraphics: (patch: Partial<AdvancedGraphicsSettings>) => void;
  compact?: boolean;
}

export const AdvancedGraphicsPanel: React.FC<AdvancedGraphicsPanelProps> = ({
  idPrefix,
  advancedGraphics,
  onChangeAdvancedGraphics,
  compact = false,
}) => {
  const gapClass = compact ? 'mt-2 pt-2' : 'mt-3 pt-2.5';

  return (
    <div className="flex flex-col text-left">
      {/* Field of View Slider */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-fov-slider`}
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
          id={`${idPrefix}-fov-slider`}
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

      {/* Speed Motion Blur Toggle + Intensity Slider */}
      <div className={`${gapClass} border-t border-[rgba(246,243,232,0.12)] flex flex-col gap-2`}>
        <div className="flex items-center justify-between gap-3">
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

        <div
          className={`flex flex-col gap-1 transition-opacity ${
            advancedGraphics.motionBlur ? 'opacity-100' : 'opacity-45'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-motion-blur-slider`}
              className="text-[10px] font-semibold tracking-wider uppercase text-[#a9bab0]"
            >
              Blur Intensity
            </label>
            <div className="flex items-center gap-2">
              <span className="font-mono-num text-[11px] font-semibold text-[#e9b44c]">
                {advancedGraphics.motionBlur ? `${advancedGraphics.motionBlurIntensity}%` : 'Off'}
              </span>
              {advancedGraphics.motionBlur &&
                advancedGraphics.motionBlurIntensity !== DEFAULT_MOTION_BLUR_INTENSITY && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeAdvancedGraphics({
                        motionBlurIntensity: DEFAULT_MOTION_BLUR_INTENSITY,
                      });
                    }}
                    className="text-[10px] font-semibold text-[#b7c5ba] hover:text-[#f6f3e8] underline underline-offset-2 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
            </div>
          </div>
          <input
            id={`${idPrefix}-motion-blur-slider`}
            type="range"
            min={MIN_MOTION_BLUR_INTENSITY}
            max={MAX_MOTION_BLUR_INTENSITY}
            step={5}
            disabled={!advancedGraphics.motionBlur}
            value={advancedGraphics.motionBlurIntensity}
            onChange={(e) =>
              onChangeAdvancedGraphics({
                motionBlurIntensity: Number(e.target.value),
              })
            }
            className="dales-fov-slider w-full disabled:cursor-not-allowed"
            aria-label="Motion blur intensity percentage"
          />
          <div className="flex justify-between text-[10px] text-[#9eb0a3] font-mono-num">
            <span>Subtle</span>
            <span>{DEFAULT_MOTION_BLUR_INTENSITY}% Default</span>
            <span>Intense</span>
          </div>
        </div>
      </div>

      {/* Bloom Post-Processing Intensity Slider */}
      <div className={`${gapClass} border-t border-[rgba(246,243,232,0.12)] flex flex-col gap-1`}>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-bloom-slider`}
            className="text-[11px] font-semibold tracking-wider uppercase text-[#c7d4ca]"
          >
            Bloom Intensity
          </label>
          <div className="flex items-center gap-2">
            <span className="font-mono-num text-xs font-semibold text-[#e9b44c]">
              {advancedGraphics.bloomIntensity === 0 ? 'Off' : `${advancedGraphics.bloomIntensity}%`}
            </span>
            {advancedGraphics.bloomIntensity !== DEFAULT_BLOOM_INTENSITY && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onChangeAdvancedGraphics({ bloomIntensity: DEFAULT_BLOOM_INTENSITY });
                }}
                className="text-[10px] font-semibold text-[#b7c5ba] hover:text-[#f6f3e8] underline underline-offset-2 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
        <input
          id={`${idPrefix}-bloom-slider`}
          type="range"
          min={MIN_BLOOM_INTENSITY}
          max={MAX_BLOOM_INTENSITY}
          step={5}
          value={advancedGraphics.bloomIntensity}
          onChange={(e) =>
            onChangeAdvancedGraphics({ bloomIntensity: Number(e.target.value) })
          }
          className="dales-fov-slider w-full"
          aria-label="Bloom post-processing intensity percentage"
        />
        <div className="flex justify-between text-[10px] text-[#9eb0a3] font-mono-num">
          <span>Off</span>
          <span>{DEFAULT_BLOOM_INTENSITY}% Balanced</span>
          <span>Radiant</span>
        </div>
      </div>

      {/* Wind & Ambient Particles Toggle */}
      <div className={`${gapClass} border-t border-[rgba(246,243,232,0.12)] flex items-center justify-between gap-3`}>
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

      {/* Real-Time FPS Overlay Toggle */}
      <div className={`${gapClass} border-t border-[rgba(246,243,232,0.12)] flex items-center justify-between gap-3`}>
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
  );
};
