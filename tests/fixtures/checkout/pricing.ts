export function discount(cents: number) {
  return cents >= 5000 ? Math.round(cents * 0.1) : 0;
}

export function quoteShipping(weightGrams: number, express: boolean) {
  if (weightGrams <= 0) throw new RangeError("Package weight must be positive");
  const parcels = Math.ceil(weightGrams / 5000);
  const baseRate = express ? 1299 : 599;
  return parcels * baseRate;
}

export function formatPriceHistory(prices: number[], currency: string, locale: string) {
  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
  return prices.map((price, index) => {
    const previous = prices[index - 1];
    const change = previous === undefined ? 0 : price - previous;
    return {
      price: formatter.format(price / 100),
      change: formatter.format(change / 100),
      reduced: change < 0,
    };
  });
}
