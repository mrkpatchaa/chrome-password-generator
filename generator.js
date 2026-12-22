'use strict';

// Password and passphrase generation, and the strength figures.
// No DOM here: popup.js drives the interface, and `node --test` loads this
// file directly (see the export at the bottom).

// ── Character Sets ─────────────────────────────────────────
const CHARS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers:   '0123456789',
  symbols:   '!@#$%^&*()-_=+[]{}|;:,.<>?',
};

const SETS = ['uppercase', 'lowercase', 'numbers', 'symbols'];

// Ambiguous characters to optionally strip
const AMBIGUOUS = /[0OlI1]/g;

// The fewest different characters a password can be drawn from. A pool of
// one can only ever produce one password.
const MIN_POOL = 2;

// ── Secure Random ──────────────────────────────────────────
/**
 * Returns a cryptographically secure integer in [0, max).
 * Uses rejection sampling to eliminate modulo bias.
 */
function secureRandInt(max) {
  const buf = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  let value;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % max;
}

// ── Symbol Set ─────────────────────────────────────────────
/**
 * Turns whatever was typed into a usable symbol set: printable ASCII
 * punctuation only (no letters, digits or spaces), each character once,
 * in the order given. May return an empty string.
 */
function cleanSymbols(text) {
  let cleaned = '';
  for (const ch of String(text)) {
    const code = ch.charCodeAt(0);
    const printable = ch.length === 1 && code > 32 && code < 127;
    if (printable && !/[A-Za-z0-9]/.test(ch) && !cleaned.includes(ch)) cleaned += ch;
  }
  return cleaned;
}

// ── Password Generation ────────────────────────────────────
/**
 * The character sets the options draw from, one string per set.
 * `opts.symbolSet`, when given, replaces the default symbols.
 */
function activeSets(opts) {
  return SETS
    .filter(key => opts[key])
    .map(key => (key === 'symbols' && typeof opts.symbolSet === 'string'
      ? cleanSymbols(opts.symbolSet)
      : CHARS[key]))
    .map(chars => (opts.noAmbiguous ? chars.replace(AMBIGUOUS, '') : chars))
    .filter(Boolean);
}

/** How many different characters the options draw from. */
function poolSize(opts) {
  return activeSets(opts).join('').length;
}

/**
 * Draws every character uniformly from the whole pool and keeps the first
 * draw that has at least one character from every enabled set. Every valid
 * password is therefore equally likely, which is what passwordEntropy()
 * counts. At the shortest length about one draw in four is kept.
 */
function generatePassword(length, opts) {
  const required = activeSets(opts);
  const charset = required.join('');
  if (charset.length < MIN_POOL || length < required.length) return null;

  for (;;) {
    const chars = [];
    for (let i = 0; i < length; i++) {
      chars.push(charset[secureRandInt(charset.length)]);
    }
    if (required.every(set => chars.some(ch => set.includes(ch)))) {
      return chars.join('');
    }
  }
}

// ── Passphrase Generation ──────────────────────────────────
/**
 * Picks `words` words uniformly from `wordList` (the EFF long list in
 * wordlist.js). Returns the words separately so the display can wrap
 * between them.
 */
function generatePassphraseWords({ words, capitalize, addNumber }, wordList) {
  const parts = [];
  for (let i = 0; i < words; i++) {
    let word = wordList[secureRandInt(wordList.length)];
    if (capitalize) word = word[0].toUpperCase() + word.slice(1);
    parts.push(word);
  }
  if (addNumber) parts[secureRandInt(parts.length)] += secureRandInt(10);
  return parts;
}

// ── Strength Estimation ────────────────────────────────────
const STRENGTH_LEVELS = [
  { min: 0,  level: 1, label: 'Weak'        },
  { min: 40, level: 2, label: 'Fair'        },
  { min: 56, level: 3, label: 'Good'        },
  { min: 72, level: 4, label: 'Strong'      },
  { min: 96, level: 5, label: 'Very strong' },
];

// Past this, a longer result is no harder to break in practice: 128 bits is
// the strength of the keys that protect the connection it is sent over.
const ENOUGH_BITS = 128;

/**
 * Label, whole bits, and how far along the meter (0 to 1, full at
 * ENOUGH_BITS) an entropy figure sits.
 */
function strengthFromEntropy(entropy) {
  if (!(entropy > 0)) return { level: 0, label: '—', bits: 0, share: 0 };
  const { level, label } = STRENGTH_LEVELS.reduce(
    (acc, cur) => (entropy >= cur.min ? cur : acc)
  );
  return {
    level,
    label,
    bits:  Math.floor(entropy),
    share: Math.min(1, entropy / ENOUGH_BITS),
  };
}

/**
 * Exact entropy of generatePassword(): log2 of the number of passwords of
 * `length` over the pool in use that contain every enabled set. The share
 * of all strings that qualify comes from inclusion-exclusion over the sets
 * a string could be missing.
 */
function passwordEntropy(length, opts) {
  const sizes = activeSets(opts).map(set => set.length);
  const pool  = sizes.reduce((sum, size) => sum + size, 0);
  if (!pool || length < sizes.length) return 0;

  let validShare = 0;
  for (let mask = 0; mask < 2 ** sizes.length; mask++) {
    let missing = 0;
    let count   = 0;
    sizes.forEach((size, i) => {
      if (mask & (1 << i)) {
        missing += size;
        count++;
      }
    });
    validShare += (count % 2 ? -1 : 1) * ((pool - missing) / pool) ** length;
  }
  return length * Math.log2(pool) + Math.log2(validShare);
}

/**
 * Entropy of a passphrase for someone who knows the recipe: the word
 * picks, plus the digit and which word it lands on. Capitalising every
 * word and the separator are fixed choices, so they add nothing.
 */
function passphraseEntropy({ words, addNumber }, wordCount) {
  let entropy = words * Math.log2(wordCount);
  if (addNumber) entropy += Math.log2(10) + Math.log2(words);
  return entropy;
}

// For the tests; the popup uses the globals above.
if (typeof module !== 'undefined') {
  module.exports = {
    CHARS,
    SETS,
    MIN_POOL,
    ENOUGH_BITS,
    secureRandInt,
    cleanSymbols,
    activeSets,
    poolSize,
    generatePassword,
    generatePassphraseWords,
    strengthFromEntropy,
    passwordEntropy,
    passphraseEntropy,
  };
}
