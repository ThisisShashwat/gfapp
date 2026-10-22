import { h, secondsLeft } from '../lib/ui.js';

export default {
  mount(root, api) {
    const status = h('p', { class: 'muted' });
    const timer = h('p', { class: 'timer' });
    const button = h('button', { class: 'btn primary big', onclick: () => api.send({ type: 'tap' }) }, 'TAP');
    root.append(h('div', { class: 'stack' }, status, timer, button));

    let deadline = null;
    const clock = setInterval(() => {
      const s = secondsLeft(deadline, api.now());
      timer.textContent = s == null ? '' : `${s}s`;
    }, 250);

    return {
      update(view) {
        deadline = view.deadline;
        status.textContent = `Round ${view.round}/${view.rounds}`;
        button.disabled = view.tapped || view.finished;
      },
      destroy() {
        clearInterval(clock);
      },
    };
  },
};
