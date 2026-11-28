export function walkInPaymentPath(token: string): string {
  return `/pay/${encodeURIComponent(token)}`
}
