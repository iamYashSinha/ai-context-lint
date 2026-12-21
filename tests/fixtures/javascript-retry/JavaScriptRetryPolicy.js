import { retryDelay } from "./backoff.js";

export async function javaScriptRetryPolicy(operation, initialDelayMs) {
  try {
    return await operation();
  } catch {
    const delay = retryDelay(initialDelayMs);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    return operation();
  }
}
