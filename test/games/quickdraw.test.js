import { test } from 'node:test';
import assert from 'node:assert/strict';
import game, { WORDS, PAIRS } from '../../server/games/quickdraw.js';
import { makeRng } from '../../server/lib/rng.js';

const T0 = 1_000_000;
const NAMES = { a: 'Player A', b: 'Player B' };
const other = (seat) => (seat === 'a' ? 'b' : 'a');

function make(rounds = 5, seed = 7) {
  return game.create({ seats: ['a', 'b'], names: NAMES, content: null, used: [], rng: makeRng(seed), heat: 1, rounds, now: T0 });
}

function ok(next) {
  assert.ok(next && !next.error, `unexpected error: ${next?.error}`);
  return next;
}

function begin(state) {
  ok(game.act(state, 'a', { type: 'ready' }, T0 + 100));
  return ok(game.act(state, 'b', { type: 'ready' }, T0 + 200));
}

// Ticks a wait phase over its deadline; returns the go moment.
function toGo(state) {
  assert.equal(state.phase, 'wait');
  const now = state.deadline;
  ok(game.tick(state, now));
  assert.equal(state.phase, 'go');
  return now;
}

function winAction(state) {
  const { cur } = state;
  if (cur.kind === 'signal') return { type: 'tap' };
  if (cur.kind === 'oddone') return { type: 'pick', cell: cur.odd };
  return { type: 'typed', text: cur.word };
}

function wrongAction(state) {
  const { cur } = state;
  if (cur.kind === 'oddone') return { type: 'pick', cell: (cur.odd + 1) % 16 };
  return { type: 'typed', text: 'nope' };
}

function playDraw(state, winner, delay = 250) {
  const go = toGo(state);
  ok(game.act(state, winner, winAction(state), go + delay));
  assert.equal(state.phase, 'reveal');
  return go + delay;
}

function afterReveal(state) {
  assert.equal(state.phase, 'reveal');
  return ok(game.tick(state, state.deadline));
}

function timeoutDraw(state) {
  toGo(state);
  ok(game.tick(state, state.deadline));
  afterReveal(state);
}

function skipTo(state, kind) {
  while (state.cur.kind !== kind) timeoutDraw(state);
  return state;
}

function playBlock(state, winners) {
  for (const seat of winners) {
    playDraw(state, seat);
    afterReveal(state);
  }
  return state;
}

test('module shape and intro', () => {
  assert.equal(game.id, 'quickdraw');
  assert.equal(game.title, 'Quick Draw');
  assert.equal(game.contentFile, null);
  assert.equal(game.defaultRounds, 5);
  const state = make();
  const v = game.view(state, 'a', T0);
  assert.equal(v.phase, 'intro');
  assert.equal(v.deadline, T0 + 30_000);
  assert.equal(v.need, 3);
  assert.equal(game.result(state), null);
});

test('full block: intro, ready, draws to a sweep, result', () => {
  const state = make();
  ok(game.act(state, 'a', { type: 'ready' }, T0 + 100));
  assert.equal(state.phase, 'intro');
  assert.deepEqual(game.view(state, 'b', T0 + 100).ready, { a: true, b: false });
  ok(game.act(state, 'b', { type: 'ready' }, T0 + 200));
  assert.equal(state.phase, 'wait');
  playBlock(state, ['a', 'a', 'a']);
  assert.equal(state.phase, 'done');
  assert.equal(state.deadline, null);
  const res = game.result(state);
  assert.deepEqual(res.points, { a: 6, b: 0 });
  assert.deepEqual(res.used, []);
  assert.ok(res.highlights.length >= 1 && res.highlights.length <= 3);
  assert.equal(res.highlights[0], 'Player A won Quick Draw 3-0');
  assert.ok(res.highlights.every((line) => !line.includes('—')));
  const v = game.view(state, 'b', 0);
  assert.equal(v.phase, 'done');
  assert.equal(v.finished, true);
  assert.equal(v.outcome.winner, 'a');
});

test('scoring: +2 per draw, block ends on majority', () => {
  const close = begin(make(5));
  playBlock(close, ['a', 'b', 'a', 'b']);
  assert.equal(close.phase, 'wait');
  assert.equal(game.result(close), null);
  playBlock(close, ['b']);
  assert.deepEqual(game.result(close).points, { a: 4, b: 6 });
  assert.equal(game.result(close).highlights[0], 'Player B won Quick Draw 3-2');

  const tiebreak = begin(make(3));
  assert.equal(tiebreak.need, 2);
  playBlock(tiebreak, ['b', 'b']);
  assert.deepEqual(game.result(tiebreak).points, { a: 0, b: 4 });

  const even = begin(make(4));
  assert.equal(even.need, 3);
  playBlock(even, ['a', 'b', 'a', 'b']);
  assert.equal(even.phase, 'wait');
  playBlock(even, ['a']);
  assert.deepEqual(game.result(even).points, { a: 6, b: 4 });

  const one = begin(make(1));
  playBlock(one, ['a']);
  assert.deepEqual(game.result(one).points, { a: 2, b: 0 });
});

test('bad rounds fall back to the default', () => {
  for (const rounds of [0, -2, 2.5, '3', null]) assert.equal(make(rounds).rounds, 5);
});

test('intro auto-advances after 30 s', () => {
  const state = make();
  ok(game.tick(state, T0 + 29_999));
  assert.equal(state.phase, 'intro');
  ok(game.tick(state, T0 + 30_000));
  assert.equal(state.phase, 'wait');
  assert.equal(game.view(state, 'a', T0 + 30_000).draw, 1);
});

test('timeouts: nobody wins, draw is replayed with a different kind', () => {
  const state = begin(make());
  const first = state.cur.kind;
  const go = toGo(state);
  assert.equal(game.view(state, 'a', go).deadline, state.deadline);
  ok(game.tick(state, state.deadline - 1));
  assert.equal(state.phase, 'go');
  ok(game.tick(state, state.deadline));
  assert.equal(state.phase, 'reveal');
  const v = game.view(state, 'a', state.deadline);
  assert.equal(v.outcome.winner, null);
  assert.equal(v.outcome.reason, 'timeout');
  assert.deepEqual(v.wins, { a: 0, b: 0 });
  afterReveal(state);
  assert.equal(state.phase, 'wait');
  assert.notEqual(state.cur.kind, first);
  assert.equal(game.view(state, 'a', 0).draw, 2);
});

test('kinds cycle so consecutive draws differ', () => {
  const state = begin(make(5, 99));
  const kinds = [];
  for (let i = 0; i < 60; i++) {
    kinds.push(state.cur.kind);
    timeoutDraw(state);
  }
  for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
  assert.deepEqual(new Set(kinds), new Set(['signal', 'oddone', 'type']));
});

test('wait lengths: signal is random 1.5 to 5 s, the others a fixed 1.5 s', () => {
  const signalWaits = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const state = begin(make(5, seed));
    let started = T0 + 200;
    for (let i = 0; i < 6; i++) {
      const waited = state.deadline - started;
      if (state.cur.kind === 'signal') {
        assert.ok(waited >= 1500 && waited <= 5000, `wait ${waited}`);
        signalWaits.add(waited);
      } else {
        assert.equal(waited, 1500);
      }
      toGo(state);
      ok(game.tick(state, state.deadline));
      started = state.deadline;
      afterReveal(state);
    }
  }
  assert.ok(signalWaits.size > 10, 'signal wait should vary');
});

test('signal: first tap wins with reaction time, loser can log a late tap', () => {
  const state = skipTo(begin(make()), 'signal');
  const go = toGo(state);
  assert.equal(state.deadline, go + 3000);
  ok(game.act(state, 'b', { type: 'tap' }, go + 212));
  const v = game.view(state, 'a', go + 212);
  assert.equal(v.outcome.winner, 'b');
  assert.equal(v.outcome.reason, 'first');
  assert.equal(v.outcome.ms, 212);
  assert.ok(game.act(state, 'b', { type: 'tap' }, go + 230).error);
  ok(game.act(state, 'a', { type: 'tap' }, go + 305));
  assert.equal(game.view(state, 'b', go + 305).outcome.late, 305);
  assert.ok(game.act(state, 'a', { type: 'tap' }, go + 400).error);
  assert.deepEqual(state.wins, { a: 0, b: 1 });
});

test('signal: tapping during wait is a false start for the opponent', () => {
  const state = skipTo(begin(make()), 'signal');
  ok(game.act(state, 'a', { type: 'tap' }, state.deadline - 500));
  assert.equal(state.phase, 'reveal');
  const v = game.view(state, 'a', 0);
  assert.equal(v.outcome.winner, 'b');
  assert.equal(v.outcome.reason, 'false');
  assert.equal(v.outcome.ms, null);
  assert.ok(game.act(state, 'a', { type: 'tap' }, state.deadline - 100).error);
  assert.deepEqual(state.wins, { a: 0, b: 1 });
});

test('signal: reaction time survives a platform pause shift', () => {
  const state = skipTo(begin(make()), 'signal');
  const go = toGo(state);
  state.deadline += 60_000;
  ok(game.act(state, 'a', { type: 'tap' }, go + 60_000 + 150));
  assert.equal(state.cur.ms, 150);
});

test('oddone: wrong pick locks out, both wrong replays, correct wins', () => {
  const state = skipTo(begin(make()), 'oddone');
  const wait = game.view(state, 'a', 0);
  assert.equal(wait.grid, null);
  const go = toGo(state);
  const v = game.view(state, 'a', go);
  assert.equal(v.grid.length, 16);
  assert.equal(new Set(v.grid).size, 2);
  assert.equal(v.grid.filter((c) => c === v.grid[state.cur.odd]).length, 1);
  assert.equal(v.deadline, go + 8000);

  const wrong = (state.cur.odd + 3) % 16;
  ok(game.act(state, 'a', { type: 'pick', cell: wrong }, go + 900));
  assert.equal(state.phase, 'go');
  assert.equal(game.view(state, 'a', 0).me.locked, true);
  assert.equal(game.view(state, 'a', 0).me.pick, wrong);
  assert.equal(game.view(state, 'b', 0).them.locked, true);
  assert.equal(game.act(state, 'a', { type: 'pick', cell: state.cur.odd }, go + 1000).error, 'Locked out');
  ok(game.act(state, 'b', { type: 'pick', cell: (state.cur.odd + 5) % 16 }, go + 1100));
  assert.equal(state.phase, 'reveal');
  assert.equal(state.cur.winner, null);
  assert.equal(state.cur.reason, 'locked');
  assert.equal(game.view(state, 'a', 0).outcome.odd, state.cur.odd);
  assert.deepEqual(state.wins, { a: 0, b: 0 });

  afterReveal(state);
  skipTo(state, 'oddone');
  const go2 = toGo(state);
  ok(game.act(state, 'b', { type: 'pick', cell: (state.cur.odd + 1) % 16 }, go2 + 500));
  ok(game.act(state, 'a', { type: 'pick', cell: state.cur.odd }, go2 + 1430));
  assert.equal(state.cur.winner, 'a');
  assert.equal(state.cur.ms, 1430);
  assert.deepEqual(state.wins, { a: 1, b: 0 });
});

test('type: word hidden until go, wrong tries count, trimmed case-insensitive match wins', () => {
  const state = skipTo(begin(make()), 'type');
  assert.equal(game.view(state, 'a', 0).word, null);
  const go = toGo(state);
  const { word } = state.cur;
  assert.equal(game.view(state, 'b', go).word, word);
  assert.equal(game.view(state, 'b', go).deadline, go + 10_000);
  ok(game.act(state, 'a', { type: 'typed', text: `${word}x` }, go + 800));
  assert.equal(game.view(state, 'a', 0).me.tries, 1);
  assert.equal(game.view(state, 'b', 0).them.tries, 1);
  assert.equal(state.phase, 'go');
  ok(game.act(state, 'b', { type: 'typed', text: `  ${word.toUpperCase()} ` }, go + 1900));
  assert.equal(state.cur.winner, 'b');
  assert.equal(state.cur.ms, 1900);
});

test('invalid input returns { error } and never throws', () => {
  const state = make();
  const bad = [
    null, undefined, 42, 'ready', [], {}, { type: 'nope' }, { type: 'toString' }, { type: '__proto__' },
    { type: 'tap' }, { type: 'pick', cell: 0 }, { type: 'typed', text: 'mango' },
  ];
  for (const action of bad) assert.ok(game.act(state, 'a', action, T0).error, JSON.stringify(action));
  assert.ok(game.act(state, 'c', { type: 'ready' }, T0).error);
  assert.equal(state.phase, 'intro');
  begin(state);

  assert.ok(game.act(state, 'a', { type: 'ready' }, T0).error, 'ready after intro');
  skipTo(state, 'oddone');
  assert.ok(game.act(state, 'a', { type: 'pick', cell: state.cur.odd }, 0).error, 'pick during wait');
  toGo(state);
  for (const cell of [-1, 16, 1.5, '3', null, NaN, Infinity]) {
    assert.ok(game.act(state, 'a', { type: 'pick', cell }, 0).error, `cell ${cell}`);
  }
  assert.ok(game.act(state, 'a', { type: 'tap' }, 0).error);
  assert.ok(game.act(state, 'a', { type: 'typed', text: 'x' }, 0).error);
  assert.equal(state.cur.picks.a, null);
  ok(game.tick(state, state.deadline));
  afterReveal(state);

  skipTo(state, 'type');
  assert.ok(game.act(state, 'a', { type: 'typed', text: 'x' }, 0).error, 'typed during wait');
  toGo(state);
  for (const text of [42, null, ['a'], 'x'.repeat(41), '   ', '']) {
    assert.ok(game.act(state, 'a', { type: 'typed', text }, 0).error, `text ${JSON.stringify(text)}`);
  }
  assert.equal(state.cur.tries.a, 0);
});

test('actions after the block is over are rejected', () => {
  const state = playBlock(begin(make(1)), ['a']);
  assert.equal(state.phase, 'done');
  for (const action of [{ type: 'tap' }, { type: 'ready' }, { type: 'pick', cell: 0 }, { type: 'typed', text: 'a' }]) {
    assert.ok(game.act(state, 'b', action, 0).error);
  }
  ok(game.tick(state, Number.MAX_SAFE_INTEGER));
  assert.equal(state.phase, 'done');
});

function checkLeaks(state, now, seen) {
  const { cur, phase } = state;
  for (const seat of ['a', 'b']) {
    const v = game.view(state, seat, now);
    const json = JSON.stringify(v);
    assert.ok('phase' in v && 'deadline' in v);
    if (!cur) continue;
    seen.add(`${cur.kind}:${phase}`);
    if (phase === 'wait' && cur.kind === 'signal') {
      assert.equal(v.deadline, null);
      assert.ok(!json.includes(String(state.deadline)), 'signal deadline leaked');
    }
    if (phase === 'wait' && cur.kind === 'oddone') {
      for (const emoji of new Set(cur.cells)) assert.ok(!json.includes(emoji), 'grid leaked before go');
    }
    if (phase === 'wait' && cur.kind === 'type') {
      assert.ok(!json.includes(`"${cur.word}"`), 'word leaked before go');
    }
    assert.deepEqual(Object.keys(v.them).sort(), ['locked', 'tries']);
    const theirPick = cur.picks[other(seat)];
    if (theirPick !== null && theirPick !== cur.picks[seat]) {
      assert.ok(!json.includes(`"pick":${theirPick}`), 'opponent pick leaked');
    }
    assert.ok(!json.includes('"seed"') && !json.includes('"cells"') && !json.includes('"picks"'));
  }
}

test('leak test: views never carry hidden data in any phase', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const state = make(5, seed);
    checkLeaks(state, T0, seen);
    begin(state);
    let turn = 0;
    while (state.phase !== 'done') {
      const winner = turn++ % 2 ? 'b' : 'a';
      checkLeaks(state, state.deadline - 1, seen);
      const go = toGo(state);
      checkLeaks(state, go, seen);
      if (state.cur.kind !== 'signal') {
        ok(game.act(state, other(winner), wrongAction(state), go + 300));
        checkLeaks(state, go + 300, seen);
      }
      ok(game.act(state, winner, winAction(state), go + 600));
      checkLeaks(state, go + 600, seen);
      afterReveal(state);
    }
    checkLeaks(state, state.history.length, seen);
  }
  for (const kind of ['signal', 'oddone', 'type']) {
    for (const phase of ['wait', 'go', 'reveal']) assert.ok(seen.has(`${kind}:${phase}`), `${kind}:${phase} not covered`);
  }
});

test('state stays plain JSON and a restored copy keeps playing', () => {
  let state = begin(make(5, 3));
  const roundTrip = () => {
    const copy = JSON.parse(JSON.stringify(state));
    assert.deepEqual(copy, state);
    state = copy;
  };
  while (state.phase !== 'done') {
    roundTrip();
    const go = toGo(state);
    roundTrip();
    ok(game.act(state, 'a', winAction(state), go + 100));
    roundTrip();
    afterReveal(state);
  }
  roundTrip();
  assert.deepEqual(game.result(state).points, { a: 6, b: 0 });
});

test('same seed, same draws', () => {
  const one = begin(make(5, 11));
  const two = begin(make(5, 11));
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(one.cur, two.cur);
    assert.equal(one.deadline, two.deadline);
    timeoutDraw(one);
    timeoutDraw(two);
  }
});

test('highlights use names, reaction times and false starts', () => {
  const state = skipTo(begin(make(5, 5)), 'signal');
  const go = toGo(state);
  ok(game.act(state, 'a', { type: 'tap' }, go + 212));
  afterReveal(state);
  skipTo(state, 'signal');
  ok(game.act(state, 'b', { type: 'tap' }, state.deadline - 1));
  afterReveal(state);
  while (state.phase !== 'done') {
    playDraw(state, 'a', 900);
    afterReveal(state);
  }
  const lines = game.result(state).highlights;
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'Player A won Quick Draw 3-0');
  assert.ok(lines.includes('Player A reacted in 212 ms'));
  assert.ok(lines.includes('Player B jumped the gun'));
});

test('word list and emoji pairs are well formed', () => {
  assert.equal(WORDS.length, 30);
  assert.equal(new Set(WORDS).size, 30);
  for (const word of WORDS) assert.match(word, /^[a-z]{4,7}$/);
  for (const [x, y] of PAIRS) assert.notEqual(x, y);
  assert.equal(new Set(PAIRS.flat()).size, PAIRS.length * 2);
});
