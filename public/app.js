import { h } from './lib/ui.js';
import { buzz } from './shell/device.js';
import { createToaster } from './shell/toast.js';
import knowmeClient from './games/knowme.js';
import triviaClient from './games/trivia.js';
import { DEMO_NAMES } from './demo/data.js';
import { createKnowMeDemo, createTriviaDemo } from './demo/engine.js';

const SCORE_KEY = '1am.demo.scores';
const TAUNTS = ['😏', '😂', '🔥', '💀', '🥱', '👑'];

function loadScores() {
  try {
    const raw = JSON.parse(localStorage.getItem(SCORE_KEY));
    if (raw && typeof raw.a === 'number' && typeof raw.b === 'number') return raw;
  } catch {
    // Ignore storage issues in private browsing.
  }
  return { a: 0, b: 0 };
}

function saveScores(scores) {
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify(scores));
  } catch {
    // Ignore storage issues in private browsing.
  }
}

const appRoot = document.getElementById('app');
const toaster = createToaster();
let scores = loadScores();
let activeGame = null;
let activeEngine = null;

function unmountGame() {
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  if (activeEngine) {
    activeEngine.destroy();
    activeEngine = null;
  }
}

function topBar(inGame) {
  return h('header', { class: 'topbar' },
    h('div', { class: 'brand' },
      h('img', { src: './icon.svg', alt: '1AM League' }),
      h('span', {}, '1AM League')),
    h('div', { class: 'topbar-actions' },
      inGame
        ? h('button', { class: 'btn ghost sm', type: 'button', onclick: renderLobby }, 'Lobby')
        : h('span', { class: 'pill demo-pill' }, 'Browser Demo')));
}

function tauntBar() {
  return h('div', { class: 'taunt-bar' },
    TAUNTS.map((emoji) => h('button', {
      class: 'taunt-btn',
      type: 'button',
      'aria-label': `Send reaction ${emoji}`,
      onclick: () => {
        buzz(18);
        toaster.toast(`You sent ${emoji}`);
      },
    }, emoji)));
}

function footerNote() {
  return h('p', { class: 'foot-note' },
    'Static demo runs locally in your browser against a simulated Bot B. ',
    'Full real-time multiplayer uses a Node + Socket.IO backend (entrypoint not yet added). ',
    h('a', { href: 'https://github.com/ThisisShashwat/gfapp', target: '_blank', rel: 'noreferrer' }, 'View source on GitHub'));
}

function startDemo(kind) {
  unmountGame();
  const root = h('div', { class: `game g-${kind}` });
  const doneRow = h('div', { class: 'done-actions', hidden: true },
    h('button', { class: 'btn', type: 'button', onclick: () => startDemo(kind) }, 'Play again'),
    h('button', { class: 'btn primary', type: 'button', onclick: renderLobby }, 'Back to lobby'));

  const onDone = (pts) => {
    scores = { a: scores.a + pts.a, b: scores.b + pts.b };
    saveScores(scores);
    doneRow.hidden = false;
    toaster.toast(`Saved to demo scoreboard: ${pts.a >= 0 ? '+' : ''}${pts.a} vs ${pts.b >= 0 ? '+' : ''}${pts.b}`);
  };

  let handle = null;
  const onChange = (view) => {
    handle?.update(view);
  };

  activeEngine = kind === 'knowme'
    ? createKnowMeDemo(onChange, onDone)
    : createTriviaDemo(onChange, onDone);

  const client = kind === 'knowme' ? knowmeClient : triviaClient;
  const api = {
    seat: 'a',
    other: 'b',
    names: DEMO_NAMES,
    send: (action) => activeEngine.send(action),
    now: () => Date.now(),
    buzz,
    toast: toaster.toast,
  };

  handle = client.mount(root, api);
  activeGame = handle;
  handle.update(activeEngine.view());

  appRoot.replaceChildren(
    h('div', { class: 'shell' },
      topBar(true),
      h('main', { class: 'game-wrap' }, root, doneRow),
      tauntBar(),
      footerNote()),
    toaster.el);
}

function renderLobby() {
  unmountGame();

  const scoreCard = h('div', { class: 'card scoreboard' },
    h('div', { class: 'sb-side' },
      h('span', { class: 'sb-name' }, DEMO_NAMES.a),
      h('span', { class: 'sb-score me' }, String(scores.a))),
    h('span', { class: 'sb-vs' }, 'VS'),
    h('div', { class: 'sb-side' },
      h('span', { class: 'sb-name' }, DEMO_NAMES.b),
      h('span', { class: 'sb-score them' }, String(scores.b))));

  const resetBtn = h('button', {
    class: 'btn ghost sm',
    type: 'button',
    onclick: () => {
      scores = { a: 0, b: 0 };
      saveScores(scores);
      toaster.toast('Demo scores reset');
      renderLobby();
    },
  }, 'Reset scores');

  const playable = [
    { id: 'knowme', title: 'Know Me', desc: 'Answer for yourself, guess your opponent, and wager 1 to 3 points.' },
    { id: 'trivia', title: 'Trivia Buzzer', desc: 'Race to buzz in first. Speed bonus under 3s, lockout on a miss.' },
  ];

  const enginesOnly = [
    { title: 'Two Truths One Lie', desc: 'Server engine and unit tests built. Client view pending.' },
    { title: 'Secret Word Duel', desc: 'Wordle-style duel server engine and tests built. Client view pending.' },
    { title: 'Quick Draw', desc: 'Reflex tiebreaker engine and tests built. Client view pending.' },
  ];

  appRoot.replaceChildren(
    h('div', { class: 'shell' },
      topBar(false),
      h('section', { class: 'card hero' },
        h('h1', {}, 'Seven nights. Two players. One crown.'),
        h('p', {}, 'A phone-first, silent, dark-mode competitive game night built for two players on a late-night call.')),
      scoreCard,
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('span', { class: 'section-label' }, 'Playable in this demo'),
        resetBtn),
      h('div', { class: 'game-list' },
        playable.map((g) => h('div', { class: 'card game-item' },
          h('div', { class: 'game-info' },
            h('h3', {}, g.title),
            h('p', {}, g.desc)),
          h('button', { class: 'btn primary sm', type: 'button', onclick: () => startDemo(g.id) }, 'Play')))),
      h('span', { class: 'section-label' }, 'Engines built (server only)'),
      h('div', { class: 'game-list' },
        enginesOnly.map((g) => h('div', { class: 'card game-item muted-card' },
          h('div', { class: 'game-info' },
            h('h3', {}, g.title),
            h('p', {}, g.desc)),
          h('span', { class: 'pill' }, 'Tested')))),
      tauntBar(),
      footerNote()),
    toaster.el);
}

renderLobby();
