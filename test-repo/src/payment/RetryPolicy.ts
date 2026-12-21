export class RetryPolicy {
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    return operation();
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
