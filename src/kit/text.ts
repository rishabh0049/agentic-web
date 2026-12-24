// Control characters, bidirectional overrides, line separators, invisible spaces, fillers,
// variation selectors used to smuggle data, and Unicode tag characters. They can hide
// instructions from a person while a model still reads them. The zero-width joiners
// (U+200C, U+200D) and the two emoji variation selectors stay allowed.
const HIDDEN_CHARACTERS =
  // eslint-disable-next-line no-control-regex, no-misleading-character-class -- single code points are meant
  /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E0FFF}]/u;

export function isSafeText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength &&
    !HIDDEN_CHARACTERS.test(value)
  );
}
