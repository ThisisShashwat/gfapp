import { h } from '../lib/ui.js';

const SHOW_MS = 2600;
const MAX_TOASTS = 3;

export function createToaster() {
  const el = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });

  function toast(text) {
    const item = h('div', { class: 'toast' }, String(text));
    el.append(item);
    while (el.children.length > MAX_TOASTS) el.firstElementChild.remove();
    setTimeout(() => item.classList.add('out'), SHOW_MS);
    setTimeout(() => item.remove(), SHOW_MS + 400);
  }

  return { el, toast };
}
