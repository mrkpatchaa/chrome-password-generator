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

// The options that belong to each type. A result remembers the ones it was
// made with, and Reset and Previous touch only the type on screen.
const MODE_KEYS = {
  password:   ['length', 'uppercase', 'lowercase', 'numbers', 'symbols', 'symbolSet', 'noAmbiguous'],
  passphrase: ['words', 'separator', 'capitalize', 'addNumber'],
};

// How many earlier results "Previous" can step back through.
const HISTORY_MAX = 10;

// The key combination that copies, as this platform writes it.
const COPY_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C';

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
const strengthBtn   = document.getElementById('strength-btn');
const strengthHelp  = document.getElementById('strength-help');
const strengthFill  = document.getElementById('strength-fill');
const strengthLabel = document.getElementById('strength-label');
const strengthBits  = document.getElementById('strength-bits');
const includeHint   = document.getElementById('include-hint');
const symbolsInput  = document.getElementById('symbols-input');
const symbolsSample = document.getElementById('symbols-sample');
const lengthNumber  = document.getElementById('length-number');
const lengthNote    = document.getElementById('length-note');
const wordsNote     = document.getElementById('words-note');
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
// The result on screen: { text, parts, separator, entropy, options }.
// `parts` is set for passphrases only; `options` are the ones it was made with.
let current = null;
// Earlier results of this type from this session. Memory only: never stored,
// gone when the popup closes.
let pastResults = [];
// The type `current` belongs to, and the other type's result and history,
// kept while it is off screen so a look at the other tab loses nothing.
let shownMode = '';
const shelved = {};
// What caused the last regeneration, so one drag or one burst of typing
// adds a single history entry instead of one per step.
let lastSource = '';
// The last usable symbol set (the field may be empty while it is edited).
let symbolSet = DEFAULTS.symbolSet;
let currentStrength = { level: 0, label: '—', bits: 0 };
// What this popup last put on the clipboard, so "Copied" is shown exactly
// while the result on screen is the copied one.
let copiedText = null;
// True while our own copy runs, so its copy event is not counted twice.
let copying = false;
// True while the typed length was outside the range and had to be corrected.
let lengthCorrected = false;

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
  if (poolSize(settings) < MIN_POOL) settings.symbolSet = DEFAULTS.symbolSet;
  return settings;
}

/** The options of one type, picked out of a full settings object. */
function modeOptions(settings, mode) {
  return Object.fromEntries(MODE_KEYS[mode].map(key => [key, settings[key]]));
}

/** Reset is offered only when the type on screen differs from its defaults. */
function updateReset() {
  const settings = readSettings();
  resetBtn.disabled = MODE_KEYS[settings.mode].every(key => settings[key] === DEFAULTS[key]);
}

function saveSettings() {
  updateReset();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readSettings()));
  } catch {
    // Storage unavailable: the popup still works, it just won't remember.
  }
}

/** Sets the controls for whichever options are given. */
function applyOptions(options) {
  if ('separator' in options) {
    for (const radio of separatorRadios) radio.checked = radio.value === options.separator;
  }
  for (const [key, slider] of Object.entries(sliders)) {
    if (key in options) slider.value = options[key];
  }
  for (const [key, input] of Object.entries(toggles)) {
    if (key in options) input.checked = options[key];
  }
  if ('symbolSet' in options) symbolSet = options.symbolSet;
  syncSymbolsField();
}

function applySettings(settings) {
  for (const radio of modeRadios) radio.checked = radio.value === settings.mode;
  applyOptions(settings);
}

/** The symbol field shows the set in use and is editable while Symbols is on. */
function syncSymbolsField() {
  symbolsInput.value = symbolSet;
  // Shown while the field is empty: the set still in use.
  symbolsInput.placeholder = symbolSet;
  symbolsInput.disabled = !toggles.symbols.checked;
  symbolsSample.textContent = symbolSet.slice(0, 4);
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
  strengthBits.textContent = `${bits} bits`;
  currentStrength = { level, label, bits };
}

function setNote(note, text, tone = '') {
  note.textContent = text;
  note.dataset.tone = tone;
}

/**
 * The note beside the length or word-count heading: what to change when the
 * result is weak, the range after a typed length was corrected, or, for a
 * passphrase, its length in characters (sites cap it, and it is not set
 * directly).
 */
function updateNotes() {
  const weak = currentStrength.level <= 2;

  if (getMode() === 'passphrase') {
    if (weak) setNote(wordsNote, 'Short. Use 5 or more.', 'warn');
    else setNote(wordsNote, `${current.text.length} characters`);
    return;
  }

  const { min, max } = sliderRange(sliders.length);
  if (lengthCorrected) {
    setNote(lengthNote, `Length is ${min} to ${max}.`, 'warn');
  } else if (weak) {
    const short = parseInt(sliders.length.value, 10) < 12;
    setNote(lengthNote, short ? 'Short. Use 16 or more.' : 'Add types or go longer.', 'warn');
  } else {
    setNote(lengthNote, '');
  }
}

function setCopyState(state) {
  copyBtn.dataset.state = state;
  copyIcon.classList.toggle('hidden', state === 'copied');
  checkIcon.classList.toggle('hidden', state !== 'copied');
  copyLabel.textContent =
    state === 'copied' ? 'Copied' :
    state === 'failed' ? `Couldn’t copy. Press ${COPY_KEYS}.` :
    // Something else was copied earlier: say this one is not it.
    copiedText !== null ? `Copy new ${getMode()}` :
    `Copy ${getMode()}`;
}

/** "Copied" for as long as the result on screen is the one on the clipboard. */
function refreshCopyState() {
  setCopyState(current && current.text === copiedText ? 'copied' : 'idle');
}

/** Puts `entry` on screen as the current result. */
function show(entry) {
  current = entry;
  if (entry.parts) renderPassphrase(entry.parts, entry.separator);
  else renderPassword(entry.text);
  updateStrength(entry);
  updateNotes();
  refreshCopyState();
}

function flashResult() {
  if (reducedMotion.matches) return;
  passwordText.animate(
    [{ opacity: 0.4 }, { opacity: 1 }],
    { duration: 200, easing: 'ease-out' }
  );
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
  entry.options = modeOptions(settings, settings.mode);

  // Keep what was on screen, once per gesture.
  if (current && !(CONTINUOUS.has(source) && source === lastSource)) {
    pastResults.push(current);
    if (pastResults.length > HISTORY_MAX) pastResults.shift();
  }
  lastSource = source;

  show(entry);
  updatePrevious();
  if (flash) flashResult();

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

/**
 * Steps back to the result shown before the current one, with the options
 * it was made with, so the controls always describe what is on screen. The
 * current result goes to the far end of the history instead of being
 * dropped: stepping back far enough comes round to it again.
 */
function handlePrevious() {
  if (pastResults.length === 0) return;
  const entry = pastResults.pop();
  pastResults.unshift(current);
  applyOptions(entry.options);
  lengthCorrected = false;
  clearIncludeHint();
  show(entry);
  flashResult();
  lastSource = 'previous';
  saveSettings();
  updateSliders();
  const { label, bits } = currentStrength;
  announce(`Previous ${getMode()} shown, with its options. ${label}, ${bits} bits.`);
}

// ── Copy ───────────────────────────────────────────────────
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the legacy path below.
  }
  return copyTextLegacy(text);
}

function copyTextLegacy(text) {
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

/** `text` is now on the clipboard. */
function showCopied(text) {
  copiedText = text;
  refreshCopyState();
  announce(`${getMode() === 'passphrase' ? 'Passphrase' : 'Password'} copied to clipboard.`);
}

async function handleCopy() {
  if (!current) return;
  const { text } = current;

  copying = true;
  const ok = await copyText(text);
  copying = false;

  if (ok) {
    showCopied(text);
    return;
  }

  // Both copy routes failed. Select the result so the browser's own copy
  // command works on it, and say which keys to press. The message stays
  // until a copy goes through or the result changes.
  selectResult();
  setCopyState('failed');
  announce(`Copy failed. The ${getMode()} is selected: press ${COPY_KEYS} to copy it.`);
}

// ── Mode ───────────────────────────────────────────────────
function applyMode() {
  const mode = getMode();
  for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== mode;
  resultSection.dataset.mode = mode;
  resultSection.setAttribute('aria-label', `Generated ${mode}`);
  generateBtn.setAttribute('aria-label', `Generate a new ${mode}`);
  generateBtn.title = `Generate a new ${mode} (R)`;
  previousBtn.setAttribute('aria-label', `Back to the previous ${mode} and its options`);
  previousBtn.title = `Back to the previous ${mode} and its options`;
  resetBtn.setAttribute('aria-label', `Reset the ${mode} options to the defaults`);
  resetBtn.title = `Reset the ${mode} options to the defaults`;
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
  } else {
    // Shown while the field is empty: the length still in use.
    lengthNumber.placeholder = val;
    // Leave the field alone while a length is being typed into it.
    if (document.activeElement !== lengthNumber) lengthNumber.value = val;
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
    tick.title = `Set to ${value} ${slider.dataset.unit}`;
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
// Why a change to the character types or the symbol set was not applied.
// Each has a short form for the screen and a full one for screen readers.
const REFUSALS = {
  none:      ['A password needs at least one type.',
              'A password needs at least one character type, so this one stays on.'],
  onePool:   ['A single symbol is not enough.',
              'A single symbol on its own cannot make a password. Add symbols or turn on another type.'],
  notSymbol: ['Symbols only, no letters or digits.',
              'Only symbols go in this field. Letters, digits and spaces are left out.'],
  repeated:  ['Already in the set.',
              'That symbol is already in the set.'],
};

/** Shown beside the "Include" heading until the next change that is applied. */
function showIncludeHint(reason) {
  const [shown, spoken] = REFUSALS[reason];
  includeHint.textContent = shown;
  announce(spoken);
}

function clearIncludeHint() {
  includeHint.textContent = '';
}

function handleToggleChange(event) {
  // A change that would leave nothing, or a single character, to generate
  // from is put back, with the reason.
  const refusal =
    !SETS.some(key => toggles[key].checked) ? 'none' :
    poolSize(readSettings()) < MIN_POOL ? 'onePool' :
    '';
  if (refusal) {
    event.target.checked = !event.target.checked;
    showIncludeHint(refusal);
    return;
  }
  clearIncludeHint();
  syncSymbolsField();
  saveSettings();
  regenerate({ source: 'toggle', flash: true, announceAs: 'strength' });
  updateSliders();
}

// ── Reset ──────────────────────────────────────────────────
/** Resets the options of the type on screen. Previous undoes it. */
function handleReset() {
  const mode = getMode();
  applyOptions(modeOptions(DEFAULTS, mode));
  lengthCorrected = false;
  clearIncludeHint();
  saveSettings();
  regenerate({ source: 'reset', flash: true });
  updateSliders();
  // The button hides itself once everything is back to default.
  copyBtn.focus({ preventScroll: true });
  const { label, bits } = currentStrength;
  announce(`The ${mode} options are back to the defaults. ${label}, ${bits} bits.`);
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
    lengthCorrected = false;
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
      // Keep the keyboard where the mouse just acted.
      slider.focus({ preventScroll: true });
    }
  });
}

// An exact length can be typed. A valid one applies at once. One past the
// top of the range applies as the top, with a note; one below it may just be
// the first digit of a longer number, so it waits until the field is left.
function clampLength(value) {
  const { min, max } = sliderRange(sliders.length);
  return Math.min(max, Math.max(min, value));
}

function applyTypedLength(value) {
  if (value !== parseInt(sliders.length.value, 10)) {
    sliders.length.value = value;
    regenerate({ source: 'length-number' });
  } else {
    updateNotes();
  }
  updateSlider('length');
}

lengthNumber.addEventListener('input', () => {
  const typed = Math.round(Number(lengthNumber.value));
  if (lengthNumber.value === '' || !Number.isFinite(typed)) return;
  const value = clampLength(typed);
  if (typed < value) return;
  lengthCorrected = typed > value;
  applyTypedLength(value);
});

lengthNumber.addEventListener('change', () => {
  const typed = Math.round(Number(lengthNumber.value));
  let value = parseInt(sliders.length.value, 10);
  if (lengthNumber.value !== '' && Number.isFinite(typed)) {
    value = clampLength(typed);
    lengthCorrected = typed !== value;
  }
  applyTypedLength(value);
  lengthNumber.value = value;
  endGesture();
  const { min, max } = sliderRange(sliders.length);
  const { label, bits } = currentStrength;
  announce(`${lengthCorrected ? `Length is ${min} to ${max}. ` : ''}${value} characters. ${label}, ${bits} bits.`);
});

// The symbol set can be edited, for sites that refuse some characters.
symbolsInput.addEventListener('input', () => {
  const typed = symbolsInput.value;
  const cleaned = cleanSymbols(typed);
  if (typed !== cleaned) symbolsInput.value = cleaned;

  // Say what was left out, or why the set cannot be used. While it is empty
  // or unusable, generation goes on from the last usable set.
  const usable = cleaned && poolSize({ ...readSettings(), symbolSet: cleaned }) >= MIN_POOL;
  if (cleaned && !usable) {
    showIncludeHint('onePool');
  } else if (typed !== cleaned) {
    showIncludeHint([...typed].some(ch => !cleanSymbols(ch)) ? 'notSymbol' : 'repeated');
  } else {
    clearIncludeHint();
  }

  if (!usable || cleaned === symbolSet) return;
  symbolSet = cleaned;
  symbolsInput.placeholder = cleaned;
  symbolsSample.textContent = cleaned.slice(0, 4);
  regenerate({ source: 'symbols' });
  updateSliders();
  // Reset becomes available as soon as the set differs from the default.
  updateReset();
});

symbolsInput.addEventListener('change', () => {
  // The field goes back to the set in use, so a note about what was typed
  // no longer describes it.
  syncSymbolsField();
  clearIncludeHint();
  endGesture();
  announce(`${currentStrength.label}, ${currentStrength.bits} bits.`);
});

for (const input of Object.values(toggles)) {
  input.addEventListener('change', handleToggleChange);
}

for (const radio of modeRadios) {
  radio.addEventListener('change', () => {
    // Put this type's result and history aside, and bring back the other
    // type's if it has been shown before: a look at the other tab must not
    // cost a password that was already pasted somewhere.
    shelved[shownMode] = { current, pastResults };
    shownMode = getMode();
    const kept = shelved[shownMode];

    applyMode();
    saveSettings();
    current = null;
    pastResults = kept ? kept.pastResults : [];
    if (kept) {
      lastSource = 'mode';
      show(kept.current);
      flashResult();
      updatePrevious();
      announce(`${currentStrength.label}, ${currentStrength.bits} bits.`);
    } else {
      regenerate({ source: 'mode', flash: true, announceAs: 'strength' });
    }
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
//   Esc           close the strength explanation (otherwise the popup itself)
// None of them apply while typing in the length or symbol fields.
document.addEventListener('keydown', (e) => {
  // Esc closes the explanation if it is open. Handling it here keeps the
  // browser from closing the whole popup on that same key press.
  if (e.key === 'Escape' && strengthHelp.matches(':popover-open')) {
    e.preventDefault();
    strengthHelp.hidePopover();
    strengthBtn.focus({ preventScroll: true });
    return;
  }
  if (e.altKey || e.shiftKey || e.repeat) return;
  if (e.target === lengthNumber || e.target === symbolsInput) return;
  const key = e.key.toLowerCase();

  if (e.ctrlKey || e.metaKey) {
    // With nothing selected, the copy keys copy the result. A selection is
    // the browser's to copy: other text on the page, or the result itself
    // after a failed copy (the listener below confirms that one).
    if (key === 'c' && current && String(window.getSelection()) === '') {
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

// The browser's own copy command ran. If it took the whole result, that
// counts as copied; anything else has replaced the result on the clipboard.
document.addEventListener('copy', () => {
  if (copying || !current) return;
  const selected = String(window.getSelection()).replace(/\s+/g, ' ').trim();
  if (selected === current.text) {
    showCopied(current.text);
  } else if (copiedText !== null && copyBtn.dataset.state !== 'failed') {
    copiedText = null;
    refreshCopyState();
  }
});

// The explanation of the strength figure opens just under the strength row.
strengthHelp.addEventListener('beforetoggle', (event) => {
  if (event.newState !== 'open') return;
  const { bottom } = strengthBtn.getBoundingClientRect();
  strengthHelp.style.setProperty('--help-top', `${Math.round(bottom + 8)}px`);
});

// ── Init ───────────────────────────────────────────────────
applySettings(loadSettings());
shownMode = getMode();
applyMode();
for (const slider of Object.values(sliders)) placeTicks(slider);
regenerate();
updateSliders();
updateReset();
updatePrevious();

// Focus starts on Copy, so Enter copies as soon as the popup is open.
if (document.activeElement === document.body) copyBtn.focus({ preventScroll: true });
