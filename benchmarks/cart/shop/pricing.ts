import { qualifies } from "./membership.js";

export function discountFor(subtotalCents: number, isMember: boolean): number {
  if (!qualifies(subtotalCents, isMember)) return 0;
  return Math.round(subtotalCents * 0.10);
}

export function printReceipt(
  items: { name: string; priceCents: number; quantity: number }[],
  savingsCents: number,
  currency: string,
  locale: string,
): string {
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  const money = (cents: number) => format.format(cents / 100);
  const subtotal = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
  const rows = items.map(({ name, quantity, priceCents }) =>
    [name, quantity + " × " + money(priceCents), money(priceCents * quantity)].join("  ")
  );
  return [
    "Your receipt",
    ...rows,
    "Subtotal  " + money(subtotal),
    "You saved  " + money(savingsCents),
    "Total paid  " + money(subtotal - savingsCents),
  ].join("\n");
}
