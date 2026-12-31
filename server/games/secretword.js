// Secret Word Duel: pick the word your partner has to crack, then race to crack theirs first.
//
// `rounds` = how many words each player cracks. After the block intro, every round runs:
// 1. set (75 s): each player picks the 5-letter word the OTHER must crack.
//    { type: 'set', word } takes any 5 letters a-z, even outside the dictionary (the client warns).
//    { type: 'random' } draws from content answers, { type: 'random', spicy: true } from content spicy.
//    A player may change their word until both are locked in. Timeout = a random answer.
// 2. race (300 s): both guess the other's word at the same time, 6 guesses each, Wordle feedback
//    (greens first, then yellows by remaining letter counts). A guess must be a dictionary word or
//    the exact secret. Ends when both boards are solved or failed, or at the deadline (unsolved = failed).
// 3. reveal (both tap Next, or 25 s): both words and both full boards.
// Scoring per word: solved in k guesses = 7 - k, +2 to whoever cracked it first, 0 for a fail,
// and the setter gets +1 when the guesser fails.
// Hidden until reveal: the word you must crack, how it was picked, and the letters of the
// opponent's guesses. Their progress is shown as colour rows only.

import words from 'an-array-of-english-words' with { type: 'json' };
import { makeRng, pick } from '../lib/rng.js';

const INTRO_MS = 30_000;
const SET_MS = 75_000;
const RACE_MS = 300_000;
const REVEAL_MS = 25_000;
const MAX_GUESSES = 6;
const LENGTH = 5;
const FIRST_BONUS = 2;
const STUMP_BONUS = 1;
const WORD = /^[a-z]{5}$/;
const SEATS = ['a', 'b'];
const OTHER = { a: 'b', b: 'a' };

const FIVES = words.filter((w) => WORD.test(w));
const DICTIONARY = new Set(FIVES);

// Wordle marks: g = right spot, y = in the word, x = not in it (or no copies left).
export function markGuess(guess, secret) {
  const marks = Array(LENGTH).fill('x');
  const left = {};
  for (let i = 0; i < LENGTH; i++) {
    if (guess[i] === secret[i]) marks[i] = 'g';
    else left[secret[i]] = (left[secret[i]] ?? 0) + 1;
  }
  for (let i = 0; i < LENGTH; i++) {
    if (marks[i] === 'g' || !left[guess[i]]) continue;
    marks[i] = 'y';
    left[guess[i]] -= 1;
  }
  return marks.join('');
}

function cleanWords(list) {
  if (!Array.isArray(list)) return [];
  const lower = list.filter((w) => typeof w === 'string').map((w) => w.trim().toLowerCase());
  return [...new Set(lower.filter((w) => WORD.test(w)))];
}

function normalize(word) {
  return typeof word === 'string' && word.length <= 32 ? word.trim().toLowerCase() : null;
}

function isWord(state, word) {
  return DICTIONARY.has(word) || state.extras.includes(word);
}

function noOne() {
  return { a: false, b: false };
}

function newBoard() {
  return { rows: [], solved: false, failed: false, place: null };
}

function isDone(board) {
  return board.solved || board.failed;
}

function takenWords(state) {
  const past = state.history.flatMap((h) => [h.words.a, h.words.b]);
  const current = SEATS.map((s) => state.secrets[s]?.word).filter(Boolean);
  return [...past, ...current];
}

// Random pick: unused this season first, then anything not already in play, then anything.
function draw(state, kind) {
  const preferred = kind === 'spicy' && state.pool.spicy.length > 0 ? state.pool.spicy : state.pool.answers;
  const pool = preferred.length > 0 ? preferred : FIVES;
  const taken = takenWords(state);
  const open = pool.filter((w) => !taken.includes(w));
  const fresh = open.filter((w) => !state.avoid.includes(w));
  const choices = [fresh, open, pool].find((list) => list.length > 0);
  const rng = makeRng(state.seed + state.draws);
  state.draws += 1;
  return pick(choices, rng);
}

function lock(state, seat, word, source) {
  state.secrets[seat] = { word, source, inDict: isWord(state, word) };
}

// Phase transitions

function startSet(state, now) {
  state.phase = 'set';
  state.ready = noOne();
  state.secrets = { a: null, b: null };
  state.boards = { a: newBoard(), b: newBoard() };
  state.solves = 0;
  state.deadline = now + SET_MS;
  return state;
}

function startRace(state, now) {
  for (const seat of SEATS) {
    if (!state.secrets[seat]) lock(state, seat, draw(state, 'answers'), 'auto');
  }
  state.phase = 'race';
  state.deadline = now + RACE_MS;
  return state;
}

function awardsFor(state) {
  const awards = { a: [], b: [] };
  for (const seat of SEATS) {
    const board = state.boards[seat];
    if (board.solved) {
      const guesses = board.rows.length;
      awards[seat].push({ kind: 'solve', guesses, pts: 7 - guesses });
      if (board.place === 1) awards[seat].push({ kind: 'first', pts: FIRST_BONUS });
    } else {
      awards[OTHER[seat]].push({ kind: 'stump', pts: STUMP_BONUS });
    }
  }
  return awards;
}

function total(list) {
  return list.reduce((sum, award) => sum + award.pts, 0);
}

function summarize(board) {
  return { solved: board.solved, guesses: board.rows.length, place: board.place };
}

function endRace(state, now) {
  for (const seat of SEATS) {
    if (!isDone(state.boards[seat])) state.boards[seat].failed = true;
  }
  const awards = awardsFor(state);
  state.history.push({
    round: state.round,
    words: { a: state.secrets.a.word, b: state.secrets.b.word },
    sources: { a: state.secrets.a.source, b: state.secrets.b.source },
    results: { a: summarize(state.boards.a), b: summarize(state.boards.b) },
    awards,
  });
  for (const seat of SEATS) state.score[seat] += total(awards[seat]);
  state.phase = 'reveal';
  state.ready = noOne();
  state.deadline = now + REVEAL_MS;
  return state;
}

function afterReveal(state, now) {
  if (state.round >= state.rounds) {
    state.phase = 'done';
    state.finished = true;
    state.deadline = null;
    return state;
  }
  state.round += 1;
  return startSet(state, now);
}

const TIMEOUTS = {
  intro: startSet,
  set: startRace,
  race: endRace,
  reveal: afterReveal,
};

// Actions

function markReady(state, seat, now, advance) {
  state.ready[seat] = true;
  return state.ready.a && state.ready.b ? advance(state, now) : state;
}

function onReady(state, seat, action, now) {
  return markReady(state, seat, now, startSet);
}

function onNext(state, seat, action, now) {
  return markReady(state, seat, now, afterReveal);
}

function lockAndMaybeRace(state, seat, word, source, now) {
  lock(state, seat, word, source);
  return state.secrets.a && state.secrets.b ? startRace(state, now) : state;
}

function onSet(state, seat, action, now) {
  const word = normalize(action.word);
  if (!word || !WORD.test(word)) return { error: 'Pick exactly 5 letters, a to z' };
  return lockAndMaybeRace(state, seat, word, 'custom', now);
}

function onRandom(state, seat, action, now) {
  const spicy = action.spicy === true;
  const word = draw(state, spicy ? 'spicy' : 'answers');
  return lockAndMaybeRace(state, seat, word, spicy ? 'spicy' : 'random', now);
}

function guessError(state, board, word, secret) {
  if (isDone(board)) return 'Your board is finished';
  if (!word || !WORD.test(word)) return 'Five letters, a to z';
  if (word !== secret && !isWord(state, word)) return 'Not in the word list';
  if (board.rows.some((row) => row.word === word)) return 'Already tried that';
  return null;
}

function onGuess(state, seat, action, now) {
  const board = state.boards[seat];
  const secret = state.secrets[OTHER[seat]].word;
  const word = normalize(action.word);
  const error = guessError(state, board, word, secret);
  if (error) return { error };
  board.rows.push({ word, marks: markGuess(word, secret) });
  if (word === secret) {
    board.solved = true;
    state.solves += 1;
    board.place = state.solves;
  } else if (board.rows.length >= MAX_GUESSES) {
    board.failed = true;
  }
  return isDone(state.boards.a) && isDone(state.boards.b) ? endRace(state, now) : state;
}

const HANDLERS = {
  intro: { ready: onReady },
  set: { set: onSet, random: onRandom },
  race: { guess: onGuess },
  reveal: { next: onNext },
};

function handlerFor(phase, type) {
  const table = HANDLERS[phase];
  return table && typeof type === 'string' && Object.hasOwn(table, type) ? table[type] : null;
}

// Views

function ownBoard(board) {
  const rows = board.rows.map(({ word, marks }) => ({ word, marks }));
  return { rows, solved: board.solved, failed: board.failed, place: board.place };
}

function maskedBoard(board) {
  const rows = board.rows.map(({ marks }) => ({ marks }));
  return { rows, solved: board.solved, failed: board.failed, place: board.place };
}

function revealView(state) {
  const last = state.history.at(-1);
  return {
    words: { ...last.words },
    sources: { ...last.sources },
    awards: { a: last.awards.a.map((x) => ({ ...x })), b: last.awards.b.map((x) => ({ ...x })) },
    gained: { a: total(last.awards.a), b: total(last.awards.b) },
  };
}

// Highlights

function countBy(items, key) {
  const counts = { a: 0, b: 0 };
  for (const item of items) counts[item[key]] += 1;
  return counts;
}

function bestLine(names, best) {
  const tries = best.guesses === 1 ? 'one guess' : `${best.guesses} guesses`;
  return `${names[best.seat]} cracked ${names[OTHER[best.seat]]}'s word in ${tries}`;
}

function firstLine(state, results) {
  const firsts = countBy(results.filter((r) => r.place === 1), 'seat');
  if (state.rounds === 1) {
    const both = results.every((r) => r.solved);
    const winner = SEATS.find((s) => firsts[s] > 0);
    return both && winner ? `${state.names[winner]} cracked it before ${state.names[OTHER[winner]]} did` : null;
  }
  const leader = SEATS.find((s) => firsts[s] > firsts[OTHER[s]]);
  return leader ? `${state.names[leader]} cracked first ${firsts[leader]} of ${state.rounds} times` : null;
}

function stumpLines(names, results) {
  const fails = countBy(results.filter((r) => !r.solved), 'seat');
  return SEATS.filter((s) => fails[s] > 0).map((s) => {
    const times = fails[s] > 1 ? ` ${fails[s]} times` : '';
    return `${names[OTHER[s]]}'s word stumped ${names[s]}${times}`;
  });
}

function highlights(state) {
  const results = state.history.flatMap((h) => SEATS.map((seat) => ({ seat, ...h.results[seat] })));
  const solved = results.filter((r) => r.solved).sort((x, y) => x.guesses - y.guesses);
  if (solved.length === 0) return ['Nobody cracked a single word. Ruthless setters.'];
  const lines = [bestLine(state.names, solved[0]), firstLine(state, results), ...stumpLines(state.names, results)];
  return lines.filter(Boolean).slice(0, 3);
}

export default {
  id: 'secretword',
  title: 'Secret Word',
  tagline: 'Pick their word. Crack yours first.',
  contentFile: 'secretword.json',
  defaultRounds: 1,

  create({ names, content, used = [], rng, rounds = 1, now }) {
    const answers = cleanWords(content?.answers);
    const spicy = cleanWords(content?.spicy);
    const all = [...answers, ...spicy];
    return {
      phase: 'intro',
      round: 1,
      rounds: Math.max(1, Math.floor(rounds) || 1),
      deadline: now + INTRO_MS,
      names: { a: names?.a ?? 'A', b: names?.b ?? 'B' },
      seed: Math.floor(rng() * 2 ** 32),
      draws: 0,
      pool: { answers, spicy },
      avoid: Array.isArray(used) ? all.filter((w) => used.includes(w)) : [],
      extras: all.filter((w) => !DICTIONARY.has(w)),
      ready: noOne(),
      secrets: { a: null, b: null },
      boards: { a: newBoard(), b: newBoard() },
      solves: 0,
      score: { a: 0, b: 0 },
      history: [],
      finished: false,
    };
  },

  view(state, seat) {
    const open = state.phase === 'reveal' || state.phase === 'done';
    const other = OTHER[seat];
    const mine = state.secrets[seat];
    return {
      phase: state.phase,
      deadline: state.deadline,
      round: state.round,
      rounds: state.rounds,
      maxGuesses: MAX_GUESSES,
      score: { ...state.score },
      ready: { ...state.ready },
      locked: { a: Boolean(state.secrets.a), b: Boolean(state.secrets.b) },
      mine: mine ? { ...mine } : null,
      board: ownBoard(state.boards[seat]),
      theirs: open ? ownBoard(state.boards[other]) : maskedBoard(state.boards[other]),
      reveal: open && state.history.length > 0 ? revealView(state) : null,
    };
  },

  act(state, seat, action, now) {
    if (!SEATS.includes(seat)) return { error: 'Unknown seat' };
    if (!action || typeof action !== 'object') return { error: 'Unknown action' };
    const handler = handlerFor(state.phase, action.type);
    if (!handler) return { error: 'Not now' };
    if (state.deadline !== null && now >= state.deadline) return { error: 'Time is up' };
    return handler(state, seat, action, now);
  },

  tick(state, now) {
    if (state.deadline === null || now < state.deadline) return state;
    const timeout = TIMEOUTS[state.phase];
    return timeout ? timeout(state, now) : state;
  },

  result(state) {
    if (!state.finished) return null;
    const used = [...new Set(state.history.flatMap((h) => [h.words.a, h.words.b]))];
    return { points: { ...state.score }, used, highlights: highlights(state) };
  },
};
