import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInitialLetterboxState,
  LETTERBOX_REVEAL_DURATION_MS,
  transitionLetterboxState,
} from './letterbox';

test('cinema letterbox uses a 2-second reveal duration and transitions cleanly across phases', () => {
  assert.equal(LETTERBOX_REVEAL_DURATION_MS, 2000);

  // Starting on title screen shows closed top/bottom bars; autostarting skips bars
  assert.equal(getInitialLetterboxState('title'), 'closed');
  assert.equal(getInitialLetterboxState('playing'), 'open');

  // Clicking Start Ride transitions title -> playing into 'opening'
  const opening = transitionLetterboxState('title', 'playing', 'closed');
  assert.equal(opening, 'opening');

  // Pausing during gameplay does not re-close bars
  assert.equal(transitionLetterboxState('playing', 'paused', 'open'), 'open');
  assert.equal(transitionLetterboxState('playing', 'paused', 'opening'), 'opening');

  // Returning to Title screen brings cinema bars back cleanly
  assert.equal(transitionLetterboxState('paused', 'title', 'open'), 'closed');
});
