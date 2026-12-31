import { h, secondsLeft } from '../lib/ui.js';

const MINUS = '−';
const WAGERS = [
  { value: 1, label: 'Safe', odds: '+1 or 0' },
  { value: 2, label: 'Bold', odds: `+2 or ${MINUS}1` },
  { value: 3, label: 'All in', odds: `+3 or ${MINUS}2` },
];

function signed(n) {
  if (n > 0) return `+${n}`;
  if (n < 0) return `${MINUS}${-n}`;
  return '±0';
}

function setText(el, text) {
  if (el.textContent === text) return false;
  el.textContent = text;
  return true;
}

// Re-triggers a CSS animation class.
function restart(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

async function send(api, action) {
  const res = await api.send(action);
  if (res?.error) api.toast(res.error);
  return !res?.error;
}

function answerText(q, value) {
  if (value == null) return 'No answer';
  return q.type === 'choice' ? q.options[value] ?? '?' : String(value);
}

function offBy(q, guess, actual) {
  return q.type === 'number' && guess != null && actual != null ? Math.abs(guess - actual) : null;
}

function questionKey(view) {
  return `${view.round}|${view.question.prompt}`;
}

function roundText(view) {
  if (view.phase === 'intro') return `${view.rounds} questions`;
  if (view.phase === 'done') return 'Final';
  return `Q ${view.round}/${view.rounds}`;
}

function topBar() {
  const round = h('span', { class: 'pill km-round' });
  const mine = h('b', { class: 'me' }, '0');
  const theirs = h('b', { class: 'them' }, '0');
  const clock = h('span', { class: 'timer km-clock' });
  const fill = h('div', { class: 'km-fill' });
  const el = h('div', { class: 'km-top' },
    h('div', { class: 'row km-toprow' }, round, h('span', { class: 'km-score' }, mine, h('i', {}, ':'), theirs), clock),
    h('div', { class: 'km-bar' }, fill));
  return {
    el,
    setRound(text) { setText(round, text); },
    setScore(me, them) {
      if (setText(mine, String(me))) restart(mine, 'km-bump');
      if (setText(theirs, String(them))) restart(theirs, 'km-bump');
    },
    setClock(secs, frac, urgent) {
      setText(clock, secs == null ? '' : `${secs}s`);
      fill.style.transform = `scaleX(${frac})`;
      el.classList.toggle('km-low', urgent && secs != null && secs <= 10);
    },
  };
}

function introPanel(api, them) {
  const ready = h('button', { class: 'btn primary big', type: 'button', onclick: () => send(api, { type: 'ready' }) }, "I'm ready");
  const count = h('p', { class: 'muted km-count' });
  const note = h('p', { class: 'center km-note' });
  const el = h('div', { class: 'card stack km-intro' },
    h('div', { class: 'km-kicker' }, 'Know Me'),
    h('h2', { class: 'km-title' }, 'Bet on how well you know ', h('span', { class: 'them' }, them), '.'),
    h('ul', { class: 'km-rules' },
      h('li', {}, 'Answer for yourself, then guess what ', h('b', { class: 'them' }, them), ' answered.'),
      h('li', {}, 'Bet 1, 2 or 3 on the guess. Right wins the bet. Wrong loses the bet minus 1, so 1 is safe.'),
      h('li', {}, 'Number questions: close counts, dead on is +1 more.')),
    count, ready, note);
  return {
    el,
    update(view) {
      const mine = view.ready[api.seat];
      ready.hidden = mine;
      setText(count, `${view.rounds} questions. Answers stay secret until you both lock in.`);
      setText(note, mine ? `Waiting for ${them}...` : view.ready[api.other] ? `${them} is ready. Your move.` : '');
      note.classList.toggle('km-waiting', mine);
    },
  };
}

function choicePicker(options, onPick) {
  const buttons = options.map((text, i) => h('button', { class: 'btn km-opt', type: 'button', onclick: () => onPick(i) }, text));
  return {
    el: h('div', { class: `km-opts n${options.length}` }, buttons),
    set(value) { buttons.forEach((b, i) => b.classList.toggle('on', i === value)); },
  };
}

function numberPicker(q, onPick) {
  const mid = Math.round((q.min + q.max) / 2);
  let current = null;
  const big = h('output', { class: 'km-num' }, '?');
  const range = h('input', {
    class: 'km-range', type: 'range', min: q.min, max: q.max, step: 1, value: mid, 'aria-label': 'Pick a number',
    oninput: () => onPick(Number(range.value)),
  });
  const step = (d) => onPick(current == null ? mid : Math.min(q.max, Math.max(q.min, current + d)));
  const el = h('div', { class: 'km-numpick' },
    h('div', { class: 'km-numrow' },
      h('button', { class: 'btn km-step', type: 'button', 'aria-label': 'Less', onclick: () => step(-1) }, MINUS),
      big,
      h('button', { class: 'btn km-step', type: 'button', 'aria-label': 'More', onclick: () => step(1) }, '+')),
    range,
    h('div', { class: 'km-scale muted' }, h('span', {}, String(q.min)), h('span', {}, String(q.max))));
  return {
    el,
    set(value) {
      current = value;
      el.classList.toggle('set', value != null);
      setText(big, value == null ? '?' : String(value));
      if (value != null && Number(range.value) !== value) range.value = String(value);
    },
  };
}

function makePicker(q, onPick) {
  return q.type === 'number' ? numberPicker(q, onPick) : choicePicker(q.options, onPick);
}

function numberHint(q) {
  const span = `${q.min} to ${q.max}.`;
  return q.tolerance > 0 ? `${span} Within ${q.tolerance} counts, dead on is +1.` : `${span} Only dead on counts, and it is +1.`;
}

function section(tone, title, sub, body) {
  return h('section', { class: `km-sec ${tone}` },
    h('div', { class: 'km-label' }, h('b', {}, title), h('span', { class: 'muted' }, sub)),
    body);
}

function statePill(tone) {
  const text = h('span', {});
  const el = h('span', { class: `km-state ${tone}` }, h('i', { class: 'km-dot' }), text);
  return {
    el,
    set(label, done) {
      setText(text, label);
      el.classList.toggle('done', done);
    },
  };
}

function answerPanel(api, them) {
  let key = null;
  let draft = { self: null, guess: null, wager: 1 };
  let mine = { submitted: false };
  let theirs = false;
  let sending = false;
  let nudged = false;
  let pickers = null;

  const prompt = h('h2', { class: 'km-prompt' });
  const hint = h('p', { class: 'muted km-hint' });
  const you = statePill('km-tone-me');
  const opp = statePill('km-tone-them');
  const selfSlot = h('div', {});
  const guessSlot = h('div', {});
  const chips = WAGERS.map((w) => h('button', { class: `km-chip w${w.value}`, type: 'button', onclick: () => pick('wager', w.value) },
    h('b', {}, String(w.value)), h('span', {}, w.label), h('small', {}, w.odds)));
  const lock = h('button', { class: 'btn primary big km-lock', type: 'button', onclick: submit });
  const note = h('p', { class: 'center km-note' });
  const card = h('div', { class: 'card km-qcard' }, prompt, hint);

  const el = h('div', { class: 'stack km-answer' },
    card,
    h('div', { class: 'row km-status' }, you.el, opp.el),
    section('km-tone-me', 'You', 'your real answer', selfSlot),
    section('km-tone-them', `Guess ${them}`, `what ${them} put`, guessSlot),
    section('km-tone-me', 'Your bet', 'on the guess', h('div', { class: 'km-chips' }, chips)),
    h('div', { class: 'km-lockbar' }, lock, note));

  function pick(field, value) {
    draft[field] = value;
    render();
  }

  function same(sub) {
    return sub.self === draft.self && sub.guess === draft.guess && sub.wager === draft.wager;
  }

  function lockState() {
    if (sending) return { text: 'Locking...', disabled: true };
    if (draft.self == null) return { text: 'Pick your answer', disabled: true };
    if (draft.guess == null) return { text: `Now guess ${them}`, disabled: true };
    if (mine.submitted && same(mine)) return { text: 'Locked in', disabled: true, locked: true };
    return { text: mine.submitted ? 'Update my lock' : 'Lock in', disabled: false };
  }

  function noteText() {
    if (mine.submitted) return `Waiting for ${them}... tap anything to change it.`;
    if (theirs) return `${them} locked in. Your move.`;
    return '';
  }

  function render() {
    pickers.self.set(draft.self);
    pickers.guess.set(draft.guess);
    chips.forEach((chip, i) => chip.classList.toggle('on', WAGERS[i].value === draft.wager));
    const state = lockState();
    setText(lock, state.text);
    lock.disabled = state.disabled;
    lock.classList.toggle('locked', Boolean(state.locked));
    setText(note, noteText());
    note.classList.toggle('km-push', theirs && !mine.submitted);
    you.set(mine.submitted ? 'You: locked' : 'You: picking', mine.submitted);
    opp.set(theirs ? `${them}: locked in` : `${them}: thinking`, theirs);
  }

  async function submit() {
    if (sending || draft.self == null || draft.guess == null) return;
    const sent = { ...draft };
    sending = true;
    render();
    const okay = await send(api, { type: 'submit', ...sent });
    sending = false;
    if (okay) {
      mine = { submitted: true, ...sent };
      api.buzz(20);
    }
    render();
  }

  function build(view) {
    const q = view.question;
    setText(prompt, q.prompt);
    setText(hint, q.type === 'number' ? numberHint(q) : `Tap yours, then guess ${them}'s.`);
    pickers = { self: makePicker(q, (v) => pick('self', v)), guess: makePicker(q, (v) => pick('guess', v)) };
    selfSlot.replaceChildren(pickers.self.el);
    guessSlot.replaceChildren(pickers.guess.el);
    const m = view.me;
    draft = m.submitted ? { self: m.self, guess: m.guess, wager: m.wager } : { self: null, guess: null, wager: 1 };
    theirs = view.them.submitted;
    nudged = false;
    restart(card, 'km-enter');
  }

  return {
    el,
    update(view) {
      const k = questionKey(view);
      if (k !== key) {
        key = k;
        build(view);
      }
      if (view.them.submitted && !theirs) {
        api.buzz(25);
        restart(opp.el, 'km-bump');
      }
      theirs = view.them.submitted;
      mine = view.me;
      render();
    },
    nudge() {
      if (nudged || mine.submitted) return;
      nudged = true;
      api.buzz([60, 60, 60]);
    },
  };
}

function verdict(outcome, off, them) {
  if (outcome.status === 'missed') return 'Ran out of time';
  if (outcome.status === 'void') return 'Void, no answer';
  if (outcome.status === 'wrong') return off == null ? 'Nope' : `Off by ${off}`;
  if (outcome.exact) return 'Dead on!';
  return off ? `Close enough, off by ${off}` : 'Called it';
}

function betText(wager) {
  const w = WAGERS.find((x) => x.value === wager);
  return w ? `${w.label} x${w.value}` : '';
}

function flipCard(tone) {
  const parts = {
    who: h('div', { class: 'km-who' }),
    guess: h('div', { class: 'km-val' }),
    label: h('div', { class: 'km-who' }),
    real: h('div', { class: 'km-val km-real' }),
    verdict: h('div', { class: 'km-verdict' }),
    bet: h('div', { class: 'km-bet' }),
  };
  const delta = h('div', { class: 'km-delta' });
  const el = h('div', { class: `km-flip ${tone}` },
    h('div', { class: 'km-flip-inner' },
      h('div', { class: 'km-face km-front' }, h('span', { class: 'km-qmark' }, '?')),
      h('div', { class: 'km-face km-back' }, Object.values(parts))),
    delta);
  return {
    el,
    fill(info) {
      for (const [name, node] of Object.entries(parts)) node.textContent = info[name];
      delta.textContent = signed(info.delta);
      delta.classList.toggle('neg', info.delta < 0);
      el.classList.remove('right', 'wrong', 'void');
      el.classList.add(info.status === 'right' ? 'right' : info.status === 'wrong' ? 'wrong' : 'void');
    },
  };
}

function headlineText(r, me, other, them) {
  const mineRight = r.outcome[me].status === 'right';
  const theirsRight = r.outcome[other].status === 'right';
  if (mineRight && theirsRight) return 'Both called it';
  if (mineRight) return 'Only you called it';
  if (theirsRight) return `Only ${them} called it`;
  return 'Nobody called it';
}

function revealPanel(api, them, later, onScore) {
  let key = null;
  const prompt = h('p', { class: 'km-rprompt' });
  const mineCard = flipCard('km-tone-me');
  const theirCard = flipCard('km-tone-them');
  const headline = h('div', { class: 'km-headline' });
  const next = h('button', { class: 'btn big km-next', type: 'button', onclick: () => send(api, { type: 'next' }) }, 'Next');
  const note = h('p', { class: 'center km-note' });
  const el = h('div', { class: 'stack km-reveal' },
    prompt, h('div', { class: 'km-cards' }, mineCard.el, theirCard.el), headline, next, note);

  function card(q, r, guesser, answerer, labels) {
    return {
      who: labels.who,
      label: labels.label,
      guess: answerText(q, r.guess[guesser]),
      real: answerText(q, r.self[answerer]),
      verdict: verdict(r.outcome[guesser], offBy(q, r.guess[guesser], r.self[answerer]), them),
      bet: betText(r.wager[guesser]),
      status: r.outcome[guesser].status,
      delta: r.outcome[guesser].delta,
    };
  }

  function fill(view) {
    const { question: q, reveal: r } = view;
    const me = api.seat;
    const other = api.other;
    setText(prompt, q.prompt);
    mineCard.fill(card(q, r, me, other, { who: 'You guessed', label: `${them} said` }));
    theirCard.fill(card(q, r, other, me, { who: `${them} guessed`, label: 'You said' }));
    setText(headline, headlineText(r, me, other, them));
  }

  function animate(view) {
    const { score, reveal: r } = view;
    const mine = r.outcome[api.seat].delta;
    onScore(score[api.seat] - mine, score[api.other] - r.outcome[api.other].delta);
    el.classList.remove('go');
    el.classList.add('km-instant');
    void el.offsetWidth;
    el.classList.remove('km-instant');
    later(() => el.classList.add('go'), 60);
    later(() => {
      onScore(score[api.seat], score[api.other]);
      api.buzz(mine > 0 ? [30, 50, 30] : 40);
    }, 1900);
  }

  return {
    el,
    update(view) {
      const k = questionKey(view);
      if (k !== key) {
        key = k;
        fill(view);
        animate(view);
      }
      const mineNext = view.next[api.seat];
      next.disabled = mineNext;
      setText(next, mineNext ? `Waiting for ${them}...` : view.round >= view.rounds ? 'Finish' : 'Next question');
      setText(note, view.next[api.other] && !mineNext ? `${them} is ready for the next one` : '');
    },
  };
}

function donePanel(api, them) {
  const mine = h('p', { class: 'me km-big' });
  const theirs = h('p', { class: 'them km-big' });
  const el = h('div', { class: 'card stack center km-done' },
    h('div', { class: 'km-kicker' }, 'Know Me'), h('h2', {}, 'Block over'), mine, theirs);
  return {
    el,
    update(view) {
      const { right, total } = view.summary;
      setText(mine, `You called ${right[api.seat]} of ${total}`);
      setText(theirs, `${them} called ${right[api.other]} of ${total}`);
    },
  };
}

export default {
  mount(root, api) {
    const them = api.names?.[api.other] || 'them';
    const timers = new Set();
    const later = (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };

    const top = topBar();
    const panels = {
      intro: introPanel(api, them),
      answer: answerPanel(api, them),
      reveal: revealPanel(api, them, later, (me, other) => top.setScore(me, other)),
      done: donePanel(api, them),
    };
    root.append(h('div', { class: 'km' }, top.el, ...Object.values(panels).map((p) => p.el)));

    let view = null;
    function tick() {
      if (!view) return;
      const now = api.now();
      const secs = secondsLeft(view.deadline, now);
      const frac = view.deadline != null && view.limit ? Math.min(1, Math.max(0, (view.deadline - now) / view.limit)) : 0;
      top.setClock(secs, frac, view.phase === 'answer');
      if (view.phase === 'answer' && secs != null && secs <= 10) panels.answer.nudge();
    }
    const clock = setInterval(tick, 250);

    return {
      update(next) {
        view = next;
        for (const [phase, panel] of Object.entries(panels)) panel.el.hidden = phase !== view.phase;
        panels[view.phase]?.update(view);
        top.setRound(roundText(view));
        if (view.phase !== 'reveal') top.setScore(view.score[api.seat], view.score[api.other]);
        tick();
      },
      destroy() {
        clearInterval(clock);
        for (const id of timers) clearTimeout(id);
        timers.clear();
      },
    };
  },
};
