import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed top-9 sm:top-10 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex items-center gap-2 rounded-xl bg-[rgba(24,36,29,0.94)] border border-[rgba(233,180,76,0.55)] px-3.5 py-1.5 text-xs font-semibold text-[#f6f3e8] shadow-[0_8px_22px_rgba(8,14,10,0.45)]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#e9b44c] shrink-0" aria-hidden="true" />
      <span>Offline Mode — Playing from local cache</span>
    </div>
  );
};
