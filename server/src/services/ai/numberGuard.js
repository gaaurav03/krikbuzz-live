/**
 * Guardrail against invented statistics: every number in an AI answer must already be
 * present in the facts it was given.
 */
const NUMBER_PATTERN = /\d+(?:\.\d+)?/g;
const WORD_NUMBERS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  // ordinals: "the third over" must refer to a number in the facts ("second" is skipped: too ambiguous in prose)
  third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20,
};

const normalize = (value) => String(Number(value));

export function extractNumbers(text) {
  const digits = (String(text).match(NUMBER_PATTERN) || []).map(normalize);
  const words = (String(text).toLowerCase().match(/\b[a-z]+\b/g) || [])
    .filter((word) => word in WORD_NUMBERS)
    .map((word) => String(WORD_NUMBERS[word]));
  return [...digits, ...words];
}

export function collectFactNumbers(facts) {
  const found = new Set();
  const visit = (value) => {
    if (value === null || value === undefined) return;
    if (typeof value === 'number') {
      found.add(normalize(value));
      return;
    }
    if (typeof value === 'string') {
      extractNumbers(value).forEach((number) => found.add(number));
      return;
    }
    if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(facts);
  return found;
}

/**
 * Returns the numbers in `text` that are not supported by `facts`.
 * Small ordinals used as words in prose ("one", "two") are allowed through `allowed`.
 */
export function findUngroundedNumbers(text, facts, allowed = []) {
  const known = collectFactNumbers(facts);
  allowed.forEach((number) => known.add(normalize(number)));
  return extractNumbers(text).filter((number) => !known.has(number));
}

export function isGrounded(text, facts, allowed = []) {
  return findUngroundedNumbers(text, facts, allowed).length === 0;
}

/**
 * Stricter check for an AI rephrasing of a known-correct draft answer:
 *   - every number in the rephrasing must appear in the draft (not just anywhere in the facts),
 *   - the draft's headline number (its first number) must survive,
 *   - every known name in the rephrasing must appear in the draft, and the draft's first name must survive.
 * This blocks invented numbers *and* numbers attached to the wrong player.
 */
export function isFaithfulRephrase(rephrased, draft, { names = [], allowed = [] } = {}) {
  if (findUngroundedNumbers(rephrased, [draft], allowed).length) return false;
  const draftNumbers = extractNumbers(draft);
  if (draftNumbers.length && !extractNumbers(rephrased).includes(draftNumbers[0])) return false;

  const lowerDraft = draft.toLowerCase();
  const lowerRephrased = rephrased.toLowerCase();
  const draftNames = names.filter((name) => lowerDraft.includes(name.toLowerCase()));
  if (names.some((name) => lowerRephrased.includes(name.toLowerCase()) && !draftNames.includes(name))) return false;
  const leadName = draftNames.sort((a, b) => lowerDraft.indexOf(a.toLowerCase()) - lowerDraft.indexOf(b.toLowerCase()))[0];
  return !leadName || lowerRephrased.includes(leadName.toLowerCase());
}
