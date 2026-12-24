const MAX_DEPTH = 20;

/**
 * Serialize JSON data the same way every time, so a signature made in one place verifies in
 * another: object keys are sorted and there is no whitespace. This matches RFC 8785 for the
 * data used here (ECMAScript number and string formatting).
 *
 * Throws on anything that is not plain JSON, so nothing is silently dropped from a signature.
 */
export function canonicalize(value: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) throw new TypeError('canonicalize: value is nested too deeply');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonicalize: number is not finite');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    // Array.from visits holes as undefined, which is then rejected below.
    return `[${Array.from(value as unknown[], (item) => canonicalize(item, depth + 1)).join(',')}]`;
  }
  if (isPlainObject(value)) {
    const members = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key], depth + 1)}`);
    return `{${members.join(',')}}`;
  }
  throw new TypeError(`canonicalize: unsupported value of type ${typeof value}`);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}
