export function shipmentNotice(order: string, trackingUrl: string) {
  return {
    subject: "Your order " + order + " has shipped",
    message: "You can track your delivery here: " + trackingUrl,
  };
}
