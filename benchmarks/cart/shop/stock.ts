export function reserve(stock: Map<string, number>, sku: string, quantity: number) {
  const available = stock.get(sku) ?? 0;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > available) return false;
  stock.set(sku, available - quantity);
  return true;
}
