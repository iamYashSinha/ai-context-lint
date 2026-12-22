export function qualifies(subtotalCents: number, isMember: boolean): boolean {
  return isMember && subtotalCents >= 5000;
}
