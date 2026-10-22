import { test } from 'node:test';
import assert from 'node:assert/strict';
import game from '../../server/games/knowme.js';
import { makeRng } from '../../server/lib/rng.js';

const T0 = 1_000_000;
const names = { a: 'Asha', b: 'Bilal' };

function choice(id, tier) {
  return { id, tier, type: 'choice', prompt: `Pick one ${id}`, options: ['First', 'Second', 'Third'] };
}

function number(id, tier, tolerance = 2) {
  return { id, tier, type: 'number', prompt: `How many ${id}`, min: 0, max: 1000, tolerance };
}

function fixture() {
  const questions = [];
  for (let tier = 1; tier <= 4; tier++) {
    for (let n = 1; n <= 3; n++) questions.push(choice(`c${tier}-${n}`, tier));
    for (let n = 1; n <= 2; n++) questions.push(number(`n${tier}-${n}`, tier));
  }
  return { questions };
}

function newGame(over = {}) {
  return game.create({
    seats: ['a', 'b'], names, content: fixture(), used: [], rng: makeRng(7), heat: 2, rounds: 6, now: T0, ...over,
  });
}

function single(question) {
  return newGame({ content: { questions: [question] }, heat: 4, rounds: 1 });
}

function ok(result) {
  assert.ok(result && !result.error, result?.error);
  return result;
}

function begin(state, now = T0) {
  ok(game.act(state, 'a', { type: 'ready' }, now));
  return ok(game.act(state, 'b', { type: 'ready' }, now));
}

function submit(state, seat, sub, now = T0) {
  return ok(game.act(state, seat, { type: 'submit', ...sub }, now));
}

function playOne(question, subA, subB) {
  const state = begin(single(question));
  submit(state, 'a', subA);
  submit(state, 'b', subB);
  assert.equal(state.phase, 'reveal');
  return game.view(state, 'a', T0).reveal.outcome;
}

const clone = (x) => JSON.parse(JSON.stringify(x));

// The viewer's view must be identical whatever the opponent's hidden answer is.
function assertNoLeak(state, viewer) {
  const them = viewer === 'a' ? 'b' : 'a';
  const json = JSON.stringify(game.view(state, viewer, T0));
  if (state.phase !== 'answer' || !state.subs[them]) return;
  const q = state.questions[state.index];
  const decoy = clone(state);
  decoy.subs[them] = q.type === 'number'
    ? { self: q.min, guess: q.max, wager: state.subs[them].wager === 1 ? 3 : 1 }
    : { self: q.options.length - 1, guess: 0, wager: state.subs[them].wager === 1 ? 2 : 1 };
  assert.equal(JSON.stringify(game.view(decoy, viewer, T0)), json, `phase ${state.phase} leaks to ${viewer}`);
  assert.deepEqual(game.view(state, viewer, T0).them, { submitted: true });
}

test('module shape matches the contract', () => {
  assert.equal(game.id, 'knowme');
  assert.equal(game.contentFile, 'knowme.json');
  assert.equal(game.defaultRounds, 6);
  for (const fn of ['create', 'view', 'act', 'tick', 'result']) assert.equal(typeof game[fn], 'function');
});

test('create picks questions within heat, near heat first, mixed and ordered by tier', () => {
  const state = newGame({ heat: 4 });
  assert.equal(state.questions.length, 6);
  assert.ok(state.questions.every((q) => q.tier >= 3 && q.tier <= 4));
  const types = new Set(state.questions.map((q) => q.type));
  assert.deepEqual([...types].sort(), ['choice', 'number']);
  const tiers = state.questions.map((q) => q.tier);
  assert.deepEqual(tiers, [...tiers].sort());
  assert.equal(new Set(state.questions.map((q) => q.id)).size, 6);
  assert.deepEqual(newGame({ heat: 4 }).questions, state.questions, 'same seed, same block');

  const low = newGame({ heat: 1 });
  assert.equal(low.questions.length, 5, 'only 5 tier 1 questions exist, so the block shrinks');
  assert.ok(low.questions.every((q) => q.tier === 1));
});

test('create avoids used ids and reuses only when the pool runs dry', () => {
  const state = newGame({ heat: 1, rounds: 4, used: ['c1-1', 'c1-2', 'zz-9'] });
  const ids = state.questions.map((q) => q.id);
  assert.equal(ids.length, 4);
  for (const fresh of ['c1-3', 'n1-1', 'n1-2']) assert.ok(ids.includes(fresh), `${fresh} should be picked`);
  assert.equal(ids.filter((id) => id === 'c1-1' || id === 'c1-2').length, 1);

  const plenty = newGame({ heat: 2, rounds: 6, used: ['c1-1', 'c2-1'] });
  assert.ok(plenty.questions.every((q) => q.id !== 'c1-1' && q.id !== 'c2-1'));
});

test('create skips malformed content and survives no content', () => {
  const content = { questions: [
    { id: 'bad-1', tier: 1, type: 'choice', prompt: 'One option', options: ['Only'] },
    { id: 'bad-2', tier: 1, type: 'number', prompt: 'Backwards', min: 9, max: 3, tolerance: 1 },
    { tier: 1, type: 'choice', prompt: 'No id', options: ['x', 'y'] },
    { id: 'bad-3', tier: 1, type: 'scale', prompt: 'Unknown type' },
    choice('good-1', 1),
    choice('good-1', 1),
  ] };
  const state = newGame({ content, heat: 4 });
  assert.deepEqual(state.questions.map((q) => q.id), ['good-1']);

  const empty = begin(newGame({ content: null }));
  assert.equal(empty.phase, 'done');
  assert.deepEqual(game.result(empty), { points: { a: 0, b: 0 }, used: [], highlights: [] });
});

test('a full block from intro to result', () => {
  let state = newGame({ heat: 2, rounds: 6 });
  assert.equal(game.view(state, 'a', T0).phase, 'intro');
  assert.equal(game.result(state), null);

  ok(game.act(state, 'a', { type: 'ready' }, T0));
  assert.equal(state.phase, 'intro');
  assert.deepEqual(game.view(state, 'b', T0).ready, { a: true, b: false });
  state = ok(game.act(state, 'b', { type: 'ready' }, T0 + 500));
  assert.equal(state.phase, 'answer');
  assert.equal(state.deadline, T0 + 500 + 75_000);

  let now = T0 + 1000;
  const expected = { a: 0, b: 0 };
  let numbers = 0;
  for (let round = 1; round <= 6; round++) {
    const q = state.questions[state.index];
    const view = game.view(state, 'a', now);
    assert.equal(view.round, round);
    assert.equal(view.rounds, 6);
    assert.equal(view.question.prompt, q.prompt);
    assert.equal('id' in view.question, false);

    // Asha always goes all-in and is right (exact on numbers). Bilal bets 2 and is wrong on
    // choices, close but not exact on numbers.
    const isNum = q.type === 'number';
    if (isNum) numbers += 1;
    const subA = isNum ? { self: 500, guess: 300, wager: 3 } : { self: 0, guess: 1, wager: 3 };
    const subB = isNum ? { self: 300, guess: 501, wager: 2 } : { self: 1, guess: 2, wager: 2 };
    submit(state, 'a', subA, now);
    assertNoLeak(state, 'b');
    assert.equal(state.phase, 'answer');
    state = submit(state, 'b', subB, now + 1000);
    assert.equal(state.phase, 'reveal', 'reveal starts the moment both are in');
    assert.equal(state.deadline, now + 1000 + 25_000);

    const reveal = game.view(state, 'b', now).reveal;
    assert.deepEqual(reveal.self, { a: subA.self, b: subB.self });
    assert.deepEqual(reveal.guess, { a: subA.guess, b: subB.guess });
    assert.deepEqual(reveal.wager, { a: 3, b: 2 });
    const deltaA = isNum ? 4 : 3;
    const deltaB = isNum ? 2 : -1;
    assert.deepEqual(reveal.outcome.a, { status: 'right', exact: isNum, delta: deltaA });
    assert.deepEqual(reveal.outcome.b, { status: isNum ? 'right' : 'wrong', exact: false, delta: deltaB });
    expected.a += deltaA;
    expected.b += deltaB;
    assert.deepEqual(game.view(state, 'a', now).score, expected);
    assert.deepEqual(clone(state), state, 'state stays plain JSON');

    ok(game.act(state, 'b', { type: 'next' }, now + 2000));
    assert.equal(state.phase, 'reveal');
    assert.deepEqual(game.view(state, 'a', now).next, { a: false, b: true });
    state = ok(game.act(state, 'a', { type: 'next' }, now + 3000));
    now += 10_000;
  }

  assert.ok(numbers >= 1 && numbers <= 4, 'block mixes both types');
  assert.equal(state.phase, 'done');
  assert.equal(state.deadline, null);
  const view = game.view(state, 'a', now);
  assert.deepEqual(view.summary, { right: { a: 6, b: numbers }, total: 6 });

  const result = game.result(state);
  assert.deepEqual(result.points, expected);
  assert.deepEqual(result.points, { a: 18 + numbers, b: 3 * numbers - 6 });
  assert.deepEqual(result.used, state.questions.map((q) => q.id));
  assert.equal(result.highlights[0], 'Asha called 6 of 6');
  assert.equal(result.highlights[1], `Asha went all-in and won ${expected.a}`);
  assert.equal(result.highlights[2], numbers === 1 ? 'Asha hit a number dead on' : `Asha hit ${numbers} numbers dead on`);
});

test('scoring: choice wagers', () => {
  const q = choice('s-1', 1);
  for (const [wager, right, delta] of [[1, true, 1], [2, true, 2], [3, true, 3], [1, false, 0], [2, false, -1], [3, false, -2]]) {
    const outcome = playOne(q, { self: 0, guess: right ? 2 : 1, wager }, { self: 2, guess: 0, wager: 1 });
    assert.deepEqual(outcome.a, { status: right ? 'right' : 'wrong', exact: false, delta }, `wager ${wager} ${right}`);
    assert.deepEqual(outcome.b, { status: 'right', exact: false, delta: 1 });
  }
});

test('scoring: numbers use tolerance and an exact hit adds 1', () => {
  const q = number('s-2', 1, 1);
  const cases = [
    [40, 2, 'right', true, 3],
    [41, 2, 'right', false, 2],
    [39, 3, 'right', false, 3],
    [42, 2, 'wrong', false, -1],
    [40, 3, 'right', true, 4],
    [60, 1, 'wrong', false, 0],
  ];
  for (const [guess, wager, status, exact, delta] of cases) {
    const outcome = playOne(q, { self: 7, guess, wager }, { self: 40, guess: 7, wager: 2 });
    assert.deepEqual(outcome.a, { status, exact, delta }, `guess ${guess} wager ${wager}`);
    assert.deepEqual(outcome.b, { status: 'right', exact: true, delta: 3 });
  }

  const strict = playOne(number('s-3', 1, 0), { self: 5, guess: 11, wager: 2 }, { self: 10, guess: 5, wager: 1 });
  assert.deepEqual(strict.a, { status: 'wrong', exact: false, delta: -1 });
  assert.deepEqual(strict.b, { status: 'right', exact: true, delta: 2 });
});

test('scoring: wager defaults to 1 and a safe miss costs nothing', () => {
  const outcome = playOne(choice('s-4', 1), { self: 0, guess: 1 }, { self: 1, guess: 2 });
  assert.deepEqual(outcome.a, { status: 'right', exact: false, delta: 1 });
  assert.deepEqual(outcome.b, { status: 'wrong', exact: false, delta: 0 });
  assert.ok(!Object.is(outcome.b.delta, -0), 'no negative zero');
});

test('resubmitting before both are in replaces the answer', () => {
  const state = begin(single(choice('r-1', 1)));
  submit(state, 'a', { self: 0, guess: 0, wager: 3 });
  submit(state, 'a', { self: 1, guess: 2, wager: 1 });
  assert.deepEqual(game.view(state, 'a', T0).me, { submitted: true, self: 1, guess: 2, wager: 1 });
  submit(state, 'b', { self: 2, guess: 1, wager: 2 });
  const { reveal } = game.view(state, 'a', T0);
  assert.deepEqual(reveal.wager, { a: 1, b: 2 });
  assert.equal(reveal.outcome.a.delta, 1);
  assert.equal(reveal.outcome.b.delta, 2);
  assert.ok(game.act(state, 'a', { type: 'submit', self: 0, guess: 0 }, T0).error, 'locked after reveal');
});

test('timeouts: intro, answer and reveal advance on tick', () => {
  let state = newGame({ content: { questions: [choice('t-1', 1), number('t-2', 1)] }, heat: 1, rounds: 2 });
  assert.equal(state.deadline, T0 + 30_000);
  state = game.tick(state, T0 + 29_999);
  assert.equal(state.phase, 'intro');
  state = game.tick(state, T0 + 30_000);
  assert.equal(state.phase, 'answer');
  assert.equal(state.deadline, T0 + 30_000 + 75_000);

  // A pause shifts the deadline forward; the old deadline must not fire.
  state.deadline += 10_000;
  state = game.tick(state, T0 + 105_000);
  assert.equal(state.phase, 'answer');

  const q = state.questions[state.index];
  const sub = q.type === 'number' ? { self: 5, guess: 5, wager: 3 } : { self: 0, guess: 0, wager: 3 };
  submit(state, 'a', sub, T0 + 106_000);
  state = game.tick(state, T0 + 115_000);
  assert.equal(state.phase, 'reveal');
  const { reveal } = game.view(state, 'b', T0 + 115_000);
  assert.deepEqual(reveal.outcome.a, { status: 'void', exact: false, delta: 0 });
  assert.deepEqual(reveal.outcome.b, { status: 'missed', exact: false, delta: 0 });
  assert.deepEqual(reveal.self, { a: sub.self, b: null });
  assert.deepEqual(reveal.guess, { a: sub.guess, b: null });
  assert.deepEqual(state.score, { a: 0, b: 0 });

  state = game.tick(state, T0 + 115_000 + 24_999);
  assert.equal(state.phase, 'reveal');
  state = game.tick(state, T0 + 115_000 + 25_000);
  assert.equal(state.phase, 'answer');
  assert.equal(state.index, 1);

  state = game.tick(state, state.deadline);
  assert.equal(state.phase, 'reveal');
  assert.deepEqual(game.view(state, 'a', 0).reveal.outcome.a, { status: 'missed', exact: false, delta: 0 });
  assert.deepEqual(game.view(state, 'a', 0).reveal.outcome.b, { status: 'missed', exact: false, delta: 0 });
  state = game.tick(state, state.deadline);
  assert.equal(state.phase, 'done');
  assert.equal(game.tick(state, T0 * 10), state);

  const result = game.result(state);
  assert.deepEqual(result.points, { a: 0, b: 0 });
  assert.deepEqual(result.used.sort(), ['t-1', 't-2']);
  assert.ok(result.highlights.includes('Bilal ran out of time 2 times'));
});

test('invalid input returns { error } and leaves state untouched', () => {
  const state = newGame({ content: { questions: [choice('i-1', 1), number('i-2', 1, 1)] }, heat: 1, rounds: 2 });
  const rejects = (seat, action, label) => {
    const before = JSON.stringify(state);
    const res = game.act(state, seat, action, T0);
    assert.equal(typeof res?.error, 'string', label ?? JSON.stringify(action));
    assert.equal(JSON.stringify(state), before, `state changed by ${label ?? JSON.stringify(action)}`);
  };

  rejects('a', { type: 'submit', self: 0, guess: 0 });
  rejects('a', { type: 'next' });
  for (const action of [null, undefined, 'ready', 42, [], {}, { type: 'toString' }, { type: '__proto__' }, { type: 'constructor' }]) {
    rejects('a', action, String(JSON.stringify(action)));
  }
  rejects('c', { type: 'ready' }, 'bad seat');

  begin(state);
  const q = state.questions[state.index];
  const max = q.type === 'choice' ? q.options.length - 1 : q.max;
  const min = q.type === 'choice' ? 0 : q.min;
  const bad = [
    { type: 'ready' },
    { type: 'next' },
    { type: 'submit' },
    { type: 'submit', self: min },
    { type: 'submit', guess: min },
    { type: 'submit', self: max + 1, guess: min },
    { type: 'submit', self: min, guess: min - 1 },
    { type: 'submit', self: 0.5, guess: min },
    { type: 'submit', self: String(min), guess: min },
    { type: 'submit', self: min, guess: null },
    { type: 'submit', self: min, guess: min, wager: 0 },
    { type: 'submit', self: min, guess: min, wager: 4 },
    { type: 'submit', self: min, guess: min, wager: '2' },
    { type: 'submit', self: min, guess: min, wager: 2.5 },
    { type: 'submit', self: Infinity, guess: min },
    { type: 'submit', self: { valueOf: () => 1 }, guess: min },
  ];
  for (const action of bad) rejects('a', action);
  assert.equal(state.phase, 'answer');
  assert.deepEqual(state.subs, { a: null, b: null });

  submit(state, 'a', { self: min, guess: max, wager: 2 });
  submit(state, 'b', { self: max, guess: min, wager: 2 });
  rejects('a', { type: 'submit', self: min, guess: min });
  rejects('a', { type: 'ready' });
});

test('leak: the opponent answer, guess and wager stay hidden until reveal', () => {
  for (const q of [number('l-1', 1), choice('l-2', 1)]) {
    const state = single(q);
    for (const seat of ['a', 'b']) {
      const intro = game.view(state, seat, T0);
      assert.equal(intro.phase, 'intro');
      assert.equal('question' in intro || 'reveal' in intro || 'me' in intro || 'them' in intro, false);
    }
    begin(state);

    const before = JSON.stringify(game.view(state, 'a', T0));
    const secret = q.type === 'number' ? { self: 777, guess: 913, wager: 3 } : { self: 2, guess: 1, wager: 3 };
    submit(state, 'b', secret);
    const after = game.view(state, 'a', T0);
    assert.deepEqual(after.them, { submitted: true });
    assert.deepEqual(after.me, { submitted: false });
    assert.equal(JSON.stringify({ ...after, them: { submitted: false } }), before, 'only the submitted flag changed');
    if (q.type === 'number') {
      const json = JSON.stringify(after);
      assert.ok(!json.includes('777') && !json.includes('913'), 'sentinels leaked');
    }
    assertNoLeak(state, 'a');

    // Resubmitting with new values still changes nothing the other seat can see.
    submit(state, 'b', q.type === 'number' ? { self: 12, guess: 34, wager: 1 } : { self: 0, guess: 0, wager: 1 });
    assert.equal(JSON.stringify(game.view(state, 'a', T0)), JSON.stringify(after));

    // The other direction: Asha submits, Bilal must see only the flag.
    const mirror = begin(single(q));
    submit(mirror, 'a', secret);
    assert.deepEqual(game.view(mirror, 'b', T0).them, { submitted: true });
    assertNoLeak(mirror, 'b');
    assert.deepEqual(game.view(mirror, 'a', T0).me, { submitted: true, ...secret });

    // Reveal shows everything.
    submit(mirror, 'b', q.type === 'number' ? { self: 1, guess: 1 } : { self: 0, guess: 0 });
    assert.deepEqual(game.view(mirror, 'b', T0).reveal.self.a, secret.self);
  }
});

test('view always carries phase and deadline', () => {
  let state = newGame({ rounds: 2 });
  const phases = new Set();
  for (let i = 0; i < 20 && !state.finished; i++) {
    for (const seat of ['a', 'b']) {
      const view = game.view(state, seat, T0);
      assert.equal(typeof view.phase, 'string');
      assert.ok(view.deadline === null || typeof view.deadline === 'number');
      phases.add(view.phase);
      assertNoLeak(state, seat);
    }
    state = game.tick(state, state.deadline);
  }
  assert.deepEqual([...phases].sort(), ['answer', 'intro', 'reveal']);
  assert.equal(game.view(state, 'a', T0).phase, 'done');
  assert.equal(game.view(state, 'a', T0).deadline, null);
});
