import { h, secondsLeft } from '../lib/ui.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const BUZZ_WIN = [40, 60, 40, 60, 90];
const BUZZ_LOSE = [140];
const BUZZ_LOCKED = [220];
const LOW_MS = 5000;

function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function paint(el, seat) {
  el.style.setProperty('--c', `var(--${seat})`);
}

function signed(n) {
  return n > 0 ? `+${n}` : String(n);
}

function secs(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function label(seat, api) {
  return seat === api.seat ? 'You' : api.names[seat];
}

function buildHead(api) {
  const round = h('span', { class: 'tv-round' });
  const scores = {};
  const row = h('div', { class: 'tv-scores' });
  for (const seat of [api.seat, api.other]) {
    const num = h('b', { class: 'tv-num' }, '0');
    const float = h('span', { class: 'tv-float' });
    const box = h('span', { class: 'tv-sc' }, h('span', { class: 'tv-name' }, api.names[seat]), num, float);
    paint(box, seat);
    scores[seat] = { num, float };
    row.append(box);
  }
  return { el: h('header', { class: 'tv-head' }, round, row), round, scores };
}

function buildClock() {
  const fill = h('div', { class: 'tv-fill' });
  const left = h('span', { class: 'timer tv-secs' });
  return { el: h('div', { class: 'tv-clock' }, h('div', { class: 'tv-bar' }, fill), left), fill, left };
}

function buildIntro(onReady) {
  const rules = [h('p'), h('p'), h('p')];
  const cats = h('p', { class: 'tv-cats muted' });
  const button = h('button', { class: 'btn primary big', onclick: onReady }, "I'm ready");
  const wait = h('p', { class: 'tv-wait muted' });
  const el = h('section', { class: 'tv-intro card' },
    h('h2', {}, 'Trivia Buzzer'), h('div', { class: 'tv-rules' }, rules), cats, button, wait);
  return { el, rules, cats, button, wait };
}

function buildOption(index, onPick) {
  const text = h('span', { class: 'tv-text' });
  const tags = h('span', { class: 'tv-tags' });
  const el = h('button', { class: 'tv-opt', type: 'button', onclick: () => onPick(index) },
    h('span', { class: 'tv-letter' }, LETTERS[index]), text, tags);
  return { el, text, tags };
}

function buildBanner() {
  const title = h('strong', { class: 'tv-title' });
  const sub = h('span', { class: 'tv-sub muted' });
  const deltas = h('div', { class: 'tv-deltas' });
  return { el: h('div', { class: 'tv-banner' }, title, sub, deltas), title, sub, deltas };
}

function buildStage(onPick, onNext) {
  const cat = h('span', { class: 'pill tv-cat' });
  const count = h('div', { class: 'tv-count' });
  const get = h('div', { class: 'tv-get' }, h('p', { class: 'tv-get-label' }, 'Get ready'), count);
  const q = h('h2', { class: 'tv-q' });
  const options = LETTERS.map((_, i) => buildOption(i, onPick));
  const mine = h('span', { class: 'tv-mine' });
  const theirs = h('span', { class: 'tv-theirs' });
  const banner = buildBanner();
  const next = h('button', { class: 'btn big tv-next', type: 'button', onclick: onNext }, 'Next');
  const nextWait = h('p', { class: 'tv-nextwait muted' });
  const el = h('section', { class: 'tv-stage' }, cat, get, q,
    h('div', { class: 'tv-opts' }, options.map((o) => o.el)),
    h('div', { class: 'tv-status' }, mine, theirs), banner.el, next, nextWait);
  return { el, cat, count, q, options, mine, theirs, banner, next, nextWait };
}

function buildDone() {
  const title = h('h2');
  const line = h('p', { class: 'tv-final' });
  return { el: h('section', { class: 'tv-done' }, title, line), title, line };
}

function buildFx() {
  return { flash: h('div', { class: 'tv-flash' }), ring: h('div', { class: 'tv-ring' }) };
}

function roundLabel(view) {
  if (view.phase === 'intro') return `${view.rounds} questions`;
  if (view.phase === 'done') return 'Final';
  return `Q ${view.round}/${view.rounds}`;
}

function renderHead(head, view, prev) {
  head.round.textContent = roundLabel(view);
  for (const [seat, { num, float }] of Object.entries(head.scores)) {
    const score = view.score[seat];
    num.textContent = score;
    const before = prev?.score?.[seat];
    if (before == null || before === score) continue;
    replay(num, 'pop');
    float.textContent = signed(score - before);
    replay(float, 'go');
  }
}

function renderClock(clock, view, now) {
  if (!view || view.deadline == null) {
    clock.fill.style.transform = 'scaleX(0)';
    clock.left.textContent = '';
    return;
  }
  const left = Math.max(0, view.deadline - now);
  const frac = view.duration ? Math.min(1, left / view.duration) : 0;
  clock.fill.style.transform = `scaleX(${frac})`;
  clock.el.classList.toggle('low', view.phase === 'question' && left <= LOW_MS);
  clock.left.textContent = `${secondsLeft(view.deadline, now)}s`;
}

function rulesText(view) {
  return [
    `${view.rounds} questions, 15 s each. First right answer takes it: +2, and +1 more if you buzz in within 3 s.`,
    'Wrong answer: -1 and you are locked out of that question. The other player can still steal it.',
    'Fast fingers win. Reckless ones bleed points.',
  ];
}

function renderIntro(intro, view, api) {
  const them = api.names[api.other];
  rulesText(view).forEach((text, i) => { intro.rules[i].textContent = text; });
  intro.cats.textContent = view.categories?.length ? `Categories: ${view.categories.join(', ')}` : '';
  const meReady = view.ready[api.seat];
  intro.button.hidden = meReady;
  intro.wait.classList.toggle('live', meReady);
  if (meReady) intro.wait.textContent = `Waiting for ${them}...`;
  else intro.wait.textContent = view.ready[api.other] ? `${them} is ready. Your move.` : '';
}

function pickers(view, index) {
  return ['a', 'b'].filter((seat) => view.picks?.[seat]?.index === index);
}

function renderTags(box, seats, view, api) {
  const key = seats.map((seat) => `${seat}${view.picks[seat].ms}`).join('|');
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren(...seats.map((seat) => {
    const tag = h('span', { class: 'tv-tag' }, `${label(seat, api)} ${secs(view.picks[seat].ms)}`);
    paint(tag, seat);
    return tag;
  }));
}

function renderOptions(stage, view, pending, api) {
  const reveal = view.phase === 'reveal';
  stage.options.forEach((option, i) => {
    const seats = reveal ? pickers(view, i) : [];
    option.text.textContent = view.options?.[i] ?? '';
    option.el.disabled = view.phase !== 'question' || view.myPick != null || pending != null;
    option.el.classList.toggle('picked', pending === i);
    option.el.classList.toggle('mine-wrong', view.phase === 'question' && view.myPick === i);
    option.el.classList.toggle('right', reveal && view.answer === i);
    option.el.classList.toggle('wrong', seats.some((seat) => !view.picks[seat].correct));
    option.el.classList.toggle('dim', reveal && view.answer !== i && seats.length === 0);
    renderTags(option.tags, seats, view, api);
  });
}

function renderStatus(stage, view, pending, api) {
  const them = api.names[api.other];
  const locked = view.myPick != null;
  const theyLocked = view.status?.[api.other] === 'locked';
  stage.mine.textContent = locked ? 'Locked out, -1' : pending != null ? 'Locking in...' : 'First right answer takes it';
  stage.mine.classList.toggle('out', locked);
  stage.theirs.textContent = theyLocked ? `${them} locked out` : `${them} is thinking`;
  stage.theirs.classList.toggle('out', theyLocked);
  stage.theirs.classList.toggle('thinking', !theyLocked);
}

function headline(view, api) {
  const { winner, picks } = view;
  if (winner) return winner === api.seat ? 'You got it!' : `${api.names[winner]} got it`;
  if (picks.a && picks.b) return 'Both wrong';
  if (picks.a || picks.b) return 'Nobody got it';
  return "Time's up";
}

function subline(view) {
  if (!view.winner) return `It was ${LETTERS[view.answer]}`;
  return `Buzzed in at ${secs(view.picks[view.winner].ms)}${view.bonus ? ', speed bonus' : ''}`;
}

function renderBanner(banner, view, api) {
  banner.title.textContent = headline(view, api);
  banner.sub.textContent = subline(view);
  banner.el.classList.toggle('win', Boolean(view.winner));
  if (view.winner) paint(banner.el, view.winner);
  const key = `${view.round}:${view.delta.a}:${view.delta.b}`;
  if (banner.deltas.dataset.key === key) return;
  banner.deltas.dataset.key = key;
  banner.deltas.replaceChildren(...[api.seat, api.other].map((seat) => {
    const delta = view.delta[seat];
    const el = h('span', { class: `tv-delta${delta === 0 ? ' zero' : ''}` }, label(seat, api), h('b', {}, signed(delta)));
    paint(el, seat);
    return el;
  }));
}

function renderNext(stage, view, api) {
  const them = api.names[api.other];
  const meNext = view.next[api.seat];
  stage.next.disabled = meNext;
  stage.next.textContent = view.round === view.rounds ? 'Finish' : 'Next';
  if (meNext) stage.nextWait.textContent = `Waiting for ${them}...`;
  else stage.nextWait.textContent = view.next[api.other] ? `${them} wants the next one` : '';
}

function renderStage(stage, view, pending, api) {
  stage.cat.textContent = view.category ?? '';
  stage.q.textContent = view.q ?? '';
  if (view.phase === 'ready') return;
  renderOptions(stage, view, pending, api);
  if (view.phase === 'question') renderStatus(stage, view, pending, api);
  if (view.phase === 'reveal') {
    renderBanner(stage.banner, view, api);
    renderNext(stage, view, api);
  }
}

function renderDone(done, view, api) {
  const mine = view.score[api.seat];
  const theirs = view.score[api.other];
  if (mine === theirs) done.title.textContent = 'Dead even';
  else done.title.textContent = mine > theirs ? 'You took the block' : `${api.names[api.other]} took the block`;
  done.line.textContent = `${mine} to ${theirs}`;
}

export default {
  mount(root, api) {
    const head = buildHead(api);
    const clock = buildClock();
    const intro = buildIntro(() => send({ type: 'ready' }));
    const stage = buildStage((index) => answer(index), () => send({ type: 'next' }));
    const done = buildDone();
    const fx = buildFx();
    const wrap = h('div', { class: 'tv' }, head.el, clock.el, intro.el, stage.el, done.el, fx.flash, fx.ring);
    root.append(wrap);

    let current = null;
    let pending = null;
    let lastCount = null;
    let alive = true;

    async function send(action) {
      const res = await api.send(action);
      if (alive && res?.error) api.toast(res.error);
      return res;
    }

    async function answer(index) {
      if (pending != null || current?.phase !== 'question' || current.myPick != null) return;
      pending = index;
      render(current, current);
      await send({ type: 'answer', index });
      pending = null;
      if (alive && current) render(current, current);
    }

    function buzzRing(seat) {
      paint(fx.ring, seat);
      replay(fx.ring, 'go');
    }

    function onReveal(view, prev) {
      if (view.winner) {
        buzzRing(view.winner);
        api.buzz(view.winner === api.seat ? BUZZ_WIN : BUZZ_LOSE);
      } else if (view.picks[api.seat] && prev.phase === 'question' && prev.myPick == null) {
        replay(fx.flash, 'go');
        api.buzz(BUZZ_LOCKED);
      }
    }

    function effects(view, prev) {
      if (!prev) return;
      const newRound = prev.round !== view.round;
      if (view.phase === 'ready' && (newRound || prev.phase !== 'ready')) replay(stage.cat, 'in');
      if (view.phase === 'reveal' && (newRound || prev.phase !== 'reveal')) onReveal(view, prev);
      if (view.phase !== 'question' || prev.phase !== 'question' || newRound) return;
      if (prev.myPick == null && view.myPick != null) {
        replay(fx.flash, 'go');
        api.buzz(BUZZ_LOCKED);
      }
      if (prev.status[api.other] !== 'locked' && view.status[api.other] === 'locked') replay(stage.theirs, 'pop');
    }

    function tickCount(now) {
      if (current?.phase !== 'ready') {
        lastCount = null;
        return;
      }
      const left = secondsLeft(current.deadline, now);
      if (left === lastCount) return;
      lastCount = left;
      stage.count.textContent = Math.max(1, left);
      replay(stage.count, 'tick');
    }

    function render(view, prev) {
      wrap.dataset.phase = view.phase;
      wrap.classList.toggle('locked', view.phase === 'question' && view.myPick != null);
      renderHead(head, view, prev);
      if (view.phase === 'intro') renderIntro(intro, view, api);
      else if (view.phase === 'done') renderDone(done, view, api);
      else renderStage(stage, view, pending, api);
    }

    function frame() {
      const now = api.now();
      renderClock(clock, current, now);
      tickCount(now);
    }

    const timer = setInterval(frame, 100);

    return {
      update(view) {
        const prev = current;
        current = view;
        if (prev?.round !== view.round || prev?.phase !== view.phase) pending = null;
        render(view, prev);
        effects(view, prev);
        frame();
      },
      destroy() {
        alive = false;
        clearInterval(timer);
        wrap.remove();
      },
    };
  },
};
