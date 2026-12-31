import { test } from 'node:test';
import assert from 'node:assert/strict';
import game, { markGuess } from '../../server/games/secretword.js';
import { makeRng } from '../../server/lib/rng.js';

const NAMES = { a: 'Ana', b: 'Ben' };
const CONTENT = { answers: ['ghost', 'vodka', 'nymph', 'Jumpy', 'bad1', 'toolong'], spicy: ['flirt', 'smooq'] };
const WRONG = ['crane', 'brick', 'plumb', 'fjord', 'zesty', 'waltz', 'tiger', 'lemon'];

function fresh({ rounds = 1, used = [], content = CONTENT, seed = 7 } = {}) {
  return game.create({ seats: ['a', 'b'], names: NAMES, content, used, rng: makeRng(seed), heat: 2, rounds, now: 0 });
}

function play(state, seat, action, now = 1) {
  const out = game.act(state, seat, action, now);
  assert.equal(out.error, undefined, `${seat} ${JSON.stringify(action)} failed: ${out.error}`);
  return out;
}

function toRace(state, words = { a: 'quilt', b: 'mango' }) {
  play(state, 'a', { type: 'ready' });
  play(state, 'b', { type: 'ready' });
  play(state, 'a', { type: 'set', word: words.a });
  play(state, 'b', { type: 'set', word: words.b });
  assert.equal(state.phase, 'race');
  return state;
}

function wrongFor(secret, count) {
  return WRONG.filter((w) => w !== secret).slice(0, count);
}

function failBoard(state, seat) {
  const secret = state.secrets[seat === 'a' ? 'b' : 'a'].word;
  for (const word of wrongFor(secret, 6)) play(state, seat, { type: 'guess', word });
}

function finishReveal(state) {
  play(state, 'a', { type: 'next' });
  play(state, 'b', { type: 'next' });
}

test('marks greens first, then yellows by remaining counts', () => {
  assert.equal(markGuess('crane', 'crane'), 'ggggg');
  assert.equal(markGuess('eerie', 'crane'), 'xxyxg');
  assert.equal(markGuess('paper', 'apple'), 'yygyx');
  assert.equal(markGuess('speed', 'abide'), 'xxyxy');
  assert.equal(markGuess('lemon', 'quilt'), 'yxxxx');
});

test('full block from intro to result with both seats', () => {
  const state = fresh();
  assert.equal(game.view(state, 'a', 0).phase, 'intro');
  play(state, 'a', { type: 'ready' });
  assert.equal(state.phase, 'intro');
  play(state, 'b', { type: 'ready' });
  assert.equal(state.phase, 'set');

  play(state, 'a', { type: 'set', word: 'MANGO' });
  assert.equal(state.phase, 'set');
  assert.deepEqual(game.view(state, 'b', 1).locked, { a: true, b: false });
  play(state, 'b', { type: 'random' });
  assert.equal(state.phase, 'race');
  const secretB = state.secrets.b.word;
  assert.ok(['ghost', 'vodka', 'nymph', 'jumpy'].includes(secretB));
  assert.equal(game.view(state, 'b', 1).mine.source, 'random');

  play(state, 'a', { type: 'guess', word: wrongFor(secretB, 1)[0] });
  play(state, 'a', { type: 'guess', word: secretB.toUpperCase() });
  assert.equal(state.boards.a.solved, true);
  assert.equal(state.boards.a.place, 1);
  assert.equal(state.phase, 'race');
  assert.equal(game.result(state), null);

  failBoard(state, 'b');
  assert.equal(state.phase, 'reveal');
  const reveal = game.view(state, 'b', 2).reveal;
  assert.deepEqual(reveal.words, { a: 'mango', b: secretB });
  assert.deepEqual(reveal.gained, { a: 5 + 2 + 1, b: 0 });
  assert.equal(game.result(state), null);

  finishReveal(state);
  assert.equal(state.phase, 'done');
  assert.equal(game.view(state, 'a', 3).deadline, null);
  const result = game.result(state);
  assert.deepEqual(result.points, { a: 8, b: 0 });
  assert.deepEqual(result.used.sort(), ['mango', secretB].sort());
  assert.ok(result.highlights.length >= 1 && result.highlights.length <= 3);
  assert.ok(result.highlights.some((line) => line.includes('Ana') && line.includes('Ben')));
});

test('scoring: guesses, first bonus by solve order, stump bonus', () => {
  const both = toRace(fresh());
  play(both, 'a', { type: 'guess', word: 'crane' });
  play(both, 'a', { type: 'guess', word: 'brick' });
  play(both, 'a', { type: 'guess', word: 'mango' });
  play(both, 'b', { type: 'guess', word: 'quilt' });
  assert.deepEqual(both.score, { a: 4 + 2, b: 6 });

  const neither = toRace(fresh());
  failBoard(neither, 'a');
  failBoard(neither, 'b');
  assert.deepEqual(neither.score, { a: 1, b: 1 });
  finishReveal(neither);
  assert.deepEqual(game.result(neither).highlights, ['Nobody cracked a single word. Ruthless setters.']);

  const last = toRace(fresh());
  failBoard(last, 'a');
  for (const word of wrongFor('quilt', 5)) play(last, 'b', { type: 'guess', word });
  play(last, 'b', { type: 'guess', word: 'quilt' });
  assert.deepEqual(last.score, { a: 0, b: 1 + 2 + 1 });
});

test('multi round block resets boards and sums scores', () => {
  const state = toRace(fresh({ rounds: 2 }));
  play(state, 'a', { type: 'guess', word: 'mango' });
  play(state, 'b', { type: 'guess', word: 'quilt' });
  finishReveal(state);
  assert.equal(state.phase, 'set');
  assert.equal(state.round, 2);
  assert.equal(game.view(state, 'a', 1).board.rows.length, 0);
  assert.equal(game.result(state), null);
  play(state, 'a', { type: 'random', spicy: true });
  play(state, 'b', { type: 'random', spicy: true });
  assert.notEqual(state.secrets.a.word, state.secrets.b.word);
  assert.equal(state.secrets.a.source, 'spicy');
  failBoard(state, 'a');
  failBoard(state, 'b');
  finishReveal(state);
  const result = game.result(state);
  assert.deepEqual(result.points, { a: 6 + 2 + 1, b: 6 + 1 });
  assert.equal(result.used.length, 4);
});

test('timeouts advance every phase through tick', () => {
  const state = fresh();
  assert.equal(game.tick(state, 29_999).phase, 'intro');
  game.tick(state, 30_000);
  assert.equal(state.phase, 'set');
  assert.equal(state.deadline, 30_000 + 75_000);

  play(state, 'a', { type: 'set', word: 'zzzzz' }, 31_000);
  assert.equal(state.secrets.a.inDict, false);
  game.tick(state, 105_000);
  assert.equal(state.phase, 'race');
  assert.equal(state.secrets.b.source, 'auto');
  assert.ok(['ghost', 'vodka', 'nymph', 'jumpy'].includes(state.secrets.b.word));
  assert.equal(state.deadline, 105_000 + 300_000);

  play(state, 'b', { type: 'guess', word: 'zzzzz' }, 106_000);
  assert.equal(state.boards.b.solved, true);
  assert.deepEqual(game.act(state, 'a', { type: 'guess', word: 'crane' }, 405_000), { error: 'Time is up' });
  game.tick(state, 405_000);
  assert.equal(state.phase, 'reveal');
  assert.equal(state.boards.a.failed, true);
  assert.deepEqual(state.score, { a: 0, b: 6 + 2 + 1 });

  game.tick(state, 405_000 + 24_999);
  assert.equal(state.phase, 'reveal');
  game.tick(state, 405_000 + 25_000);
  assert.equal(state.phase, 'done');
  assert.deepEqual(game.result(state).points, { a: 0, b: 9 });
});

test('invalid input returns an error and leaves state untouched', () => {
  const state = fresh();
  const cases = [
    ['a', null],
    ['a', 'ready'],
    ['a', {}],
    ['a', { type: 'nope' }],
    ['a', { type: '__proto__' }],
    ['a', { type: 'toString' }],
    ['a', { type: 'guess', word: 'crane' }],
    ['c', { type: 'ready' }],
  ];
  const expectErrors = (list) => {
    for (const [seat, action] of list) {
      const before = JSON.stringify(state);
      const out = game.act(state, seat, action, 1);
      assert.equal(typeof out.error, 'string', JSON.stringify(action));
      assert.equal(JSON.stringify(state), before);
    }
  };
  expectErrors(cases);

  play(state, 'a', { type: 'ready' });
  play(state, 'b', { type: 'ready' });
  expectErrors([
    ['a', { type: 'set', word: 'abc' }],
    ['a', { type: 'set', word: 'abcdef' }],
    ['a', { type: 'set', word: 'ab1de' }],
    ['a', { type: 'set', word: 12345 }],
    ['a', { type: 'set', word: 'x'.repeat(10_000) }],
    ['a', { type: 'set' }],
    ['a', { type: 'guess', word: 'crane' }],
    ['a', { type: 'next' }],
  ]);

  play(state, 'a', { type: 'set', word: 'quilt' });
  play(state, 'b', { type: 'set', word: 'smooq' });
  play(state, 'a', { type: 'guess', word: 'crane' });
  expectErrors([
    ['a', { type: 'guess', word: 'zzzzz' }],
    ['a', { type: 'guess', word: 'crane' }],
    ['a', { type: 'guess', word: 'cran' }],
    ['a', { type: 'guess', word: ['crane'] }],
    ['a', { type: 'set', word: 'mango' }],
    ['a', { type: 'random' }],
    ['b', { type: 'next' }],
  ]);

  play(state, 'a', { type: 'guess', word: 'smooq' });
  assert.equal(state.boards.a.solved, true);
  expectErrors([['a', { type: 'guess', word: 'brick' }]]);
});

test('content words outside the dictionary are valid guesses', () => {
  const state = toRace(fresh(), { a: 'quilt', b: 'ghost' });
  play(state, 'a', { type: 'guess', word: 'smooq' });
  assert.equal(state.boards.a.rows.length, 1);
});

test('random words avoid used content and each other', () => {
  const state = fresh({ used: ['ghost', 'vodka', 'nymph'] });
  play(state, 'a', { type: 'ready' });
  play(state, 'b', { type: 'ready' });
  play(state, 'a', { type: 'random' });
  assert.equal(state.secrets.a.word, 'jumpy');
  play(state, 'a', { type: 'random' });
  assert.ok(['ghost', 'vodka', 'nymph'].includes(state.secrets.a.word));
  play(state, 'b', { type: 'random' });
  assert.notEqual(state.secrets.b.word, state.secrets.a.word);
});

test('works without content', () => {
  const state = fresh({ content: null });
  game.tick(state, 30_000);
  game.tick(state, 105_000);
  assert.equal(state.phase, 'race');
  assert.match(state.secrets.a.word, /^[a-z]{5}$/);
});

function assertHidden(state, seat, secrets, phaseLabel) {
  const json = JSON.stringify(game.view(state, seat, 1));
  for (const word of secrets) assert.ok(!json.includes(word), `${seat} sees ${word} in ${phaseLabel}`);
  for (const key of ['seed', 'pool', 'extras', 'history']) assert.ok(!json.includes(`"${key}"`), `${key} leaked`);
}

test('views never leak the opponent secret or guess letters before reveal', () => {
  const state = fresh();
  const hiddenFromA = () => ['mango', 'plumb', 'fjord'];
  const hiddenFromB = () => ['quilt', 'crane', 'brick'];
  const check = (label, fromA = hiddenFromA(), fromB = hiddenFromB()) => {
    assertHidden(state, 'a', fromA, label);
    assertHidden(state, 'b', fromB, label);
  };

  check('intro');
  play(state, 'a', { type: 'ready' });
  play(state, 'b', { type: 'ready' });
  check('set, nobody locked');
  play(state, 'a', { type: 'set', word: 'quilt' });
  check('set, a locked');
  play(state, 'b', { type: 'random', spicy: true });
  state.secrets.b = { word: 'mango', source: 'spicy', inDict: true };
  assert.equal(state.phase, 'race');
  check('race start', [...hiddenFromA(), 'spicy']);

  play(state, 'a', { type: 'guess', word: 'crane' });
  play(state, 'b', { type: 'guess', word: 'plumb' });
  play(state, 'a', { type: 'guess', word: 'brick' });
  play(state, 'b', { type: 'guess', word: 'fjord' });
  check('race midway', [...hiddenFromA(), 'spicy']);
  const masked = game.view(state, 'a', 1).theirs;
  assert.equal(masked.rows.length, 2);
  assert.ok(masked.rows.every((row) => Object.keys(row).join() === 'marks'));

  play(state, 'a', { type: 'guess', word: 'mango' });
  check('race, a solved', ['plumb', 'fjord', 'spicy'], ['crane', 'brick']);

  for (const word of ['crane', 'brick', 'zesty', 'waltz']) play(state, 'b', { type: 'guess', word });
  assert.equal(state.phase, 'reveal');
  const open = JSON.stringify(game.view(state, 'a', 1));
  for (const word of ['mango', 'quilt', 'plumb', 'fjord', 'spicy']) assert.ok(open.includes(word));
});
