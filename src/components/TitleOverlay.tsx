import React from 'react';
import { Settings } from 'lucide-react';
import { BIOME_CATALOG, ROUTE_IDS } from '../game/biomes';
import { GRAPHICS_PRESETS } from '../game/graphics';
import type { GraphicsQuality, RouteId } from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleOverlayProps {
  routeId: RouteId;
  graphicsQuality: GraphicsQuality;
  activeWorkoutName: string;
  activeWorkoutMeta: string;
  startingPending?: boolean;
  loadingLabel?: string;
  onChangeRoute: (routeId: RouteId) => void;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onOpenSettings: () => void;
  onOpenWorkouts: () => void;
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
  activeWorkoutName,
  activeWorkoutMeta,
  startingPending = false,
  loadingLabel = 'Loading route…',
  onChangeRoute,
  onChangeGraphics,
  onOpenSettings,
  onOpenWorkouts,
  onStart,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between px-6 pt-[66px] pb-[68px] sm:px-10 sm:pt-[86px] sm:pb-[84px]">
      {/* Upper calm sky negative space: bespoke touring crest + start CTA + graphics selector */}
      <div className="flex flex-col items-center text-center mt-1 sm:mt-2">
        {/* Custom inline SVG road cycling touring emblem */}
        <svg
          viewBox="0 0 560 166"
          className="w-[min(500px,88vw)] h-auto drop-shadow-[0_6px_18px_rgba(14,24,18,0.42)]"
          role="img"
          aria-label="Dales Ride — 3D Road Cycling"
        >
          {/* Decorative touring crest arc */}
          <path
            d="M 178 40 Q 280 8 382 40"
            fill="none"
            stroke="#f6f3e8"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.9"
          />
          {/* Rolling Yorkshire hills silhouette flanking the spoked cycling wheel crest */}
          <path
            d="M 222 39 L 245 22 L 260 32 L 300 32 L 315 21 L 338 39 Z"
            fill="#4fa845"
            stroke="#18241d"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          {/* Stylized spoked road bike wheel / 52T chainring badge at crest apex */}
          <circle
            cx="280"
            cy="27"
            r="14.5"
            fill="#18241d"
            stroke="#e9b44c"
            strokeWidth="2.8"
          />
          <circle cx="280" cy="27" r="3.4" fill="#f6f3e8" />
          <g stroke="#f6f3e8" strokeWidth="1.35" opacity="0.9">
            <line x1="280" y1="14.5" x2="280" y2="39.5" />
            <line x1="267.5" y1="27" x2="292.5" y2="27" />
            <line x1="271.2" y1="18.2" x2="288.8" y2="35.8" />
            <line x1="288.8" y1="18.2" x2="271.2" y2="35.8" />
          </g>

          {/* Main Display Wordmark with dark silhouette stroke for crisp sky legibility */}
          <text
            x="280"
            y="108"
            textAnchor="middle"
            className="font-display"
            fontSize="68"
            fontWeight="700"
            letterSpacing="1.5"
            fill="#f7f4e9"
            stroke="#16221b"
            strokeWidth="9"
            paintOrder="stroke fill"
          >
            Dales Ride
          </text>

          {/* Subtle gold underline flourish + Road Cycling subtitle */}
          <line
            x1="138"
            y1="128"
            x2="248"
            y2="128"
            stroke="#e9b44c"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <circle cx="280" cy="128" r="4.5" fill="#e9b44c" stroke="#16221b" strokeWidth="2" />
          <line
            x1="312"
            y1="128"
            x2="422"
            y2="128"
            stroke="#e9b44c"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <text
            x="280"
            y="152"
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="700"
            letterSpacing="3.4"
            fill="#f6f3e8"
            stroke="#16221b"
            strokeWidth="4"
            paintOrder="stroke fill"
          >
            ROAD CYCLING · 24-SPEED VIRTUAL SHIFTING
          </text>
        </svg>

        <div className="mt-5 flex flex-col items-center gap-2.5 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            disabled={startingPending}
            aria-busy={startingPending}
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className={`px-8 py-3.5 rounded-xl bg-[#18241d] text-[#f6f3e8] font-semibold text-base tracking-wide border-2 border-[#e9b44c] shadow-[0_8px_24px_rgba(10,18,14,0.45)] transition-transform duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e9b44c] ${
              startingPending
                ? 'opacity-90 cursor-wait'
                : 'hover:bg-[#223329] active:scale-[0.98] cursor-pointer'
            }`}
          >
            {startingPending ? 'Loading…' : 'Start Riding'}
          </button>

          {startingPending && (
            <p
              role="status"
              aria-live="polite"
              data-testid="route-loading-text"
              className="text-xs font-semibold tracking-wide text-[#f6f3e8] drop-shadow-[0_2px_6px_rgba(10,18,14,0.85)]"
            >
              {loadingLabel || 'Loading route…'}
            </p>
          )}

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
              <button
                type="button"
                data-testid="title-settings-button"
                aria-label="Open Settings (Graphics & Rider Profile)"
                title="Settings (Graphics & Rider Profile)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenSettings();
                }}
                className="ml-0.5 h-6 w-6 rounded-lg flex items-center justify-center text-[#d9e2db] bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.16)] hover:text-[#f6f3e8] transition-colors cursor-pointer shrink-0"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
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
            <div className="flex flex-wrap items-center justify-center gap-1">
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

          {/* Compact Workout Selector & Dynamic Route Builder Trigger */}
          <div
            data-testid="title-workout-bar"
            className="flex items-center gap-2 rounded-xl bg-[rgba(24,36,29,0.92)] border border-[rgba(246,243,232,0.2)] px-2.5 py-1.5 shadow-[0_6px_18px_rgba(10,18,14,0.35)] max-w-[min(540px,92vw)]"
          >
            <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba] px-1 whitespace-nowrap shrink-0">
              WORKOUT
            </span>
            <div className="flex items-center gap-1.5 min-w-0 text-xs whitespace-nowrap overflow-hidden">
              <span
                className={`font-semibold truncate ${
                  routeId === 'test' ? 'text-[#e9b44c]' : 'text-[#f6f3e8]'
                }`}
              >
                {activeWorkoutName}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#6e8273]">·</span>
              <span className="hidden sm:inline font-mono-num text-[11px] text-[#b7c5ba] shrink-0">
                {activeWorkoutMeta}
              </span>
            </div>
            <button
              type="button"
              data-testid="title-workouts-button"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenWorkouts();
              }}
              className="ml-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[rgba(246,243,232,0.1)] hover:bg-[#e9b44c] text-[#f6f3e8] hover:text-[#16221b] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Change
            </button>
          </div>

          <PWAInstallButton variant="title" />
        </div>
      </div>

      {/* Bottom safe-margin single flat borderless control hint line */}
      <div className="flex justify-center">
        <p className="text-xs sm:text-sm font-medium text-[#f6f3e8] hud-text-shadow tracking-wide whitespace-nowrap">
          W Pedal · S/Space Brake · A/D Steer · ↑/↓ Shift · C Camera · 1 Menu · 2 Settings · 3 Free Cam
        </p>
      </div>
    </div>
  );
};

