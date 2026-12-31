// Server-synced clock. Each envelope carries serverNow; small jitter is smoothed, big jumps are taken as is.

export function createClock() {
  let offset = null;

  return {
    sync(serverNow) {
      if (typeof serverNow !== 'number') return;
      const sample = serverNow - Date.now();
      offset = offset == null || Math.abs(sample - offset) > 1000 ? sample : offset * 0.8 + sample * 0.2;
    },
    now: () => Date.now() + (offset ?? 0),
  };
}
