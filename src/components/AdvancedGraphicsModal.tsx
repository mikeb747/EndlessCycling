import React, { useState } from 'react';
import { GRAPHICS_PRESETS } from '../game/graphics';
import type {
  AdvancedGraphicsSettings,
  GraphicsQuality,
  RiderProfileSettings,
} from '../game/types';
import { AdvancedGraphicsPanel } from './AdvancedGraphicsPanel';
import { RiderProfilePanel } from './RiderProfilePanel';

export type SettingsModalTab = 'graphics' | 'rider';

interface AdvancedGraphicsModalProps {
  graphicsQuality: GraphicsQuality;
  advancedGraphics: AdvancedGraphicsSettings;
  riderProfile: RiderProfileSettings;
  initialTab?: SettingsModalTab;
  onChangeGraphics: (quality: GraphicsQuality) => void;
  onChangeAdvancedGraphics: (patch: Partial<AdvancedGraphicsSettings>) => void;
  onChangeRiderProfile: (patch: Partial<RiderProfileSettings>) => void;
  onResetRiderProfile?: () => void;
  onClose: () => void;
}

const QUALITY_LABELS: Record<GraphicsQuality, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const AdvancedGraphicsModal: React.FC<AdvancedGraphicsModalProps> = ({
  graphicsQuality,
  advancedGraphics,
  riderProfile,
  initialTab = 'graphics',
  onChangeGraphics,
  onChangeAdvancedGraphics,
  onChangeRiderProfile,
  onResetRiderProfile,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsModalTab>(initialTab);

  return (
    <div
      data-testid="advanced-graphics-modal"
      className="fixed inset-0 z-40 pointer-events-none flex items-start justify-end p-4 sm:p-6"
    >
      <div
        className="pointer-events-auto w-[min(430px,94vw)] max-h-[calc(100vh-2.5rem)] overflow-y-auto rounded-2xl bg-[rgba(20,30,24,0.96)] border border-[rgba(246,243,232,0.18)] text-[#f6f3e8] p-5 shadow-[0_20px_56px_rgba(6,12,9,0.68)]"
        role="dialog"
        aria-modal="false"
        aria-label="Settings"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-tight">
              Settings
            </h2>
            <p className="text-xs text-[#b7c5ba] mt-0.5">
              Graphics &amp; Rider Profile · Press 2 or Esc to close
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onClose();
            }}
            aria-label="Close Settings"
            className="w-8 h-8 rounded-lg bg-[rgba(246,243,232,0.1)] hover:bg-[rgba(246,243,232,0.18)] text-[#f6f3e8] flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Settings Category Tabs: Graphics | Rider Profile */}
        <div
          role="tablist"
          aria-label="Settings categories"
          className="mt-3.5 mb-3.5 grid grid-cols-2 gap-1 rounded-xl bg-[#111b15] p-1 border border-[rgba(246,243,232,0.12)]"
        >
          <button
            type="button"
            role="tab"
            id="settings-tab-graphics"
            data-testid="settings-tab-graphics"
            aria-selected={activeTab === 'graphics'}
            aria-controls="settings-tabpanel-graphics"
            onClick={(e) => {
              e.currentTarget.blur();
              setActiveTab('graphics');
            }}
            className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'graphics'
                ? 'bg-[#e9b44c] text-[#16221b]'
                : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
            }`}
          >
            Graphics
          </button>
          <button
            type="button"
            role="tab"
            id="settings-tab-rider"
            data-testid="settings-tab-rider"
            aria-selected={activeTab === 'rider'}
            aria-controls="settings-tabpanel-rider"
            onClick={(e) => {
              e.currentTarget.blur();
              setActiveTab('rider');
            }}
            className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'rider'
                ? 'bg-[#e9b44c] text-[#16221b]'
                : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
            }`}
          >
            Rider Profile
          </button>
        </div>

        {activeTab === 'graphics' ? (
          <div
            id="settings-tabpanel-graphics"
            role="tabpanel"
            aria-labelledby="settings-tab-graphics"
          >
            {/* Graphics Quality Preset */}
            <div className="mb-3 pb-3 border-b border-[rgba(246,243,232,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-[#b7c5ba]">
                  QUALITY PRESET
                </span>
                <div className="flex items-center gap-1" role="group" aria-label="Graphics Quality">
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
                            : 'bg-[rgba(246,243,232,0.08)] text-[#d9e2db] hover:bg-[rgba(246,243,232,0.16)]'
                        }`}
                      >
                        {QUALITY_LABELS[preset]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <AdvancedGraphicsPanel
              idPrefix="quick-adv-gfx"
              advancedGraphics={advancedGraphics}
              onChangeAdvancedGraphics={onChangeAdvancedGraphics}
              compact
            />
          </div>
        ) : (
          <div
            id="settings-tabpanel-rider"
            role="tabpanel"
            aria-labelledby="settings-tab-rider"
          >
            <RiderProfilePanel
              idPrefix="quick-rider-profile"
              riderProfile={riderProfile}
              onChangeRiderProfile={onChangeRiderProfile}
              onResetRiderProfile={onResetRiderProfile}
              compact
            />
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-[#e9b44c] hover:bg-[#f0c264] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
