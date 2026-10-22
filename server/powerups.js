// Power-up math. Order: double, then steal, with shield cancelling the opponent's steal. Finale doubling last.
import { SEATS, other } from './seats.js';

export const POWERUPS = ['double', 'steal', 'shield'];
export const STEAL_POINTS = 3;

export function applyPowerups(points, armed) {
  const out = { a: points.a, b: points.b };
  for (const seat of SEATS) if (armed[seat] === 'double') out[seat] *= 2;
  for (const seat of SEATS) {
    const foe = other(seat);
    if (armed[seat] !== 'steal' || armed[foe] === 'shield') continue;
    out[seat] += STEAL_POINTS;
    out[foe] -= STEAL_POINTS;
  }
  return out;
}

export function scoreBlock(points, armed, finale) {
  const out = applyPowerups(points, armed);
  return finale ? { a: out.a * 2, b: out.b * 2 } : out;
}
