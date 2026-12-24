import { discount } from "./pricing.js";
import { receipt } from "./receipts.js";

export function checkoutTotal(cents: number) {
  const total = cents - discount(cents);
  return { total, receipt: receipt(total) };
}
