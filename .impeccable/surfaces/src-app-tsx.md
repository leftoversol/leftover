---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["index.html","src/ui"]
---

Scope: the single page at / (index.html, src/App.tsx, src/ui/**). Mode: Operate (the visitor's success is a completed reclaim), with a first viewport that has to earn trust before the first click.

Audience and job: a wary Solana wallet owner with many old token accounts who heard the rent minimum dropped and wants that SOL back without risking the wallet. Task: connect, see the exact amount and every account, understand each transaction, sign, watch it land.

Flow and states: landing -> connect (wallet picker; no wallet installed; connect rejected) -> scanning -> result (nothing to reclaim; RPC error; skipped accounts collapsed) -> review (gross, fee, net, per-transaction contents, what is never touched) -> signing (wallet prompt; signature rejected) -> per-transaction progress -> done, or partial (what landed, what did not, retry the rest).

Constraints: self-only CSP, self-hosted font, English only, no other brand named, no counters, testimonials or urgency. Amounts in SOL with lamports on hover/detail, tabular figures. Keyboard and screen reader complete; prefers-reduced-motion honoured.

Decision substitution: run as a subagent with no question channel; the roll's assigned direction was taken unattended (degraded roll: telemetry off, no challengers).

## Direction contract

THESIS: Reclaiming is a departures board. Each transaction is a departure row with a status column, and the one number that matters settles into place on split-flap tiles. Refuses the crypto default: dark gradient hero, glowing connect button, stat tiles, purple-to-green.

OWN-WORLD: Station hall. Light: pale concrete ground, board-charcoal panels with warm-white figures; dark: the board itself is the ground. Signal yellow is the one fill for the primary action and the "now" status; green landed, red failed, both always with a word. Overpass (transit signage lineage) for everything, tabular figures. Digits sit on charcoal flap cells with a hairline hinge. Timetable rows: ruled, dense, aligned columns.

STORY: The visitor learns why their accounts hold SOL (the rent cut), connects, sees the exact amount and every account, reads what each transaction does and the fee, signs once in the wallet, watches each transaction land, and leaves with the total and the signatures.

FIRST VIEWPORT: Top bar: mark and wordmark leading. One centered column: H1 stating the job, one line under it, a large yellow "Connect wallet", the fee in one line, then four one-line trust points (keys stay in your wallet, token balances stay the same, never asks for a seed phrase, open source). Below: the three steps on a board, and "Why is there SOL in my token accounts?" collapsed. (Revised on the owner's request: centered, far less text, no sample figure.) Review: the total on the board, the fee in one line, then a full-width "Claim X SOL" before the breakdown.

FORM: candidate 6 of 7 (split-flap departure board), seed:8e590b7609c321a2. Signature move: the split-flap settle on the headline amount and on the final total; transactions listed as departures with a live status column.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
