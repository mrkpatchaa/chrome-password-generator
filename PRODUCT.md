# Product

<!-- impeccable:product-schema 1 -->

> Status: drafted on 22 Dec 2026 from the repository (README, manifest, code) during an autonomous session, with no interview. Lines marked *(inferred)* are not confirmed by the owner. Lines marked *(undecided)* need the owner's answer.

## Platform

web

## Users

- People who need a new password or passphrase while signing up for, or changing the password on, a website in Chrome. *(inferred from the product being a toolbar popup)*
- They open the popup from the toolbar in the middle of another task, take one result, and go back to the page. *(inferred)*
- Whether the audience is general users, or technical users who care about entropy figures, is *(undecided)*.

## Product Purpose

PassGen is a Chrome extension (Manifest V3) that generates secure passwords and passphrases in a toolbar popup and copies them to the clipboard. Success is a strong result copied within a few seconds of opening the popup. *(success measure inferred)*

## Positioning

Privacy-first and minimal: no permissions, no network requests, no tracking, no dependencies, no build step. Everything runs locally in the popup and can be read in a handful of plain files.

## Operating Context

- A browser popup 340px wide, opened over whatever page the user is on, closed as soon as focus leaves it.
- Used beside a sign-up or change-password form, and often beside a password manager. *(inferred)*
- Installed unpacked from the repository. A Chrome Web Store listing and screenshots were prepared on 22 Dec 2026 at the owner's request (`store/`); it has not been submitted yet.

## Capabilities and Constraints

- Passwords: 6 to 64 characters; uppercase, lowercase, numbers and symbols toggles; an editable symbol set; option to avoid ambiguous characters (`0 O l I 1`); at least one character from every enabled set.
- Passphrases: 3 to 8 words from the EFF long word list (7,776 words), with a separator choice, optional capitals and an optional digit.
- Randomness comes only from `crypto.getRandomValues()` with rejection sampling.
- Strength is the exact entropy in bits, with five labels: Weak, Fair, Good, Strong, Very strong (thresholds in the README). The meter is full at 128 bits.
- The mode and option choices are remembered in the popup's `localStorage`. The generated result is never stored; the last ten results of a session can be stepped back through from memory only.
- Constraints: no permissions in the manifest, no network access, no third-party code, no build step, plain HTML, CSS and JavaScript.
- Terminology: "password", "passphrase", "strength", "bits".

## Brand Commitments

- Name: PassGen.
- Icon: a padlock on a violet tile (`icons/`).
- README voice: short, factual, technical.

## Evidence on Hand

- `README.md`: features, strength thresholds, security notes, credits.
- No user research, reviews, usage data or store listing in the repository. None should be invented.

## Product Principles

1. Nothing leaves the browser, and the extension asks for nothing it does not need.
2. The result is ready the moment the popup opens; copying it is the main action.
3. Strength claims are honest: the figure counts only what an attacker would have to guess.
4. Small enough to audit by reading it.

*(Principles 2 to 4 are inferred from how the product is built.)*

## Accessibility & Inclusion

No standard has been set by the owner *(undecided)*. The popup is currently built to WCAG 2.1 AA contrast, full keyboard operation with visible focus, screen-reader names and announcements, and reduced-motion support.
