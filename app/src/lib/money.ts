/** USD as millions with one decimal: 2439999999.9999996 -> "2440.0". */
export function formatUsdMillions(usd: number): string {
  return (usd / 1e6).toFixed(1);
}

/** Parse a USD-millions field into full USD, or null when it is not a number. */
export function parseUsdMillions(text: string): number | null {
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return Math.max(0, value) * 1e6;
}