import { test } from 'node:test';
import assert from 'node:assert/strict';
import game from '../../server/games/ttol.js';
import { makeRng } from '../../server/lib/rng.js';

const T0 = 1_000_000;
const names = { a: 'Asha', b: 'Bilal' };
const content = {
  themes: [
    { id: 'f-1', tier: 1, theme: 'Fixture tier one A' },
    { id: 'f-2', tier: 1, theme: 'Fixture tier one B' },
    { id: 'f-3', tier: 2, theme: 'Fixture tier two A' },
    { id: 'f-4', tier: 2, theme: 'Fixture tier two B' },
    { id: 'f-5', tier: 3, theme: 'Fixture tier three' },
    { id: 'f-6', tier: 4, theme: 'Fixture tier four' },
  ],
};

const setOf = (tag, lie = 1) => ({
  type: 'submit',
  statements: [`${tag} first statement`, `${tag} second statement`, `${tag} third statement`],
  lie,
});

function fresh(overrides = {}) {
  return game.create({ seats: ['a', 'b'], names, content, used: [], rng: makeRng(7), heat: 2, rounds: 2, now: T0, ...overrides });
}

function act(state, seat, action, now = T0) {
  const out = game.act(state, seat, action, now);
  assert.equal(out.error, undefined, `unexpected error: ${out.error}`);
  return out;
}

function toWrite(state) {
  act(state, 'a', { type: 'ready' });
  return act(state, 'b', { type: 'ready' });
}

// Index the guesser has to tap to catch the lie, read from server state like a cheater could not.
function lieIndexFor(state) {
  const order = state.orders[state.turn][state.author];
  return order.indexOf(state.sets[state.author].lie);
}

function wrongIndexFor(state) {
  return [0, 1, 2].find((i) => i !== lieIndexFor(state));
}

function allKeys(value, out = new Set()) {
  if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      out.add(key);
      allKeys(inner, out);
    }
  }
  return out;
}

test('create starts in intro with a 30 s deadline and plain JSON state', () => {
  const state = fresh();
  assert.equal(state.phase, 'intro');
  assert.equal(state.deadline, T0 + 30_000);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  const view = game.view(state, 'a', T0);
  assert.equal(view.phase, 'intro');
  assert.equal(view.theme, null);
  assert.equal(game.result(state), null);
});

test('themes stay within heat, avoid used ids, and prefer tiers near heat', () => {
  const state = fresh({ heat: 2, used: ['f-3'] });
  const ids = state.themes.map((t) => t.id);
  assert.equal(ids.length, 2);
  assert.ok(!ids.includes('f-3'));
  assert.ok(!ids.includes('f-5') && !ids.includes('f-6'));
  assert.equal(ids[0], 'f-4');

  const hot = fresh({ heat: 4, rounds: 1 });
  assert.equal(hot.themes[0].id, 'f-6');
});

test('themes fall back to reuse when the fresh pool runs dry, and to a generic theme with no content', () => {
  const state = fresh({ heat: 1, used: ['f-1', 'f-2'], rounds: 2 });
  assert.deepEqual(state.themes.map((t) => t.id).sort(), ['f-1', 'f-2']);

  const empty = fresh({ content: null });
  toWrite(empty);
  assert.equal(typeof game.view(empty, 'a', T0).theme, 'string');
  act(empty, 'a', setOf('x'));
  act(empty, 'b', setOf('y'));
  while (!empty.finished) game.tick(empty, empty.deadline);
  assert.deepEqual(game.result(empty).used, []);
});

test('full block: both seats play every phase from intro to result', () => {
  const state = fresh();
  act(state, 'a', { type: 'ready' });
  assert.equal(state.phase, 'intro');
  assert.equal(game.view(state, 'b', T0).ready.a, true);
  act(state, 'b', { type: 'ready' }, T0 + 1000);
  assert.equal(state.phase, 'write');
  assert.equal(state.deadline, T0 + 1000 + 180_000);
  assert.equal(game.view(state, 'a', T0).theme, state.themes[0].theme);

  // Turn 1: b catches a, a is fooled by b.
  act(state, 'a', setOf('Alpha', 0));
  act(state, 'b', setOf('Bravo', 2));
  assert.equal(state.phase, 'guess');
  assert.equal(state.author, 'a');
  assert.equal(state.deadline, T0 + 90_000);
  act(state, 'b', { type: 'guess', index: lieIndexFor(state) });
  assert.equal(state.phase, 'reveal');
  assert.deepEqual(state.score, { a: 0, b: 3 });
  assert.equal(state.deadline, T0 + 25_000);
  act(state, 'a', { type: 'next' });
  assert.equal(state.phase, 'reveal');
  act(state, 'b', { type: 'next' });
  assert.equal(state.phase, 'guess');
  assert.equal(state.author, 'b');
  act(state, 'a', { type: 'guess', index: wrongIndexFor(state) });
  assert.deepEqual(state.score, { a: 0, b: 6 });
  toNextPhase(state);

  // Turn 2: a catches b, b is fooled by a.
  assert.equal(state.phase, 'write');
  assert.equal(game.view(state, 'b', T0).turn, 2);
  assert.equal(game.view(state, 'b', T0).theme, state.themes[1].theme);
  assert.equal(game.view(state, 'a', T0).mine, null);
  act(state, 'a', setOf('Alpha two', 1));
  act(state, 'b', setOf('Bravo two', 1));
  act(state, 'b', { type: 'guess', index: wrongIndexFor(state) });
  toNextPhase(state);
  act(state, 'a', { type: 'guess', index: lieIndexFor(state) });
  assert.equal(game.result(state), null);
  toNextPhase(state);

  assert.equal(state.phase, 'done');
  assert.equal(state.deadline, null);
  const view = game.view(state, 'a', T0);
  assert.equal(view.phase, 'done');
  assert.deepEqual(view.tally.b, { fooled: 1, caught: 1, guessed: 2, timeouts: 0 });

  const result = game.result(state);
  assert.deepEqual(result.points, { a: 6, b: 6 });
  assert.deepEqual(result.used, state.themes.map((t) => t.id));
  assert.ok(result.highlights.length >= 1 && result.highlights.length <= 3);
  assert.ok(result.highlights.every((line) => typeof line === 'string' && !line.includes('—')));
});

function toNextPhase(state) {
  act(state, 'a', { type: 'next' });
  act(state, 'b', { type: 'next' });
}

test('scoring: catching pays the guesser 3, fooling pays the author 3, a timed out guess counts as fooled', () => {
  const caught = fresh({ rounds: 1 });
  toWrite(caught);
  act(caught, 'a', setOf('A'));
  act(caught, 'b', setOf('B'));
  act(caught, 'b', { type: 'guess', index: lieIndexFor(caught) });
  assert.deepEqual(caught.score, { a: 0, b: 3 });
  assert.deepEqual(game.view(caught, 'a', T0).delta, { a: 0, b: 3 });
  toNextPhase(caught);
  act(caught, 'a', { type: 'guess', index: wrongIndexFor(caught) });
  assert.deepEqual(caught.score, { a: 0, b: 6 });
  assert.deepEqual(game.view(caught, 'b', T0).delta, { a: 0, b: 3 });
  assert.equal(game.view(caught, 'b', T0).caught, false);

  const timed = fresh({ rounds: 1 });
  toWrite(timed);
  act(timed, 'a', setOf('A'));
  act(timed, 'b', setOf('B'));
  game.tick(timed, timed.deadline);
  assert.equal(timed.phase, 'reveal');
  assert.deepEqual(timed.score, { a: 3, b: 0 });
  const view = game.view(timed, 'b', T0);
  assert.equal(view.timedOut, true);
  assert.equal(view.caught, false);
  assert.equal(view.picked, null);
});

test('dominant block lands in the 12 point budget', () => {
  const state = fresh({ rounds: 2 });
  toWrite(state);
  for (let turn = 0; turn < 2; turn += 1) {
    act(state, 'a', setOf(`A${turn}`));
    act(state, 'b', setOf(`B${turn}`));
    act(state, 'b', { type: 'guess', index: wrongIndexFor(state) });
    toNextPhase(state);
    act(state, 'a', { type: 'guess', index: lieIndexFor(state) });
    toNextPhase(state);
  }
  const result = game.result(state);
  assert.deepEqual(result.points, { a: 12, b: 0 });
  assert.ok(result.highlights.some((line) => line.includes('Asha is a human lie detector')));
  assert.ok(result.highlights.some((line) => line.includes('Asha fooled Bilal twice')));
});

test('resubmitting replaces the set until both are in', () => {
  const state = fresh();
  toWrite(state);
  act(state, 'a', setOf('Old'));
  act(state, 'a', setOf('New', 2));
  assert.equal(state.phase, 'write');
  assert.deepEqual(game.view(state, 'a', T0).mine, { statements: setOf('New').statements, lie: 2 });
  act(state, 'b', setOf('B'));
  assert.equal(state.phase, 'guess');
  assert.equal(game.act(state, 'a', setOf('Late'), T0).error, 'Not allowed right now');
});

test('statements are trimmed and whitespace collapsed before length checks', () => {
  const state = fresh();
  toWrite(state);
  act(state, 'a', { type: 'submit', statements: ['  abc  ', 'two\n\nlines here', 'x'.repeat(140)], lie: 0 });
  assert.deepEqual(state.sets.a.statements, ['abc', 'two lines here', 'x'.repeat(140)]);
});

test('timeouts via tick move every phase on and skip sets nobody submitted', () => {
  const state = fresh();
  assert.equal(game.tick(state, T0 + 29_999).phase, 'intro');
  game.tick(state, T0 + 30_000);
  assert.equal(state.phase, 'write');
  const writeEnd = state.deadline;

  act(state, 'b', setOf('Only b'));
  game.tick(state, writeEnd - 1);
  assert.equal(state.phase, 'write');
  game.tick(state, writeEnd);
  assert.equal(state.phase, 'guess');
  assert.equal(state.author, 'b');
  assert.deepEqual(state.skipped, { a: 1, b: 0 });

  const guessEnd = state.deadline;
  game.tick(state, guessEnd);
  assert.equal(state.phase, 'reveal');
  assert.deepEqual(state.score, { a: 0, b: 3 });

  game.tick(state, state.deadline);
  assert.equal(state.phase, 'write');
  assert.equal(state.turn, 1);

  game.tick(state, state.deadline);
  assert.equal(state.turn, 2);
  assert.equal(state.phase, 'done');
  assert.deepEqual(state.skipped, { a: 2, b: 1 });
  assert.equal(game.tick(state, state.deadline ?? T0 * 10).phase, 'done');

  const result = game.result(state);
  assert.deepEqual(result.points, { a: 0, b: 3 });
  assert.ok(result.highlights.some((line) => line.startsWith('Asha forgot to lie twice')));
});

test('a single tick never cascades through more than one phase', () => {
  const state = fresh();
  game.tick(state, T0 + 10 * 60_000);
  assert.equal(state.phase, 'write');
  assert.equal(state.deadline, T0 + 10 * 60_000 + 180_000);
});

test('invalid input returns { error } and leaves state alone', () => {
  const state = fresh();
  const bad = (seat, action, phase) => {
    const before = JSON.stringify(state);
    const out = game.act(state, seat, action, T0);
    assert.equal(typeof out.error, 'string', `expected error for ${JSON.stringify(action)}`);
    assert.equal(JSON.stringify(state), before);
    assert.equal(state.phase, phase);
  };

  bad('a', null, 'intro');
  bad('a', 'ready', 'intro');
  bad('a', {}, 'intro');
  bad('a', { type: 42 }, 'intro');
  bad('a', { type: '__proto__' }, 'intro');
  bad('a', { type: 'constructor' }, 'intro');
  bad('a', { type: 'hasOwnProperty' }, 'intro');
  bad('c', { type: 'ready' }, 'intro');
  bad('a', setOf('Early'), 'intro');
  bad('a', { type: 'guess', index: 0 }, 'intro');

  toWrite(state);
  bad('a', { type: 'submit' }, 'write');
  bad('a', { type: 'submit', statements: 'one two three', lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['one', 'two'], lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['one', 'two', 'three', 'four'], lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['one', 'two', 3], lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['one', 'two', '  x  '], lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['one', 'two', 'y'.repeat(141)], lie: 0 }, 'write');
  bad('a', { type: 'submit', statements: ['same', 'Same', 'other'], lie: 0 }, 'write');
  for (const lie of [undefined, null, -1, 3, 1.5, '1', true]) {
    bad('a', { type: 'submit', statements: ['one', 'two', 'three'], lie }, 'write');
  }
  bad('a', { type: 'guess', index: 0 }, 'write');
  bad('a', { type: 'next' }, 'write');

  act(state, 'a', setOf('A'));
  act(state, 'b', setOf('B'));
  bad('a', { type: 'guess', index: 0 }, 'guess');
  for (const index of [undefined, null, -1, 3, 0.5, '0', [0]]) bad('b', { type: 'guess', index }, 'guess');
  bad('b', { type: 'next' }, 'guess');

  act(state, 'b', { type: 'guess', index: 0 });
  bad('b', { type: 'guess', index: 1 }, 'reveal');
  bad('a', setOf('Again'), 'reveal');
});

test('leak: views never expose the opponent hidden data in any phase', () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const state = fresh({ rng: makeRng(seed), rounds: 1 });
    const views = () => ({ a: game.view(state, 'a', T0), b: game.view(state, 'b', T0) });

    toWrite(state);
    act(state, 'a', setOf('ALPHA', seed % 3));
    let v = views();
    assert.ok(!JSON.stringify(v.b).includes('ALPHA'), 'write: b sees a statements');
    assert.equal(v.b.submitted.a, true);
    assert.equal(v.b.mine, null);

    act(state, 'b', setOf('BRAVO', (seed + 1) % 3));
    assert.equal(state.phase, 'guess');
    v = views();
    assert.ok(!JSON.stringify(v.a).includes('BRAVO'), 'guess on a: a sees b statements');
    assert.ok(!allKeys(v.b).has('lie'), 'guess on a: guesser sees the lie');
    assert.ok(!allKeys(v.a).has('picked') && !allKeys(v.b).has('picked'), 'guess on a: guess visible');
    assert.deepEqual(v.b.statements, state.orders[0].a.map((i) => state.sets.a.statements[i]));
    assertGuesserBlind(state, 'b');

    act(state, 'b', { type: 'guess', index: 0 });
    v = views();
    assert.ok(!JSON.stringify(v.a).includes('BRAVO'), 'reveal on a: a sees b statements');
    toNextPhase(state);

    assert.equal(state.author, 'b');
    v = views();
    assert.ok(!allKeys(v.a).has('lie'), 'guess on b: guesser sees the lie');
    assert.ok(!allKeys(v.b).has('picked'), 'guess on b: author sees the guess');
    assertGuesserBlind(state, 'a');
  }
});

// The guesser's view must be identical whichever statement is the lie and whatever the original order.
function assertGuesserBlind(state, guesser) {
  const author = state.author;
  const baseline = JSON.stringify(game.view(state, guesser, T0));
  const shown = game.view(state, guesser, T0).statements;
  for (const lie of [0, 1, 2]) {
    const twin = structuredClone(state);
    const order = twin.orders[twin.turn][author];
    twin.sets[author].lie = order[lie];
    assert.equal(JSON.stringify(game.view(twin, guesser, T0)), baseline, `lie at ${lie} changes the guesser view`);
    assert.deepEqual(game.view(twin, guesser, T0).statements, shown);
  }
}

test('guess and reveal show both players the same shuffled layout', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const state = fresh({ rng: makeRng(seed), rounds: 1 });
    toWrite(state);
    act(state, 'a', setOf('A', seed % 3));
    act(state, 'b', setOf('B'));
    const authorGuess = game.view(state, 'a', T0);
    const guesserGuess = game.view(state, 'b', T0);
    assert.deepEqual(authorGuess.statements, guesserGuess.statements);
    assert.equal(authorGuess.statements[authorGuess.lie], state.sets.a.statements[state.sets.a.lie]);

    const pick = seed % 3;
    act(state, 'b', { type: 'guess', index: pick });
    const author = game.view(state, 'a', T0);
    const guesser = game.view(state, 'b', T0);
    assert.deepEqual(author.statements, guesserGuess.statements);
    assert.deepEqual({ ...author, role: 'guesser' }, guesser);
    assert.equal(guesser.statements[guesser.lie], state.sets.a.statements[state.sets.a.lie]);
    assert.equal(guesser.picked, pick);
    assert.equal(author.caught, pick === guesser.lie);
    assert.equal(author.role, 'author');
  }
});

test('state survives a JSON round trip mid block', () => {
  let state = fresh();
  toWrite(state);
  act(state, 'a', setOf('A'));
  state = JSON.parse(JSON.stringify(state));
  act(state, 'b', setOf('B'));
  state = JSON.parse(JSON.stringify(state));
  act(state, 'b', { type: 'guess', index: lieIndexFor(state) });
  assert.deepEqual(state.score, { a: 0, b: 3 });
});
