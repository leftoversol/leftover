---
name: Leftover
description: Get back the SOL your token accounts hold as rent.
colors:
  concrete-0: "oklch(0.995 0.002 250)"
  concrete-50: "oklch(0.972 0.004 250)"
  concrete-100: "oklch(0.945 0.005 250)"
  concrete-200: "oklch(0.885 0.006 250)"
  concrete-300: "oklch(0.8 0.008 250)"
  concrete-600: "oklch(0.48 0.012 255)"
  ink-900: "oklch(0.22 0.01 255)"
  board-950: "oklch(0.175 0.008 255)"
  board-900: "oklch(0.215 0.009 255)"
  board-850: "oklch(0.235 0.01 255)"
  board-800: "oklch(0.29 0.01 255)"
  board-700: "oklch(0.34 0.01 255)"
  board-300: "oklch(0.74 0.01 255)"
  flap-white: "oklch(0.965 0.012 95)"
  signal-400: "oklch(0.865 0.165 92)"
  signal-500: "oklch(0.82 0.165 88)"
  signal-600: "oklch(0.72 0.15 85)"
  green-300: "oklch(0.76 0.15 150)"
  red-600: "oklch(0.53 0.19 27)"
  red-300: "oklch(0.72 0.16 27)"
  red-50: "oklch(0.955 0.025 27)"
  shade-10: "oklch(0 0 0 / 0.1)"
  shade-25: "oklch(0 0 0 / 0.25)"
  shade-45: "oklch(0 0 0 / 0.45)"
  glint-10: "oklch(1 0 0 / 0.1)"
typography:
  display:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  lede:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 650
    letterSpacing: "0.06em"
  flap:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1
  flap-wide:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
  address:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
rounded:
  cell: "4px"
  control: "10px"
  panel: "14px"
  pill: "999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.5rem"
  "6": "2rem"
  "7": "3rem"
  "8": "4rem"
  "9": "6rem"
components:
  button-primary:
    backgroundColor: "{colors.signal-400}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.control}"
    padding: "0 1.5rem"
    height: "3.25rem"
  button-primary-hover:
    backgroundColor: "{colors.signal-500}"
  button-claim:
    backgroundColor: "{colors.signal-400}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.control}"
    height: "3.75rem"
  button:
    backgroundColor: "{colors.concrete-0}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.control}"
    padding: "0 1.125rem"
    height: "2.75rem"
  board:
    backgroundColor: "{colors.board-850}"
    textColor: "{colors.flap-white}"
    rounded: "{rounded.panel}"
  flap-cell:
    backgroundColor: "{colors.board-800}"
    textColor: "{colors.flap-white}"
    rounded: "{rounded.cell}"
  panel:
    backgroundColor: "{colors.concrete-0}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.panel}"
---

# Design System: Leftover

## Overview

A station departures board. The page is the hall: pale concrete in light, board-black in dark. The board is the one dark object that stays dark in both themes, and it carries the numbers that matter: what one account gives back, what you receive, what has landed so far, and the status of every transaction. Digits sit in split-flap cells with a hairline hinge across the middle.

The voice is a timetable: plain, exact and calm. Amounts are facts, statuses are words, and nothing tries to hurry the reader. The page says little. Trust comes from short promises next to the action and from showing every number before the wallet opens: the fee sits in the line above the claim button, and the breakdown, the transaction board and the account lists follow it.

The source tokens live in `src/ui/styles.css`, with primitives first and semantic tokens after them. Components use only the semantic tokens (`--color-*`), with one exception: the logo mark keeps its fixed brand fills.

## Colors

### Primary

- **Signal yellow** (`signal-400`, `--color-accent-solid`): the one filled action per view (Connect wallet, Claim X SOL, Try the rest again) and the "now" status on the board (Waiting for your approval, Sending, Confirming). Hover darkens to `signal-500`; the button edge is `signal-600`. Text on yellow is always `ink-900` (11.5:1).

### Neutral

- **Concrete** (`concrete-0` to `concrete-600`): the light hall. `concrete-50` is the page, `concrete-0` raised panels, `concrete-100` sunken surfaces and quiet hovers, `concrete-200`/`300` borders, `concrete-600` muted text (6.0:1 on the page).
- **Ink** (`ink-900`): body text in light (16.0:1).
- **Board** (`board-950` to `board-300`): the dark hall and the board itself. `board-850` is the board surface, `board-800` flap cells, `board-700` board rules, `board-300` board labels. `flap-white` is the warm digit color (15.1:1 on the board).

### Status

- **Green** (`green-300`): Confirmed, on the board only (5.2:1).
- **Red** (`red-600` in light, `red-300` on the board and in dark): failed, expired, declined, low balance. `red-50` is the light error panel.

### Named Rules

- **The Board Stays Dark Rule.** The board is charcoal in both themes. Only the hall around it flips.
- **The One Yellow Rule.** Yellow fills one action per view. Peer actions are outline or quiet buttons.
- **The Words Carry Status Rule.** Green and red never stand alone. Every status pairs an icon with a label ("Failed. No Leftover fee taken").

## Typography

Overpass, a variable font under the OFL, self-hosted at `public/fonts/overpass-latin-wght.woff2` because the CSP allows no third-party fonts. Its roots are highway and station signage, which suits the board. Addresses and signatures use the system monospace stack.

### Hierarchy

- **Display** (2.5rem from 40rem up, 1.75rem below; 750; -0.02em): the landing headline only, centered, balanced, at most 18ch wide.
- **Title** (1.75rem, 750, -0.015em): the h1 of each session phase.
- **Lede** (1.1875rem): the sentence under each h1.
- **Body** (1rem, line height 1.55) and **small** (0.875rem) for hints and ledger notes.
- **Label** (0.8125rem, 650, uppercase, tracked +0.06em): board captions and table headers only.
- **Flap** (700, tabular numbers): amounts on the board. Totals (`flap-lg`) are 1.875rem, and 3rem from 40rem up. The landing step numbers reuse the flap cell at 1.1875rem.

### Named Rules

- **The Tabular Rule.** Every amount uses `font-variant-numeric: tabular-nums`, so columns of SOL line up and the flap digits do not shift.
- **The Exact Value Rule.** Amounts show in SOL, rounded down to six places, and the exact other unit sits in the `title`. The "Show lamports" switch changes every amount in the review text, the breakdown, the transaction board and the account lists at once. The flap totals and the claim button stay in SOL.

## Layout

A single centered column. The top bar, the page and the footer share one 50rem shell, so the mark lines up with the column's edge and stays put when a wallet connects. The landing stacks, centered: headline, a short lede that says what rent is and that Solana cut it on 9 December 2026, Connect wallet, the fee line, the trust strip and the "How it works" board (the column's full width). Once a wallet is connected, the session reads top to bottom: a centered header (title, total on the board, the fee in one line), the claim action 1rem below it, then the breakdown, the transaction board, and the account lists.

Spacing uses the nine-step scale (`--space-1` to `--space-9`). Sections inside a session are 3rem apart, and blocks within a section 1rem apart. Below 30rem the side padding drops to 1rem, and once a wallet is connected the wordmark gives way to the mark alone so the account chip and Disconnect fit.

The transaction board is a container (`container-type: inline-size`). Under 34rem it hides the Fee column and lets status labels wrap. Under 26rem it also hides Accounts. The table scrolls sideways rather than clipping.

Nothing in the session may make the page wider than the screen; a phone browser zooms the whole page out when it does. The session's single-column grids use `minmax(0, 1fr)` tracks, so a wide table scrolls inside its own wrapper instead of widening the column. The account lists are containers too: reasons and actions wrap, while headers, addresses and amounts stay on one line, and under 30rem the cells pad 0.75rem instead of 1.5rem.

## Elevation & Depth

Flat. Raised panels in light get one soft shadow (`--shadow-raised`). Dark mode drops the shadow and uses a 1px edge instead. The only inner depth is on flap cells: a 1px inset at the bottom (`shade-25`) and the hinge line across the middle (`shade-45`). Wallet icons get a 1px hairline (`shade-10` in light, `glint-10` in dark) so a white icon keeps its edge.

## Shapes

Four radii: 4px for flap cells, small icons and the signature button, 10px for controls, 14px for panels and the board, and a pill for the connected-account chip. Icons are one stroke set at 1.75px in `currentColor`.

## Components

### Buttons

- **Primary**: signal yellow, 3.25rem tall, 1.1875rem label. One per view.
- **Claim** (`.claim-button`): the primary at 3.75rem with a 1.4375rem tabular label. On the landing it is Connect wallet, at most 20rem wide; on the review it spans the column and carries the net amount ("Claim 0.228150 SOL"). "Try the rest again" uses it after a partial run, and "Scan again" when the test run before signing finds a batch that would fail.
- **Default**: raised surface with a border, 2.75rem tall.
- **Quiet**: no border or fill until hover (Cancel, Disconnect, Copy error details).
- **Small**: 2.5rem tall, used in the top bar.
- Press scales to 0.96 over 160ms on `--ease-out`. Hover styles only apply under `(hover: hover) and (pointer: fine)`.

### Board

The signature component. A charcoal panel with an uppercase caption and flap figures. Used for the landing's three steps (flap-cell numbers, a row each below 40rem, three columns above), the session total ("You receive", "Back in your wallet so far") and the transaction table, with columns #, Accounts, Returns, Fee and Status. Each status row shows an icon, a label, the short signature as a copy button and, for failures, one sentence on what happened to the fee and one on why, in plain words.

### Errors

An error on screen is one plain sentence from `explainError` in `src/ui/chain.ts`: never a code, base64 or JSON. The raw error goes to the console and behind a quiet "Copy error details" button (copy icon, a visible "Copied" that is also a status announcement), placed under the action that recovers: Try again, Scan again or Try the rest again.

### Flap figure

Each character sits in its own cell. With `settle`, the digits scramble and land from left to right in 50ms steps when they mount. Only the session total and the landed amount settle. Under reduced motion the value shows at once, and the scanning placeholder dims instead of breathing.

### Ledger

The breakdown before signing: empty accounts, accounts with tokens, wrapped SOL accounts (when there are any), the Leftover fee (as a minus) and You receive. It is hidden once signing starts, so the board's landed total is the only running number.

### Wallet panel

Replaces Connect wallet once pressed, at most 28rem wide. It lists each wallet as a row with its icon and name. With no wallet in the browser:

- **Phone:** the title is "Open this page in your wallet app". Below it, "Open in Phantom" and "Open in Solflare" are full-width default buttons (links to each wallet's universal `browse` link), both outlined because neither wallet is preferred. On Android, where the Mobile Wallet Adapter is the only wallet, the same two buttons sit under the list after "Or open this page in your wallet app".
- **Both:** a line of text download links (Phantom, Solflare, Backpack), each 2.75rem tall. They are text only, with no remote images.
- **Desktop:** adds Reload page.

### Trust strip

Four short promises under the landing CTA, each with a check icon in muted ink: keys stay in your wallet, token balances stay the same, never asks for a seed phrase, open source. One column under 30rem, two above. No paragraphs.

### Disclosures

"What each transaction does", "Every account included" and "Skipped, left exactly as they are" are native `<details>`, collapsed by default. The one exception is "Nothing to reclaim": there the skipped list opens from the start, because its reasons are the whole answer. The account lists show a count on the right, kept on one line. Skip reasons are short sentences, never codes.

## Do's and Don'ts

### Do:

- Show gross, fee and net before the wallet opens.
- Say what happened to the fee in every failure state.
- Put numbers on the board and words next to every status color.
- Put the claim action right under the total, with the fee in the line between them, and the full breakdown right after it.
- Keep copy to one line where one line will do. Detail goes in a collapsed `<details>`.

### Don't:

- Don't add counters, totals across users, testimonials or countdowns. None of them exist, and urgency has no place here.
- Don't put a date, a percentage or a per-account surplus for the rent cut in copy. Each SIMD-0437 step makes them stale; amounts come from the scan.
- Don't animate amounts that update often. Only totals settle, and only once.
- Don't introduce a second accent hue or color the hall yellow.
- Don't load fonts, scripts or images from another origin. The CSP blocks them.
