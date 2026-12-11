# Leftover

Leftover returns the SOL that sits in a Solana wallet's token accounts as rent. It runs in the browser, never holds keys, and the wallet signs every transaction. Leftover pays each transaction's network fee and takes it back in its fee: 0.999% of what it returns, plus 0.00001 SOL per transaction.

## How the reclaim works

The code is in `src/core`. The UI imports only `src/core/index.ts`; the types it shares with the UI are in `src/core/types.ts`.

`scan(rpc, owner)` reads the owner's accounts from both SPL Token and Token-2022 and asks the cluster for the rent-exempt minimum of each data length it finds. SIMD-0437 keeps lowering that minimum (754,475 lamports for a 165-byte account on 2026-12-09, against 2,039,280 for accounts made before the cut), so the rate is read on every scan and never stored.

An account is reclaimed in one of three ways, or skipped:

- An account with no tokens is closed with `CloseAccount`, which returns all of its lamports.
- An account that holds tokens, NFTs included, keeps its tokens. `WithdrawExcessLamports` takes only what sits above the current minimum. Nothing is ever burned.
- A wrapped SOL account with a balance is rewrapped. The token programs refuse `WithdrawExcessLamports` on wrapped SOL, so one transaction closes the account, creates it again at the same address with the current deposit, moves the same balance back in and syncs it. The owner gets back the old deposit minus the current minimum, and the fee is charged on that part only, never on the wrapped balance.

An empty account also falls back to the excess withdrawal when it cannot be closed because another key holds its close authority, or because it is a Token-2022 account with withheld transfer fees or a confidential balance. A wrapped SOL account is only rewrapped when it can come back exactly as it was. It has to be the owner's associated token account, because no other address can be created again. It must have no delegate and no close authority other than the owner, since the new account would not have them. A Token-2022 one must have no extension besides ImmutableOwner. The rest is skipped with a reason: frozen accounts (whether or not they hold tokens), wrapped SOL that fails those conditions, accounts with less than 10,000 lamports above the minimum (the network fee of one transaction, which Leftover adds to its fee, so alone in a transaction they would cost more than they return), and accounts that do not decode. Empty wrapped SOL accounts are closed like any other.

`buildBatches(scan, feeWallet, payer, latestBlockhash)` packs the items into legacy transactions of at most 1,232 bytes: 21 items when all accounts use one token program, 20 when both programs appear. Leftover pays the network fee: `payer` is each transaction's fee payer and its first signer, the owner is the only other signer, and the payer appears in no instruction (the owner funds a rewrap's new account and refill). Each transaction ends with a transfer to the fee wallet of its share of the 0.999% fee plus `NETWORK_FEE`, the 10,000 lamports its two signatures cost the payer, so a transaction that fails charges the owner nothing and the shares add up to the scan's fee exactly. The compute unit limit comes from measured costs plus headroom. There is no priority fee.

The owner's wallet must end every transaction with at least the rent-exempt minimum for a 0-byte account, or the network refuses it. `rentShortfall(balance, batches, rentMinimum)` checks that before any signature is asked for. The batches are sent together and can land in any order, so each one is checked after every batch that takes more than it returns; a small last batch can, because its fee includes the full network fee. The review shows how much SOL to add instead of the claim button when the check fails.

`simulateBatch` runs a batch's unsigned bytes through the network first (no signature check), so the app can stop before the wallet opens on a batch that would fail; it returns the failure as the same error a rejected preflight throws. `sponsorBatch` hands the bytes the wallet signed to `/api/sponsor`, which signs as fee payer and sends them with preflight on (see below). `confirmBatch` polls until the transaction is confirmed, fails, or its blockhash expires. All batches of one `buildBatches` call share a blockhash that lives for about a minute, so send every signed batch before waiting on any of them.

The measured costs, from simulating on mainnet on 2026-12-09, in compute units:

| Instruction | SPL Token | Token-2022 |
| --- | --- | --- |
| CloseAccount | 120 | 1,466 to 1,898 |
| WithdrawExcessLamports | 270 | 1,523 to 1,631 |
| Rewrap (close, create, refill, sync) | 13,767 | about 18,600 |

The compute budget instruction and the fee transfer add 300. Creating the associated token account is most of a rewrap. The Token-2022 rewrap was measured on a wrapped SOL account created, closed and recreated inside one simulated transaction, because no Token-2022 wrapped SOL account with a balance was at hand.

## RPC proxy

The browser talks only to `/api/rpc`. On Cloudflare Pages that path is a Pages Function, `functions/api/rpc.ts`, which hands the request to `server/rpc.ts`. The dev server and the tests call the same handler. It forwards JSON-RPC to the endpoint in the `RPC_URL` secret, which never reaches the browser or the logs. It accepts one request at a time, up to 16 KiB, for these seven methods only: `getTokenAccountsByOwner`, `getMinimumBalanceForRentExemption`, `getLatestBlockhash`, `getBlockHeight`, `getBalance`, `simulateTransaction`, `getSignatureStatuses`. The browser never sends a transaction itself; `/api/sponsor` does. `simulateTransaction` passes only in the shape the app sends before asking the wallet to sign: base64 bytes, `sigVerify: false`, `replaceRecentBlockhash: false`, and no other option besides `commitment`, so it can't return account data. Upstream calls time out after 10 seconds.

The site lives at `leftoversol.com`, a custom domain on the Pages project, and the Function answers only there: on `leftoversol.pages.dev` and on preview deployments it returns 403 "Use https://leftoversol.com.". `leftoversol.pages.dev` redirects to `leftoversol.com` with an account Bulk Redirect. The `Origin` header must also name the host the request was sent to, so other websites can't call the proxy from their pages.

A script can send any `Origin` it wants. Against that, the `leftoversol.com` zone has one WAF rate limiting rule (the Free plan's one): requests to `/api/rpc`, `/api/sponsor` or `/api/stats` (`http.request.uri.path in {"/api/rpc" "/api/sponsor" "/api/stats"}`), more than 60 from one IP in 10 seconds, are blocked for 10 seconds. While a claim confirms, all its transactions share one poll of two calls every 2 seconds, 10 per window; the rest of the window fits the burst of one test run, or one sponsor call, per transaction, about 45 transactions (some 900 accounts) at once. The rule belongs to the zone, which is why the Function refuses `*.pages.dev`, where no zone rule applies.

Above the per-IP limit, the Workers Free plan bounds the total: 100,000 Function requests a day for the whole account, reset at midnight UTC. Past that, `/api/rpc` fails until the reset; static files are free and unlimited, so the page itself still loads. The upstream never sees more than 100,000 proxied calls a day. Pick an `RPC_URL` plan that can take that, or that caps itself.

A scan takes two requests plus one per distinct account size, which is usually one to three. Waiting for a transaction takes two requests every 2 seconds.

Responses from the Function carry `cache-control: no-store` and `x-content-type-options: nosniff` from the handler itself, because Pages does not apply `public/_headers` to Function responses.

## Sponsor endpoint

`POST /api/sponsor` (`functions/api/sponsor.ts`, handler in `server/sponsor.ts`) takes `{"transaction": "<base64>"}`: one batch the owner's wallet has signed. It signs as fee payer with the key in the `PAYER_KEY` secret, simulates with `sigVerify: true` and `replaceRecentBlockhash: false`, refuses what would fail, sends with preflight on and answers `{ signature }`. A transaction error comes back as `{ error, err }` with status 422. When the send times out the answer still carries the signature, so the app watches for it. Like `/api/rpc` it answers only on `leftoversol.com`, only to requests whose `Origin` is the host they were sent to, only to JSON bodies up to 4 KiB, with `no-store` and `nosniff`, and its messages never include the key or the upstream URL.

The body is the attacker's to choose and the payer's SOL is what it would spend, so `checkSponsored` signs only the exact shape `buildBatches` makes:

1. A legacy message: no version byte, no address lookup tables, no bytes after it.
2. Exactly two signers, both writable: the payer first (fee payer), the owner second. The owner's signature is present and verifies over the message (Ed25519, WebCrypto); the payer's slot is empty. No account is listed twice.
3. No instruction names the payer, as program or account.
4. At most one SetComputeUnitLimit, first (a unit price would make the payer pay a priority fee). Then Token or Token-2022 CloseAccount and WithdrawExcessLamports with three accounts, paying the owner, with the owner as authority. A CloseAccount may be followed by the rest of a rewrap of the same account: associated token CreateIdempotent paid by and for the owner, a System transfer from the owner into the account, and SyncNative of it. The last instruction is one System transfer from the owner to `FEE_WALLET` of at least 10,000 lamports. At least one token instruction, and nothing else.

With no priority fee and two signatures, each transaction costs the payer 10,000 lamports, and the owner pays at least that back to the fee wallet in the same transaction. A transaction that passes the simulation and then fails on chain (its accounts changed in between, or the same batch sent twice) still costs the payer its 10,000 lamports while the fee transfer fails with it. Keep only a small working balance in the payer account and top it up.

## Running total

The landing shows how much has come back through Leftover so far. `GET /api/stats` (`functions/api/stats.ts`, handler in `server/stats.ts`) answers `{ lamports, sol, usd, claims, updatedAt }` with `cache-control: public, max-age=60`. Browsers keep it for a minute; Cloudflare does not cache Function responses at the edge, so each other request is one Function invocation and one KV read.

The count comes from the chain, from the fee wallet's transaction history. A claim is a successful transaction that calls SPL Token or Token-2022 and pays a System transfer to the fee wallet. It counts what left every account that neither signed it nor is the fee wallet: closed and trimmed token accounts, and a rewrapped account's old deposit minus the new one. That is the gross, the same amount the fee is 0.999% of. Leaving out the signers means a sponsor paying the network fee changes nothing. The transfer doesn't have to be the last instruction, because some wallets (Phantom) add their own instructions after it. A deposit into the fee wallet is not a claim. Only a transfer from a signer counts as the fee, and a claim counts for no more than its fee pays for (fee × 100000 / 999) and never below zero: anyone can send a transaction shaped like a claim, so inflating the total costs 0.999% of the inflation, paid to the fee wallet.

The running total lives in the KV namespace bound as `leftover_stats`: lamports, claims, the newest signature counted, a catch-up cursor, the time and the last SOL price. When it is more than 5 minutes old, a request answers with it at once and refreshes it in the background: one page of 30 from `getSignaturesForAddress`, newest first, back to the newest counted signature, then `getTransaction` for each, so a refresh stays within the Workers Free plan's 50 subrequests. When there are more, the cursor remembers where the page ended and the next refreshes go on from there, so a backlog of any size, or a flood of junk transactions naming the fee wallet, only delays the total. The start of each refresh is written to KV first, so there is one refresh per 5 minutes, failed ones included, however many visitors arrive. A refresh depends only on the stored state and the chain, so two at once write the same result and never count a claim twice. The SOL price comes from CoinGecko's `simple/price`, or Jupiter's price API when that fails; if both fail, the last price stays. With nothing stored yet and the refresh failing, the endpoint answers 503 and the landing leaves the total out.

It needs `FEE_WALLET`, the same address as `VITE_FEE_WALLET`, set as a project variable (`npx --no-install wrangler pages secret put FEE_WALLET --project-name leftoversol` works too), the `RPC_URL` secret, and the KV binding in `wrangler.toml`. In development, the dev server runs the same handler with an in-memory store, against `RPC_URL` and `FEE_WALLET` from the shell; without `FEE_WALLET`, or with `?stats=none` in the page URL, the landing leaves the total out.

## Deploying

The site is a Cloudflare Pages project named `leftoversol`, deployed by direct upload from this directory. `wrangler.toml` holds the project name, the output folder and the compatibility date. Wrangler is a pinned dev dependency; `npx --no-install` runs that copy and never fetches another. `.npmrc` turns off install scripts and refuses releases younger than seven days.

1. Log in: `npx --no-install wrangler login`.
2. The first time only, create the project: `npx --no-install wrangler pages project create leftoversol --production-branch main`.
3. Set the upstream endpoint, with its key if it has one: `npx --no-install wrangler pages secret put RPC_URL --project-name leftoversol`, then paste the URL at the prompt. `https://api.mainnet-beta.solana.com` will not do: it answers 403 "Your IP or provider is blocked" to requests from Workers.
4. Set the payer key: `npx --no-install wrangler pages secret put PAYER_KEY --project-name leftoversol`, then paste the keypair file's content, the 64-number JSON array `solana-keygen new` writes. It never leaves the Function. Set `FEE_WALLET` to the fee wallet's address (see "Running total"); `/api/sponsor` reads it too. Fund the payer above the rent-exempt minimum for a 0-byte account plus a working balance for network fees.
5. Install exactly what the lockfile pins, then build with the fee wallet and the payer's public address: `npm ci && VITE_FEE_WALLET=<address> VITE_PAYER_WALLET=<payer address> npm run build`. Vite puts both public addresses in the browser bundle; `VITE_PAYER_WALLET` must be the address of `PAYER_KEY`, or `/api/sponsor` refuses every transaction. Fund the fee wallet above the rent-exempt minimum for a 0-byte account first, or small fee transfers to it fail.
6. Deploy from the repository root, so Wrangler finds `functions/`: `npx --no-install wrangler pages deploy dist --project-name leftoversol --branch main`. Without `--branch main`, Wrangler uses the current git branch, and any branch other than the production one makes a preview deployment.

`public/_headers` is copied into `dist/` and sets the security headers on every static path. Pages serves `index.html` for any path with no file, because there is no `404.html`, so the single page handles its own routes. The Content Security Policy allows scripts, styles, fonts and network requests from the site's own origin only, and images from the origin and `data:` URLs (wallets publish their icons as `data:` URLs). `connect-src` also allows `ws://localhost:*`, because the Mobile Wallet Adapter on Android reaches the wallet app through a WebSocket on a random local port, and `http://localhost`, because the adapter fetches it once to make Chrome ask for local network access before that WebSocket can open. The policy has not been tried with real wallet extensions yet. Try the ones you support before launch: a wallet that adds its script to the page as a `<script>` element can be blocked by it. Framing is refused with `frame-ancestors 'none'` and `X-Frame-Options: DENY`.

## Local development

```sh
npm install
npm run dev
```

The dev server serves the proxy handler at `/api/rpc` itself, with the same allowlist as production, against `https://api.mainnet-beta.solana.com` unless `RPC_URL` is set in the shell. The public endpoint rate limits heavy use. It also serves `/api/sponsor`, which needs `PAYER_KEY` and `FEE_WALLET` in the shell (a throwaway funded keypair, never the production one) and a build-time `VITE_PAYER_WALLET` and `VITE_FEE_WALLET` that match them; without them a claim stops at the send with "Not sent".

To run the built site and the Pages Function the way Cloudflare does, without logging in:

```sh
npm run build
npx --no-install wrangler pages dev dist --binding RPC_URL=<endpoint> --binding FEE_WALLET=<address> --binding PAYER_KEY='<keypair array>'
```

The public endpoint refuses this too, for the same reason as in production.

```sh
npm test           # unit tests
npm run build
npm run lint
```

To see what the app would do for a real wallet, without sending anything:

```sh
CHECK_WALLET=<owner address> FEE_WALLET=<funded address> PAYER_WALLET=<funded address> node scripts/check-mainnet.ts
```

It scans the wallet and simulates every batch with signature checks off, then prints each batch's error, compute units, and the lamport changes for the owner and the fee wallet. The fee wallet must already be funded, for the same reason as in production, and so must the payer, which pays the simulated network fee.

## Interface

The UI is in `src/ui`, with `src/App.tsx` as the shell and `src/ui/styles.css` as the only stylesheet. `PRODUCT.md` says who it is for and what it promises. `DESIGN.md` records the design system: the warm paper look, the tokens, the type scale and the components.

Wallets connect through the Wallet Standard (`@wallet-standard/react` and `@solana/react`), so any installed wallet that supports Solana mainnet and `solana:signTransaction` shows up. There is no wallet kit and no modal. Every RPC call goes through `src/ui/reclaim.ts`, which wraps `src/core` and the `/api/rpc` proxy. The landing also reads `/api/stats` for its running total.

On phones:

- **Android.** `@solana-mobile/wallet-standard-mobile` registers the Mobile Wallet Adapter as one more Wallet Standard wallet. It is loaded only on Android (`src/main.tsx`), so other platforms never download it. Signing reaches the wallet app over `ws://localhost`, so the CSP's `connect-src` needs `ws://localhost:*` next to `'self'`. Its pop-ups also ask for a Google Fonts stylesheet; the CSP blocks that, and they fall back to system fonts.
- **No wallet in the browser** (iOS Safari, or Android with no wallet app installed). The wallet panel offers "Open in Phantom" and "Open in Solflare", using each wallet's universal `browse` link. Both phones and desktops get links to the official download pages for Phantom, Solflare and Backpack (`src/ui/wallets.ts`).

The flow, in order: connect, scan, review (breakdown, transactions, every account and every skipped one), sign every transaction up front (in one wallet prompt, or one at a time for wallets that only sign one per request), hand each to `/api/sponsor` to co-sign and send, then confirm each one. If some land and others fail or expire, the page says which, and "Try the rest again" scans again with a fresh blockhash.

### Trying every state without a wallet

In development (`npm run dev`), add `?mock=<scenario>` to the URL. The page then offers only a "Test wallet (mock)" that signs nothing real, and no request reaches the network. None of this is in a production build.

| Scenario | What it shows |
| --- | --- |
| `ok` | 145 accounts (2 of them wrapped SOL) in 7 transactions, all confirm |
| `small` | One transaction |
| `partial` | Transaction 3 fails and 5 expires, the rest confirm |
| `empty` | Token accounts, but every one is skipped |
| `none` | No token accounts at all |
| `rpc` | The scan fails: the RPC proxy answers HTTP 500 |
| `scanning` | The scan never finishes |
| `nowallet` | No wallet installed |
| `reject-connect` | The wallet declines to connect |
| `reject-sign` | The wallet declines to sign |
| `dust` | An empty wallet with too little to reclaim: it would end below the rent-exempt minimum, so the review asks for SOL instead of offering the claim |
| `rent` | The network refuses transaction 2 before it runs: an account would fall below its rent minimum |
| `changed` | The test run before signing finds transaction 2 would fail: an account changed since the scan |

### Logo and images

Everything in `public/` is hand-written SVG, with PNGs made from it:

- `favicon.svg`: the mark alone, ink on paper, flipped in dark mode. `apple-touch-icon.png` is the same mark at 180px on a full square, since iOS rounds the corners itself.
- `logo.svg`: mark and wordmark. The wordmark is Hanken Grotesk at weight 700, converted to outlines.
- `og.svg` and `og.png`: the 1200x630 link preview. Its text is Overpass, outlined, so it renders the same everywhere. It still shows the earlier yellow mark.
- `fonts/hanken-grotesk-latin-wght.woff2`: Hanken Grotesk (Latin subset, variable weight, from `@fontsource-variable/hanken-grotesk`), under the SIL Open Font License (`fonts/OFL.txt`). It is served from the site because the Content Security Policy blocks other origins.

To remake a PNG after editing its SVG, run `magick public/og.svg -depth 8 -strip public/og.png` (or `rsvg-convert`). Changing the words in `og.svg` or `logo.svg` means outlining the new text again, for example with fontTools: Hanken Grotesk for `logo.svg`, Overpass for `og.svg` until the preview is redrawn.
