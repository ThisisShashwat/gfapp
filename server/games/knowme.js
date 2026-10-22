// Know Me: answer for yourself, guess your partner, bet on the guess.
//
// rounds = number of questions (default 6). Questions come from knowme.json: tier <= heat, unused
// this season first (reuse only when the pool runs dry), tiers heat and heat-1 favored, choice and
// number types mixed, then ordered by tier so the block warms up.
//
// Phases: 'intro' (both ready or 30 s), then for each question 'answer' (75 s) and 'reveal'
// (both tap next or 25 s), then 'done'.
// - answer: each player sends { type: 'submit', self, guess, wager } from one screen: their own
//   answer, a guess of the partner's answer, and a wager of 1, 2 or 3 (default 1). self and guess
//   are an option index for 'choice', an integer in min..max for 'number'. Resubmitting is allowed
//   until both are in; the reveal starts the moment both are in.
// - scoring per guess: right +wager, wrong -(wager - 1), so 1 is safe and 3 risks 2. A number guess
//   is right within tolerance, and an exact hit adds +1 on top.
// - timeout: a player with no submission scores 0 and the partner's guess about them is void (0).
// - hidden until reveal: the opponent's answer, guess and wager. The view only says submitted.

import { shuffle } from '../lib/rng.js';

const SEATS = ['a', 'b'];
const WAGERS = [1, 2, 3];
const LIMITS = { intro: 30_000, answer: 75_000, reveal: 25_000 };

const other = (seat) => (seat === 'a' ? 'b' : 'a');

function isQuestion(q) {
  if (!q || typeof q.id !== 'string' || typeof q.prompt !== 'string' || !Number.isInteger(q.tier)) return false;
  if (q.type === 'choice') {
    return Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 4
      && q.options.every((o) => typeof o === 'string');
  }
  if (q.type === 'number') {
    return Number.isInteger(q.min) && Number.isInteger(q.max) && q.min < q.max
      && Number.isFinite(q.tolerance) && q.tolerance >= 0;
  }
  return false;
}

function slim(q) {
  const { id, tier, type, prompt } = q;
  if (type === 'choice') return { id, tier, type, prompt, options: [...q.options] };
  return { id, tier, type, prompt, min: q.min, max: q.max, tolerance: q.tolerance };
}

function poolFor(content, heat) {
  const seen = new Set();
  return (content?.questions ?? []).filter((q) => {
    if (!isQuestion(q) || q.tier > heat || seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });
}

function ranked(questions, heat, rng) {
  const near = (q) => (q.tier === heat || q.tier === heat - 1 ? 0 : 1);
  return shuffle(questions, rng).sort((x, y) => near(x) - near(y));
}

// Takes from the ranked list but caps each type at about two thirds, so a block mixes both.
function mixTypes(order, count) {
  const cap = Math.max(1, Math.round((count * 2) / 3));
  const picked = [];
  const skipped = [];
  const perType = {};
  for (const q of order) {
    if (picked.length === count) break;
    if ((perType[q.type] ?? 0) >= cap) {
      skipped.push(q);
      continue;
    }
    perType[q.type] = (perType[q.type] ?? 0) + 1;
    picked.push(q);
  }
  return [...picked, ...skipped].slice(0, count);
}

function pickQuestions({ content, used = [], heat, rounds, rng }) {
  const pool = poolFor(content, heat);
  const usedIds = new Set(used);
  const fresh = pool.filter((q) => !usedIds.has(q.id));
  const stale = pool.filter((q) => usedIds.has(q.id));
  const picks = mixTypes(ranked(fresh, heat, rng), rounds);
  if (picks.length < rounds) picks.push(...mixTypes(ranked(stale, heat, rng), rounds - picks.length));
  return picks.sort((x, y) => x.tier - y.tier).map(slim);
}

function current(state) {
  return state.questions[state.index];
}

function finish(state) {
  state.phase = 'done';
  state.finished = true;
  state.deadline = null;
  return state;
}

function startQuestion(state, now) {
  if (state.index >= state.questions.length) return finish(state);
  state.phase = 'answer';
  state.subs = { a: null, b: null };
  state.next = { a: false, b: false };
  state.deadline = now + LIMITS.answer;
  return state;
}

function compare(q, guess, actual) {
  if (q.type === 'choice') return { right: guess === actual, exact: false };
  const off = Math.abs(guess - actual);
  return { right: off <= q.tolerance, exact: off === 0 };
}

function judge(q, subs, seat) {
  const mine = subs[seat];
  const theirs = subs[other(seat)];
  if (!mine) return { status: 'missed', exact: false, delta: 0 };
  if (!theirs) return { status: 'void', exact: false, delta: 0 };
  const { right, exact } = compare(q, mine.guess, theirs.self);
  if (!right) return { status: 'wrong', exact: false, delta: 1 - mine.wager };
  return { status: 'right', exact, delta: mine.wager + (exact ? 1 : 0) };
}

function reveal(state, now) {
  const q = current(state);
  const outcome = { a: judge(q, state.subs, 'a'), b: judge(q, state.subs, 'b') };
  for (const seat of SEATS) state.score[seat] += outcome[seat].delta;
  state.history.push({ id: q.id, subs: { ...state.subs }, outcome });
  state.phase = 'reveal';
  state.deadline = now + LIMITS.reveal;
  return state;
}

function advance(state, now) {
  state.index += 1;
  return startQuestion(state, now);
}

function isAnswer(q, value) {
  if (!Number.isInteger(value)) return false;
  return q.type === 'choice' ? value >= 0 && value < q.options.length : value >= q.min && value <= q.max;
}

function readSubmission(q, action) {
  const wager = action.wager ?? 1;
  if (!WAGERS.includes(wager)) return { error: 'Wager must be 1, 2 or 3' };
  if (!isAnswer(q, action.self)) return { error: 'Pick your own answer' };
  if (!isAnswer(q, action.guess)) return { error: 'Pick your guess' };
  return { self: action.self, guess: action.guess, wager };
}

function onReady(state, seat, action, now) {
  state.ready[seat] = true;
  return state.ready.a && state.ready.b ? startQuestion(state, now) : state;
}

function onSubmit(state, seat, action, now) {
  const sub = readSubmission(current(state), action);
  if (sub.error) return sub;
  state.subs[seat] = sub;
  return state.subs.a && state.subs.b ? reveal(state, now) : state;
}

function onNext(state, seat, action, now) {
  state.next[seat] = true;
  return state.next.a && state.next.b ? advance(state, now) : state;
}

const HANDLERS = {
  intro: { ready: onReady },
  answer: { submit: onSubmit },
  reveal: { next: onNext },
};

const ON_TIMEOUT = { intro: startQuestion, answer: reveal, reveal: advance };

function publicQuestion(q) {
  const { type, prompt } = q;
  if (type === 'choice') return { type, prompt, options: [...q.options] };
  return { type, prompt, min: q.min, max: q.max, tolerance: q.tolerance };
}

function revealView({ subs, outcome }) {
  const pick = (key) => ({ a: subs.a?.[key] ?? null, b: subs.b?.[key] ?? null });
  return {
    self: pick('self'),
    guess: pick('guess'),
    wager: pick('wager'),
    outcome: { a: { ...outcome.a }, b: { ...outcome.b } },
  };
}

function ownSubmission(sub) {
  return sub ? { submitted: true, self: sub.self, guess: sub.guess, wager: sub.wager } : { submitted: false };
}

function stats(state) {
  const blank = () => ({ right: 0, exact: 0, missed: 0, allIn: 0, allInBets: 0 });
  const out = { a: blank(), b: blank() };
  for (const { subs, outcome } of state.history) {
    for (const seat of SEATS) {
      const o = outcome[seat];
      const s = out[seat];
      if (o.status === 'right') s.right += 1;
      if (o.exact) s.exact += 1;
      if (o.status === 'missed') s.missed += 1;
      if (subs[seat]?.wager === 3 && (o.status === 'right' || o.status === 'wrong')) {
        s.allIn += o.delta;
        s.allInBets += 1;
      }
    }
  }
  return out;
}

function calledLine(st, names, total) {
  const a = st.a.right;
  const b = st.b.right;
  if (a === b) return a === 0 ? 'Nobody called a single one' : `Both called ${a} of ${total}`;
  const top = a > b ? 'a' : 'b';
  return `${names[top]} called ${st[top].right} of ${total}`;
}

function allInLine(st, names) {
  const best = SEATS.reduce((x, y) => (st[y].allIn > st[x].allIn ? y : x));
  if (st[best].allIn > 0) return `${names[best]} went all-in and won ${st[best].allIn}`;
  const worst = SEATS.reduce((x, y) => (st[y].allIn < st[x].allIn ? y : x));
  if (st[worst].allIn < 0) return `${names[worst]} went all-in and lost ${-st[worst].allIn}`;
  return null;
}

function exactLine(st, names) {
  const top = SEATS.reduce((x, y) => (st[y].exact > st[x].exact ? y : x));
  const n = st[top].exact;
  if (n === 0) return null;
  return `${names[top]} hit ${n === 1 ? 'a number' : `${n} numbers`} dead on`;
}

function missedLine(st, names) {
  const top = SEATS.reduce((x, y) => (st[y].missed > st[x].missed ? y : x));
  const n = st[top].missed;
  return n === 0 ? null : `${names[top]} ran out of time ${n === 1 ? 'once' : `${n} times`}`;
}

function highlights(state) {
  const total = state.history.length;
  if (total === 0) return [];
  const st = stats(state);
  const lines = [calledLine(st, state.names, total), allInLine(st, state.names), exactLine(st, state.names), missedLine(st, state.names)];
  return lines.filter(Boolean).slice(0, 3);
}

function phaseView(state, seat) {
  const them = other(seat);
  if (state.phase === 'intro') return { ready: { ...state.ready } };
  if (state.phase === 'answer') {
    return {
      question: publicQuestion(current(state)),
      me: ownSubmission(state.subs[seat]),
      them: { submitted: Boolean(state.subs[them]) },
    };
  }
  if (state.phase === 'reveal') {
    return {
      question: publicQuestion(current(state)),
      reveal: revealView(state.history[state.history.length - 1]),
      next: { ...state.next },
    };
  }
  const st = stats(state);
  return { summary: { right: { a: st.a.right, b: st.b.right }, total: state.history.length } };
}

export default {
  id: 'knowme',
  title: 'Know Me',
  tagline: 'Bet on how well you know them.',
  contentFile: 'knowme.json',
  defaultRounds: 6,

  create({ content, used = [], rng, heat = 1, rounds = 6, names, now }) {
    const count = Number.isInteger(rounds) && rounds > 0 ? rounds : 6;
    return {
      phase: 'intro',
      deadline: now + LIMITS.intro,
      names: { a: names?.a ?? 'A', b: names?.b ?? 'B' },
      questions: pickQuestions({ content, used, heat, rounds: count, rng }),
      index: 0,
      ready: { a: false, b: false },
      subs: { a: null, b: null },
      next: { a: false, b: false },
      history: [],
      score: { a: 0, b: 0 },
      finished: false,
    };
  },

  view(state, seat) {
    const total = state.questions.length;
    return {
      phase: state.phase,
      deadline: state.deadline,
      limit: LIMITS[state.phase] ?? null,
      round: Math.min(state.index + 1, total),
      rounds: total,
      score: { ...state.score },
      finished: state.finished,
      ...phaseView(state, seat),
    };
  },

  act(state, seat, action, now) {
    if (!SEATS.includes(seat)) return { error: 'Unknown seat' };
    if (!action || typeof action !== 'object') return { error: 'Bad action' };
    const table = HANDLERS[state.phase];
    if (!table || !Object.hasOwn(table, action.type)) return { error: 'Not now' };
    return table[action.type](state, seat, action, now);
  },

  tick(state, now) {
    if (state.deadline === null || now < state.deadline) return state;
    return ON_TIMEOUT[state.phase](state, now);
  },

  result(state) {
    if (!state.finished) return null;
    return { points: { ...state.score }, used: state.questions.map((q) => q.id), highlights: highlights(state) };
  },
};
