// Lightweight browser-only engine mirroring the Know Me and Trivia view contracts
// so the real game UI modules run offline with a simulated Player B (Bot).

import { DEMO_KNOWME, DEMO_TRIVIA } from './data.js';

function shuffle(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export function createKnowMeDemo(onChange, onDone) {
  const LIMITS = { intro: 30_000, answer: 75_000, reveal: 25_000 };
  const state = {
    phase: 'intro',
    deadline: Date.now() + LIMITS.intro,
    questions: DEMO_KNOWME.map((q) => ({ ...q })),
    index: 0,
    ready: { a: false, b: false },
    subs: { a: null, b: null },
    next: { a: false, b: false },
    history: [],
    score: { a: 0, b: 0 },
    finished: false,
  };
  let botTimer = null;
  let closed = false;

  const current = () => state.questions[state.index];
  const compare = (q, guess, actual) => {
    if (q.type === 'choice') return { right: guess === actual, exact: false };
    const off = Math.abs(guess - actual);
    return { right: off <= q.tolerance, exact: off === 0 };
  };

  function judge(q, seat) {
    const other = seat === 'a' ? 'b' : 'a';
    const mine = state.subs[seat];
    const theirs = state.subs[other];
    if (!mine) return { status: 'missed', exact: false, delta: 0 };
    if (!theirs) return { status: 'void', exact: false, delta: 0 };
    const { right, exact } = compare(q, mine.guess, theirs.self);
    if (!right) return { status: 'wrong', exact: false, delta: 1 - mine.wager };
    return { status: 'right', exact, delta: mine.wager + (exact ? 1 : 0) };
  }

  function reveal(now) {
    const q = current();
    const outcome = { a: judge(q, 'a'), b: judge(q, 'b') };
    state.score.a += outcome.a.delta;
    state.score.b += outcome.b.delta;
    state.history.push({
      self: { a: state.subs.a?.self ?? null, b: state.subs.b?.self ?? null },
      guess: { a: state.subs.a?.guess ?? null, b: state.subs.b?.guess ?? null },
      wager: { a: state.subs.a?.wager ?? 1, b: state.subs.b?.wager ?? 1 },
      outcome,
    });
    state.phase = 'reveal';
    state.next = { a: false, b: false };
    state.deadline = now + LIMITS.reveal;
    clearTimeout(botTimer);
    botTimer = setTimeout(() => {
      if (closed || state.phase !== 'reveal') return;
      state.next.b = true;
      emit();
    }, 1600);
  }

  function startQuestion(now) {
    if (state.index >= state.questions.length) {
      state.phase = 'done';
      state.finished = true;
      state.deadline = null;
      emit();
      onDone({ a: state.score.a, b: state.score.b });
      return;
    }
    state.phase = 'answer';
    state.subs = { a: null, b: null };
    state.next = { a: false, b: false };
    state.deadline = now + LIMITS.answer;
    clearTimeout(botTimer);
    botTimer = setTimeout(() => {
      if (closed || state.phase !== 'answer' || state.subs.b) return;
      const q = current();
      const pickVal = () => (q.type === 'choice' ? randInt(0, q.options.length - 1) : randInt(q.min, q.max));
      state.subs.b = { self: pickVal(), guess: pickVal(), wager: randInt(1, 3) };
      if (state.subs.a) reveal(Date.now());
      emit();
    }, 1800);
  }

  function stats() {
    const right = { a: 0, b: 0 };
    for (const h of state.history) {
      if (h.outcome.a.status === 'right') right.a += 1;
      if (h.outcome.b.status === 'right') right.b += 1;
    }
    return right;
  }

  function view() {
    const base = {
      phase: state.phase,
      deadline: state.deadline,
      limit: LIMITS[state.phase] ?? null,
      round: Math.min(state.index + 1, state.questions.length),
      rounds: state.questions.length,
      score: { ...state.score },
      finished: state.finished,
    };
    if (state.phase === 'intro') return { ...base, ready: { ...state.ready } };
    if (state.phase === 'answer') {
      const me = state.subs.a;
      return {
        ...base,
        question: current(),
        me: me ? { submitted: true, ...me } : { submitted: false },
        them: { submitted: Boolean(state.subs.b) },
      };
    }
    if (state.phase === 'reveal') {
      return {
        ...base,
        question: current(),
        reveal: state.history[state.history.length - 1],
        next: { ...state.next },
      };
    }
    return { ...base, summary: { right: stats(), total: state.history.length } };
  }

  function emit() {
    if (!closed) onChange(view());
  }

  function tick() {
    if (closed || state.deadline == null || Date.now() < state.deadline) return;
    const now = Date.now();
    if (state.phase === 'intro') startQuestion(now);
    else if (state.phase === 'answer') reveal(now);
    else if (state.phase === 'reveal') {
      state.index += 1;
      startQuestion(now);
    }
    emit();
  }

  const interval = setInterval(tick, 200);

  return {
    view,
    async send(action) {
      const now = Date.now();
      if (state.phase === 'intro' && action?.type === 'ready') {
        state.ready.a = true;
        state.ready.b = true;
        startQuestion(now);
        emit();
        return { ok: true };
      }
      if (state.phase === 'answer' && action?.type === 'submit') {
        state.subs.a = { self: action.self, guess: action.guess, wager: action.wager };
        if (state.subs.b) reveal(now);
        emit();
        return { ok: true };
      }
      if (state.phase === 'reveal' && action?.type === 'next') {
        state.index += 1;
        startQuestion(now);
        emit();
        return { ok: true };
      }
      return { error: 'Not available right now' };
    },
    destroy() {
      closed = true;
      clearInterval(interval);
      clearTimeout(botTimer);
    },
  };
}

export function createTriviaDemo(onChange, onDone) {
  const PHASE_MS = { intro: 30_000, ready: 3_000, question: 15_000, reveal: 5_000 };
  const questions = shuffle(DEMO_TRIVIA).map((q) => {
    const order = shuffle([0, 1, 2, 3]);
    return { id: q.id, category: q.category, q: q.q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
  });
  const state = {
    phase: 'intro',
    deadline: Date.now() + PHASE_MS.intro,
    questions,
    index: -1,
    score: { a: 0, b: 0 },
    wins: { a: 0, b: 0 },
    ready: { a: false, b: false },
    picks: { a: null, b: null },
    delta: { a: 0, b: 0 },
    winner: null,
    next: { a: false, b: false },
  };
  let botTimer = null;
  let closed = false;

  const cur = () => state.questions[state.index];

  function finish() {
    state.phase = 'done';
    state.deadline = null;
    clearTimeout(botTimer);
    emit();
    onDone({ a: state.score.a, b: state.score.b });
  }

  function reveal(now) {
    state.phase = 'reveal';
    state.deadline = now + PHASE_MS.reveal;
    state.next = { a: false, b: false };
    clearTimeout(botTimer);
  }

  function openQuestion(now) {
    state.phase = 'question';
    state.deadline = now + PHASE_MS.question;
    clearTimeout(botTimer);
    const delay = randInt(3200, 6800);
    botTimer = setTimeout(() => {
      if (closed || state.phase !== 'question' || state.picks.b) return;
      const q = cur();
      const accurate = Math.random() < 0.65;
      const wrong = [0, 1, 2, 3].filter((i) => i !== q.answer);
      const index = accurate ? q.answer : wrong[randInt(0, wrong.length - 1)];
      applyAnswer('b', index, Date.now());
      emit();
    }, delay);
  }

  function startQuestion(now) {
    state.index += 1;
    if (state.index >= state.questions.length) {
      finish();
      return;
    }
    state.phase = 'ready';
    state.deadline = now + PHASE_MS.ready;
    state.picks = { a: null, b: null };
    state.delta = { a: 0, b: 0 };
    state.winner = null;
    state.next = { a: false, b: false };
    clearTimeout(botTimer);
  }

  function applyAnswer(seat, index, now) {
    if (state.phase !== 'question' || state.picks[seat] != null) return { error: 'Already answered' };
    const q = cur();
    const ms = Math.max(0, Math.min(PHASE_MS.question, PHASE_MS.question - (state.deadline - now)));
    const correct = index === q.answer;
    state.picks[seat] = { index, ms, correct };
    if (correct) {
      const bonus = ms <= 3000 ? 1 : 0;
      const pts = 2 + bonus;
      state.delta[seat] += pts;
      state.score[seat] += pts;
      state.wins[seat] += 1;
      state.winner = seat;
      reveal(now);
    } else {
      state.delta[seat] -= 1;
      state.score[seat] -= 1;
      if (state.picks.a && state.picks.b) reveal(now);
    }
    return { ok: true };
  }

  function view() {
    const base = {
      phase: state.phase,
      deadline: state.deadline,
      duration: PHASE_MS[state.phase] ?? null,
      round: Math.min(state.questions.length, Math.max(0, state.index + 1)),
      rounds: state.questions.length,
      score: { ...state.score },
      wins: { ...state.wins },
    };
    if (state.phase === 'intro') {
      return { ...base, ready: { ...state.ready }, categories: [...new Set(state.questions.map((q) => q.category))] };
    }
    if (state.phase === 'done') return base;
    const q = cur();
    const withCat = { ...base, category: q.category };
    if (state.phase === 'ready') return withCat;
    const shown = { ...withCat, q: q.q, options: [...q.options] };
    if (state.phase === 'question') {
      return {
        ...shown,
        status: { a: state.picks.a ? 'locked' : 'thinking', b: state.picks.b ? 'locked' : 'thinking' },
        myPick: state.picks.a?.index ?? null,
      };
    }
    return {
      ...shown,
      answer: q.answer,
      picks: { a: state.picks.a && { ...state.picks.a }, b: state.picks.b && { ...state.picks.b } },
      winner: state.winner,
      delta: { ...state.delta },
      bonus: state.winner ? state.delta[state.winner] > 2 : false,
      next: { ...state.next },
    };
  }

  function emit() {
    if (!closed) onChange(view());
  }

  function tick() {
    if (closed || state.deadline == null || Date.now() < state.deadline) return;
    const now = Date.now();
    if (state.phase === 'intro' || state.phase === 'reveal') startQuestion(now);
    else if (state.phase === 'ready') openQuestion(now);
    else if (state.phase === 'question') reveal(now);
    emit();
  }

  const interval = setInterval(tick, 100);

  return {
    view,
    async send(action) {
      const now = Date.now();
      if (state.phase === 'intro' && action?.type === 'ready') {
        state.ready.a = true;
        state.ready.b = true;
        startQuestion(now);
        emit();
        return { ok: true };
      }
      if (state.phase === 'question' && action?.type === 'answer') {
        const res = applyAnswer('a', action.index, now);
        emit();
        return res;
      }
      if (state.phase === 'reveal' && action?.type === 'next') {
        startQuestion(now);
        emit();
        return { ok: true };
      }
      return { error: 'Not available right now' };
    },
    destroy() {
      closed = true;
      clearInterval(interval);
      clearTimeout(botTimer);
    },
  };
}
