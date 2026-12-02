import React, { useEffect, useRef, useState } from 'react';
import {
  getInitialLetterboxState,
  LETTERBOX_REVEAL_DURATION_MS,
  transitionLetterboxState,
  type LetterboxState,
} from '../game/letterbox';
import type { GamePhase } from '../game/types';

interface CinemaLetterboxProps {
  phase: GamePhase;
}

/**
 * Movie-style horizontal widescreen letterbox bars (top & bottom ONLY — zero side borders).
 * Displayed on the title screen; on Start Ride, the top bar glides upward and the bottom bar
 * glides downward over 2 seconds to reveal the full widescreen 3D world.
 */
export const CinemaLetterbox: React.FC<CinemaLetterboxProps> = ({ phase }) => {
  const prevPhaseRef = useRef<GamePhase>(phase);
  const [state, setState] = useState<LetterboxState>(() => getInitialLetterboxState(phase));
  // Tracks whether CSS transform has been toggled to the off-screen target on the frame after 'opening'
  const [slidingOut, setSlidingOut] = useState(false);

  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    const nextState = transitionLetterboxState(prevPhase, phase, state);
    if (nextState !== state) {
      setState(nextState);
    }
  }, [phase, state]);

  useEffect(() => {
    if (state === 'closed') {
      setSlidingOut(false);
      return;
    }
    if (state !== 'opening') {
      return;
    }

    // Wait one animation frame so the browser commits the closed starting transform before sliding out
    let rafId1 = 0;
    let rafId2 = 0;
    rafId1 = window.requestAnimationFrame(() => {
      rafId2 = window.requestAnimationFrame(() => {
        setSlidingOut(true);
      });
    });

    const doneTimer = window.setTimeout(() => {
      setState('open');
      setSlidingOut(false);
    }, LETTERBOX_REVEAL_DURATION_MS + 80);

    return () => {
      window.cancelAnimationFrame(rafId1);
      window.cancelAnimationFrame(rafId2);
      window.clearTimeout(doneTimer);
    };
  }, [state]);

  if (state === 'open') {
    return null;
  }

  const transitionValue =
    state === 'opening'
      ? `transform ${LETTERBOX_REVEAL_DURATION_MS}ms cubic-bezier(0.45, 0.05, 0.35, 1)`
      : 'none';

  return (
    <div
      data-testid="cinema-letterbox"
      data-state={state}
      aria-hidden="true"
      className="fixed inset-0 z-[18] pointer-events-none overflow-hidden"
    >
      {/* Top movie letterbox bar — slides up off-screen over 2 seconds on Start Ride */}
      <div
        data-testid="letterbox-top"
        className="fixed top-0 left-0 right-0 h-[56px] sm:h-[72px] bg-black will-change-transform"
        style={{
          transition: transitionValue,
          transform: slidingOut ? 'translate3d(0, -105%, 0)' : 'translate3d(0, 0, 0)',
        }}
      />

      {/* Bottom movie letterbox bar — slides down off-screen over 2 seconds on Start Ride */}
      <div
        data-testid="letterbox-bottom"
        className="fixed bottom-0 left-0 right-0 h-[56px] sm:h-[72px] bg-black will-change-transform"
        style={{
          transition: transitionValue,
          transform: slidingOut ? 'translate3d(0, 105%, 0)' : 'translate3d(0, 0, 0)',
        }}
      />
    </div>
  );
};
