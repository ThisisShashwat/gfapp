import { test } from 'node:test';
import assert from 'node:assert/strict';
import game from '../../server/games/trivia.js';
import { makeRng } from '../../server/lib/rng.js';

const NAMES = { a: 'Asha', b: 'Bilal' };
const CATS = ['Alpha', 'Beta', 'Gamma'];

function fixtureContent() {
  return CATS.map((cat) => ({
    category: cat,
    questions: Array.from({ length: 6 }, (_, i) => {
      const answer = i % 4;
      const options = [0, 1, 2, 3].map((k) => (k === answer ? `zz-${cat}-${i}-right` : `zz-${cat}-${i}-wrong${k}`));
      return { id: `tv-${cat}-${i}`, q: `zz-${cat}-${i}-question?`, options, answer, difficulty: (i % 3) + 1 };
    }),
  }));
}

function make({ seed = 7, rounds = 8, used = [], content = fixtureContent(), now = 0 } = {}) {
  return game.create({ seats: ['a', 'b'], names: NAMES, content, used, rng: makeRng(seed), heat: 2, rounds, now });
}

const other = (seat) => (seat === 'a' ? 'b' : 'a');
const current = (state) => state.questions[state.index];
const rightIndex = (state) => current(state).answer;
const wrongIndex = (state, skip = 1) => (rightIndex(state) + skip) % 4;
const clone = (value) => JSON.parse(JSON.stringify(value));

function act(state, seat, action, now) {
  const out = game.act(state, seat, action, now);
  assert.equal(out.error, undefined, `unexpected error: ${out.error}`);
  return out;
}

// Both ready, then the 3 s ready phase. Returns the time the question opened.
function openFirst(state, now = 0) {
  act(state, 'a', { type: 'ready' }, now);
  act(state, 'b', { type: 'ready' }, now);
  return openNext(state);
}

function openNext(state) {
  assert.equal(state.phase, 'ready');
  const at = state.deadline;
  game.tick(state, at);
  assert.equal(state.phase, 'question');
  return at;
}

function skipReveal(state) {
  const at = state.deadline;
  game.tick(state, at);
  return at;
}

test('module shape matches the contract', () => {
  assert.equal(game.id, 'trivia');
  assert.equal(game.title, 'Trivia Buzzer');
  assert.equal(typeof game.tagline, 'string');
  assert.equal(game.contentFile, 'trivia/');
  assert.equal(game.defaultRounds, 8);
  for (const fn of ['create', 'view', 'act', 'tick', 'result']) assert.equal(typeof game[fn], 'function');
});

test('picks fresh questions spread across categories with a difficulty mix', () => {
  const content = fixtureContent();
  const used = ['tv-Alpha-0', 'tv-Beta-1'];
  const state = make({ used, content });
  const ids = state.questions.map((q) => q.id);
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
  for (const id of used) assert.ok(!ids.includes(id));
  const byCat = Object.groupBy(state.questions, (q) => q.category);
  assert.deepEqual(Object.keys(byCat).sort(), CATS);
  for (const cat of CATS) assert.ok(byCat[cat].length <= 3);
  const source = new Map(content.flatMap((f) => f.questions).map((q) => [q.id, q]));
  const hard = ids.filter((id) => source.get(id).difficulty === 3).length;
  assert.equal(hard, 2);
});

test('falls back to used questions when the fresh pool runs dry', () => {
  const all = fixtureContent().flatMap((f) => f.questions.map((q) => q.id));
  const fresh = ['tv-Alpha-2', 'tv-Beta-3', 'tv-Gamma-4'];
  const state = make({ used: all.filter((id) => !fresh.includes(id)) });
  const ids = state.questions.map((q) => q.id);
  assert.equal(ids.length, 8);
  for (const id of fresh) assert.ok(ids.includes(id));
});

test('options are shuffled and the answer index follows the right option', () => {
  const positions = new Set();
  for (const seed of [1, 2, 3]) {
    const state = make({ seed });
    for (const q of state.questions) {
      assert.match(q.options[q.answer], /-right$/);
      assert.equal(new Set(q.options).size, 4);
      positions.add(q.answer);
    }
  }
  assert.equal(positions.size, 4);
});

test('same seed builds the same block', () => {
  assert.deepEqual(make({ seed: 42 }), make({ seed: 42 }));
});

test('intro waits for both players, then shows the category only', () => {
  const state = make({ now: 1000 });
  assert.equal(state.phase, 'intro');
  assert.equal(state.deadline, 31_000);
  act(state, 'a', { type: 'ready' }, 2000);
  const viewB = game.view(state, 'b', 2000);
  assert.equal(viewB.phase, 'intro');
  assert.deepEqual(viewB.ready, { a: true, b: false });
  assert.equal(viewB.rounds, 8);
  act(state, 'b', { type: 'ready' }, 2500);
  const view = game.view(state, 'a', 2500);
  assert.equal(view.phase, 'ready');
  assert.equal(view.deadline, 5500);
  assert.equal(view.round, 1);
  assert.equal(view.category, current(state).category);
  assert.equal(view.q, undefined);
  assert.equal(view.options, undefined);
});

test('a full block played by both seats from intro to result', () => {
  const state = make();
  let t = openFirst(state, 0);
  const expect = { a: 0, b: 0 };

  // Q1: a fast and right, +3.
  act(state, 'a', { type: 'answer', index: rightIndex(state) }, t + 1200);
  expect.a += 3;
  assert.equal(state.phase, 'reveal');
  act(state, 'a', { type: 'next' }, t + 2000);
  assert.equal(state.phase, 'reveal');
  act(state, 'b', { type: 'next' }, t + 2100);
  assert.equal(state.phase, 'ready');

  // Q2: b slow and right, +2.
  t = openNext(state);
  act(state, 'b', { type: 'answer', index: rightIndex(state) }, t + 9000);
  expect.b += 2;
  skipReveal(state);

  // Q3: a wrong (-1), b right after that, +2.
  t = openNext(state);
  act(state, 'a', { type: 'answer', index: wrongIndex(state) }, t + 1000);
  assert.equal(state.phase, 'question');
  act(state, 'b', { type: 'answer', index: rightIndex(state) }, t + 4000);
  expect.a -= 1;
  expect.b += 2;
  skipReveal(state);

  // Q4: both wrong, -1 each.
  t = openNext(state);
  act(state, 'a', { type: 'answer', index: wrongIndex(state, 1) }, t + 500);
  act(state, 'b', { type: 'answer', index: wrongIndex(state, 2) }, t + 600);
  expect.a -= 1;
  expect.b -= 1;
  assert.equal(state.phase, 'reveal');
  skipReveal(state);

  // Q5: nobody answers.
  t = openNext(state);
  game.tick(state, t + 15_000);
  assert.equal(state.phase, 'reveal');
  skipReveal(state);

  // Q6 to Q8: a takes them all with the bonus.
  for (let i = 0; i < 3; i++) {
    t = openNext(state);
    act(state, 'a', { type: 'answer', index: rightIndex(state) }, t + 800 + i * 100);
    expect.a += 3;
    assert.equal(game.result(state), null);
    skipReveal(state);
  }

  assert.equal(state.phase, 'done');
  assert.equal(state.deadline, null);
  const view = game.view(state, 'b', 0);
  assert.equal(view.phase, 'done');
  assert.equal(view.deadline, null);
  const result = game.result(state);
  assert.deepEqual(result.points, expect);
  assert.deepEqual(result.used, state.questions.map((q) => q.id));
  assert.ok(result.highlights.length >= 1 && result.highlights.length <= 3);
  assert.ok(result.highlights.includes('Asha went 4 for 8'));
  assert.ok(result.highlights.includes('Asha buzzed in at 0.8 s'));
  assert.ok(result.highlights.includes('Asha got locked out 2 times'));
});

test('speed bonus applies up to exactly 3 s', () => {
  const state = make();
  let t = openFirst(state);
  act(state, 'b', { type: 'answer', index: rightIndex(state) }, t + 3000);
  let view = game.view(state, 'a', t + 3000);
  assert.deepEqual(view.delta, { a: 0, b: 3 });
  assert.equal(view.bonus, true);
  assert.equal(view.winner, 'b');
  assert.deepEqual(view.picks.b, { index: view.answer, ms: 3000, correct: true });

  skipReveal(state);
  t = openNext(state);
  act(state, 'b', { type: 'answer', index: rightIndex(state) }, t + 3001);
  view = game.view(state, 'a', t + 3001);
  assert.deepEqual(view.delta, { a: 0, b: 2 });
  assert.equal(view.bonus, false);
  assert.deepEqual(view.score, { a: 0, b: 5 });
});

test('a wrong answer costs 1 and locks that player out, the other can still answer', () => {
  const state = make();
  const t = openFirst(state);
  const wrong = wrongIndex(state);
  act(state, 'a', { type: 'answer', index: wrong }, t + 2000);
  assert.deepEqual(state.score, { a: -1, b: 0 });
  const mine = game.view(state, 'a', t + 2000);
  assert.equal(mine.phase, 'question');
  assert.equal(mine.myPick, wrong);
  assert.deepEqual(mine.status, { a: 'locked', b: 'thinking' });
  assert.deepEqual(game.act(state, 'a', { type: 'answer', index: rightIndex(state) }, t + 2500), { error: 'You are locked out of this one' });
  act(state, 'b', { type: 'answer', index: rightIndex(state) }, t + 2600);
  const view = game.view(state, 'b', t + 2600);
  assert.equal(view.phase, 'reveal');
  assert.deepEqual(view.delta, { a: -1, b: 3 });
  assert.deepEqual(view.picks.a, { index: wrong, ms: 2000, correct: false });
  assert.deepEqual(view.score, { a: -1, b: 3 });
});

test('timeouts advance every phase through tick', () => {
  const state = make({ rounds: 2, now: 0 });
  game.tick(state, 29_999);
  assert.equal(state.phase, 'intro');
  game.tick(state, 30_000);
  assert.equal(state.phase, 'ready');
  assert.equal(state.deadline, 33_000);
  game.tick(state, 32_999);
  assert.equal(state.phase, 'ready');
  game.tick(state, 33_000);
  assert.equal(state.phase, 'question');
  assert.equal(state.deadline, 48_000);
  game.tick(state, 47_999);
  assert.equal(state.phase, 'question');
  game.tick(state, 48_000);
  assert.equal(state.phase, 'reveal');
  assert.equal(state.winner, null);
  assert.deepEqual(state.score, { a: 0, b: 0 });
  assert.equal(state.deadline, 53_000);
  game.tick(state, 53_000);
  assert.equal(state.phase, 'ready');
  assert.equal(state.index, 1);
  game.tick(state, 56_000);
  game.tick(state, 71_000);
  assert.equal(state.phase, 'reveal');
  game.tick(state, 76_000);
  assert.equal(state.phase, 'done');
  assert.equal(game.tick(state, 999_999).phase, 'done');
  assert.deepEqual(game.result(state), { points: { a: 0, b: 0 }, used: state.questions.map((q) => q.id), highlights: ['Not one right answer between Asha and Bilal'] });
});

test('answer time is measured from the deadline, so a pause shift does not count', () => {
  const state = make();
  const t = openFirst(state);
  const pause = 60_000;
  state.deadline += pause;
  act(state, 'a', { type: 'answer', index: rightIndex(state) }, t + pause + 2500);
  assert.deepEqual(state.picks.a, { index: state.questions[0].answer, ms: 2500, correct: true });
  assert.equal(state.score.a, 3);
});

test('invalid input returns an error and leaves state alone', () => {
  const state = make();
  const bad = (seat, action, now = 0) => {
    const before = clone(state);
    const out = game.act(state, seat, action, now);
    assert.equal(typeof out.error, 'string', JSON.stringify(action));
    assert.deepEqual(state, before);
  };
  bad('a', null);
  bad('a', 'ready');
  bad('a', 42);
  bad('a', {});
  bad('a', { type: 'hack' });
  bad('c', { type: 'ready' });
  bad('a', { type: 'answer', index: 0 });
  bad('a', { type: 'next' });

  const t = openFirst(state);
  bad('a', { type: 'ready' }, t);
  bad('a', { type: 'next' }, t);
  for (const index of [-1, 4, 1.5, '1', null, undefined, NaN, Infinity, [0], { i: 0 }]) bad('a', { type: 'answer', index }, t + 100);
  bad('b', { type: 'answer', index: rightIndex(state) }, state.deadline);

  act(state, 'a', { type: 'answer', index: rightIndex(state) }, t + 100);
  bad('b', { type: 'answer', index: rightIndex(state) }, t + 200);
  act(state, 'a', { type: 'next' }, t + 300);
});

test('no questions in the pool still ends cleanly', () => {
  for (const content of [null, [], [{ category: 'Empty', questions: [] }], [{ category: 'Broken', questions: [{ id: 'x', q: 'y?', options: ['1'], answer: 0 }] }]]) {
    const state = make({ content });
    assert.equal(state.phase, 'intro');
    act(state, 'a', { type: 'ready' }, 0);
    act(state, 'b', { type: 'ready' }, 0);
    assert.equal(state.phase, 'done');
    assert.deepEqual(game.result(state), { points: { a: 0, b: 0 }, used: [], highlights: [] });
  }
});

// Hidden data checks run on every state of a scripted block.
function hiddenText(state, visibleIndex) {
  return state.questions.flatMap((q, i) => (i === visibleIndex ? [] : [q.q, ...q.options]));
}

function assertNoLeaks(state, now) {
  const phase = state.phase;
  const visible = phase === 'question' || phase === 'reveal' ? state.index : -1;
  for (const seat of ['a', 'b']) {
    const json = JSON.stringify(game.view(state, seat, now));
    for (const text of hiddenText(state, visible)) assert.ok(!json.includes(text), `${phase} leaks ${text}`);
    if (phase === 'reveal') continue;

    assert.ok(!/"answer"|"correct"|"picks"|"winner"|"id"/.test(json), `${phase} leaks a hidden key: ${json}`);

    const shifted = clone(state);
    for (const q of shifted.questions) q.answer = (q.answer + 1) % 4;
    assert.equal(JSON.stringify(game.view(shifted, seat, now)), json, `${phase} view depends on the answer`);

    const theirs = state.picks[other(seat)];
    if (theirs) {
      const swapped = clone(state);
      const alt = [0, 1, 2, 3].find((i) => i !== theirs.index && i !== current(state).answer);
      swapped.picks[other(seat)] = { index: alt, ms: theirs.ms + 777, correct: false };
      assert.equal(JSON.stringify(game.view(swapped, seat, now)), json, `${phase} view depends on the opponent's pick`);
    }
  }
}

test('views never leak the answer, future questions, or the opponent pick before reveal', () => {
  const state = make({ seed: 11 });
  const check = (now) => {
    assert.deepEqual(clone(state), state, 'state must be plain JSON');
    assertNoLeaks(state, now);
  };
  check(0);
  act(state, 'a', { type: 'ready' }, 10);
  check(10);
  act(state, 'b', { type: 'ready' }, 20);
  check(20);

  const scripts = [
    (t) => [['a', wrongIndex(state), t + 900]],
    (t) => [['b', wrongIndex(state), t + 400], ['a', wrongIndex(state, 2), t + 700]],
    (t) => [['b', wrongIndex(state, 3), t + 100], ['a', rightIndex(state), t + 5000]],
    () => [],
  ];
  for (let i = 0; i < state.questions.length; i++) {
    const t = openNext(state);
    check(t);
    for (const [seat, index, at] of scripts[i % scripts.length](t)) {
      act(state, seat, { type: 'answer', index }, at);
      check(at);
    }
    if (state.phase === 'question') {
      game.tick(state, state.deadline);
      check(state.deadline);
    }
    assert.equal(state.phase, 'reveal');
    const view = game.view(state, 'a', 0);
    assert.equal(view.answer, current(state).answer);
    skipReveal(state);
    check(0);
  }
  assert.equal(state.phase, 'done');
});
