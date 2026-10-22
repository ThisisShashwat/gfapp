// Game registry: every server/games/*.js except this file. Ids starting with '_' are hidden from players.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REQUIRED = ['create', 'view', 'act', 'result'];

function isGame(game) {
  return typeof game?.id === 'string' && REQUIRED.every((fn) => typeof game[fn] === 'function');
}

async function loadOne(dir, file) {
  try {
    const { default: game } = await import(pathToFileURL(join(dir, file)).href);
    if (isGame(game)) return game;
    console.error(`Skipping games/${file}: not a game module`);
  } catch (err) {
    console.error(`Skipping games/${file}: ${err.message}`);
  }
  return null;
}

export async function loadGames(dir = HERE) {
  const files = readdirSync(dir).filter((file) => file.endsWith('.js') && file !== 'index.js').sort();
  const games = {};
  for (const file of files) {
    const game = await loadOne(dir, file);
    if (game) games[game.id] = game;
  }
  return games;
}

export function isPlayable(id) {
  return typeof id === 'string' && !id.startsWith('_');
}

export function hasGame(games, id) {
  return typeof id === 'string' && Object.hasOwn(games, id);
}

export function playableGames(games) {
  return Object.values(games)
    .filter((game) => isPlayable(game.id))
    .map(({ id, title, tagline }) => ({ id, title, tagline }));
}
