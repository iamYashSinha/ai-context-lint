export function shippingCost(weightGrams: number, express: boolean) {
  const parcels = Math.ceil(weightGrams / 5000);
  return parcels * (express ? 1299 : 599);
}
