// Two Truths One Lie.
// rounds = turns per player. Every turn both players get the same theme and secretly write three
// statements about themselves, marking one as the lie (phase 'write', 180 s, resubmit allowed until
// both are in). Then seat a's set goes to b: b sees the three statements in a shuffled order and
// picks the lie (phase 'guess', 90 s), then both see the answer (phase 'reveal', both tap Next or
// 25 s). Then the same for seat b's set, then the next turn.
// Scoring per set: the guesser catches the lie +3, otherwise the author fooled them +3. A guesser
// who runs out of time counts as fooled. A player who did not submit in time has their set skipped,
// no points either way.
// During guess and reveal both players see the same shuffled layout, so "the middle one" means the
// same card on both phones while they talk on the call.
// Hidden: the opponent's statements during write; the lie and the original order from the guesser;
// the guess from the author until the reveal (it only exists from the reveal on).

import { shuffle } from '../lib/rng.js';

const INTRO_MS = 30_000;
const WRITE_MS = 180_000;
const GUESS_MS = 90_000;
const REVEAL_MS = 25_000;
const POINTS = 3;
const MIN_LEN = 3;
const MAX_LEN = 140;
const MAX_ROUNDS = 6;
const SEATS = ['a', 'b'];
const INDEXES = [0, 1, 2];
const FALLBACK_THEME = { id: null, tier: 1, theme: 'Anything about you' };

const otherSeat = (seat) => (seat === 'a' ? 'b' : 'a');

function rankThemes(themes, heat, rng) {
  return shuffle(themes, rng).sort((x, y) => Math.abs(heat - x.tier) - Math.abs(heat - y.tier));
}

function pickThemes(content, used, heat, rounds, rng) {
  const all = (content?.themes ?? []).filter((t) => t && typeof t.theme === 'string' && Number.isInteger(t.tier));
  const allowed = all.filter((t) => t.tier <= heat);
  const pool = allowed.length ? allowed : all;
  const fresh = pool.filter((t) => !used.includes(t.id));
  const stale = pool.filter((t) => used.includes(t.id));
  const ordered = [...rankThemes(fresh, heat, rng), ...rankThemes(stale, heat, rng)];
  if (!ordered.length) ordered.push(FALLBACK_THEME);
  return Array.from({ length: rounds }, (_, i) => {
    const { id, theme } = ordered[i % ordered.length];
    return { id: id ?? null, theme };
  });
}

function clampRounds(rounds) {
  return Number.isInteger(rounds) ? Math.min(Math.max(rounds, 1), MAX_ROUNDS) : 2;
}

function parseSet({ statements, lie }) {
  if (!Array.isArray(statements) || statements.length !== 3) return { error: 'Write exactly three statements' };
  if (!statements.every((s) => typeof s === 'string')) return { error: 'Statements must be text' };
  const clean = statements.map((s) => s.replace(/\s+/g, ' ').trim());
  if (clean.some((s) => s.length < MIN_LEN || s.length > MAX_LEN)) {
    return { error: `Each statement needs ${MIN_LEN} to ${MAX_LEN} characters` };
  }
  if (new Set(clean.map((s) => s.toLowerCase())).size !== 3) return { error: 'All three statements must be different' };
  if (!INDEXES.includes(lie)) return { error: 'Mark one statement as the lie' };
  return { statements: clean, lie };
}

// Phase transitions

function finish(state) {
  Object.assign(state, { phase: 'done', author: null, guess: null, deadline: null, finished: true });
  return state;
}

function startWrite(state, now) {
  Object.assign(state, { phase: 'write', sets: { a: null, b: null }, author: null, guess: null });
  state.deadline = now + WRITE_MS;
  return state;
}

function nextTurn(state, now) {
  state.turn += 1;
  return state.turn < state.rounds ? startWrite(state, now) : finish(state);
}

function startGuess(state, from, now) {
  const author = SEATS.slice(from).find((seat) => state.sets[seat]);
  if (!author) return nextTurn(state, now);
  Object.assign(state, { phase: 'guess', author, guess: null, deadline: now + GUESS_MS });
  return state;
}

function closeWrite(state, now) {
  for (const seat of SEATS) if (!state.sets[seat]) state.skipped[seat] += 1;
  return startGuess(state, 0, now);
}

function currentOrder(state) {
  return state.orders[state.turn][state.author];
}

function reveal(state, index, now) {
  const { author } = state;
  const caught = index !== null && currentOrder(state)[index] === state.sets[author].lie;
  state.score[caught ? otherSeat(author) : author] += POINTS;
  state.log.push({ turn: state.turn, author, caught, timedOut: index === null });
  Object.assign(state, { phase: 'reveal', guess: index, ready: { a: false, b: false }, deadline: now + REVEAL_MS });
  return state;
}

function afterReveal(state, now) {
  return startGuess(state, SEATS.indexOf(state.author) + 1, now);
}

// Actions

function onReady(state, seat, action, now) {
  state.ready[seat] = true;
  return state.ready.a && state.ready.b ? startWrite(state, now) : state;
}

function onSubmit(state, seat, action, now) {
  const set = parseSet(action);
  if (set.error) return set;
  state.sets[seat] = set;
  return state.sets.a && state.sets.b ? startGuess(state, 0, now) : state;
}

function onGuess(state, seat, { index }, now) {
  if (seat === state.author) return { error: 'You cannot guess your own set' };
  if (!INDEXES.includes(index)) return { error: 'Pick one of the three statements' };
  return reveal(state, index, now);
}

function onNext(state, seat, action, now) {
  state.ready[seat] = true;
  return state.ready.a && state.ready.b ? afterReveal(state, now) : state;
}

const ACTIONS = {
  intro: { ready: onReady },
  write: { submit: onSubmit },
  guess: { guess: onGuess },
  reveal: { next: onNext },
};

const TIMEOUTS = {
  intro: startWrite,
  write: closeWrite,
  guess: (state, now) => reveal(state, null, now),
  reveal: afterReveal,
};

// Views

// The set being guessed, in the shuffled order both players see.
function shownSet(state) {
  const set = state.sets[state.author];
  const order = currentOrder(state);
  return { statements: order.map((i) => set.statements[i]), lie: order.indexOf(set.lie) };
}

function guessView(state, seat) {
  const { author } = state;
  const { statements, lie } = shownSet(state);
  if (seat === author) return { author, role: 'author', statements, lie };
  return { author, role: 'guesser', statements };
}

function revealView(state, seat) {
  const { author, guess } = state;
  const { caught, timedOut } = state.log.at(-1);
  const delta = { a: 0, b: 0 };
  delta[caught ? otherSeat(author) : author] = POINTS;
  const role = seat === author ? 'author' : 'guesser';
  return { author, role, ...shownSet(state), picked: guess, caught, timedOut, delta, ready: { ...state.ready } };
}

function tally(log) {
  const t = { a: { fooled: 0, caught: 0, guessed: 0, timeouts: 0 }, b: { fooled: 0, caught: 0, guessed: 0, timeouts: 0 } };
  for (const { author, caught, timedOut } of log) {
    const guesser = otherSeat(author);
    t[guesser].guessed += 1;
    if (caught) t[guesser].caught += 1;
    else t[author].fooled += 1;
    if (timedOut) t[guesser].timeouts += 1;
  }
  return t;
}

const PHASE_VIEWS = {
  intro: (state) => ({ ready: { ...state.ready } }),
  write: (state, seat) => ({ mine: state.sets[seat] ? { statements: [...state.sets[seat].statements], lie: state.sets[seat].lie } : null }),
  guess: guessView,
  reveal: revealView,
  done: (state) => ({ tally: tally(state.log) }),
};

function baseView(state) {
  const live = state.phase !== 'intro' && state.phase !== 'done';
  return {
    phase: state.phase,
    deadline: state.deadline,
    turn: Math.min(state.turn + 1, state.rounds),
    turns: state.rounds,
    theme: live ? state.themes[state.turn].theme : null,
    score: { ...state.score },
    submitted: { a: Boolean(state.sets.a), b: Boolean(state.sets.b) },
  };
}

// Highlights

function times(n) {
  return n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
}

function seatLines(state, t, seat) {
  const me = state.names[seat];
  const them = state.names[otherSeat(seat)];
  const lines = [];
  if (t[seat].guessed >= 2 && t[seat].caught === t[seat].guessed) lines.push(`${me} is a human lie detector`);
  if (t[seat].fooled >= 2) lines.push(`${me} fooled ${them} ${times(t[seat].fooled)}`);
  if (t[seat].timeouts) lines.push(`${me} froze on the clock and got played`);
  if (state.skipped[seat]) lines.push(`${me} forgot to lie ${times(state.skipped[seat])}. Suspicious.`);
  return lines;
}

function closingLine(state) {
  const { a, b } = state.score;
  if (!state.log.length) return 'Nobody told a single lie. Very suspicious.';
  if (a === b) return 'Dead even. Equally shady.';
  const [win, lose] = a > b ? ['a', 'b'] : ['b', 'a'];
  return `${state.names[win]} took it ${state.score[win]} to ${state.score[lose]}`;
}

function highlights(state) {
  const t = tally(state.log);
  const lines = [...seatLines(state, t, 'a'), ...seatLines(state, t, 'b')];
  return [...lines.slice(0, 2), closingLine(state)];
}

export default {
  id: 'ttol',
  title: 'Two Truths One Lie',
  tagline: 'Lie to their face. Get paid.',
  contentFile: 'ttol.json',
  defaultRounds: 2,

  create({ names, content, used, rng, heat = 2, rounds, now }) {
    const turns = clampRounds(rounds);
    const themes = pickThemes(content, used ?? [], heat, turns, rng);
    return {
      phase: 'intro',
      deadline: now + INTRO_MS,
      names: { a: names?.a || 'Player A', b: names?.b || 'Player B' },
      rounds: turns,
      themes,
      orders: themes.map(() => ({ a: shuffle(INDEXES, rng), b: shuffle(INDEXES, rng) })),
      turn: 0,
      ready: { a: false, b: false },
      sets: { a: null, b: null },
      author: null,
      guess: null,
      score: { a: 0, b: 0 },
      skipped: { a: 0, b: 0 },
      log: [],
      finished: false,
    };
  },

  view(state, seat) {
    return { ...baseView(state), ...PHASE_VIEWS[state.phase](state, seat) };
  },

  act(state, seat, action, now) {
    if (!SEATS.includes(seat)) return { error: 'Unknown seat' };
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') return { error: 'Bad action' };
    const table = ACTIONS[state.phase];
    if (!table || !Object.hasOwn(table, action.type)) return { error: 'Not allowed right now' };
    return table[action.type](state, seat, action, now);
  },

  tick(state, now) {
    if (state.deadline === null || now < state.deadline) return state;
    return TIMEOUTS[state.phase] ? TIMEOUTS[state.phase](state, now) : state;
  },

  result(state) {
    if (!state.finished) return null;
    const used = [...new Set(state.themes.map((t) => t.id).filter((id) => id !== null))];
    return { points: { ...state.score }, used, highlights: highlights(state) };
  },
};
