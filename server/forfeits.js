// Forfeit wheel and season prize picks. Pure functions over the forfeits.json pools.
import { pick } from './lib/rng.js';

function allowed(pool, maxTier) {
  return pool.filter((item) => Number.isInteger(item.tier) && item.tier <= maxTier);
}

// Closer to tonight's peak heat is more likely, lower tiers can still land.
function weightedPick(items, maxTier, rng) {
  const weight = (item) => 1 / (1 + maxTier - item.tier);
  let roll = rng() * items.reduce((sum, item) => sum + weight(item), 0);
  for (const item of items) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return items.at(-1);
}

export function canSpin(pool, maxTier) {
  return allowed(pool, maxTier).length > 0;
}

export function drawForfeit(pool, maxTier, used, rng, currentId = null) {
  const fits = allowed(pool, maxTier);
  const fresh = fits.filter((item) => !used.includes(item.id));
  const choices = fresh.length ? fresh : fits.filter((item) => item.id !== currentId);
  return choices.length ? weightedPick(choices, maxTier, rng) : null;
}

export function drawPrize(prizes, used, rng) {
  const fresh = prizes.filter((item) => !used.includes(item.id));
  const choices = fresh.length ? fresh : prizes;
  return choices.length ? pick(choices, rng) : null;
}

export function fillNames(text, winner, loser) {
  return String(text).replaceAll('{winner}', winner).replaceAll('{loser}', loser);
}
