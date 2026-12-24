/**
 * Order codes. Crockford base32 leaves out I, L, O and U, so nothing in a code
 * can be misread as something else over the phone and nothing spells a word.
 * A code is "SC-" and six of them: 32^6, which is exactly 2^30 codes.
 *
 * Drawing them at random would not do. At 100,000 codes out of 1.07 billion the
 * chance of two matching is about 99% (the birthday problem), so a shop would
 * meet its first clash inside a year. Instead each code is the order's sequence
 * number put through a permutation of the whole code space: every number maps
 * to one code and every code to one number, so two orders can never share a
 * code, while consecutive orders still get codes that look nothing alike and
 * give nothing away about how many orders the shop has taken.
 */

export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 6;
export const CODE_PATTERN = new RegExp(`^SC-[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
/** 32^6. A sequence number is taken modulo this, so the codes cycle rather than run out. */
export const CODE_SPACE = CODE_ALPHABET.length ** CODE_LENGTH;

const HALF_BITS = 15;
const HALF = 1 << HALF_BITS;
const HALF_MASK = HALF - 1;
/** Four rounds with different keys; enough that neighbouring numbers look unrelated. */
const ROUND_KEYS = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f];

/** A cheap avalanche: every input bit reaches every output bit. */
function mix(value: number, key: number): number {
  let x = (value ^ key) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * A balanced Feistel network over 30 bits. Feistel rounds are reversible
 * whatever the round function does, which is what makes this a permutation —
 * and therefore collision-free — rather than a hash.
 */
function shuffle(number: number): number {
  let left = (number >>> HALF_BITS) & HALF_MASK;
  let right = number & HALF_MASK;
  for (const key of ROUND_KEYS) {
    const next = (left ^ (mix(right, key) & HALF_MASK)) & HALF_MASK;
    left = right;
    right = next;
  }
  return ((left << HALF_BITS) | right) >>> 0;
}

/** The inverse of `shuffle`, so a code can be read back as its sequence number. */
function unshuffle(number: number): number {
  let left = (number >>> HALF_BITS) & HALF_MASK;
  let right = number & HALF_MASK;
  for (const key of [...ROUND_KEYS].reverse()) {
    const previous = right;
    right = left;
    left = (previous ^ (mix(right, key) & HALF_MASK)) & HALF_MASK;
  }
  return ((left << HALF_BITS) | right) >>> 0;
}

const encode = (number: number): string => {
  let digits = "";
  let left = number;
  for (let i = 0; i < CODE_LENGTH; i++) {
    digits = CODE_ALPHABET[left % CODE_ALPHABET.length] + digits;
    left = Math.floor(left / CODE_ALPHABET.length);
  }
  return digits;
};

const decode = (digits: string): number | null => {
  let number = 0;
  for (const character of digits) {
    const value = CODE_ALPHABET.indexOf(character);
    if (value < 0) return null;
    number = number * CODE_ALPHABET.length + value;
  }
  return number;
};

/**
 * The code for an order's sequence number, which comes from the `order_code_seq`
 * sequence in the database so that two servers never hand out the same one.
 */
export function orderCode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 0) throw new RangeError(`A sequence number is a whole number from 0, not ${sequence}`);
  return `SC-${encode(shuffle(sequence % CODE_SPACE))}`;
}

/** Reads a code the way a person typed it: lower case, and the letters they meant. */
export function normaliseCode(typed: string): string | null {
  const cleaned = typed
    .trim()
    .toUpperCase()
    .replace(/^SC-?/, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/U/g, "V")
    .replace(/[^0-9A-Z]/g, "");
  const code = `SC-${cleaned}`;
  return CODE_PATTERN.test(code) ? code : null;
}

/** Which sequence number a code stands for. Null if it is not a code at all. */
export function codeSequence(typed: string): number | null {
  const code = normaliseCode(typed);
  if (!code) return null;
  const number = decode(code.slice(3));
  return number === null ? null : unshuffle(number);
}
