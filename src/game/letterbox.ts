import type { GamePhase } from './types';

export const LETTERBOX_REVEAL_DURATION_MS = 2000;

export type LetterboxState = 'closed' | 'opening' | 'open';

/**
 * Pure state transition logic for the title-screen cinema letterbox bars:
 * - On initial mount: 'closed' when starting on Title screen, 'open' if autostarting into gameplay.
 * - Leaving 'title' -> 'playing': enters 'opening' (top bar slides up, bottom bar slides down over 2000ms).
 * - Returning to 'title': immediately snaps back to 'closed'.
 */
export function getInitialLetterboxState(initialPhase: GamePhase): LetterboxState {
  return initialPhase === 'title' ? 'closed' : 'open';
}

export function transitionLetterboxState(
  prevPhase: GamePhase,
  nextPhase: GamePhase,
  currentState: LetterboxState
): LetterboxState {
  if (nextPhase === 'title') {
    return 'closed';
  }
  if (prevPhase === 'title') {
    return 'opening';
  }
  return currentState;
}
