/** Finds private details in text that is about to leave for another site. */
const EMAIL = /[^\s@]{1,64}@[^\s@.]{1,63}\.[^\s@]{1,63}/;
const DATES = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{4}\b/g;
// Nine or more digits with any usual separators, or a local number written like 555-0142.
const PHONE = /\+?\d(?:[\s()./-]{0,3}\d){8,}|(?<!\d)\d{3}[\s.-]\d{4}(?!\d)/;

/**
 * Undo the spellings that look the same to a reader: width and accent forms, invisible
 * characters, every kind of dash, and escaped line breaks from JSON-encoded arguments.
 * Look-alike letters from other alphabets are not covered.
 */
function normalise(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\\[nrt]/g, ' ')
    .replace(/[\p{Pd}\u2212]/gu, '-');
}

// Words people put around a name. On their own they identify nobody.
const ORDINARY = new Set(
  (
    'my our the a an of and mr mrs ms mx miss dr prof sir mum mom mummy mother dad daddy father ' +
    'gran grandma granny nana grandpa grandad aunt auntie uncle sister brother wife husband partner ' +
    'will may june april august grace hope joy'
  ).split(' '),
);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWord(text: string, word: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

export function findPrivateContent(text: string, privateTerms: readonly string[]): string[] {
  const found: string[] = [];
  const plain = normalise(text);
  for (const term of privateTerms) {
    const whole = normalise(term).trim();
    if (!whole) continue;
    // A full name also gives away each of its longer parts.
    const parts = [
      whole,
      ...whole
        .split(/\s+/)
        .filter((part) => part.length >= 2 && !ORDINARY.has(part.toLowerCase().replace(/\.$/, ''))),
    ];
    if (parts.some((part) => containsWord(plain, part))) found.push(`the name "${whole}"`);
  }
  if (EMAIL.test(plain)) found.push('an email address');
  if (PHONE.test(plain.replace(DATES, ' | '))) found.push('a phone number');
  return found;
}
