import { discountFor } from "./pricing.js";

export function cartTotal(subtotalCents: number, isMember: boolean): number {
  const discount = discountFor(subtotalCents, isMember);
  return subtotalCents - discount;
}
