import React from 'react';

interface FreeCamHudProps {
  mode?: 'freecam' | 'noclip';
  onExit: () => void;
}

export const FreeCamHud: React.FC<FreeCamHudProps> = ({ mode = 'freecam', onExit }) => {
  const isNoclip = mode === 'noclip';
  return (
    <div
      data-testid="free-cam-hud"
      data-camera-mode={mode}
      className="fixed top-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 rounded-xl bg-[rgba(20,30,24,0.9)] border border-[rgba(233,180,76,0.55)] px-4 py-2 text-[#f6f3e8] shadow-[0_10px_28px_rgba(6,12,9,0.55)]">
        <span className="text-xs font-bold tracking-wider text-[#e9b44c] whitespace-nowrap">
          {isNoclip ? 'NOCLIP' : 'FREE CAM'}
        </span>
        {isNoclip && (
          <span className="px-1.5 py-0.5 rounded bg-[rgba(126,226,136,0.16)] border border-[rgba(126,226,136,0.4)] text-[10px] font-bold tracking-wider uppercase text-[#7ee288] whitespace-nowrap">
            Game &amp; Details Frozen
          </span>
        )}
        <span className="text-[11px] font-medium text-[#d9e2db] whitespace-nowrap">
          WASD / Arrows Fly · Drag Look · Space/Q Up/Down · Shift Boost · Scroll Speed
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onExit();
          }}
          className="px-2.5 py-1 rounded-lg bg-[#e9b44c] hover:bg-[#f0c264] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]"
        >
          {isNoclip ? 'Exit (4)' : 'Exit (3)'}
        </button>
      </div>
    </div>
  );
};
