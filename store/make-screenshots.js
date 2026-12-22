'use strict';

// Renders the Chrome Web Store screenshots (1280 x 800) from the real popup.
//
//   node store/make-screenshots.js
//
// Needs Playwright, which is NOT a dependency of the extension. Either
// install it somewhere outside this repository and point PLAYWRIGHT_PATH at
// it, or run `npm install --no-save playwright` first (node_modules is
// git-ignored). CHROMIUM_PATH can name a specific browser binary.

const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const ROOT  = path.join(__dirname, '..');
const POPUP = pathToFileURL(path.join(ROOT, 'popup.html')).href;
const OUT   = path.join(__dirname, 'screenshots');

// The popup is captured at this scale, then shown on the 1280 x 800 canvas.
const SCALE = 2.5;
const POPUP_WIDTH = 340;

const THEMES = {
  dark:  { backdrop: '#07070c', text: '#e2e2f0', muted: '#8a8ab0', edge: 'rgba(255, 255, 255, 0.12)' },
  light: { backdrop: '#e9e9f2', text: '#17172b', muted: '#5d5d7c', edge: 'rgba(20, 20, 50, 0.14)' },
};

/**
 * For the screenshots only: replaces the page's random source with a seeded
 * one, so every run shows the same results and a seed can be chosen for
 * words that read well in a store listing. The extension itself is untouched
 * and always uses crypto.getRandomValues.
 */
function seedRandomness(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  crypto.getRandomValues = (array) => {
    for (let i = 0; i < array.length; i++) array[i] = next();
    return array;
  };
}

/**
 * Opens the popup with default options and the given random seed, runs
 * `setup`, returns a PNG as a data URL.
 */
async function capturePopup(browser, scheme, seed, setup) {
  const context = await browser.newContext({
    viewport: { width: POPUP_WIDTH, height: 600 },
    deviceScaleFactor: SCALE,
    colorScheme: scheme,
  });
  await context.addInitScript(seedRandomness, seed);
  const page = await context.newPage();
  await page.goto(POPUP);
  if (setup) await setup(page);
  // Let the flash and the strength bar settle, and drop the focus ring.
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(600);
  const height = await page.evaluate(() => document.body.offsetHeight);
  await page.setViewportSize({ width: POPUP_WIDTH, height });
  const png = await page.screenshot();
  await context.close();
  return { url: `data:image/png;base64,${png.toString('base64')}`, height };
}

/** Lays one or two popup captures out on a 1280 x 800 canvas with a caption. */
async function compose(browser, file, { scheme, title, lines, shots }) {
  const theme = THEMES[scheme];
  const shown = 1.18; // popup size on the canvas, relative to its real size
  const images = shots.map(shot => `
    <img src="${shot.url}" width="${POPUP_WIDTH * shown}" height="${shot.height * shown}"
         style="border-radius: 12px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35), 0 0 0 1px ${theme.edge};">`).join('');

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.setContent(`<!DOCTYPE html>
    <body style="margin: 0; width: 1280px; height: 800px; background: ${theme.backdrop}; color: ${theme.text};
                 font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
                 display: flex; align-items: center; justify-content: center; gap: 72px;">
      <div style="width: ${shots.length > 1 ? 300 : 440}px;">
        <h1 style="margin: 0 0 20px; font-size: ${shots.length > 1 ? 38 : 46}px; line-height: 1.12; font-weight: 700; letter-spacing: -0.02em;">${title}</h1>
        ${lines.map(line => `<p style="margin: 0 0 10px; font-size: 21px; line-height: 1.4; color: ${theme.muted};">${line}</p>`).join('')}
      </div>
      <div style="display: flex; gap: 28px; align-items: flex-start;">${images}</div>
    </body>`);
  await page.screenshot({ path: path.join(OUT, file) });
  await context.close();
  console.log('wrote', path.join('store', 'screenshots', file));
}

// One seed per picture: change a number to get different results in it.
const SEEDS = {
  password:   Number(process.env.SEED_PASSWORD   || 11),
  passphrase: Number(process.env.SEED_PASSPHRASE || 21),
  symbols:    Number(process.env.SEED_SYMBOLS    || 31),
  themes:     Number(process.env.SEED_THEMES     || 41),
};

const choosePassphrase = page => page.evaluate(() => {
  document.querySelector('input[name="mode"][value="passphrase"]').click();
});

const shortenSymbols = async (page) => {
  await page.click('#symbols-input');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('!@#$%^&*');
  await page.keyboard.press('Tab');
};

(async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  );
  require('fs').mkdirSync(OUT, { recursive: true });

  await compose(browser, '01-password-dark.png', {
    scheme: 'dark',
    title:  'A strong password, ready when you open it.',
    lines:  ['Press Enter to copy.', 'No permissions. No network. Nothing stored.'],
    shots:  [await capturePopup(browser, 'dark', SEEDS.password)],
  });

  await compose(browser, '02-passphrase-light.png', {
    scheme: 'light',
    title:  'Or a passphrase you can read.',
    lines:  ['3 to 8 words from the EFF word list.', 'Pick the separator, capitals and a digit.'],
    shots:  [await capturePopup(browser, 'light', SEEDS.passphrase, choosePassphrase)],
  });

  await compose(browser, '03-symbols-dark.png', {
    scheme: 'dark',
    title:  'For sites that refuse some symbols.',
    lines:  ['Delete the ones they reject.', 'The strength figure follows, in honest bits.'],
    shots:  [await capturePopup(browser, 'dark', SEEDS.symbols, shortenSymbols)],
  });

  await compose(browser, '04-themes.png', {
    scheme: 'dark',
    title:  'Dark or light, like your browser.',
    lines:  ['Keyboard friendly and readable in both.'],
    shots:  [
      await capturePopup(browser, 'dark', SEEDS.password),
      await capturePopup(browser, 'light', SEEDS.themes),
    ],
  });

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
