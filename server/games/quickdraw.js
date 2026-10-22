// Quick Draw (id quickdraw): a pure speed duel, also the night's sudden-death tiebreaker.
//
// Rules
// - rounds = best of N draws. The block ends the moment someone has won floor(N / 2) + 1 draws
//   (sudden death uses rounds 3, so first to 2). Scoring: +2 points per draw won, nothing else.
// - A draw nobody wins (timeout, or both locked out) does not count and a new draw is played,
//   so the block always ends with a winner.
// - Each draw is one of three kinds, chosen with the seeded rng so two draws in a row differ:
//   signal  'wait' for a hidden random 1.5 to 5 s, then 'go' for 3 s. First tap in 'go' wins.
//           A tap during 'wait' is a false start and hands the draw to the opponent.
//   oddone  'wait' 1.5 s, then 'go' for 8 s: a 4x4 grid of one emoji with a single look-alike.
//           First correct pick wins. A wrong pick locks that player out of the draw.
//   type    'wait' 1.5 s, then 'go' for 10 s: a short word appears. First exact match
//           (trimmed, case-insensitive) wins. Wrong attempts only cost time.
// - After each draw, 'reveal' for 2.5 s with the winner and reaction time, then auto-advance
//   (a speed game, so no Next button). In a signal reveal the loser may still tap once to see
//   how far behind they were.
//
// Phases: intro -> (wait -> go -> reveal) repeated -> done.
// Hidden from views: the signal wait deadline, the grid and the word before 'go', and the
// opponent's wrong pick. The only stored timestamp is state.deadline; the go moment is derived
// from it, so the platform's pause shift keeps reaction times honest.

import { makeRng, pick, shuffle } from '../lib/rng.js';

const SEATS = ['a', 'b'];
const KINDS = ['signal', 'oddone', 'type'];
const INTRO_MS = 30_000;
const READY_MS = 1_500;
const SIGNAL_MIN_MS = 1_500;
const SIGNAL_MAX_MS = 5_000;
const GO_MS = { signal: 3_000, oddone: 8_000, type: 10_000 };
const REVEAL_MS = 2_500;
const GRID = 16;
const POINTS_PER_DRAW = 2;
const MAX_TEXT = 40;

export const PAIRS = [
  ['😀', '😃'], ['🙂', '🙃'], ['😐', '😑'], ['😗', '😙'],
  ['😍', '🥰'], ['🙈', '🙊'], ['😺', '😸'], ['🐶', '🐺'],
  ['🌕', '🌝'], ['🍊', '🍑'], ['🍓', '🍒'], ['🌸', '🌺'],
  ['💖', '💗'], ['⭐', '🌟'], ['🕐', '🕑'], ['🌑', '🌚'],
];

export const WORDS = [
  'mango', 'pillow', 'cuddle', 'biryani', 'chai', 'galaxy', 'pickle', 'noodle', 'waffle', 'dimple',
  'giggle', 'snooze', 'blush', 'smirk', 'wink', 'jalebi', 'samosa', 'panda', 'bubble', 'honey',
  'cookie', 'crush', 'zombie', 'pyjama', 'velvet', 'cheeky', 'whisper', 'moonlit', 'sparkle', 'tickle',
];

function other(seat) {
  return seat === 'a' ? 'b' : 'a';
}

function leader(state) {
  return SEATS.find((s) => state.wins[s] >= state.need) ?? null;
}

function points(state) {
  return { a: state.wins.a * POINTS_PER_DRAW, b: state.wins.b * POINTS_PER_DRAW };
}

function drawRng(state) {
  return makeRng((state.seed + state.history.length * 0x9e3779b9) >>> 0);
}

function oddGrid(rng) {
  const [base, odd] = shuffle(pick(PAIRS, rng), rng);
  const index = Math.floor(rng() * GRID);
  return { cells: Array.from({ length: GRID }, (_, i) => (i === index ? odd : base)), odd: index };
}

function waitMs(kind, rng) {
  if (kind !== 'signal') return READY_MS;
  return SIGNAL_MIN_MS + Math.floor(rng() * (SIGNAL_MAX_MS - SIGNAL_MIN_MS + 1));
}

function startDraw(state, now) {
  const rng = drawRng(state);
  const kind = pick(KINDS.filter((k) => k !== state.cur?.kind), rng);
  const cur = { kind, picks: { a: null, b: null }, tries: { a: 0, b: 0 }, winner: null, reason: null, ms: null, late: null };
  if (kind === 'oddone') Object.assign(cur, oddGrid(rng));
  if (kind === 'type') cur.word = pick(WORDS, rng);
  state.cur = cur;
  state.phase = 'wait';
  state.deadline = now + waitMs(kind, rng);
  return state;
}

function startGo(state, now) {
  state.phase = 'go';
  state.deadline = now + GO_MS[state.cur.kind];
  return state;
}

function endDraw(state, winner, reason, now) {
  const { cur } = state;
  cur.winner = winner;
  cur.reason = reason;
  cur.ms = reason === 'first' ? now - (state.deadline - GO_MS[cur.kind]) : null;
  if (winner) state.wins[winner] += 1;
  state.history.push({ kind: cur.kind, winner, reason, ms: cur.ms });
  state.phase = 'reveal';
  state.deadline = now + REVEAL_MS;
  return state;
}

function afterReveal(state, now) {
  if (!leader(state)) return startDraw(state, now);
  state.phase = 'done';
  state.deadline = null;
  return state;
}

const ON_DEADLINE = {
  intro: startDraw,
  wait: startGo,
  go: (state, now) => endDraw(state, null, 'timeout', now),
  reveal: afterReveal,
};

function actReady(state, seat, _action, now) {
  if (state.phase !== 'intro') return { error: 'Not in the intro' };
  if (state.ready[seat]) return { error: 'Already ready' };
  state.ready[seat] = true;
  return state.ready.a && state.ready.b ? startDraw(state, now) : state;
}

function lateTap(state, seat, now) {
  const { cur } = state;
  if (cur.reason !== 'first' || cur.winner === seat || cur.late !== null) return { error: 'Too late' };
  cur.late = now - (state.deadline - REVEAL_MS) + cur.ms;
  return state;
}

function actTap(state, seat, _action, now) {
  const { phase, cur } = state;
  if (cur?.kind !== 'signal') return { error: 'Nothing to tap' };
  if (phase === 'wait') return endDraw(state, other(seat), 'false', now);
  if (phase === 'go') return endDraw(state, seat, 'first', now);
  if (phase === 'reveal') return lateTap(state, seat, now);
  return { error: 'Nothing to tap' };
}

function actPick(state, seat, action, now) {
  const { phase, cur } = state;
  if (phase !== 'go' || cur?.kind !== 'oddone') return { error: 'No grid right now' };
  const { cell } = action;
  if (!Number.isInteger(cell) || cell < 0 || cell >= GRID) return { error: 'Bad cell' };
  if (cur.picks[seat] !== null) return { error: 'Locked out' };
  cur.picks[seat] = cell;
  if (cell === cur.odd) return endDraw(state, seat, 'first', now);
  return cur.picks[other(seat)] !== null ? endDraw(state, null, 'locked', now) : state;
}

function actTyped(state, seat, action, now) {
  const { phase, cur } = state;
  if (phase !== 'go' || cur?.kind !== 'type') return { error: 'No word right now' };
  if (typeof action.text !== 'string' || action.text.length > MAX_TEXT) return { error: 'Bad text' };
  const text = action.text.trim().toLowerCase();
  if (!text) return { error: 'Type the word' };
  if (text === cur.word) return endDraw(state, seat, 'first', now);
  cur.tries[seat] += 1;
  return state;
}

const ACTIONS = { ready: actReady, tap: actTap, pick: actPick, typed: actTyped };

function lockedOut(cur, seat) {
  return cur.picks[seat] !== null && cur.picks[seat] !== cur.odd;
}

function outcomeView(cur) {
  const { winner, reason, ms, late } = cur;
  return { winner, reason, ms, late, odd: cur.kind === 'oddone' ? cur.odd : null };
}

function curView(state, seat) {
  const { phase, cur } = state;
  if (!cur) return { kind: null, grid: null, word: null, me: null, them: null, outcome: null };
  const shown = phase !== 'wait';
  const them = other(seat);
  return {
    kind: cur.kind,
    grid: cur.kind === 'oddone' && shown ? [...cur.cells] : null,
    word: cur.kind === 'type' && shown ? cur.word : null,
    me: { pick: cur.picks[seat], locked: lockedOut(cur, seat), tries: cur.tries[seat] },
    them: { locked: lockedOut(cur, them), tries: cur.tries[them] },
    outcome: phase === 'reveal' || phase === 'done' ? outcomeView(cur) : null,
  };
}

function fastest(history, kind) {
  return history
    .filter((d) => d.kind === kind && d.reason === 'first')
    .reduce((best, d) => (!best || d.ms < best.ms ? d : best), null);
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function speedLines(state) {
  const { names, history } = state;
  const signal = fastest(history, 'signal');
  const oddone = fastest(history, 'oddone');
  const type = fastest(history, 'type');
  return [
    signal && `${names[signal.winner]} reacted in ${signal.ms} ms`,
    oddone && `${names[oddone.winner]} spotted the odd one in ${seconds(oddone.ms)}`,
    type && `${names[type.winner]} typed it in ${seconds(type.ms)}`,
  ].filter(Boolean);
}

function falseStartLine(state) {
  const counts = { a: 0, b: 0 };
  for (const d of state.history) if (d.reason === 'false') counts[other(d.winner)] += 1;
  const worst = counts.a >= counts.b ? 'a' : 'b';
  if (!counts[worst]) return null;
  return `${state.names[worst]} jumped the gun${counts[worst] > 1 ? ` ${counts[worst]} times` : ''}`;
}

function highlights(state) {
  const champ = leader(state);
  const score = `${state.wins[champ]}-${state.wins[other(champ)]}`;
  const lines = [`${state.names[champ]} won Quick Draw ${score}`, ...speedLines(state)];
  const jumped = falseStartLine(state);
  if (jumped) lines.splice(2, 0, jumped);
  return lines.slice(0, 3);
}

export default {
  id: 'quickdraw',
  title: 'Quick Draw',
  tagline: 'Fastest thumb in the house.',
  contentFile: null,
  defaultRounds: 5,

  create({ names, rng, rounds = 5, now }) {
    const n = Number.isInteger(rounds) && rounds > 0 ? rounds : 5;
    return {
      phase: 'intro',
      deadline: now + INTRO_MS,
      rounds: n,
      need: Math.floor(n / 2) + 1,
      names: { a: names.a, b: names.b },
      seed: Math.floor(rng() * 2 ** 32),
      ready: { a: false, b: false },
      wins: { a: 0, b: 0 },
      history: [],
      cur: null,
    };
  },

  view(state, seat) {
    const { phase } = state;
    const hideDeadline = phase === 'wait' && state.cur.kind === 'signal';
    return {
      phase,
      deadline: hideDeadline ? null : state.deadline,
      rounds: state.rounds,
      need: state.need,
      draw: state.history.length + (phase === 'wait' || phase === 'go' ? 1 : 0),
      ready: { ...state.ready },
      wins: { ...state.wins },
      points: points(state),
      ...curView(state, seat),
      history: state.history.map(({ kind, winner, reason }) => ({ kind, winner, reason })),
      finished: phase === 'done',
    };
  },

  act(state, seat, action, now) {
    if (!SEATS.includes(seat)) return { error: 'Unknown seat' };
    if (!action || typeof action !== 'object') return { error: 'Bad action' };
    const handler = Object.hasOwn(ACTIONS, action.type) ? ACTIONS[action.type] : null;
    if (!handler) return { error: 'Unknown action' };
    if (state.phase === 'done') return { error: 'Quick Draw is over' };
    return handler(state, seat, action, now);
  },

  tick(state, now) {
    if (state.deadline === null || now < state.deadline) return state;
    return ON_DEADLINE[state.phase](state, now);
  },

  result(state) {
    if (state.phase !== 'done') return null;
    return { points: points(state), used: [], highlights: highlights(state) };
  },
};
