'use strict';

// Run with: node --test
// No dependencies: Node's built-in test runner and assert.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CHARS,
  ENOUGH_BITS,
  secureRandInt,
  cleanSymbols,
  activeSets,
  generatePassword,
  generatePassphraseWords,
  strengthFromEntropy,
  passwordEntropy,
  passphraseEntropy,
} = require('../generator.js');
const WORDS = require('../wordlist.js');

const ALL = { uppercase: true, lowercase: true, numbers: true, symbols: true, noAmbiguous: false };

const close = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

/** Counts, by listing every string, how many of `length` over `sets` contain every set. */
function bruteForceCount(sets, length) {
  const pool = sets.join('');
  let count = 0;
  const walk = (prefix) => {
    if (prefix.length === length) {
      if (sets.every(set => [...prefix].some(ch => set.includes(ch)))) count++;
      return;
    }
    for (const ch of pool) walk(prefix + ch);
  };
  walk('');
  return count;
}

test('secureRandInt stays in range and reaches every value', () => {
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const n = secureRandInt(7);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
    seen.add(n);
  }
  assert.equal(seen.size, 7);
  assert.equal(secureRandInt(1), 0);
});

test('cleanSymbols keeps ASCII punctuation once, in order', () => {
  assert.equal(cleanSymbols('!@#!!abc 123$'), '!@#$');
  assert.equal(cleanSymbols(' a1 '), '');
  assert.equal(cleanSymbols('€£!é'), '!');
  assert.equal(cleanSymbols(CHARS.symbols), CHARS.symbols);
});

test('activeSets follows the toggles, the symbol set and "avoid ambiguous"', () => {
  assert.deepEqual(activeSets({}), []);
  assert.deepEqual(activeSets({ numbers: true }), ['0123456789']);
  assert.deepEqual(activeSets({ numbers: true, noAmbiguous: true }), ['23456789']);
  assert.deepEqual(activeSets({ symbols: true, symbolSet: '!@#' }), ['!@#']);
  // An emptied symbol set drops out instead of breaking generation.
  assert.deepEqual(activeSets({ numbers: true, symbols: true, symbolSet: '' }), ['0123456789']);
  assert.equal(activeSets(ALL).join('').length, 88);
  assert.equal(activeSets({ ...ALL, noAmbiguous: true }).join('').length, 83);
});

test('generatePassword returns the asked length with every enabled set present', () => {
  const classes = {
    uppercase: /[A-Z]/,
    lowercase: /[a-z]/,
    numbers:   /[0-9]/,
    symbols:   /[^A-Za-z0-9]/,
  };
  const keys = Object.keys(classes);

  // Every combination of the four toggles, at the shortest and a long length.
  for (let mask = 1; mask < 16; mask++) {
    const opts = {};
    keys.forEach((key, i) => { opts[key] = Boolean(mask & (1 << i)); });

    for (const length of [6, 40]) {
      for (let i = 0; i < 50; i++) {
        const pwd = generatePassword(length, opts);
        assert.equal(pwd.length, length);
        for (const key of keys) {
          assert.equal(classes[key].test(pwd), opts[key], `${key} in "${pwd}"`);
        }
      }
    }
  }
});

test('generatePassword respects "avoid ambiguous" and a custom symbol set', () => {
  for (let i = 0; i < 500; i++) {
    assert.doesNotMatch(generatePassword(20, { ...ALL, noAmbiguous: true }), /[0OlI1]/);
    assert.match(generatePassword(20, { symbols: true, numbers: true, symbolSet: '!#' }), /^[0-9!#]+$/);
  }
});

test('generatePassword returns null when it has nothing to draw from', () => {
  assert.equal(generatePassword(16, {}), null);
  assert.equal(generatePassword(16, { symbols: true, symbolSet: '' }), null);
  // Four sets cannot all appear in three characters.
  assert.equal(generatePassword(3, ALL), null);
});

test('generatePassword refuses a pool of one character (regression)', () => {
  // Symbols alone with the set cut down to "!" used to give "!!!!…", 0 bits.
  assert.equal(generatePassword(20, { symbols: true, symbolSet: '!' }), null);
  assert.match(generatePassword(20, { symbols: true, symbolSet: '!?' }), /^[!?]{20}$/);
});

test('passwordEntropy counts exactly the passwords that can be produced', () => {
  // One set: every string qualifies.
  close(passwordEntropy(6, { numbers: true }), 6 * Math.log2(10));

  // Small cases checked against a full listing.
  const cases = [
    [{ numbers: true, symbols: true, symbolSet: '!@' }, 3],
    [{ numbers: true, symbols: true, symbolSet: '!@#' }, 4],
    [{ numbers: true, noAmbiguous: true, symbols: true, symbolSet: '+-' }, 4],
  ];
  for (const [opts, length] of cases) {
    const count = bruteForceCount(activeSets(opts), length);
    close(passwordEntropy(length, opts), Math.log2(count), 1e-9);
  }
});

test('passwordEntropy is not overestimated (regression)', () => {
  // The first version assumed 32 symbols, ignored "avoid ambiguous" and
  // counted strings the generator never produces.
  const naive = 16 * Math.log2(26 + 26 + 10 + 32);
  assert.ok(passwordEntropy(16, ALL) < 16 * Math.log2(88));
  assert.ok(passwordEntropy(16, ALL) < naive - 1);
  assert.ok(passwordEntropy(16, { ...ALL, noAmbiguous: true }) < passwordEntropy(16, ALL));
  // Requiring one of each set costs about a bit at the shortest length.
  assert.equal(Math.floor(passwordEntropy(6, ALL)), 36);
  assert.equal(passwordEntropy(3, ALL), 0);
  assert.equal(passwordEntropy(16, {}), 0);
});

test('a shorter symbol set lowers the entropy', () => {
  assert.ok(passwordEntropy(20, { ...ALL, symbolSet: '!@#$%^&*' }) < passwordEntropy(20, ALL));
});

test('the word list is the EFF long list: 7,776 unique lowercase words', () => {
  assert.equal(WORDS.length, 7776);
  assert.equal(new Set(WORDS).size, 7776);
  assert.ok(WORDS.every(word => /^[a-z-]{3,9}$/.test(word)));
});

test('generatePassphraseWords builds the phrase the options describe', () => {
  const known = new Set(WORDS);

  for (let i = 0; i < 300; i++) {
    const plain = generatePassphraseWords({ words: 5, capitalize: false, addNumber: false }, WORDS);
    assert.equal(plain.length, 5);
    assert.ok(plain.every(word => known.has(word)));

    const dressed = generatePassphraseWords({ words: 6, capitalize: true, addNumber: true }, WORDS);
    assert.equal(dressed.length, 6);
    assert.ok(dressed.every(word => /^[A-Z]/.test(word)));
    assert.equal(dressed.join('').replace(/[^0-9]/g, '').length, 1);
    assert.ok(dressed.every(word => known.has(word.replace(/[0-9]$/, '').toLowerCase())));
  }
});

test('passphraseEntropy counts the word picks and the digit, nothing else', () => {
  close(passphraseEntropy({ words: 6, addNumber: false }, 7776), 6 * Math.log2(7776));
  close(passphraseEntropy({ words: 6, addNumber: true }, 7776), 6 * Math.log2(7776) + Math.log2(10) + Math.log2(6));
  assert.equal(Math.floor(passphraseEntropy({ words: 6, addNumber: true }, WORDS.length)), 83);
});

test('strengthFromEntropy maps bits to a label and a meter position', () => {
  assert.deepEqual(strengthFromEntropy(0), { level: 0, label: '—', bits: 0, share: 0 });
  assert.equal(strengthFromEntropy(39.9).label, 'Weak');
  assert.equal(strengthFromEntropy(40).label, 'Fair');
  assert.equal(strengthFromEntropy(56).label, 'Good');
  assert.equal(strengthFromEntropy(72).label, 'Strong');
  assert.equal(strengthFromEntropy(96).label, 'Very strong');
  assert.equal(strengthFromEntropy(103.9).bits, 103);

  // The meter keeps moving up to ENOUGH_BITS, then stays full.
  assert.equal(strengthFromEntropy(ENOUGH_BITS / 2).share, 0.5);
  assert.ok(strengthFromEntropy(103).share < strengthFromEntropy(120).share);
  assert.equal(strengthFromEntropy(ENOUGH_BITS).share, 1);
  assert.equal(strengthFromEntropy(400).share, 1);
});
