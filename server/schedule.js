// Night cards for the 7-night season, plus Quick Match and sudden-death blocks.
// Each night: 5 blocks, roughly 45 to 60 minutes, always closing on Know Me.
// What `rounds` means is per game, see docs/contracts.md.

export const SEASON_NIGHTS = 7;
export const FINALE_NIGHT = 7;
export const HEATS = [1, 2, 3, 4];
export const DEFAULT_HEAT = 3;
export const SUDDEN_DEATH = { game: 'quickdraw', rounds: 3 };

const block = (game, rounds, heat) => ({ game, rounds, heat });

const NIGHTS = [
  [block('knowme', 5, 1), block('trivia', 8, 1), block('ttol', 2, 2), block('quickdraw', 5, 2), block('knowme', 6, 3)],
  [block('secretword', 1, 1), block('knowme', 5, 2), block('trivia', 8, 2), block('quickdraw', 5, 3), block('knowme', 6, 3)],
  [block('ttol', 2, 2), block('quickdraw', 5, 2), block('knowme', 5, 3), block('secretword', 1, 3), block('knowme', 6, 4)],
  [block('trivia', 8, 2), block('knowme', 5, 3), block('ttol', 2, 3), block('quickdraw', 5, 3), block('knowme', 6, 4)],
  [block('quickdraw', 5, 2), block('secretword', 1, 3), block('knowme', 5, 3), block('trivia', 8, 4), block('knowme', 6, 4)],
  [block('knowme', 5, 3), block('ttol', 2, 3), block('trivia', 8, 3), block('secretword', 1, 4), block('knowme', 6, 4)],
  [block('quickdraw', 5, 4), block('knowme', 5, 4), block('ttol', 2, 4), block('secretword', 1, 4), block('knowme', 7, 4)],
];

export function nightCard(night) {
  const index = Math.min(Math.max(Math.trunc(night) || 1, 1), SEASON_NIGHTS) - 1;
  return NIGHTS[index].map((entry) => ({ ...entry }));
}

export function quickCard(game, heat) {
  return [block(game.id, game.defaultRounds, heat)];
}

export function suddenDeathCard(game, heat) {
  return { ...block(game, SUDDEN_DEATH.rounds, heat), suddenDeath: true };
}

export function peakHeat(card) {
  return Math.max(...card.map((entry) => entry.heat));
}
