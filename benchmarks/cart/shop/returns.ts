export function canReturn(delivered: Date, requested: Date, finalSale: boolean): boolean {
  if (finalSale || requested < delivered) return false;
  const day = 24 * 60 * 60 * 1000;
  return requested.getTime() - delivered.getTime() <= 30 * day;
}
