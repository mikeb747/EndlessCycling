import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'title' | 'pause';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'title',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Suppress button when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === 'pause'
      ? 'w-full py-1.5 rounded-xl bg-[#203229] hover:bg-[#2a4236] text-[#e9b44c] font-semibold text-xs sm:text-sm border border-[rgba(233,180,76,0.38)] flex items-center justify-center gap-2 cursor-pointer transition-colors'
      : 'px-3.5 py-1.5 rounded-xl bg-[rgba(24,36,29,0.92)] hover:bg-[rgba(34,51,41,0.96)] text-[#e9b44c] font-semibold text-xs tracking-wide border border-[rgba(233,180,76,0.45)] shadow-[0_6px_18px_rgba(10,18,14,0.35)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e9b44c]';

  // Chromium / Android / Desktop native install flow
  if (isInstallable) {
    return (
      <button
        type="button"
        data-testid="pwa-install-button"
        onClick={(e) => {
          e.currentTarget.blur();
          void install();
        }}
        className={buttonClass}
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow (WebKit does not support beforeinstallprompt)
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          data-testid="pwa-install-ios-button"
          onClick={(e) => {
            e.currentTarget.blur();
            setShowIOSGuide(true);
          }}
          className={buttonClass}
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(10,16,12,0.65)] p-4 pointer-events-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#18241d] border border-[rgba(246,243,232,0.22)] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.6)] text-left text-[#f6f3e8]">
              <h3
                id="ios-install-title"
                className="font-display text-lg font-bold text-[#f6f3e8]"
              >
                Install Dales Drive on iOS
              </h3>
              <ol className="mt-2.5 space-y-1.5 text-sm text-[#c9d6cc] list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#f6f3e8]">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#f6f3e8]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#f6f3e8]">Add</strong> to launch full-screen anytime, even offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#e9b44c] hover:bg-[#f0c05e] py-2 text-sm font-semibold text-[#16221b] cursor-pointer transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
