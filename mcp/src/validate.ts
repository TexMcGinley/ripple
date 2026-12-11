// Tool input checks. Each tool states exactly which inputs it takes; anything
// else is refused with a message the agent can act on.

/** A bad tool input; the message goes back to the agent. */
export class ToolInputError extends Error {}

export type Args = Record<string, unknown>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Refuses inputs the tool does not know, so a typo does not pass silently. */
export function onlyKeys(args: Args, allowed: readonly string[]): void {
  const extra = Object.keys(args).filter((key) => !allowed.includes(key));
  if (extra.length > 0) {
    throw new ToolInputError(`Unknown input: ${extra.join(", ")}. This tool takes ${allowed.length ? allowed.join(", ") : "no inputs"}.`);
  }
}

export function requireString(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) throw new ToolInputError(`${key} is required and must be a non-empty string.`);
  return value.trim();
}

export function optionalString(args: Args, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ToolInputError(`${key} must be a string.`);
  return value.trim() || undefined;
}

export function optionalEnum<T extends string>(args: Args, key: string, values: readonly T[], fallback: T): T {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" || !(values as readonly string[]).includes(value)) {
    throw new ToolInputError(`${key} must be one of ${values.map((v) => `"${v}"`).join(", ")}.`);
  }
  return value as T;
}

export function optionalInteger(args: Args, key: string, min: number, max: number, fallback: number): number {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`${key} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

export function requireObject(args: Args, key: string): Record<string, unknown> {
  const value = args[key];
  if (!isRecord(value)) throw new ToolInputError(`${key} is required and must be an object.`);
  return value;
}

export function optionalObject(args: Args, key: string): Record<string, unknown> | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw new ToolInputError(`${key} must be an object.`);
  return value;
}
