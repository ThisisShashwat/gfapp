// Two seats, names, tokens, and the join rules from docs/protocol.md.
import { randomUUID } from 'node:crypto';

export const SEATS = ['a', 'b'];
export const MAX_NAME = 16;

export function other(seat) {
  return seat === 'a' ? 'b' : 'a';
}

export function isSeat(seat) {
  return SEATS.includes(seat);
}

export function seatNames(state) {
  return { a: state.seats.a?.name ?? null, b: state.seats.b?.name ?? null };
}

export function cleanName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  const length = [...trimmed].length;
  return length >= 1 && length <= MAX_NAME ? trimmed : null;
}

function sameName(x, y) {
  return x.trim().toLowerCase() === y.trim().toLowerCase();
}

function seatByToken(state, token) {
  if (typeof token !== 'string' || !token) return null;
  return SEATS.find((seat) => state.seats[seat]?.token === token) ?? null;
}

function seatByName(state, name) {
  return SEATS.find((seat) => state.seats[seat] && !state.connected[seat] && sameName(state.seats[seat].name, name)) ?? null;
}

export function join(state, payload, pin) {
  const { pin: given, name, token } = payload ?? {};
  if (String(given ?? '').trim() !== String(pin)) return { error: 'Wrong PIN' };
  const known = seatByToken(state, token);
  if (known) return { ok: true, seat: known, token };
  const clean = cleanName(name);
  if (!clean) return { error: `Name must be 1 to ${MAX_NAME} characters` };
  const reclaimed = seatByName(state, clean);
  const seat = reclaimed ?? SEATS.find((s) => !state.seats[s]);
  if (!seat) return { error: 'League is full' };
  const fresh = randomUUID();
  state.seats[seat] = { name: reclaimed ? state.seats[seat].name : clean, token: fresh };
  return { ok: true, seat, token: fresh };
}
