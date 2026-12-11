/**
 * Shorten text from the middle, keeping the start and the end. Used for file
 * names so the ".rl" suffix stays visible.
 */
export function middleEllipsis(text: string, maxLength: number): string {
  if (maxLength <= 0) return "";
  if (text.length <= maxLength) return text;
  if (maxLength === 1) return "…";
  const keep = maxLength - 1;
  const startLength = Math.ceil(keep / 2);
  const endLength = keep - startLength;
  return `${text.slice(0, startLength)}…${text.slice(text.length - endLength)}`;
}