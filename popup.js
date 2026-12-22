'use strict';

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

const MODES      = ['password', 'passphrase'];
const SEPARATORS = ['-', '.', '_', ' '];

const STORAGE_KEY = 'passgen:settings';

const DEFAULTS = {
  mode:        'password',
  // Password
  length:      16,
  uppercase:   true,
  lowercase:   true,
  numbers:     true,
  symbols:     true,
  noAmbiguous: false,
  // Passphrase (six words, as in the EFF's dice instructions)
  words:       6,
  separator:   '-',
  capitalize:  true,
  addNumber:   true,
};

// The key combination that copies, as this platform writes it.
const COPY_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C';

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

// ── Password Generation ────────────────────────────────────
/** The character sets the current options draw from, one string per set. */
function activeSets(opts) {
  return SETS
    .filter(key => opts[key])
    .map(key => opts.noAmbiguous ? CHARS[key].replace(AMBIGUOUS, '') : CHARS[key])
    .filter(Boolean);
}

/**
 * Draws every character uniformly from the whole pool and keeps the first
 * draw that has at least one character from every enabled set. Every valid
 * password is therefore equally likely, which is what passwordEntropy()
 * counts. At the shortest length about one draw in four is kept.
 */
function generatePassword(length, opts) {
  const required = activeSets(opts);
  if (required.length === 0 || length < required.length) return null;

  const charset = required.join('');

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
 * Picks `words` words uniformly from the EFF long list (wordlist.js).
 * Returns the words separately so the display can wrap between them.
 */
function generatePassphraseWords({ words, capitalize, addNumber }) {
  const parts = [];
  for (let i = 0; i < words; i++) {
    let word = WORDS[secureRandInt(WORDS.length)];
    if (capitalize) word = word[0].toUpperCase() + word.slice(1);
    parts.push(word);
  }
  if (addNumber) parts[secureRandInt(parts.length)] += secureRandInt(10);
  return parts;
}

// ── Strength Estimation ────────────────────────────────────
const STRENGTH_LEVELS = [
  { min: 0,  level: 1, label: 'Weak'   },
  { min: 40, level: 2, label: 'Fair'   },
  { min: 56, level: 3, label: 'Good'   },
  { min: 72, level: 4, label: 'Strong' },
  { min: 96, level: 5, label: 'Max'    },
];

function strengthFromEntropy(entropy) {
  if (!(entropy > 0)) return { level: 0, label: '—', bits: 0 };
  const { level, label } = STRENGTH_LEVELS.reduce(
    (acc, cur) => (entropy >= cur.min ? cur : acc)
  );
  return { level, label, bits: Math.floor(entropy) };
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
function passphraseEntropy({ words, addNumber }) {
  let entropy = words * Math.log2(WORDS.length);
  if (addNumber) entropy += Math.log2(10) + Math.log2(words);
  return entropy;
}

// ── DOM Refs ───────────────────────────────────────────────
const resultSection = document.querySelector('.result');
const passwordBox   = document.querySelector('.password-box');
const passwordText  = document.getElementById('password-text');
const generateBtn   = document.getElementById('generate-btn');
const copyBtn       = document.getElementById('copy-btn');
const copyIcon      = document.getElementById('copy-icon');
const checkIcon     = document.getElementById('check-icon');
const copyLabel     = document.getElementById('copy-label');
const strengthFill  = document.getElementById('strength-fill');
const strengthLabel = document.getElementById('strength-label');
const strengthBits  = document.getElementById('strength-bits');
const includeHint   = document.getElementById('include-hint');
const statusRegion  = document.getElementById('status');

const panels = {
  password:   document.getElementById('panel-password'),
  passphrase: document.getElementById('panel-passphrase'),
};

const sliders = {
  length: document.getElementById('length-slider'),
  words:  document.getElementById('words-slider'),
};

const sliderDisplays = {
  length: document.getElementById('length-display'),
  words:  document.getElementById('words-display'),
};

// Which slider belongs to which mode.
const sliderMode = { length: 'password', words: 'passphrase' };

const toggles = {
  uppercase:   document.getElementById('opt-uppercase'),
  lowercase:   document.getElementById('opt-lowercase'),
  numbers:     document.getElementById('opt-numbers'),
  symbols:     document.getElementById('opt-symbols'),
  noAmbiguous: document.getElementById('opt-no-ambiguous'),
  capitalize:  document.getElementById('opt-capitalize'),
  addNumber:   document.getElementById('opt-add-number'),
};

const modeRadios      = [...document.querySelectorAll('input[name="mode"]')];
const separatorRadios = [...document.querySelectorAll('input[name="separator"]')];

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// ── State ──────────────────────────────────────────────────
let currentPassword = '';
let currentStrength = { label: '—', bits: 0 };
let copyTimeout     = null;
let hintTimeout     = null;

// ── Reading the controls ───────────────────────────────────
function checkedValue(radios) {
  return radios.find(radio => radio.checked).value;
}

/** "password" or "passphrase": the mode, and the word used in labels. */
function getMode() {
  return checkedValue(modeRadios);
}

/** Everything the controls currently say, in the shape of DEFAULTS. */
function readSettings() {
  const settings = {
    mode:      getMode(),
    length:    parseInt(sliders.length.value, 10),
    words:     parseInt(sliders.words.value, 10),
    separator: checkedValue(separatorRadios),
  };
  for (const [key, input] of Object.entries(toggles)) settings[key] = input.checked;
  return settings;
}

// ── Settings (options only; the result is never stored) ────
function loadSettings() {
  const settings = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved === 'object') {
      for (const key of Object.keys(toggles)) {
        if (typeof saved[key] === 'boolean') settings[key] = saved[key];
      }
      for (const key of Object.keys(sliders)) {
        if (Number.isInteger(saved[key])) {
          const min = parseInt(sliders[key].min, 10);
          const max = parseInt(sliders[key].max, 10);
          settings[key] = Math.min(max, Math.max(min, saved[key]));
        }
      }
      if (MODES.includes(saved.mode)) settings.mode = saved.mode;
      if (SEPARATORS.includes(saved.separator)) settings.separator = saved.separator;
    }
  } catch {
    // Unreadable or blocked storage: fall back to the defaults.
  }
  if (!SETS.some(key => settings[key])) {
    for (const key of SETS) settings[key] = DEFAULTS[key];
  }
  return settings;
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readSettings()));
  } catch {
    // Storage unavailable: the popup still works, it just won't remember.
  }
}

function applySettings(settings) {
  for (const radio of modeRadios) radio.checked = radio.value === settings.mode;
  for (const radio of separatorRadios) radio.checked = radio.value === settings.separator;
  for (const [key, slider] of Object.entries(sliders)) slider.value = settings[key];
  for (const [key, input] of Object.entries(toggles)) input.checked = settings[key];
}

// ── Helpers ────────────────────────────────────────────────
function announce(message) {
  // Clear first so repeating the same message is announced again.
  statusRegion.textContent = '';
  requestAnimationFrame(() => { statusRegion.textContent = message; });
}

function charClass(ch) {
  if (ch >= '0' && ch <= '9') return 'digit';
  if (/[A-Za-z]/.test(ch)) return '';
  return 'symbol';
}

/**
 * Appends `text` to `parent` with digits and symbols wrapped in tinted
 * spans, so 0 and O (and the parts of a passphrase) are easy to tell apart.
 */
function appendTinted(parent, text) {
  let run = '';
  let runClass = '';

  const flush = () => {
    if (!run) return;
    if (runClass) {
      const span = document.createElement('span');
      span.className = runClass;
      span.textContent = run;
      parent.append(span);
    } else {
      parent.append(run);
    }
    run = '';
  };

  for (const ch of text) {
    const cls = charClass(ch);
    if (cls !== runClass) {
      flush();
      runClass = cls;
    }
    run += ch;
  }
  flush();
}

const TEXT_SIZES = ['xl', 'lg', 'md', 'sm'];

/**
 * Shows the result at the largest text size, from `startAt` down, that
 * still fits the box's fixed height, so the controls below never move.
 * The largest size is kept for results that fit on a single line.
 */
function fitText(startAt = 'xl') {
  const limit = parseFloat(getComputedStyle(passwordBox).minHeight);
  for (const size of TEXT_SIZES.slice(TEXT_SIZES.indexOf(startAt))) {
    passwordText.dataset.size = size;
    if (size === 'xl') {
      const lineHeight = parseFloat(getComputedStyle(passwordText).lineHeight);
      if (passwordText.offsetHeight <= lineHeight * 1.5) break;
    } else if (passwordBox.offsetHeight <= limit + 0.5) {
      break;
    }
  }
}

function renderPassword(pwd) {
  const frag = document.createDocumentFragment();
  appendTinted(frag, pwd);
  passwordText.replaceChildren(frag);
  fitText();
}

function renderPassphrase(parts, separator) {
  const frag = document.createDocumentFragment();
  parts.forEach((part, i) => {
    appendTinted(frag, part);
    if (i < parts.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'symbol';
      sep.textContent = separator;
      // Let lines break after any separator, never inside a word.
      frag.append(sep, document.createElement('wbr'));
    }
  });
  passwordText.replaceChildren(frag);
  // One size per word count, so regenerating does not change the text size:
  // up to six words always fit at the large size, seven or eight at the small.
  fitText(parts.length <= 6 ? 'lg' : 'sm');
}

function updateStrength(entropy) {
  const { level, label, bits } = strengthFromEntropy(entropy);
  strengthFill.dataset.level = level;
  strengthLabel.dataset.level = level;
  strengthLabel.textContent = label;
  // A passphrase's length is not set directly, and sites cap it: show it.
  strengthBits.textContent = getMode() === 'passphrase'
    ? `${bits} bits, ${currentPassword.length} chars`
    : `${bits} bits`;
  currentStrength = { label, bits };
}

function setCopyState(state) {
  clearTimeout(copyTimeout);
  copyBtn.dataset.state = state;
  copyIcon.classList.toggle('hidden', state === 'copied');
  checkIcon.classList.toggle('hidden', state !== 'copied');
  copyLabel.textContent =
    state === 'copied' ? 'Copied' :
    state === 'failed' ? `Couldn’t copy. Press ${COPY_KEYS}.` :
    `Copy ${getMode()}`;
}

// ── Generate ───────────────────────────────────────────────
/**
 * `announceAs`: "new" after the Generate button, "strength" after an option
 * change (so a screen reader hears what the change did), or nothing for
 * sliders, which speak the strength through their own value text.
 */
function regenerate({ flash = false, announceAs = '' } = {}) {
  const settings = readSettings();
  let entropy;

  if (settings.mode === 'passphrase') {
    const parts = generatePassphraseWords(settings);
    currentPassword = parts.join(settings.separator);
    renderPassphrase(parts, settings.separator);
    entropy = passphraseEntropy(settings);
  } else {
    const pwd = generatePassword(settings.length, settings);
    if (!pwd) return;
    currentPassword = pwd;
    renderPassword(pwd);
    entropy = passwordEntropy(settings.length, settings);
  }

  updateStrength(entropy);

  // The clipboard no longer matches what is shown.
  setCopyState('idle');

  if (flash && !reducedMotion.matches) {
    passwordText.animate(
      [{ opacity: 0.4 }, { opacity: 1 }],
      { duration: 200, easing: 'ease-out' }
    );
  }

  const { label, bits } = currentStrength;
  if (announceAs === 'new') {
    announce(`New ${settings.mode} generated. ${label}, ${bits} bits.`);
  } else if (announceAs === 'strength') {
    announce(`${label}, ${bits} bits.`);
  }
}

function handleGenerateClick() {
  if (!reducedMotion.matches) {
    generateBtn.querySelector('svg').animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      { duration: 450, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  }
  regenerate({ flash: true, announceAs: 'new' });
}

// ── Copy ───────────────────────────────────────────────────
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the legacy path below.
  }

  // Fallback: execCommand (deprecated but works in some extension contexts)
  const previousFocus = document.activeElement;
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  el.remove();
  if (previousFocus instanceof HTMLElement) previousFocus.focus();
  return ok;
}

function selectResult() {
  const range = document.createRange();
  range.selectNodeContents(passwordText);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function showCopied() {
  setCopyState('copied');
  announce(`${getMode() === 'passphrase' ? 'Passphrase' : 'Password'} copied to clipboard.`);
  copyTimeout = setTimeout(() => setCopyState('idle'), 1800);
}

async function handleCopy() {
  if (!currentPassword) return;

  if (await copyText(currentPassword)) {
    showCopied();
    return;
  }

  // Both copy routes failed. Select the result so the browser's own copy
  // command works on it, and say which keys to press.
  selectResult();
  setCopyState('failed');
  announce(`Copy failed. The ${getMode()} is selected: press ${COPY_KEYS} to copy it.`);
  copyTimeout = setTimeout(() => setCopyState('idle'), 8000);
}

// ── Mode ───────────────────────────────────────────────────
function applyMode() {
  const mode = getMode();
  for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== mode;
  resultSection.dataset.mode = mode;
  resultSection.setAttribute('aria-label', `Generated ${mode}`);
  generateBtn.setAttribute('aria-label', `Generate a new ${mode}`);
  generateBtn.title = `Generate a new ${mode} (R)`;
  copyBtn.title = `Copy the ${mode} (Enter or ${COPY_KEYS})`;
  passwordText.title = `Click to copy the ${mode}`;
}

// ── Sliders ────────────────────────────────────────────────
function updateSlider(key) {
  const slider = sliders[key];
  const min = parseInt(slider.min, 10);
  const max = parseInt(slider.max, 10);
  const val = parseInt(slider.value, 10);
  slider.style.setProperty('--p', (val - min) / (max - min));
  sliderDisplays[key].textContent = val;

  // The active slider also speaks the strength its value gives.
  let valueText = `${val} ${slider.dataset.unit}`;
  if (sliderMode[key] === getMode()) {
    valueText += `, ${currentStrength.label}, ${currentStrength.bits} bits`;
  }
  slider.setAttribute('aria-valuetext', valueText);
}

function updateSliders() {
  for (const key of Object.keys(sliders)) updateSlider(key);
}

/** Puts each tick label under the thumb position for its value. */
function placeTicks(slider) {
  const min = parseInt(slider.min, 10);
  const max = parseInt(slider.max, 10);
  for (const tick of slider.nextElementSibling.children) {
    const value = parseInt(tick.textContent, 10);
    tick.style.setProperty('--at', (value - min) / (max - min));
  }
}

function setSliderValue(slider, value) {
  slider.value = value;
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  slider.dispatchEvent(new Event('change', { bubbles: true }));
}

// ── Character-type toggles ─────────────────────────────────
function showIncludeHint() {
  clearTimeout(hintTimeout);
  includeHint.hidden = false;
  announce('At least one character type has to stay on.');
  hintTimeout = setTimeout(() => { includeHint.hidden = true; }, 2600);
}

function handleToggleChange(event) {
  // Switching off the last character set would leave nothing to generate
  // from, so put it back and say why.
  if (!SETS.some(key => toggles[key].checked)) {
    event.target.checked = true;
    showIncludeHint();
    return;
  }
  clearTimeout(hintTimeout);
  includeHint.hidden = true;
  saveSettings();
  regenerate({ flash: true, announceAs: 'strength' });
  updateSliders();
}

// ── Event Listeners ────────────────────────────────────────
generateBtn.addEventListener('click', handleGenerateClick);
copyBtn.addEventListener('click', handleCopy);

// Clicking the result copies it too. Focus goes back to Copy so that
// Enter keeps working afterwards.
passwordText.addEventListener('click', () => {
  handleCopy();
  copyBtn.focus({ preventScroll: true });
});

for (const [key, slider] of Object.entries(sliders)) {
  slider.addEventListener('input', () => {
    regenerate();
    updateSlider(key);
  });
  slider.addEventListener('change', saveSettings);

  // The tick labels work as presets for the mouse; the slider itself
  // already covers the keyboard.
  slider.nextElementSibling.addEventListener('click', (event) => {
    const value = parseInt(event.target.textContent, 10);
    if (event.target !== event.currentTarget && Number.isInteger(value)) {
      setSliderValue(slider, value);
    }
  });
}

for (const input of Object.values(toggles)) {
  input.addEventListener('change', handleToggleChange);
}

for (const radio of modeRadios) {
  radio.addEventListener('change', () => {
    applyMode();
    saveSettings();
    regenerate({ flash: true, announceAs: 'strength' });
    updateSliders();
  });
}

for (const radio of separatorRadios) {
  radio.addEventListener('change', () => {
    saveSettings();
    regenerate({ flash: true, announceAs: 'strength' });
  });
}

// Keyboard shortcuts:
//   Enter         copy (from anywhere except a focused button, which acts itself)
//   Ctrl/Cmd+C    copy the whole result
//   R             generate a new one
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.shiftKey || e.repeat) return;
  const key = e.key.toLowerCase();

  if (e.ctrlKey || e.metaKey) {
    // After a failed copy the result is selected: let the browser's own
    // copy command run instead of repeating the route that just failed.
    if (key === 'c' && currentPassword && copyBtn.dataset.state !== 'failed') {
      handleCopy();
    }
    return;
  }

  if (key === 'enter' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    handleCopy();
  } else if (key === 'r') {
    handleGenerateClick();
  }
});

// The browser's own copy went through after ours failed.
document.addEventListener('copy', () => {
  if (copyBtn.dataset.state === 'failed') showCopied();
});

// ── Init ───────────────────────────────────────────────────
applySettings(loadSettings());
applyMode();
for (const slider of Object.values(sliders)) placeTicks(slider);
regenerate();
updateSliders();

// Copy carries `autofocus`; this covers browsers that skip it for popups.
if (document.activeElement === document.body) copyBtn.focus({ preventScroll: true });
