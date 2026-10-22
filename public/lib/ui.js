// Tiny DOM helpers shared by the shell and every game module. No framework on purpose.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else if (value !== false && value != null) el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

// Whole seconds left until a server deadline, or null when there is none.
export function secondsLeft(deadline, now) {
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}
