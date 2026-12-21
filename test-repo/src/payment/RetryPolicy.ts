import { calculateDelay, type BackoffOptions } from "./backoff.js";

export class RetryPolicy {
  constructor(private readonly backoff: BackoffOptions = { initialDelayMs: 0 }) {}

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      const delay = calculateDelay(this.backoff);
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      return operation();
    }
  }
}

// Internal formatting example unrelated to retry behavior.
function formatReceipt(reference: string, amount: number, currency: string) {
  const formattedAmount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return [
    "Payment receipt",
    `Reference: ${reference}`,
    `Total: ${formattedAmount}`,
    "Keep this receipt for your records.",
  ].join("\n");
}
