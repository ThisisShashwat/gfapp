// Phone hardware: vibration (respecting the player's toggle) and the screen wake lock.

import { vibrationOn } from './storage.js';

export function buzz(pattern = 30) {
  if (!vibrationOn() || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some browsers throw without a user gesture. Silence is fine.
  }
}

let wantAwake = false;
let lock = null;
let requesting = false;

async function acquire() {
  if (lock || requesting || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  requesting = true;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
    if (!wantAwake) release();
  } catch {
    lock = null;
  } finally {
    requesting = false;
  }
}

function release() {
  const current = lock;
  lock = null;
  current?.release().catch(() => {});
}

export function keepAwake(on) {
  if (on === wantAwake && (!on || lock)) return;
  wantAwake = on;
  if (on) acquire();
  else release();
}

document.addEventListener('visibilitychange', () => {
  if (wantAwake && document.visibilityState === 'visible') acquire();
});
