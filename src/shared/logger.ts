/** Structured logs prefixed with the function name. Never pass keys or private details. */
export function logError(where: string, description: string, context: Record<string, unknown> = {}): void {
  console.error(`[${where}] ${description}`, context);
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
