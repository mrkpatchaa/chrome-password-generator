# PassGen

A minimal, privacy-first Chrome extension for generating secure passwords and passphrases — no permissions, no network requests, no tracking, no dependencies.

## Features

- **Cryptographically secure** — uses `crypto.getRandomValues()` with rejection sampling to eliminate modulo bias
- **Entropy-based strength meter** — exact bit-entropy, counting only the passwords the generator can actually produce, shown in bits next to the label
- **Guaranteed character coverage** — at least one character from every enabled set, with every valid password equally likely (uniform draws, redrawn until every set is present)
- **Passphrase mode** — 3 to 8 words (6 by default, as in the EFF's dice instructions) picked from the EFF long word list (7,776 words, about 12.9 bits each), with a choice of separator, optional capitals and an optional digit
- **Configurable length** — 6 to 64 characters via slider
- **Character set toggles** — Uppercase (A–Z), Lowercase (a–z), Numbers (0–9), Symbols (!@#$…)
- **Avoid ambiguous characters** — optionally strips `0 O l I 1` to prevent misreading
- **One-click copy** — Copy is the main button and has focus when the popup opens, so Enter copies; clicking the result copies it too. No clipboard permission is needed because every copy starts from a click or key press
- **Readable passwords** — digits and symbols are tinted so `0` and `O` are easy to tell apart, and the text is shown as large as fits
- **Light and dark** — follows the browser or system colour scheme
- **Remembers your options** — length and toggles are kept in the popup's own `localStorage`; the password itself is never stored
- **Keyboard friendly** — Enter or Ctrl/Cmd+C copies, R generates a new one; every control is reachable with Tab and shows a focus ring
- **Accessible** — screen-reader names and announcements, AA text contrast in both themes, Windows contrast themes, reduced motion

## Strength Levels

| Label  | Min Entropy |
|--------|-------------|
| Weak   | < 40 bits   |
| Fair   | ≥ 40 bits   |
| Good   | ≥ 56 bits   |
| Strong | ≥ 72 bits   |
| Max    | ≥ 96 bits   |

## Installation (unpacked)

1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the project folder.
5. The PassGen icon appears in the toolbar — click it to open the popup.

> No build step required. All files are plain HTML, CSS, and JavaScript.

## Permissions

None. PassGen requests no permissions at all: no host access, no `storage`, no clipboard permission, no internet access.

- Copying uses the standard clipboard API, which browsers allow without a permission when it follows a click or key press.
- Your mode, length and toggle choices are saved in the popup's own `localStorage`, which needs no permission and stays on your machine. The generated password or passphrase is never stored.

## Project Structure

```
password-generator/
├── manifest.json       # Extension manifest (MV3)
├── popup.html          # Extension popup UI
├── popup.css           # Styles
├── popup.js            # Password and passphrase generation, UI bindings
├── wordlist.js         # EFF long word list for passphrases
└── icons/
    ├── icon16.png
    ├── icon48.png
    ├── icon128.png
    └── create-icons.html
```

## Security Notes

- All randomness comes from the Web Crypto API (`crypto.getRandomValues`), which is cryptographically secure.
- Rejection sampling ensures uniform distribution across the character pool with zero modulo bias.
- A password is drawn uniformly from the pool and redrawn until it contains every enabled character set, so no valid password is more likely than another and the strength figure is exact.
- Generated passwords never leave the browser; no analytics or external calls are made.
- Passphrase strength counts only what an attacker who knows the recipe would have to guess: the word picks, plus the digit and where it sits. Capitals and the separator add nothing.

## Credits

Passphrases use the [EFF Long Wordlist](https://www.eff.org/dice) by the Electronic Frontier Foundation, licensed [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/), bundled in `wordlist.js` with the words unchanged and the dice numbers left out.

## License

MIT
