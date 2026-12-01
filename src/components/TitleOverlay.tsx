import React from 'react';
import { BIOME_CATALOG, ROUTE_IDS } from '../game/biomes';
import { GRAPHICS_PRESETS } from '../game/graphics';
import type { GraphicsQuality, RouteId } from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleOverlayProps {
  routeId: RouteId;
  graphicsQuality: GraphicsQuality;
  onChangeRoute: (routeId: RouteId) => void;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onStart: () => void;
}

const QUALITY_LABELS: Record<GraphicsQuality, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  routeId,
  graphicsQuality,
  onChangeRoute,
  onChangeGraphics,
  onStart,
}) => {
  return (
    <>
      {/* Solid black frame over the 3D world image (~75% of the 32px/40px gap below the WASD hint line) */}
      <div
        data-testid="title-world-border"
        aria-hidden="true"
        className="fixed inset-0 z-[15] pointer-events-none border-[24px] sm:border-[30px] border-black"
      />

      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10">
      {/* Upper calm sky negative space: bespoke touring crest + start CTA + graphics selector */}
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

          {/* Compact Graphics Quality Selector */}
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

          {/* Compact Route / Biome Selector (updates live 3D valley preview immediately) */}
          <div
            data-testid="title-route-selector"
            className="flex items-center gap-2 rounded-xl bg-[rgba(24,36,29,0.92)] border border-[rgba(246,243,232,0.2)] px-2.5 py-1.5 shadow-[0_6px_18px_rgba(10,18,14,0.35)]"
            role="group"
            aria-label="Route and Biome"
          >
            <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba] px-1 whitespace-nowrap">
              ROUTE
            </span>
            <div className="flex items-center gap-1">
              {ROUTE_IDS.map((id) => {
                const active = routeId === id;
                const biome = BIOME_CATALOG[id];
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`route-option-${id}`}
                    aria-pressed={active}
                    title={biome.subtitle}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onChangeRoute(id);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#e9b44c] text-[#16221b]'
                        : 'text-[#d9e2db] hover:bg-[rgba(246,243,232,0.12)]'
                    }`}
                  >
                    {biome.shortName}
                  </button>
                );
              })}
            </div>
          </div>

          <PWAInstallButton variant="title" />
        </div>
      </div>

      {/* Bottom safe-margin single flat borderless control hint line */}
      <div className="flex justify-center">
        <p className="text-xs sm:text-sm font-medium text-[#f6f3e8] hud-text-shadow tracking-wide whitespace-nowrap">
          WASD / Arrows Ride · Space Brake · C Camera · G Graph · L Light · 1 Menu
        </p>
      </div>
    </div>
    </>
  );
};

