/** Require a value at an invariant boundary instead of hiding it with `!`. */
export function required<T>(value: T | null | undefined, context: string): T {
  if (value === undefined || value === null) {
    throw new Error(`Missing ${context}`);
  }
  return value;
}
