// Phones, the TV and the server rarely agree on the time (seconds apart is common), and every
// countdown deadline comes from the server's clock. Each state message carries the server time,
// so we estimate the offset and count down on the server's clock instead of the device's.

const MAX_SAMPLES = 10;
const samples: number[] = [];

/**
 * `serverNow - Date.now()` on arrival undershoots the true offset by the network delay,
 * so the largest recent sample is the closest one.
 */
export function noteServerTime(serverNow: number): void {
  if (!Number.isFinite(serverNow)) return;
  samples.push(serverNow - Date.now());
  if (samples.length > MAX_SAMPLES) samples.shift();
}

/** Current time on the server's clock. */
export function serverNow(): number {
  return samples.length > 0 ? Date.now() + Math.max(...samples) : Date.now();
}
