// Trivia Buzzer. `rounds` = number of questions (default 8).
//
// Rules:
// - Questions come from server/content/trivia/*.json, skipping ids used earlier this season,
//   spread across categories, mostly difficulty 1 and 2 with about a quarter difficulty 3.
//   Options are shuffled per question; only the server knows the correct index until reveal.
// - Each question runs three phases:
//   'ready'    3 s, shows the category only, no question text.
//   'question' 15 s, question and 4 options. Send { type: 'answer', index }.
//              First correct answer wins: +2, plus 1 more if it lands within 3 s.
//              A wrong answer is -1 and locks that player out; the other can still answer.
//              Ends on a correct answer, when both are wrong, or at the deadline.
//   'reveal'   5 s, or sooner when both send { type: 'next' }. Shows the correct option and
//              who picked what, how fast, and the points.
// - Hidden until reveal: the correct option, and the opponent's pick (only 'locked' is shown).
// - Answer time is derived from the deadline, so it survives the platform's pause shift.

import { shuffle } from '../lib/rng.js';

const SEATS = ['a', 'b'];
const PHASE_MS = { intro: 30_000, ready: 3_000, question: 15_000, reveal: 5_000 };
const BONUS_MS = 3_000;
const WIN_POINTS = 2;
const BONUS_POINTS = 1;
const WRONG_POINTS = -1;
const HARD_SHARE = 1 / 4;

function validQuestion(q) {
  return typeof q?.id === 'string' && typeof q.q === 'string'
    && Array.isArray(q.options) && q.options.length === 4 && q.options.every((o) => typeof o === 'string')
    && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4;
}

function flattenContent(content) {
  const files = Array.isArray(content) ? content : content ? [content] : [];
  const seen = new Set();
  const pool = [];
  for (const file of files) {
    for (const q of file?.questions ?? []) {
      if (!validQuestion(q) || seen.has(q.id)) continue;
      seen.add(q.id);
      pool.push({ ...q, category: String(file.category ?? 'Trivia'), hard: q.difficulty === 3 });
    }
  }
  return pool;
}

function groupByCategory(items, rng) {
  const groups = {};
  for (const item of items) (groups[item.category] ??= []).push(item);
  for (const key of Object.keys(groups)) groups[key] = shuffle(groups[key], rng);
  return groups;
}

// Takes the first item matching `test`, walking categories round-robin from `start`.
function takeFrom(groups, cats, start, test) {
  for (let k = 0; k < cats.length; k++) {
    const cat = cats[(start + k) % cats.length];
    const at = groups[cat].findIndex(test);
    if (at >= 0) return { step: k + 1, item: groups[cat].splice(at, 1)[0] };
  }
  return null;
}

function spreadPick(items, count, rng) {
  const groups = groupByCategory(items, rng);
  const cats = shuffle(Object.keys(groups).sort(), rng);
  const hardCount = Math.round(count * HARD_SHARE);
  const plan = shuffle([...Array(Math.max(0, count - hardCount)).fill(false), ...Array(hardCount).fill(true)], rng);
  const out = [];
  let cursor = 0;
  for (const wantHard of plan) {
    const got = takeFrom(groups, cats, cursor, (q) => q.hard === wantHard) ?? takeFrom(groups, cats, cursor, () => true);
    if (!got) break;
    out.push(got.item);
    cursor += got.step;
  }
  return out;
}

function pickQuestions(pool, used, count, rng) {
  const usedSet = new Set(Array.isArray(used) ? used : []);
  const picked = spreadPick(pool.filter((q) => !usedSet.has(q.id)), count, rng);
  if (picked.length < count) picked.push(...spreadPick(pool.filter((q) => usedSet.has(q.id)), count - picked.length, rng));
  return picked;
}

function prepareQuestion(q, rng) {
  const order = shuffle([0, 1, 2, 3], rng);
  return { id: q.id, category: q.category, q: q.q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

function emptyPair(value) {
  return { a: value, b: value };
}

function finish(state) {
  state.phase = 'done';
  state.deadline = null;
  return state;
}

function startQuestion(state, now) {
  state.index += 1;
  if (state.index >= state.questions.length) return finish(state);
  state.phase = 'ready';
  state.deadline = now + PHASE_MS.ready;
  state.picks = emptyPair(null);
  state.delta = emptyPair(0);
  state.winner = null;
  state.next = emptyPair(false);
  return state;
}

function openQuestion(state, now) {
  state.phase = 'question';
  state.deadline = now + PHASE_MS.question;
  return state;
}

function reveal(state, now) {
  state.phase = 'reveal';
  state.deadline = now + PHASE_MS.reveal;
  return state;
}

function elapsedMs(state, now) {
  return Math.min(PHASE_MS.question, Math.max(0, PHASE_MS.question - (state.deadline - now)));
}

function scoreCorrect(state, seat, ms) {
  const points = WIN_POINTS + (ms <= BONUS_MS ? BONUS_POINTS : 0);
  state.winner = seat;
  state.delta[seat] += points;
  state.score[seat] += points;
  state.stats.wins[seat] += 1;
  if (points > WIN_POINTS) state.stats.bonuses[seat] += 1;
  if (!state.stats.fastest || ms < state.stats.fastest.ms) state.stats.fastest = { seat, ms };
}

function scoreWrong(state, seat) {
  state.delta[seat] += WRONG_POINTS;
  state.score[seat] += WRONG_POINTS;
  state.stats.lockouts[seat] += 1;
}

function answer(state, seat, index, now) {
  if (state.phase !== 'question') return { error: 'No question open' };
  if (!Number.isInteger(index) || index < 0 || index > 3) return { error: 'Pick one of the 4 options' };
  if (state.picks[seat]) return { error: 'You are locked out of this one' };
  if (now >= state.deadline) return { error: 'Time is up' };
  const ms = elapsedMs(state, now);
  const correct = index === state.questions[state.index].answer;
  state.picks[seat] = { index, ms, correct };
  if (correct) scoreCorrect(state, seat, ms);
  else scoreWrong(state, seat);
  return correct || SEATS.every((s) => state.picks[s]) ? reveal(state, now) : state;
}

function markReady(state, seat, now) {
  if (state.phase !== 'intro') return { error: 'Already started' };
  state.ready[seat] = true;
  return SEATS.every((s) => state.ready[s]) ? startQuestion(state, now) : state;
}

function markNext(state, seat, now) {
  if (state.phase !== 'reveal') return { error: 'Nothing to skip' };
  state.next[seat] = true;
  return SEATS.every((s) => state.next[s]) ? startQuestion(state, now) : state;
}

function baseView(state) {
  const { phase, deadline, score, stats } = state;
  return {
    phase,
    deadline,
    duration: PHASE_MS[phase] ?? null,
    round: Math.min(state.questions.length, Math.max(0, state.index + 1)),
    rounds: state.questions.length,
    score: { ...score },
    wins: { ...stats.wins },
  };
}

function questionView(state, seat) {
  const current = state.questions[state.index];
  const base = { ...baseView(state), category: current.category };
  if (state.phase === 'ready') return base;
  const shown = { ...base, q: current.q, options: [...current.options] };
  if (state.phase === 'question') {
    return {
      ...shown,
      status: { a: state.picks.a ? 'locked' : 'thinking', b: state.picks.b ? 'locked' : 'thinking' },
      myPick: state.picks[seat]?.index ?? null,
    };
  }
  return {
    ...shown,
    answer: current.answer,
    picks: { a: state.picks.a && { ...state.picks.a }, b: state.picks.b && { ...state.picks.b } },
    winner: state.winner,
    delta: { ...state.delta },
    bonus: state.winner ? state.delta[state.winner] > WIN_POINTS : false,
    next: { ...state.next },
  };
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function recordLine(state) {
  const { names, stats } = state;
  const total = state.questions.length;
  const { a, b } = stats.wins;
  if (a === 0 && b === 0) return `Not one right answer between ${names.a} and ${names.b}`;
  if (a === b) return `${names.a} and ${names.b} both went ${a} for ${total}`;
  const top = a > b ? 'a' : 'b';
  return `${names[top]} went ${stats.wins[top]} for ${total}`;
}

function extraLine(state) {
  const { names, stats } = state;
  const clumsy = stats.lockouts.a >= stats.lockouts.b ? 'a' : 'b';
  if (stats.lockouts[clumsy] >= 2) return `${names[clumsy]} got locked out ${stats.lockouts[clumsy]} times`;
  const quick = stats.bonuses.a >= stats.bonuses.b ? 'a' : 'b';
  if (stats.bonuses[quick] >= 2) return `${names[quick]} grabbed ${stats.bonuses[quick]} speed bonuses`;
  return null;
}

function highlights(state) {
  if (state.questions.length === 0) return [];
  const { fastest } = state.stats;
  const lines = [recordLine(state)];
  if (fastest) lines.push(`${state.names[fastest.seat]} buzzed in at ${seconds(fastest.ms)}`);
  lines.push(extraLine(state));
  return lines.filter(Boolean).slice(0, 3);
}

export default {
  id: 'trivia',
  title: 'Trivia Buzzer',
  tagline: 'First right answer takes it.',
  contentFile: 'trivia/',
  defaultRounds: 8,

  create({ names, content, used = [], rng, rounds = 8, now }) {
    const pool = flattenContent(content);
    const count = Math.max(1, Math.floor(Number(rounds) || 8));
    const questions = pickQuestions(pool, used, count, rng).map((q) => prepareQuestion(q, rng));
    return {
      phase: 'intro',
      deadline: now + PHASE_MS.intro,
      names: { a: names?.a ?? 'A', b: names?.b ?? 'B' },
      questions,
      index: -1,
      score: emptyPair(0),
      ready: emptyPair(false),
      picks: emptyPair(null),
      delta: emptyPair(0),
      winner: null,
      next: emptyPair(false),
      stats: { wins: emptyPair(0), lockouts: emptyPair(0), bonuses: emptyPair(0), fastest: null },
    };
  },

  view(state, seat) {
    if (state.phase === 'intro') {
      const categories = [...new Set(state.questions.map((q) => q.category))];
      return { ...baseView(state), ready: { ...state.ready }, categories };
    }
    if (state.phase === 'done') return baseView(state);
    return questionView(state, seat);
  },

  act(state, seat, action, now) {
    if (!SEATS.includes(seat)) return { error: 'Unknown seat' };
    if (typeof action !== 'object' || action === null) return { error: 'Bad action' };
    if (action.type === 'ready') return markReady(state, seat, now);
    if (action.type === 'answer') return answer(state, seat, action.index, now);
    if (action.type === 'next') return markNext(state, seat, now);
    return { error: 'Unknown action' };
  },

  tick(state, now) {
    if (state.deadline === null || now < state.deadline) return state;
    if (state.phase === 'intro' || state.phase === 'reveal') return startQuestion(state, now);
    if (state.phase === 'ready') return openQuestion(state, now);
    if (state.phase === 'question') return reveal(state, now);
    return state;
  },

  result(state) {
    if (state.phase !== 'done') return null;
    return { points: { ...state.score }, used: state.questions.map((q) => q.id), highlights: highlights(state) };
  },
};
