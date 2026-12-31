// localStorage access. Every call survives private mode and blocked storage.

const VIBRATION_KEY = '1am.vibration';

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the session still works, it just will not be remembered.
  }
}

export function profileFromUrl() {
  return new URLSearchParams(location.search).get('as') || 'main';
}

export function pinFromUrl() {
  return new URLSearchParams(location.search).get('pin') || '';
}

export function loadCreds(profile) {
  const creds = read('1am:' + profile);
  return creds && typeof creds === 'object' ? creds : null;
}

export function saveCreds(profile, creds) {
  write('1am:' + profile, creds);
}

export function vibrationOn() {
  return read(VIBRATION_KEY) !== false;
}

export function setVibration(on) {
  write(VIBRATION_KEY, Boolean(on));
}
