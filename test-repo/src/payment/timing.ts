export interface BackoffOptions {
  initialDelayMs: number;
}

export function computeDelay(options: BackoffOptions): number {
  return Math.max(0, options.initialDelayMs);
}

export function describeSchedule(offsets: number[]): string {
  return offsets.map((offset, index) => `Step ${index + 1}: ${offset}ms`).join(", ");
}
