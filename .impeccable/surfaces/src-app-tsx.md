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

THESIS: Leftover reads like good technical documentation. A wary owner trusts a page that states facts plainly: what it does, which programs it calls, what it charges. Refuses the crypto default: dark gradient hero, glowing connect button, stat tiles, purple-to-green.

OWN-WORLD: Warm paper docs. Light: paper ground (#F5F2EC), near-black ink, muted stone text, 1px warm hairlines, no shadows; dark: warm soot with paper-tinted text. Ink on paper is the one filled action. Green is the only accent: "Confirmed" and a pale green callout with a check icon. Red only for errors. Hanken Grotesk for everything, tabular figures; monospace for addresses, signatures and instruction names. Small uppercase section labels like a docs sidebar. 4px radius throughout.

STORY: The visitor learns why their accounts hold SOL (the rent cut), connects, sees the exact amount and every account, reads which programs each transaction calls and the fee, signs once in the wallet, watches each transaction land, and leaves with the total and the signatures.

FIRST VIEWPORT: Top bar with a hairline under it: monochrome mark and wordmark leading. One left-aligned column: H1 stating the job, the lede, an ink "Connect wallet", the fee in one line, then the green callout with four promises (keys stay in your wallet, token balances stay the same, never asks for a seed phrase, open source). Below: "How it works" as three numbered rows between hairlines, and "What you sign": each program with its instructions and Solscan-linked address, plus the fee and the fee wallet. Review: the h1, the figure between hairlines, the fee in one line, then "Claim X SOL" before the breakdown.

FORM: hairline docs page. Signature move: the "What you sign" list, every program address and the fee wallet one click from an explorer.

FINISH: unreviewed and undocumented is unfinished; this build ends with the critique and audit, DESIGN.md and its sidecar.
