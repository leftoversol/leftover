---
name: Leftover
description: Get back the SOL your token accounts hold as rent.
colors:
  paper-50: "oklch(0.962 0.009 85)"
  paper-100: "oklch(0.935 0.011 85)"
  paper-200: "oklch(0.885 0.013 85)"
  paper-300: "oklch(0.78 0.015 85)"
  stone-600: "oklch(0.486 0.004 85)"
  ink-800: "oklch(0.33 0.003 85)"
  ink-900: "oklch(0.231 0 0)"
  soot-950: "oklch(0.185 0.005 75)"
  soot-900: "oklch(0.225 0.006 75)"
  soot-800: "oklch(0.31 0.008 75)"
  soot-700: "oklch(0.42 0.009 75)"
  soot-300: "oklch(0.76 0.01 80)"
  green-50: "oklch(0.955 0.025 145)"
  green-300: "oklch(0.79 0.13 150)"
  green-700: "oklch(0.5 0.12 150)"
  green-950: "oklch(0.265 0.035 150)"
  red-50: "oklch(0.95 0.022 35)"
  red-300: "oklch(0.74 0.15 27)"
  red-600: "oklch(0.53 0.19 27)"
  red-950: "oklch(0.27 0.05 27)"
  shade-10: "oklch(0 0 0 / 0.1)"
  glint-10: "oklch(1 0 0 / 0.1)"
typography:
  display:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  figure:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  lede:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  small:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 650
    letterSpacing: "0.06em"
  address:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.875em"
  address-full:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
rounded:
  base: "4px"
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
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.paper-50}"
    rounded: "{rounded.base}"
    padding: "0 1.25rem"
    height: "3rem"
  button-primary-hover:
    backgroundColor: "{colors.ink-800}"
  button-claim:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.paper-50}"
    rounded: "{rounded.base}"
    height: "3.25rem"
  button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.base}"
    padding: "0 1rem"
    height: "2.75rem"
  callout:
    backgroundColor: "{colors.green-50}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.base}"
  panel:
    backgroundColor: "{colors.paper-50}"
    textColor: "{colors.ink-900}"
    rounded: "{rounded.base}"
---

# Design System: Leftover

## Overview

A docs page on warm paper. The page reads like good technical documentation: one narrow column on the left, plain hairline tables, small uppercase section labels, and nothing raised off the page. Light is paper (`paper-50`) with near-black ink; dark is the same warmth at the other end, warm soot with paper-tinted text. There are no shadows, no gradients and no decoration. Amounts are facts set in tabular figures, statuses are words, and the one filled control on a view is ink on paper.

The voice is plain, exact and calm. The page says little. Trust comes from a short green callout of promises next to the action, from a "What you sign" list that names every program a transaction calls, and from showing every number before the wallet opens: the fee sits in the line above the claim button, and the breakdown, the transaction table and the account lists follow it.

The source tokens live in `src/ui/styles.css`, with primitives first and semantic tokens after them. Components use only the semantic tokens (`--color-*`); the logo mark takes its two fills from them too, so it flips with the theme.

## Colors

### Neutral

- **Paper** (`paper-50` to `paper-300`): the light page. `paper-50` is the page and every panel on it, `paper-100` sunken surfaces and quiet hovers, `paper-200` hairlines, `paper-300` the edge of default buttons.
- **Stone** (`stone-600`): muted text in light (5.7:1 on the page, 5.3:1 on `paper-100`).
- **Ink** (`ink-900`): body text in light (15.1:1) and the fill of the primary button. `ink-800` is its hover.
- **Soot** (`soot-950` to `soot-300`): the dark page. `soot-950` is the page, `soot-900` sunken surfaces, `soot-800` hairlines, `soot-700` button edges, `soot-300` muted text (8.7:1). Body text in dark is `paper-100` (15.4:1).

### Accent

- **Green** is the only accent. `green-700` in light and `green-300` in dark carry "Confirmed", the "Copied" confirmation and the callout's check icon (5.1:1 and 10.1:1 on the page). `green-50` and `green-950` are the callout background; ink on it is 14.9:1 in light, paper on it 12.5:1 in dark.

### Status

- **Red** (`red-600` in light, `red-300` in dark): failed, expired, declined, a wallet that would end below the rent minimum. `red-50` and `red-950` are the error notice background (5.0:1 and 6.3:1 with their text).
- "Waiting for your approval", "Sending" and "Confirming" are plain ink with an icon; "Ready" is muted.

### Named Rules

- **The Ink Action Rule.** The one filled control per view is ink on paper (paper on soot in dark). Peer actions are outlined or quiet.
- **The One Accent Rule.** Green is the only accent and means good: confirmed, copied, the trust callout. No second hue, no yellow.
- **The Words Carry Status Rule.** Green and red never stand alone. Every status pairs an icon with a label ("Failed. No Leftover fee taken").

## Typography

Hanken Grotesk, a variable font under the OFL, self-hosted at `public/fonts/hanken-grotesk-latin-wght.woff2` (the Latin subset from `@fontsource-variable/hanken-grotesk`) because the CSP allows no third-party fonts. Its figures are tabular by default. Addresses, signatures and instruction names use the system monospace stack.

### Hierarchy

- **Display** (2.25rem from 40rem up, 1.875rem below; 700; -0.025em; line height 1.25): the h1 of the landing and of each session phase.
- **Figure** (2.5rem from 40rem up, 1.875rem below; 650): the one amount on a step, with "SOL" at 0.6em in muted ink.
- **Lede** (1.125rem, muted): the sentence under the landing h1. Session ledes use body size.
- **Body** (1rem, line height 1.6) and **small** (0.875rem) for hints, notes and the callout.
- **Label** (0.8125rem, 650, uppercase, tracked +0.06em): section headings ("How it works", "What you sign", "Breakdown", "Transactions"), the figure's caption and table headers.

### Named Rules

- **The Tabular Rule.** Every amount uses tabular figures (`font-variant-numeric: tabular-nums` on the body), so columns of SOL line up.
- **The Exact Value Rule.** Amounts show in SOL, rounded down to six places, and the exact other unit sits in the `title`. The "Show lamports" switch changes every amount in the review text, the breakdown, the transaction table and the account lists at once. The figure and the claim button stay in SOL.
- **The Mono Is Data Rule.** Monospace is for addresses, signatures and instruction names, never for decoration.

## Layout

A single left-aligned column, like a docs page. The top bar, the page and the footer share one 46rem shell, so the mark lines up with the column's edge and stays put when a wallet connects. The top bar and the footer are separated from the page by a hairline.

The landing reads top to bottom: the h1, a short lede that says what rent is and that Solana cut it, the running total, Connect wallet, the fee line, the trust callout, "How it works" (three numbered rows between hairlines) and "What you sign". Sections are 4rem apart. Once a wallet is connected, the session reads top to bottom: the h1, the figure between two hairlines, the fee in one line, the claim action 1.5rem below it, then the breakdown, the transaction table and the account lists, 3rem apart.

Spacing uses the nine-step scale (`--space-1` to `--space-9`). Below 30rem the side padding drops to 1rem, the claim button spans the column, and once a wallet is connected the wordmark gives way to the mark alone so the account chip and Disconnect fit.

The transaction table is a container (`container-type: inline-size`). Under 34rem it hides the Fee column and lets status labels wrap. Under 26rem it also hides Accounts. The table scrolls sideways rather than clipping.

Nothing may make the page wider than the screen; a phone browser zooms the whole page out when it does. Single-column grids use `minmax(0, 1fr)` tracks, so a wide table scrolls inside its own wrapper instead of widening the column. The account lists are containers too: reasons and actions wrap, while headers, short addresses and amounts stay on one line. Full addresses in "What you sign" are 12px below 40rem, so a 44-character address fits a 390px phone, and wrap anywhere below that; 13px from 40rem up. Checked at 320, 360, 390 and 1280px in both themes.

## Elevation & Depth

Flat. No shadows anywhere. Structure comes from 1px hairlines (`--color-border`) and, for the callout and notices, a tinted background. Wallet icons get a 1px edge (`shade-10` in light, `glint-10` in dark) so a white icon keeps its outline.

## Shapes

One radius, 4px, for buttons, panels, the callout, notices, disclosures, the account chip and icons. Icons are one stroke set at 1.75px in `currentColor`. The mark is a 32px tile in the page's ink with the L and its returning corner in the page's paper; `favicon.svg` and `logo.svg` do the same and flip in dark mode.

## Components

### Buttons

- **Primary**: ink fill, paper label, 3rem tall. One per view.
- **Claim** (`.claim-button`): the primary at 3.25rem with an 1.125rem tabular label, at most 22rem wide and left-aligned on the landing (full width below 30rem). In the session it always spans the column. It is Connect wallet on the landing and carries the net amount on the review ("Claim 0.228150 SOL"). "Try the rest again" uses it after a partial run, and "Scan again" when the test run before signing finds a batch that would fail.
- **Default**: transparent with a `paper-300` edge, 2.75rem tall.
- **Quiet**: no edge until hover (Cancel, Disconnect, Copy error details). From 30rem up, a quiet button under the claim action pulls its label onto the column edge.
- **Small**: 2.5rem tall, used in the top bar.
- Hover fills `paper-100` (the primary darkens to `ink-800`). Press scales to 0.96 over 160ms on `--ease-out`. Hover styles only apply under `(hover: hover) and (pointer: fine)`.

### Callout

The four trust promises under the landing CTA: keys stay in your wallet, token balances stay the same, never asks for a seed phrase, open source. A pale green box (`--color-ok-bg`), one check-circle icon in green at the top left, 14px text at weight 500. One column under 30rem, two above. No paragraphs.

### Figure

The one amount that matters on a step: "You receive" on the review, "Back in your wallet so far" while sending, "Back in your wallet" when done. An uppercase caption over the amount, between two hairlines. While scanning, a sunken placeholder bar stands where the amount will be; it breathes in opacity, and holds still under reduced motion. Nothing else animates on the figure.

### Running total

The landing's figure (`.figure.total` in `Landing.tsx`), between the lede and Connect wallet: "Returned through Leftover so far", the amount in dollars, rounded down to the whole dollar, with the SOL total beside it at the unit's 0.6em in muted ink, two decimals. Hovering the amount shows the exact SOL and that the dollars use the current SOL price. It comes from `/api/stats`. While that loads, the figure holds its space invisibly, so Connect wallet never moves when it arrives; if the call fails or nothing has been returned yet, the figure is left out. It doesn't count up.

### Tables

The transaction table and the account lists share one style (`.list`): 14px, hairlines under every row, uppercase muted headers, no outer box, first and last cells flush with the column. The transaction table has columns #, Accounts, Returns, Fee and Status; each status shows an icon, a label, the short signature as a copy button and, for failures, one sentence on what happened to the fee and one on why, in plain words.

### What you sign

A definition list on the landing: one row per program the transactions call (Token program, Token-2022 program, Associated Token Account program, System program, Compute Budget program), each with the instruction names in mono and the full program address linking to its Solscan account page. A last row gives the fee: the final instruction of each transaction sends 0.999% of what it returns to the fee wallet, whose address comes from the build's `VITE_FEE_WALLET` and is omitted when the build has none. The program addresses come from `PROGRAMS` in `src/core/batches.ts`, which a test checks against the instructions the batches actually contain.

### Errors

An error on screen is one plain sentence from `explainError` in `src/ui/chain.ts`: never a code, base64 or JSON. The raw error goes to the console and behind a quiet "Copy error details" button (copy icon, a visible "Copied" that is also a status announcement), placed under the action that recovers: Try again, Scan again or Try the rest again. When the wallet would end a transaction below the rent minimum for an empty account, the claim button gives way to an error notice that names the minimum and the SOL to add (rounded up), with Scan again under it. Notices sit on a tinted background: `--color-error-bg` for errors, `--color-bg-sunken` for neutral ones.

### Ledger

The breakdown before signing: empty accounts, accounts with tokens, wrapped SOL accounts (when there are any), the Leftover fee (as a minus, its note saying it is 0.999% plus the network fee of each transaction, which Leftover pays) and You receive, as rows between hairlines. The fee line above the claim button ends "network fee included", which may wrap it to two lines; that is the one place the reader must learn it before signing. It is hidden once signing starts, so the figure is the only running number.

### Wallet panel

Replaces Connect wallet once pressed, at most 28rem wide, outlined with a hairline on the page. It lists each wallet as an outlined row with its icon and name. With no wallet in the browser:

- **Phone:** the title is "Open this page in your wallet app". Below it, "Open in Phantom" and "Open in Solflare" are full-width default buttons (links to each wallet's universal `browse` link), both outlined because neither wallet is preferred. On Android, where the Mobile Wallet Adapter is the only wallet, the same two buttons sit under the list after "Or open this page in your wallet app".
- **Both:** a line of text download links (Phantom, Solflare, Backpack), each 2.75rem tall. They are text only, with no remote images.
- **Desktop:** adds Reload page.

### Disclosures

"What each transaction does", "Every account included" and "Skipped, left exactly as they are" are native `<details>` in a hairline box, collapsed by default. The one exception is "Nothing to reclaim": there the skipped list opens from the start, because its reasons are the whole answer. The account lists show a count on the right, kept on one line. Skip reasons are short sentences, never codes.

## Do's and Don'ts

### Do:

- Show gross, fee and net before the wallet opens.
- Say what happened to the fee in every failure state.
- Pair every status color with an icon and a word.
- Put the claim action right under the figure, with the fee in the line between them, and the full breakdown right after it.
- Keep copy to one line where one line will do. Detail goes in a collapsed `<details>`.

### Don't:

- Don't add counters, testimonials or countdowns, and no total across users besides the running total, which is read from the chain. Urgency has no place here.
- Don't put a percentage or a per-account surplus for the rent cut in copy. Each SIMD-0437 step makes them stale; amounts come from the scan. The one date allowed is the lede's 9 December 2026, the step that roughly halved rent.
- Don't add shadows, gradients or a second accent hue.
- Don't hard-code a wallet address. The fee wallet comes from `VITE_FEE_WALLET`; program addresses come from the program libraries.
- Don't load fonts, scripts or images from another origin. The CSP blocks them.
