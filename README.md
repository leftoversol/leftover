# Leftover

Leftover returns the SOL that sits in a Solana wallet's token accounts as rent. It runs in the browser, never holds keys, and the wallet signs every transaction. It keeps 0.999% of what it returns.

## How the reclaim works

The code is in `src/core`. The UI imports only `src/core/index.ts`; the types it shares with the UI are in `src/core/types.ts`.

`scan(rpc, owner)` reads the owner's accounts from both SPL Token and Token-2022 and asks the cluster for the rent-exempt minimum of each data length it finds. SIMD-0437 keeps lowering that minimum (754,475 lamports for a 165-byte account on 2026-12-09, against 2,039,280 for accounts made before the cut), so the rate is read on every scan and never stored.

An account is reclaimed in one of three ways, or skipped:

- An account with no tokens is closed with `CloseAccount`, which returns all of its lamports.
- An account that holds tokens, NFTs included, keeps its tokens. `WithdrawExcessLamports` takes only what sits above the current minimum. Nothing is ever burned.
- A wrapped SOL account with a balance is rewrapped. The token programs refuse `WithdrawExcessLamports` on wrapped SOL, so one transaction closes the account, creates it again at the same address with the current deposit, moves the same balance back in and syncs it. The owner gets back the old deposit minus the current minimum, and the fee is charged on that part only, never on the wrapped balance.

An empty account also falls back to the excess withdrawal when it cannot be closed because another key holds its close authority, or because it is a Token-2022 account with withheld transfer fees or a confidential balance. A wrapped SOL account is only rewrapped when it can come back exactly as it was. It has to be the owner's associated token account, because no other address can be created again. It must have no delegate and no close authority other than the owner, since the new account would not have them. A Token-2022 one must have no extension besides ImmutableOwner. The rest is skipped with a reason: frozen accounts (whether or not they hold tokens), wrapped SOL that fails those conditions, accounts with less than 5,000 lamports above the minimum (the network fee for one signature, so alone in a transaction they would cost more than they return), and accounts that do not decode. Empty wrapped SOL accounts are closed like any other.

`buildBatches(scan, feeWallet, latestBlockhash)` packs the items into legacy transactions of at most 1,232 bytes: 24 items when all accounts use one token program, 23 when both programs appear. Each transaction ends with a transfer of its share of the fee to the fee wallet, so a transaction that fails charges nothing and the shares add up to the scan's fee exactly. The compute unit limit comes from measured costs plus headroom. There is no priority fee.

`simulateBatch` runs a batch's unsigned bytes through the network first (no signature check), so the app can stop before the wallet opens on a batch that would fail; it returns the failure as the same error a rejected preflight throws. `sendBatch` sends the bytes the wallet signed, with preflight on. `confirmBatch` polls until the transaction is confirmed, fails, or its blockhash expires. All batches of one `buildBatches` call share a blockhash that lives for about a minute, so send every signed batch before waiting on any of them.

The measured costs, from simulating on mainnet on 2026-12-09, in compute units:

| Instruction | SPL Token | Token-2022 |
| --- | --- | --- |
| CloseAccount | 120 | 1,466 to 1,898 |
| WithdrawExcessLamports | 270 | 1,523 to 1,631 |
| Rewrap (close, create, refill, sync) | 13,767 | about 18,600 |

The compute budget instruction and the fee transfer add 300. Creating the associated token account is most of a rewrap. The Token-2022 rewrap was measured on a wrapped SOL account created, closed and recreated inside one simulated transaction, because no Token-2022 wrapped SOL account with a balance was at hand.

## RPC proxy

The browser talks only to `/api/rpc`. On Cloudflare Pages that path is a Pages Function, `functions/api/rpc.ts`, which hands the request to `server/rpc.ts`. The dev server and the tests call the same handler. It forwards JSON-RPC to the endpoint in the `RPC_URL` secret, which never reaches the browser or the logs. It accepts one request at a time, up to 16 KiB, for these eight methods only: `getTokenAccountsByOwner`, `getMinimumBalanceForRentExemption`, `getLatestBlockhash`, `getBlockHeight`, `getBalance`, `simulateTransaction`, `sendTransaction`, `getSignatureStatuses`. `simulateTransaction` passes only in the shape the app sends before asking the wallet to sign: base64 bytes, `sigVerify: false`, `replaceRecentBlockhash: false`, and no other option besides `commitment`, so it can't return account data. Upstream calls time out after 10 seconds.

The site lives at `leftoversol.com`, a custom domain on the Pages project, and the Function answers only there: on `leftoversol.pages.dev` and on preview deployments it returns 403 "Use https://leftoversol.com.". `leftoversol.pages.dev` redirects to `leftoversol.com` with an account Bulk Redirect. The `Origin` header must also name the host the request was sent to, so other websites can't call the proxy from their pages.

A script can send any `Origin` it wants. Against that, the `leftoversol.com` zone has one WAF rate limiting rule (the Free plan's one): requests whose path is `/api/rpc`, more than 300 from one IP in 10 seconds, are blocked for 10 seconds. A claim polls two calls every 2 seconds per transaction while it confirms them in parallel, so 300 leaves room for about 25 transactions (some 600 accounts) at once. The rule belongs to the zone, which is why the Function refuses `*.pages.dev`, where no zone rule applies.

Above the per-IP limit, the Workers Free plan bounds the total: 100,000 Function requests a day for the whole account, reset at midnight UTC. Past that, `/api/rpc` fails until the reset; static files are free and unlimited, so the page itself still loads. The upstream never sees more than 100,000 proxied calls a day. Pick an `RPC_URL` plan that can take that, or that caps itself.

A scan takes two requests plus one per distinct account size, which is usually one to three. Waiting for a transaction takes two requests every 2 seconds.

Responses from the Function carry `cache-control: no-store` and `x-content-type-options: nosniff` from the handler itself, because Pages does not apply `public/_headers` to Function responses.

## Deploying

The site is a Cloudflare Pages project named `leftoversol`, deployed by direct upload from this directory. `wrangler.toml` holds the project name, the output folder and the compatibility date. Wrangler is a pinned dev dependency; `npx --no-install` runs that copy and never fetches another. `.npmrc` turns off install scripts and refuses releases younger than seven days.

1. Log in: `npx --no-install wrangler login`.
2. The first time only, create the project: `npx --no-install wrangler pages project create leftoversol --production-branch main`.
3. Set the upstream endpoint, with its key if it has one: `npx --no-install wrangler pages secret put RPC_URL --project-name leftoversol`, then paste the URL at the prompt. `https://api.mainnet-beta.solana.com` will not do: it answers 403 "Your IP or provider is blocked" to requests from Workers.
4. Install exactly what the lockfile pins, then build with the fee wallet: `npm ci && VITE_FEE_WALLET=<address> npm run build`. Vite puts this public address in the browser bundle. Fund it above the rent-exempt minimum for a 0-byte account first, or small fee transfers to it fail.
5. Deploy from the repository root, so Wrangler finds `functions/`: `npx --no-install wrangler pages deploy dist --project-name leftoversol --branch main`. Without `--branch main`, Wrangler uses the current git branch, and any branch other than the production one makes a preview deployment.

`public/_headers` is copied into `dist/` and sets the security headers on every static path. Pages serves `index.html` for any path with no file, because there is no `404.html`, so the single page handles its own routes. The Content Security Policy allows scripts, styles, fonts and network requests from the site's own origin only, and images from the origin and `data:` URLs (wallets publish their icons as `data:` URLs). `connect-src` also allows `ws://localhost:*`, because the Mobile Wallet Adapter on Android reaches the wallet app through a WebSocket on a random local port, and `http://localhost`, because the adapter fetches it once to make Chrome ask for local network access before that WebSocket can open. The policy has not been tried with real wallet extensions yet. Try the ones you support before launch: a wallet that adds its script to the page as a `<script>` element can be blocked by it. Framing is refused with `frame-ancestors 'none'` and `X-Frame-Options: DENY`.

## Local development

```sh
npm install
npm run dev
```

The dev server serves the proxy handler at `/api/rpc` itself, with the same allowlist as production, against `https://api.mainnet-beta.solana.com` unless `RPC_URL` is set in the shell. The public endpoint rate limits heavy use.

To run the built site and the Pages Function the way Cloudflare does, without logging in:

```sh
npm run build
npx --no-install wrangler pages dev dist --binding RPC_URL=<endpoint>
```

The public endpoint refuses this too, for the same reason as in production.

```sh
npm test           # unit tests
npm run build
npm run lint
```

To see what the app would do for a real wallet, without sending anything:

```sh
CHECK_WALLET=<owner address> FEE_WALLET=<funded address> node scripts/check-mainnet.ts
```

It scans the wallet and simulates every batch with signature checks off, then prints each batch's error, compute units, and the lamport changes for the owner and the fee wallet. The fee wallet must already be funded, for the same reason as in production.

## Interface

The UI is in `src/ui`, with `src/App.tsx` as the shell and `src/ui/styles.css` as the only stylesheet. `PRODUCT.md` says who it is for and what it promises. `DESIGN.md` records the design system: the warm paper look, the tokens, the type scale and the components.

Wallets connect through the Wallet Standard (`@wallet-standard/react` and `@solana/react`), so any installed wallet that supports Solana mainnet and `solana:signTransaction` shows up. There is no wallet kit and no modal. Every network call goes through `src/ui/reclaim.ts`, which wraps `src/core` and the `/api/rpc` proxy.

On phones:

- **Android.** `@solana-mobile/wallet-standard-mobile` registers the Mobile Wallet Adapter as one more Wallet Standard wallet. It is loaded only on Android (`src/main.tsx`), so other platforms never download it. Signing reaches the wallet app over `ws://localhost`, so the CSP's `connect-src` needs `ws://localhost:*` next to `'self'`. Its pop-ups also ask for a Google Fonts stylesheet; the CSP blocks that, and they fall back to system fonts.
- **No wallet in the browser** (iOS Safari, or Android with no wallet app installed). The wallet panel offers "Open in Phantom" and "Open in Solflare", using each wallet's universal `browse` link. Both phones and desktops get links to the official download pages for Phantom, Solflare and Backpack (`src/ui/wallets.ts`).

The flow, in order: connect, scan, review (breakdown, transactions, every account and every skipped one), sign every transaction up front (in one wallet prompt, or one at a time for wallets that only sign one per request), send them all, then confirm each one. If some land and others fail or expire, the page says which, and "Try the rest again" scans again with a fresh blockhash.

### Trying every state without a wallet

In development (`npm run dev`), add `?mock=<scenario>` to the URL. The page then offers only a "Test wallet (mock)" that signs nothing real, and no request reaches the network. None of this is in a production build.

| Scenario | What it shows |
| --- | --- |
| `ok` | 145 accounts (2 of them wrapped SOL) in 6 transactions, all confirm |
| `small` | One transaction |
| `partial` | Transaction 3 fails and 5 expires, the rest confirm |
| `empty` | Token accounts, but every one is skipped |
| `none` | No token accounts at all |
| `rpc` | The scan fails: the RPC proxy answers HTTP 500 |
| `scanning` | The scan never finishes |
| `nowallet` | No wallet installed |
| `reject-connect` | The wallet declines to connect |
| `reject-sign` | The wallet declines to sign |
| `lowbalance` | Not enough SOL for the network fees |
| `rent` | The network refuses transaction 2 before it runs: an account would fall below its rent minimum |
| `changed` | The test run before signing finds transaction 2 would fail: an account changed since the scan |

### Logo and images

Everything in `public/` is hand-written SVG, with PNGs made from it:

- `favicon.svg`: the mark alone, ink on paper, flipped in dark mode. `apple-touch-icon.png` is the same mark at 180px on a full square, since iOS rounds the corners itself.
- `logo.svg`: mark and wordmark. The wordmark is Hanken Grotesk at weight 700, converted to outlines.
- `og.svg` and `og.png`: the 1200x630 link preview. Its text is Overpass, outlined, so it renders the same everywhere. It still shows the earlier yellow mark.
- `fonts/hanken-grotesk-latin-wght.woff2`: Hanken Grotesk (Latin subset, variable weight, from `@fontsource-variable/hanken-grotesk`), under the SIL Open Font License (`fonts/OFL.txt`). It is served from the site because the Content Security Policy blocks other origins.

To remake a PNG after editing its SVG, run `magick public/og.svg -depth 8 -strip public/og.png` (or `rsvg-convert`). Changing the words in `og.svg` or `logo.svg` means outlining the new text again, for example with fontTools: Hanken Grotesk for `logo.svg`, Overpass for `og.svg` until the preview is redrawn.
