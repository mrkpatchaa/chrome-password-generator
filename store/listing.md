# Chrome Web Store listing

Everything to paste into the Developer Dashboard when publishing PassGen. Nothing here is live until you submit it. Statements are taken from what the extension does today; there are no reviews, user numbers or awards to quote, so none are claimed.

## Package

Upload a zip of the extension files only:

```
zip -r passgen-1.1.0.zip manifest.json popup.html popup.css popup.js generator.js wordlist.js icons/icon16.png icons/icon48.png icons/icon128.png
```

Leave out `test/`, `store/`, `README.md`, `PRODUCT.md` and `icons/create-icons.html`.

## Store listing tab

**Name** (from the manifest)

```
PassGen
```

**Summary** (from the manifest `description`, 132 characters at most)

```
Generate secure, customizable passwords and passphrases — clean and instant.
```

**Category:** Tools (the dashboard may list it as "Workflow & Planning" or "Developer Tools"; Tools is the closest fit)

**Language:** English

**Description** (plain text; the store does not render Markdown)

```
PassGen makes a strong password or passphrase the moment you open it. Press Enter and it is on your clipboard.

It asks for no permissions. It makes no network requests. Nothing you generate is stored or sent anywhere.

WHAT YOU GET

• A password ready when the popup opens: 20 characters by default, 6 to 64 by slider or typed in.
• Passphrases: 3 to 8 words from the EFF long word list, with your choice of separator, capitals and a digit.
• An editable symbol set, for sites that refuse characters like { or ;.
• An honest strength figure in bits, counted from what the generator can actually produce.
• Digits and symbols tinted, so 0 and O are easy to tell apart.
• Keyboard first: Enter copies, R generates a new one, and every control is reachable with Tab.
• A light and a dark theme that follow your browser, plus Windows contrast themes.
• A Previous button for the result you just regenerated away, with the options it was made with.
• Your options remembered for next time. The password itself never is.

HOW IT STAYS PRIVATE

• No permissions: Chrome shows no warning when you install it.
• No network access, no analytics, no third-party code.
• Randomness comes from the browser's own cryptographic generator (crypto.getRandomValues), with rejection sampling so no character is favoured.
• The whole extension is a handful of plain files you can read: https://github.com/mrkpatchaa/chrome-password-generator

Passphrases use the EFF Long Wordlist by the Electronic Frontier Foundation, licensed CC BY 3.0 US.
```

Alternative opening lines, if you prefer a different emphasis:

- Privacy first: `A password generator that asks for nothing: no permissions, no network, nothing stored.`
- Speed first: `Open it, press Enter, paste. A strong password in one keystroke.`

## Graphics

| Asset | Size | File |
|---|---|---|
| Store icon | 128 x 128 | `icons/icon128.png` |
| Screenshots (1 to 5) | 1280 x 800 | `store/screenshots/` (see the list below) |
| Small promo tile (optional) | 440 x 280 | not made |

Screenshots, in upload order:

1. `01-password-dark.png` — the default password view
2. `02-passphrase-light.png` — passphrase mode in the light theme
3. `03-symbols-dark.png` — a shortened symbol set for a picky site
4. `04-themes.png` — dark and light side by side

They are rendered from the real popup by `store/make-screenshots.js`; run it again after any change to the interface.

## Privacy practices tab

**Single purpose**

```
PassGen generates random passwords and passphrases in its toolbar popup and copies them to the clipboard when the user asks.
```

**Permission justification:** none needed. The manifest requests no permissions and no host access.

**Remote code:** No, I am not using remote code. All scripts are packaged with the extension.

**Data usage:** tick none of the data categories. PassGen does not collect or transmit personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity or website content.

For the reviewer, if asked about storage: the popup keeps the user's option choices (mode, length, toggles, symbol set, separator) in its own `localStorage`. Generated passwords and passphrases are never written anywhere; the last ten of each type are held in memory while the popup is open, for the "previous" button, and are gone when it closes.

**Certifications:** all three apply (no selling of data, no use unrelated to the single purpose, no use for creditworthiness or lending).

**Privacy policy URL:** not required when no user data is handled. If the dashboard insists, link the README's Permissions and Security Notes sections.

## Before you submit

- The repository link in the description must be public, or remove that line.
- Decide the visibility (public, unlisted or private) and the regions.
- A one-time developer registration fee applies to new Chrome Web Store accounts.
