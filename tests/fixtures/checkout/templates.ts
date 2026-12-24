export function receipt(total: number) {
  return "Paid " + (total / 100).toFixed(2);
}

export function giftReceipt() {
  return "Gift purchase";
}
