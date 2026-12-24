/** Expected failures are values, not exceptions, so every caller has to handle them. */
export type Result<T, C extends string = string> =
  { success: true; data: T } | { success: false; code: C; error: string };

export function ok<T>(data: T): { success: true; data: T } {
  return { success: true, data };
}

export function fail<C extends string>(code: C, error: string): { success: false; code: C; error: string } {
  return { success: false, code, error };
}
