// GET /api/stats: how much SOL has come back through Leftover, read from the fee wallet's history on chain.
// functions/api/stats.ts serves it on Cloudflare Pages, with the running total kept in KV between refreshes.

import { address, createSolanaRpc, getBase58Encoder, type Signature } from '@solana/kit';
import { TOKEN_PROGRAMS } from './rpc.ts';

const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const KEY = 'stats';
// When the last refresh started, kept apart so a failing refresh still waits STALE_MS before the next one.
const ATTEMPT_KEY = 'stats-attempt';
const STALE_MS = 5 * 60_000;
// The Workers Free plan allows 50 subrequests per invocation: one signature page, 30 transactions and 2 price
// calls per refresh. A burst bigger than that is caught up over the next refreshes.
const CONCURRENCY = 5;
const MAX_TX = 30;
const TIMEOUT_MS = 20_000;

/** newest: every signature up to it is counted. scan: a catch-up in progress, from head back to before. */
export type Stats = {
  lamports: string;
  claims: number;
  newest: string | null;
  scan: { head: string; before: string } | null;
  updatedAt: string;
  solUsd: number;
};
export interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
type Rpc = ReturnType<typeof createSolanaRpc>;

/** The fields of a getTransaction answer (encoding json) the count reads. */
export type ClaimTx = {
  meta: {
    err: unknown;
    preBalances: readonly (bigint | number)[];
    postBalances: readonly (bigint | number)[];
    loadedAddresses?: { writable: readonly string[]; readonly: readonly string[] };
  } | null;
  transaction: {
    message: {
      header: { numRequiredSignatures: number };
      accountKeys: readonly string[];
      instructions: readonly { programIdIndex: number; accounts: readonly number[]; data: string }[];
    };
  };
};

/** The lamports of a System transfer, or null when the data is not one. */
const transferred = (data: string): bigint | null => {
  const bytes = getBase58Encoder().encode(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return bytes.length === 12 && view.getUint32(0, true) === 2 ? view.getBigUint64(4, true) : null;
};

/**
 * What a claim returned before the fee, or null when the transaction is not a claim. A claim succeeded, calls a
 * token program, and pays the fee with a System transfer to the fee wallet. What it returned is what left every account
 * that neither signed nor is the fee wallet: the closed and trimmed token accounts, and a rewrapped account's
 * old deposit minus the new one. Signers are left out, so who paid the network fee doesn't matter.
 */
export function claimGross(tx: ClaimTx | null, feeWallet: string): bigint | null {
  if (!tx?.meta || tx.meta.err !== null) return null;
  const { message } = tx.transaction;
  const loaded = tx.meta.loadedAddresses;
  const keys = [...message.accountKeys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
  if (!message.instructions.some((ix) => TOKEN_PROGRAMS.has(keys[ix.programIdIndex]))) return null;
  const signers = message.header.numRequiredSignatures;
  // Not only the last instruction: wallets such as Phantom append their own guard instructions after it.
  let fee = 0n;
  for (const ix of message.instructions) {
    if (keys[ix.programIdIndex] !== SYSTEM_PROGRAM || keys[ix.accounts[1]] !== feeWallet || ix.accounts[0] >= signers) continue;
    fee += transferred(ix.data) ?? 0n;
  }
  if (fee === 0n) return null;
  let gross = 0n;
  for (let i = signers; i < keys.length; i++) {
    if (keys[i] !== feeWallet) gross += BigInt(tx.meta.preBalances[i]) - BigInt(tx.meta.postBalances[i]);
  }
  // Anyone can send a transaction shaped like a claim. Capping it at what its fee pays for makes inflating the
  // total cost 0.999% of the inflation, paid to the fee wallet.
  // fee = floor(gross * 999 / 100000), so gross < (fee + 1) * 100000 / 999.
  const cap = ((fee + 1n) * 100_000n - 1n) / 999n;
  return gross < 0n ? 0n : gross > cap ? cap : gross;
}

async function solUsd(signal: AbortSignal): Promise<number | null> {
  const sources: [string, (body: unknown) => unknown][] = [
    ['https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', (b) => (b as { solana: { usd: unknown } }).solana.usd],
    [
      'https://lite-api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112',
      (b) => (b as Record<string, { usdPrice: unknown }>).So11111111111111111111111111111111111111112.usdPrice,
    ],
  ];
  for (const [url, read] of sources) {
    try {
      const res = await fetch(url, { signal });
      const price = res.ok ? read(await res.json()) : null;
      if (typeof price === 'number' && price > 0 && Number.isFinite(price)) return price;
    } catch {
      // Try the next source.
    }
  }
  return null;
}

/**
 * The next state. It pages newest first through the gap between state.newest and the head seen when the gap
 * opened, MAX_TX signatures per refresh, so any backlog is caught up over several refreshes and a flood of junk
 * transactions only delays the total. It depends only on the old state and the chain, so two refreshes that start
 * from the same state can't count a claim twice.
 */
export async function refresh(rpc: Rpc, feeWallet: string, state: Stats | null, now: number): Promise<Stats> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const until = (state?.newest ?? undefined) as Signature | undefined;
  const before = state?.scan?.before as Signature | undefined;
  const sigs = await rpc.getSignaturesForAddress(address(feeWallet), { limit: MAX_TX, until, before }).send({ abortSignal: signal });
  // A few at a time: RPC plans cap requests per second, and 30 at once draws a 429.
  const ok = sigs.filter((s) => s.err === null);
  const txs = [];
  for (let i = 0; i < ok.length; i += CONCURRENCY) {
    txs.push(
      ...(await Promise.all(
        ok
          .slice(i, i + CONCURRENCY)
          .map((s) => rpc.getTransaction(s.signature, { encoding: 'json', maxSupportedTransactionVersion: 0 }).send({ abortSignal: signal })),
      )),
    );
  }
  let lamports = BigInt(state?.lamports ?? '0');
  let claims = state?.claims ?? 0;
  for (const tx of txs) {
    if (!tx) throw new Error('transaction not found');
    const gross = claimGross(tx, feeWallet);
    if (gross !== null) {
      lamports += gross;
      claims++;
    }
  }
  const head = state?.scan?.head ?? sigs[0]?.signature ?? null;
  const done = sigs.length < MAX_TX;
  return {
    lamports: lamports.toString(),
    claims,
    newest: done ? (head ?? state?.newest ?? null) : (state?.newest ?? null),
    scan: done || !head ? null : { head, before: sigs[sigs.length - 1].signature },
    updatedAt: new Date(now).toISOString(),
    solUsd: (await solUsd(AbortSignal.timeout(5_000))) ?? state?.solUsd ?? 0,
  };
}

const ERROR_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function answer(stats: Stats): Response {
  const sol = Number(BigInt(stats.lamports)) / 1e9;
  return Response.json(
    { lamports: stats.lamports, sol, usd: sol * stats.solUsd, claims: stats.claims, updatedAt: stats.updatedAt },
    { headers: { 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' } },
  );
}

type Env = { kv?: Kv; rpcUrl?: string; feeWallet?: string };

/** Answers GET /api/stats from KV, refreshing it from the chain when it is more than 5 minutes old. */
export async function handleStats(env: Env, waitUntil: (task: Promise<unknown>) => void, now = Date.now()): Promise<Response> {
  const unavailable = () => Response.json({ error: 'Stats are unavailable.' }, { status: 503, headers: ERROR_HEADERS });
  const { kv, rpcUrl, feeWallet } = env;
  if (!kv || !rpcUrl || !feeWallet) {
    console.error('stats: KV, RPC_URL or FEE_WALLET is not set');
    return unavailable();
  }
  let stored: Stats | null = null;
  let attempted = 0;
  try {
    stored = JSON.parse((await kv.get(KEY)) ?? 'null') as Stats | null;
    attempted = Number((await kv.get(ATTEMPT_KEY)) ?? 0);
  } catch {
    console.error('stats: KV read failed');
  }
  // One refresh per STALE_MS, failed ones included, however many visitors arrive meanwhile.
  if (now - Math.max(attempted, stored ? Date.parse(stored.updatedAt) : 0) < STALE_MS) {
    return stored ? answer(stored) : unavailable();
  }
  try {
    await kv.put(ATTEMPT_KEY, String(now));
  } catch {
    console.error('stats: KV write failed');
    return stored ? answer(stored) : unavailable();
  }

  const update = refresh(createSolanaRpc(rpcUrl), feeWallet, stored, now).then(async (next) => {
    await kv.put(KEY, JSON.stringify(next));
    return next;
  });
  // Errors can carry the upstream URL; log only that the refresh failed.
  const failed = () => console.error('stats: refresh failed');
  if (stored) {
    waitUntil(update.catch(failed));
    return answer(stored);
  }
  try {
    return answer(await update);
  } catch {
    failed();
    return unavailable();
  }
}
