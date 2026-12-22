'use strict';

// The popup's interface. Generation and strength maths live in generator.js,
// the word list in wordlist.js; both are loaded before this file.

const MODES      = ['password', 'passphrase'];
const SEPARATORS = ['-', '.', '_', ' '];

const STORAGE_KEY = 'passgen:settings';

const DEFAULTS = {
  mode:        'password',
  // Password
  length:      20,
  uppercase:   true,
  lowercase:   true,
  numbers:     true,
  symbols:     true,
  symbolSet:   CHARS.symbols,
  noAmbiguous: false,
  // Passphrase (six words, as in the EFF's dice instructions)
  words:       6,
  separator:   '-',
  capitalize:  true,
  addNumber:   true,
};

// How many earlier results "Previous" can step back through.
const HISTORY_MAX = 10;

// The key combination that copies, as this platform writes it.
const COPY_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C';

const STRENGTH_HELP =
  'Bits measure how hard the result is to guess. Each extra bit doubles the number of guesses needed.';
const ENOUGH_HELP =
  ` Past ${ENOUGH_BITS} bits, a longer one is no harder to break in practice.`;

// ── DOM Refs ───────────────────────────────────────────────
const resultSection = document.querySelector('.result');
const passwordBox   = document.querySelector('.password-box');
const passwordText  = document.getElementById('password-text');
const generateBtn   = document.getElementById('generate-btn');
const previousBtn   = document.getElementById('previous-btn');
const copyBtn       = document.getElementById('copy-btn');
const copyIcon      = document.getElementById('copy-icon');
const checkIcon     = document.getElementById('check-icon');
const copyLabel     = document.getElementById('copy-label');
const strengthText  = document.querySelector('.strength-text');
const strengthFill  = document.getElementById('strength-fill');
const strengthLabel = document.getElementById('strength-label');
const strengthBits  = document.getElementById('strength-bits');
const includeHint   = document.getElementById('include-hint');
const symbolsInput  = document.getElementById('symbols-input');
const lengthNumber  = document.getElementById('length-number');
const wordsDisplay  = document.getElementById('words-display');
const resetBtn      = document.getElementById('reset-btn');
const statusRegion  = document.getElementById('status');

const panels = {
  password:   document.getElementById('panel-password'),
  passphrase: document.getElementById('panel-passphrase'),
};

const sliders = {
  length: document.getElementById('length-slider'),
  words:  document.getElementById('words-slider'),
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
// The result on screen: { text, parts, separator, entropy }. `parts` is set
// for passphrases only.
let current = null;
// Earlier results from this session. Memory only: never stored, gone when
// the popup closes.
let pastResults = [];
// What caused the last regeneration, so one drag or one burst of typing
// adds a single history entry instead of one per step.
let lastSource = '';
// The last usable symbol set (the field may be empty while it is edited).
let symbolSet = DEFAULTS.symbolSet;
let currentStrength = { label: '—', bits: 0 };
let copyTimeout = null;
let hintTimeout = null;

// ── Reading the controls ───────────────────────────────────
function checkedValue(radios) {
  return radios.find(radio => radio.checked).value;
}

/** "password" or "passphrase": the mode, and the word used in labels. */
function getMode() {
  return checkedValue(modeRadios);
}

function sliderRange(slider) {
  return { min: parseInt(slider.min, 10), max: parseInt(slider.max, 10) };
}

/** Everything the controls currently say, in the shape of DEFAULTS. */
function readSettings() {
  const settings = {
    mode:      getMode(),
    length:    parseInt(sliders.length.value, 10),
    words:     parseInt(sliders.words.value, 10),
    separator: checkedValue(separatorRadios),
    symbolSet,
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
          const { min, max } = sliderRange(sliders[key]);
          settings[key] = Math.min(max, Math.max(min, saved[key]));
        }
      }
      if (MODES.includes(saved.mode)) settings.mode = saved.mode;
      if (SEPARATORS.includes(saved.separator)) settings.separator = saved.separator;
      if (typeof saved.symbolSet === 'string' && cleanSymbols(saved.symbolSet)) {
        settings.symbolSet = cleanSymbols(saved.symbolSet);
      }
    }
  } catch {
    // Unreadable or blocked storage: fall back to the defaults.
  }
  if (!SETS.some(key => settings[key])) {
    for (const key of SETS) settings[key] = DEFAULTS[key];
  }
  return settings;
}

/** Reset is offered only when something differs from the defaults. */
function updateReset() {
  const settings = readSettings();
  resetBtn.hidden = Object.keys(DEFAULTS)
    .every(key => key === 'mode' || settings[key] === DEFAULTS[key]);
}

function saveSettings() {
  updateReset();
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
  symbolSet = settings.symbolSet;
  syncSymbolsField();
}

/** The symbol field shows the set in use and is editable while Symbols is on. */
function syncSymbolsField() {
  symbolsInput.value = symbolSet;
  symbolsInput.disabled = !toggles.symbols.checked;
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

function updateStrength(entry) {
  const { level, label, bits, share } = strengthFromEntropy(entry.entropy);
  strengthFill.dataset.level = level;
  strengthFill.style.width = `${(share * 100).toFixed(1)}%`;
  strengthLabel.dataset.level = level;
  strengthLabel.textContent = label;
  // A passphrase's length is not set directly, and sites cap it: show it.
  strengthBits.textContent = entry.parts
    ? `${bits} bits, ${entry.text.length} chars`
    : `${bits} bits`;
  strengthText.title = STRENGTH_HELP + (bits >= ENOUGH_BITS ? ENOUGH_HELP : '');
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

/** Puts `entry` on screen as the current result. */
function show(entry) {
  current = entry;
  if (entry.parts) renderPassphrase(entry.parts, entry.separator);
  else renderPassword(entry.text);
  updateStrength(entry);
  // The clipboard no longer matches what is shown.
  setCopyState('idle');
}

function updatePrevious() {
  const empty = pastResults.length === 0;
  if (empty && document.activeElement === previousBtn) generateBtn.focus();
  previousBtn.disabled = empty;
}

// ── Generate ───────────────────────────────────────────────
// Sources that fire many times in one gesture (a drag, typing).
const CONTINUOUS = new Set(['slider:length', 'slider:words', 'length-number', 'symbols']);

/**
 * `source` names what asked, for the history. `announceAs`: "new" after the
 * Generate button, "strength" after an option change (so a screen reader
 * hears what the change did), or nothing for sliders, which speak the
 * strength through their own value text.
 */
function regenerate({ source = '', flash = false, announceAs = '' } = {}) {
  const settings = readSettings();
  let entry;

  if (settings.mode === 'passphrase') {
    const parts = generatePassphraseWords(settings, WORDS);
    entry = {
      text:      parts.join(settings.separator),
      parts,
      separator: settings.separator,
      entropy:   passphraseEntropy(settings, WORDS.length),
    };
  } else {
    const text = generatePassword(settings.length, settings);
    if (!text) return;
    entry = { text, entropy: passwordEntropy(settings.length, settings) };
  }

  // Keep what was on screen, once per gesture.
  if (current && !(CONTINUOUS.has(source) && source === lastSource)) {
    pastResults.push(current);
    if (pastResults.length > HISTORY_MAX) pastResults.shift();
  }
  lastSource = source;

  show(entry);
  updatePrevious();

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
  regenerate({ source: 'generate', flash: true, announceAs: 'new' });
}

/** Steps back to the result that was shown before the current one. */
function handlePrevious() {
  if (pastResults.length === 0) return;
  show(pastResults.pop());
  lastSource = 'previous';
  updatePrevious();
  const { label, bits } = currentStrength;
  announce(`Previous ${getMode()} shown. ${label}, ${bits} bits.`);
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
  if (!current) return;

  if (await copyText(current.text)) {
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
  previousBtn.setAttribute('aria-label', `Show the previous ${mode}`);
  previousBtn.title = `Show the previous ${mode}`;
  copyBtn.title = `Copy the ${mode} (Enter or ${COPY_KEYS})`;
  passwordText.title = `Click to copy the ${mode}`;
}

// ── Sliders ────────────────────────────────────────────────
function updateSlider(key) {
  const slider = sliders[key];
  const { min, max } = sliderRange(slider);
  const val = parseInt(slider.value, 10);
  slider.style.setProperty('--p', (val - min) / (max - min));

  if (key === 'words') {
    wordsDisplay.textContent = val;
  } else if (document.activeElement !== lengthNumber) {
    // Leave the field alone while a length is being typed into it.
    lengthNumber.value = val;
  }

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
  const { min, max } = sliderRange(slider);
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

/** A finished gesture: save, and let the next one start a new history entry. */
function endGesture() {
  lastSource = '';
  saveSettings();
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
  syncSymbolsField();
  saveSettings();
  regenerate({ source: 'toggle', flash: true, announceAs: 'strength' });
  updateSliders();
}

// ── Reset ──────────────────────────────────────────────────
function handleReset() {
  applySettings({ ...DEFAULTS, mode: getMode() });
  saveSettings();
  regenerate({ source: 'reset', flash: true });
  updateSliders();
  // The button hides itself once everything is back to default.
  copyBtn.focus({ preventScroll: true });
  const { label, bits } = currentStrength;
  announce(`Options reset to the defaults. ${label}, ${bits} bits.`);
}

// ── Event Listeners ────────────────────────────────────────
generateBtn.addEventListener('click', handleGenerateClick);
previousBtn.addEventListener('click', handlePrevious);
copyBtn.addEventListener('click', handleCopy);
resetBtn.addEventListener('click', handleReset);

// Clicking the result copies it too. Focus goes back to Copy so that
// Enter keeps working afterwards.
passwordText.addEventListener('click', () => {
  handleCopy();
  copyBtn.focus({ preventScroll: true });
});

for (const [key, slider] of Object.entries(sliders)) {
  slider.addEventListener('input', () => {
    regenerate({ source: `slider:${key}` });
    updateSlider(key);
  });
  slider.addEventListener('change', endGesture);

  // The tick labels work as presets for the mouse; the slider itself
  // already covers the keyboard.
  slider.nextElementSibling.addEventListener('click', (event) => {
    const value = parseInt(event.target.textContent, 10);
    if (event.target !== event.currentTarget && Number.isInteger(value)) {
      setSliderValue(slider, value);
    }
  });
}

// An exact length can be typed. It applies as soon as it is a valid length,
// and is tidied into range when the field is left.
lengthNumber.addEventListener('input', () => {
  const { min, max } = sliderRange(sliders.length);
  const value = Number(lengthNumber.value);
  if (!Number.isInteger(value) || value < min || value > max) return;
  if (value === parseInt(sliders.length.value, 10)) return;
  sliders.length.value = value;
  regenerate({ source: 'length-number' });
  updateSlider('length');
});

lengthNumber.addEventListener('change', () => {
  const { min, max } = sliderRange(sliders.length);
  const typed = Math.round(Number(lengthNumber.value));
  const shown = parseInt(sliders.length.value, 10);
  const value = Number.isFinite(typed) && lengthNumber.value !== ''
    ? Math.min(max, Math.max(min, typed))
    : shown;
  if (value !== shown) {
    sliders.length.value = value;
    regenerate({ source: 'length-number' });
  }
  lengthNumber.value = value;
  updateSlider('length');
  endGesture();
});

// The symbol set can be edited, for sites that refuse some characters.
symbolsInput.addEventListener('input', () => {
  const cleaned = cleanSymbols(symbolsInput.value);
  if (symbolsInput.value !== cleaned) symbolsInput.value = cleaned;
  // While the field is empty, keep generating from the last usable set.
  if (!cleaned || cleaned === symbolSet) return;
  symbolSet = cleaned;
  regenerate({ source: 'symbols' });
  updateSliders();
});

symbolsInput.addEventListener('change', () => {
  symbolsInput.value = symbolSet;
  endGesture();
  announce(`${currentStrength.label}, ${currentStrength.bits} bits.`);
});

for (const input of Object.values(toggles)) {
  input.addEventListener('change', handleToggleChange);
}

for (const radio of modeRadios) {
  radio.addEventListener('change', () => {
    applyMode();
    // Earlier results belong to the other type; start over.
    pastResults = [];
    current = null;
    saveSettings();
    regenerate({ source: 'mode', flash: true, announceAs: 'strength' });
    updateSliders();
  });
}

for (const radio of separatorRadios) {
  radio.addEventListener('change', () => {
    saveSettings();
    regenerate({ source: 'separator', flash: true, announceAs: 'strength' });
  });
}

// Keyboard shortcuts:
//   Enter         copy (from anywhere except a focused button, which acts itself)
//   Ctrl/Cmd+C    copy the whole result
//   R             generate a new one
// None of them apply while typing in the length or symbol fields.
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.shiftKey || e.repeat) return;
  if (e.target === lengthNumber || e.target === symbolsInput) return;
  const key = e.key.toLowerCase();

  if (e.ctrlKey || e.metaKey) {
    // After a failed copy the result is selected: let the browser's own
    // copy command run instead of repeating the route that just failed.
    if (key === 'c' && current && copyBtn.dataset.state !== 'failed') {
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
updateReset();
updatePrevious();

// Copy carries `autofocus`; this covers browsers that skip it for popups.
if (document.activeElement === document.body) copyBtn.focus({ preventScroll: true });
