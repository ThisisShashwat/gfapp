// Reference game: the smallest thing that satisfies docs/contracts.md.
// Used by platform tests and as a template. Files starting with "_" are hidden from players.
// Each round both players tap; whoever taps first scores. Rounds time out after 10 s.

const ROUND_MS = 10_000;

function nextRound(state, now) {
  if (state.round >= state.rounds) {
    state.finished = true;
    state.deadline = null;
  } else {
    state.round += 1;
    state.taps = {};
    state.deadline = now + ROUND_MS;
  }
  return state;
}

export default {
  id: '_echo',
  title: 'Echo',
  tagline: 'Tap first. That is the whole game.',
  contentFile: null,

  create({ rounds = 3, now }) {
    return { phase: 'tap', round: 1, rounds, taps: {}, score: { a: 0, b: 0 }, deadline: now + ROUND_MS, finished: false };
  },

  view(state, seat) {
    const { phase, round, rounds, score, deadline, finished } = state;
    return { phase, round, rounds, score, deadline, finished, tapped: Boolean(state.taps[seat]) };
  },

  act(state, seat, action, now) {
    if (action?.type !== 'tap') return { error: 'Unknown action' };
    if (state.finished || state.taps[seat]) return { error: 'Already tapped' };
    if (Object.keys(state.taps).length === 0) state.score[seat] += 1;
    state.taps[seat] = true;
    return Object.keys(state.taps).length === 2 ? nextRound(state, now) : state;
  },

  tick(state, now) {
    return state.deadline !== null && now >= state.deadline ? nextRound(state, now) : state;
  },

  result(state) {
    if (!state.finished) return null;
    return { points: { ...state.score }, used: [], highlights: [] };
  },
};
