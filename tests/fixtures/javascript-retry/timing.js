export function computeDelay(initialDelayMs) {
  return Math.max(0, initialDelayMs);
}

export function describeSchedule(delays) {
  return delays.map(delay => `${delay}ms`).join(", ");
}
