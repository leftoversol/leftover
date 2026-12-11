# Product

<!-- impeccable:product-schema 1 -->

> Written from the build brief without an interview (no question channel was available). Every
> fact below comes from that brief; items marked _(inferred)_ are readings of it, not answers.

## Platform

web: desktop browsers with a wallet extension, wallet apps' in-app browsers, and Android browsers
through the Mobile Wallet Adapter.

## Users

People who hold a Solana wallet with a history: years of airdrops, swaps and memecoins have left
dozens or hundreds of token accounts behind, each one holding a rent deposit. They arrive having
heard that the rent minimum was cut, or from a link, and want one thing: get that SOL back without
risking the wallet. They are wary by default, because "reclaim your SOL" is also what drainers say.
_(inferred: mostly desktop browser extensions, a meaningful share on mobile wallet browsers.)_

## Product Purpose

Leftover connects to a wallet, finds the SOL locked as rent in the owner's token accounts, and
returns it in one or a few transactions the owner signs. Success is the owner seeing the SOL land,
having understood every transaction before signing it, and nothing else in the wallet changing.

## Positioning

Solana's SIMD-0437 lowers the rent-exempt minimum in steps, with more steps to come. Accounts opened
before a step hold more than the current minimum; one opened before the cuts holds about 0.00204 SOL.
Leftover reclaims three things: the full deposit of empty accounts (closed), the surplus above the
current minimum from accounts that still hold tokens (left open), and the same surplus from wrapped SOL
accounts, which are unwrapped and rewrapped at the same address in one transaction so the balance stays
the same. Most "close empty accounts" tools only do the first. Copy never states a date or a percentage
for the cut, because each step makes it stale; amounts come from the scan.

## Operating Context

- A single page: landing, connect, scan, review and sign, per-transaction progress, done.
- Wallets connect through the Wallet Standard; the owner signs in their own wallet's window.
- Transactions are built in the browser; an RPC proxy on the same origin reads chain state.
- Hosted at leftoversol.com (Cloudflare Pages, also reachable at leftoversol.pages.dev); the source is public.

## Capabilities and Constraints

- Reclaim kinds: `close` (empty account, closed, every lamport back), `excess` (account keeps
  its tokens, only the surplus rent comes back) and `rewrap` (a wrapped SOL account is unwrapped,
  recreated at the same address and wrapped again with the same amount in one transaction; only the
  surplus rent comes back, and the fee applies only to that rent). Tokens are never burned or sent
  away, and every balance ends where it started. The wallet's preview of a rewrap shows a SOL
  transfer into the owner's own wrapped SOL account, and the review says so before signing.
- Fee: 0.999% of what is reclaimed, rounded down, with no cap, plus the network fee of each
  transaction (0.00001 SOL), which Leftover pays as fee payer, so a wallet with no SOL can still claim.
  It is sent as a visible transfer inside the same transaction. A failed transaction charges the owner
  nothing. Gross, fee and net are shown before signing, and the review says the fee includes the
  network fee.
- The owner's wallet must end each transaction with at least the rent-exempt minimum for an empty
  account. When it wouldn't, the review says how much SOL to add instead of offering the claim.
- Skipped accounts (frozen, Token-2022 withheld fees or confidential balance, wrapped SOL that can't
  be recreated in place or has a delegate, close authority not the owner, nothing to reclaim, unreadable)
  are listed with the reason, collapsed unless nothing else can be reclaimed.
- Non-custodial: no keys and no accounts. The only server-side state is the running total, built from the fee wallet's public history.
- CSP is self-only: no third-party fonts, CDNs, analytics or scripts. Fonts are self-hosted.
- All copy is in English.

## Brand Commitments

- Name: Leftover. Standalone brand, no relation to any other project. No other product or host is
  named in copy. Wallets are named only where they help someone with no wallet connect: "Open in
  Phantom", "Open in Solflare" and the Phantom, Solflare and Backpack download links.
- No dark patterns, no fake urgency, no testimonials. The one number across users is the running total on the landing, counted from the chain.

## Evidence on Hand

- The open source code (repository link in the footer once public).
- The running total: SOL returned through Leftover so far, counted from the fee wallet's transactions on chain, shown in dollars at the current SOL price. No testimonials, audits or press exist. Do not invent any.

## Product Principles

1. Show the transaction before asking for it: the net amount and the fee sit next to the claim
   button, and the breakdown, every transaction and every account are on the same page, with what
   each transaction does one click away.
2. Say less: one short headline, one line under it, and trust as a few one-line promises
   (non-custodial, no seed phrase, balances untouched, open source), never paragraphs. Longer
   explanations go in a collapsed detail.
3. Numbers are the product: exact amounts, the fee spelled out, lamports one hover away.
4. Honest about the edges: skipped accounts, failures and partial results are shown, not hidden.
5. Calm over clever: nothing in the interface hurries the owner.

## Accessibility & Inclusion

WCAG 2.2 AA. Every state reachable by keyboard; progress and results announced to screen readers;
motion respects `prefers-reduced-motion`. _(inferred: no product-specific requirement beyond AA.)_
