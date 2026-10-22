// Season bookkeeping: totals, nightly wins, champion, used content.
import { SEASON_NIGHTS } from './schedule.js';

export function freshSeason(number) {
  return { number, nights: [], usedContent: {}, usedForfeits: [], prize: null };
}

export function seasonTotals(season) {
  const totals = { a: 0, b: 0 };
  for (const { points } of season.nights) {
    totals.a += points.a;
    totals.b += points.b;
  }
  return totals;
}

export function seasonWins(season) {
  const wins = { a: 0, b: 0 };
  for (const { winner } of season.nights) wins[winner] += 1;
  return wins;
}

// Season totals decide, nightly wins break a points tie, null only on a perfect tie.
export function champion(totals, wins) {
  if (totals.a !== totals.b) return totals.a > totals.b ? 'a' : 'b';
  if (wins.a !== wins.b) return wins.a > wins.b ? 'a' : 'b';
  return null;
}

export function seasonView(season) {
  return {
    number: season.number,
    nextNight: Math.min(season.nights.length + 1, SEASON_NIGHTS),
    nights: structuredClone(season.nights),
    totals: seasonTotals(season),
    wins: seasonWins(season),
  };
}

export function seasonSummary(season) {
  const totals = seasonTotals(season);
  const wins = seasonWins(season);
  return { champion: champion(totals, wins), totals, wins, prize: season.prize ? { ...season.prize } : null };
}

export function recordUsed(season, gameId, ids) {
  const list = (season.usedContent[gameId] ??= []);
  for (const id of ids) if (!list.includes(id)) list.push(id);
}
