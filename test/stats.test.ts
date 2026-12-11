import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBase58Decoder, getU64Encoder } from '@solana/kit';
import { claimGross, handleStats, refresh, type ClaimTx, type Kv, type Stats } from '../server/stats.ts';

// Shaped like getTransaction answers with encoding json; the addresses are placeholders.
const FEE = '11111111111111111111111111111112';
const SYSTEM = '11111111111111111111111111111111';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const COMPUTE = 'ComputeBudget111111111111111111111111111111';
const GUARD = 'Guard11111111111111111111111111111111111111';
const OLD = 2_039_280n;
const NOW = 754_475n;

const transfer = (lamports: bigint) => getBase58Decoder().decode(new Uint8Array([2, 0, 0, 0, ...getU64Encoder().encode(lamports)]));
type Ix = { program: string; accounts: string[]; data?: string };
type Account = { key: string; pre: bigint; post: bigint };

function tx(signers: number, accounts: Account[], ixs: Ix[], err: unknown = null): ClaimTx {
  const keys = accounts.map((a) => a.key);
  return {
    meta: { err, preBalances: accounts.map((a) => a.pre), postBalances: accounts.map((a) => a.post), loadedAddresses: { writable: [], readonly: [] } },
    transaction: {
      message: {
        header: { numRequiredSignatures: signers },
        accountKeys: keys,
        instructions: ixs.map((ix) => ({
          programIdIndex: keys.indexOf(ix.program),
          accounts: ix.accounts.map((k) => keys.indexOf(k)),
          data: ix.data ?? 'A',
        })),
      },
    },
  };
}
const program = (key: string): Account => ({ key, pre: 1n, post: 1n });

// An empty account closed (all of OLD back) and one with tokens trimmed to the current minimum.
function closeAndExcess(extra: Ix[] = []): ClaimTx {
  const gross = OLD + (OLD - NOW);
  const fee = (gross * 999n) / 100_000n;
  return tx(
    1,
    [
      { key: 'owner', pre: 10_000_000n, post: 10_000_000n + gross - fee - 5000n },
      { key: FEE, pre: 5_000_000n, post: 5_000_000n + fee },
      { key: 'empty', pre: OLD, post: 0n },
      { key: 'holding', pre: OLD, post: NOW },
      program(COMPUTE),
      program(TOKEN),
      program(SYSTEM),
      ...extra.map((ix) => program(ix.program)),
    ],
    [
      { program: COMPUTE, accounts: [] },
      { program: TOKEN, accounts: ['empty', 'owner', 'owner'] },
      { program: TOKEN, accounts: ['holding', 'owner', 'owner'], data: 'j' },
      { program: SYSTEM, accounts: ['owner', FEE], data: transfer(fee) },
      ...extra,
    ],
  );
}

describe('claimGross', () => {
  it('counts what left the closed and trimmed accounts', () => {
    expect(claimGross(closeAndExcess(), FEE)).toBe(OLD + (OLD - NOW));
  });

  it('counts a rewrap as the old deposit minus the new one, not the wrapped balance', () => {
    const wrapped = 5_000_000_000n;
    const back = OLD - NOW;
    const fee = (back * 999n) / 100_000n;
    const rewrap = tx(
      1,
      [
        { key: 'owner', pre: 10_000_000n, post: 10_000_000n + back - fee - 5000n },
        { key: FEE, pre: 5_000_000n, post: 5_000_000n + fee },
        { key: 'wsol', pre: OLD + wrapped, post: NOW + wrapped },
        program(TOKEN_2022),
        program(SYSTEM),
      ],
      [
        { program: TOKEN_2022, accounts: ['wsol', 'owner', 'owner'] },
        { program: SYSTEM, accounts: ['owner', 'wsol'], data: transfer(wrapped) },
        { program: TOKEN_2022, accounts: ['wsol'], data: 'K' },
        { program: SYSTEM, accounts: ['owner', FEE], data: transfer(fee) },
      ],
    );
    expect(claimGross(rewrap, FEE)).toBe(back);
  });

  it('caps a claim at what its fee pays for, so the total costs 0.999% to inflate', () => {
    const fee = 10_000n;
    const inflated = tx(
      1,
      [
        { key: 'owner', pre: 10_000_000n, post: 1_000_000_000_000n },
        { key: FEE, pre: 0n, post: fee },
        { key: 'wsol', pre: 1_000_000_000_000n, post: 0n },
        program(TOKEN),
        program(SYSTEM),
      ],
      [
        { program: TOKEN, accounts: ['wsol', 'owner', 'owner'] },
        { program: SYSTEM, accounts: ['owner', FEE], data: transfer(fee) },
      ],
    );
    expect(claimGross(inflated, FEE)).toBe(((fee + 1n) * 100_000n - 1n) / 999n);
  });

  it('never counts less than zero, and ignores a fee sent from an account that did not sign', () => {
    const drain = tx(
      1,
      [
        { key: 'owner', pre: 10_000_000n, post: 9_000_000n },
        { key: FEE, pre: 0n, post: 10_000n },
        { key: 'sink', pre: 0n, post: 5_000_000_000n },
        { key: 'other', pre: 5_000_000_000n, post: 0n },
        program(TOKEN),
        program(SYSTEM),
      ],
      [
        { program: TOKEN, accounts: ['sink', 'owner', 'owner'] },
        { program: SYSTEM, accounts: ['owner', FEE], data: transfer(10_000n) },
      ],
    );
    // The owner sends 5 SOL to a non-signer in the same transaction, so what left the non-signers is negative.
    drain.meta!.preBalances = [6_000_000_000n, 0n, 0n, 0n, 1n, 1n];
    drain.meta!.postBalances = [999_990_000n, 10_000n, 0n, 5_000_000_000n, 1n, 1n];
    expect(claimGross(drain, FEE)).toBe(0n);
    const unsigned = closeAndExcess();
    const fee = unsigned.transaction.message.instructions.at(-1)!;
    unsigned.transaction.message.instructions = [...unsigned.transaction.message.instructions.slice(0, -1), { ...fee, accounts: [2, 1] }];
    expect(claimGross(unsigned, FEE)).toBeNull();
  });

  it('skips a failed transaction', () => {
    const failed = closeAndExcess();
    failed.meta = { ...failed.meta!, err: { InstructionError: [1, { Custom: 0 }] } };
    expect(claimGross(failed, FEE)).toBeNull();
    expect(claimGross(null, FEE)).toBeNull();
  });

  it('skips a plain deposit into the fee wallet', () => {
    const deposit = tx(
      1,
      [{ key: 'someone', pre: 1_000_000_000n, post: 899_995_000n }, { key: FEE, pre: 0n, post: 100_000_000n }, program(SYSTEM)],
      [{ program: SYSTEM, accounts: ['someone', FEE], data: transfer(100_000_000n) }],
    );
    expect(claimGross(deposit, FEE)).toBeNull();
  });

  it('skips a token transaction that pays the fee wallet with something other than a transfer', () => {
    const claim = closeAndExcess();
    const ixs = claim.transaction.message.instructions;
    claim.transaction.message.instructions = [...ixs.slice(0, -1), { ...ixs[ixs.length - 1], data: 'A' }];
    expect(claimGross(claim, FEE)).toBeNull();
  });

  it('leaves out a sponsor that signs first and pays the network fee', () => {
    const gross = OLD;
    const fee = (gross * 999n) / 100_000n;
    const sponsored = tx(
      2,
      [
        { key: 'sponsor', pre: 50_000_000n, post: 49_990_000n },
        { key: 'owner', pre: 0n, post: gross - fee },
        { key: FEE, pre: 5_000_000n, post: 5_000_000n + fee },
        { key: 'empty', pre: OLD, post: 0n },
        program(TOKEN),
        program(SYSTEM),
      ],
      [
        { program: TOKEN, accounts: ['empty', 'owner', 'owner'] },
        { program: SYSTEM, accounts: ['owner', FEE], data: transfer(fee) },
      ],
    );
    expect(claimGross(sponsored, FEE)).toBe(gross);
  });

  it('still counts a claim when the wallet appended its own instruction after the fee', () => {
    expect(claimGross(closeAndExcess([{ program: GUARD, accounts: ['owner'] }]), FEE)).toBe(OLD + (OLD - NOW));
  });
});

// A fake fee wallet history, newest first, served the way getSignaturesForAddress pages it.
function chain(count: number) {
  const sigs = Array.from({ length: count }, (_, i) => ({ signature: `sig${count - 1 - i}`, err: null as unknown }));
  const calls = { signatures: 0, transactions: 0 };
  const rpc = {
    getSignaturesForAddress: (_: string, { limit, until, before }: { limit: number; until?: string; before?: string }) => ({
      send: async () => {
        calls.signatures++;
        let list = sigs;
        if (before) list = list.slice(list.findIndex((s) => s.signature === before) + 1);
        if (until) list = list.slice(0, list.findIndex((s) => s.signature === until));
        return list.slice(0, limit);
      },
    }),
    getTransaction: () => ({
      send: async () => {
        calls.transactions++;
        return closeAndExcess();
      },
    }),
  };
  return { rpc: rpc as never, calls, sigs };
}
const PER_CLAIM = OLD + (OLD - NOW);
const WALLET = FEE;

describe('refresh', () => {
  beforeEach(() => vi.stubGlobal('fetch', async () => Response.json({ solana: { usd: 100 } })));
  afterEach(() => vi.unstubAllGlobals());

  it('catches up a backlog of any size 30 at a time, then only reads what is new', async () => {
    const { rpc, calls, sigs } = chain(3500);
    let state = await refresh(rpc, WALLET, null, 0);
    expect(calls).toEqual({ signatures: 1, transactions: 30 });
    expect(state).toMatchObject({ lamports: String(30n * PER_CLAIM), claims: 30, newest: null, scan: { head: 'sig3499', before: 'sig3470' }, solUsd: 100 });
    while (state.scan) state = await refresh(rpc, WALLET, state, 0);
    expect(state).toMatchObject({ claims: 3500, newest: 'sig3499', scan: null, lamports: String(3500n * PER_CLAIM) });
    sigs.unshift({ signature: 'sig3500', err: null });
    expect(await refresh(rpc, WALLET, state, 0)).toMatchObject({ claims: 3501, newest: 'sig3500', scan: null });
  });

  it('gives the same answer to two refreshes from the same state', async () => {
    const { rpc } = chain(40);
    const start = await refresh(rpc, WALLET, null, 0);
    const [a, b] = await Promise.all([refresh(rpc, WALLET, start, 0), refresh(rpc, WALLET, start, 0)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ claims: 40, newest: 'sig39', lamports: String(40n * PER_CLAIM) });
    expect(await refresh(rpc, WALLET, a, 0)).toMatchObject({ claims: 40, newest: 'sig39' });
  });

  it('skips failed signatures without fetching them, and keeps the last price when the price fails', async () => {
    const { rpc, calls, sigs } = chain(3);
    sigs[0].err = { InstructionError: [0, 'x'] };
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    const next = await refresh(rpc, WALLET, { lamports: '0', claims: 0, newest: null, scan: null, updatedAt: '', solUsd: 42 }, 0);
    expect(calls.transactions).toBe(2);
    expect(next).toMatchObject({ claims: 2, newest: 'sig2', solUsd: 42 });
  });
});

describe('GET /api/stats', () => {
  const memory = (value?: Stats): Kv & { value?: string; store: Map<string, string> } => {
    const store = new Map<string, string>(value ? [['stats', JSON.stringify(value)]] : []);
    return {
      store,
      get value() {
        return store.get('stats');
      },
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, v: string) => void store.set(key, v),
    };
  };
  const env = (kv: Kv) => ({ kv, rpcUrl: 'https://rpc.example.invalid/?api-key=secret-key', feeWallet: WALLET });
  const stored: Stats = { lamports: '2500000000', claims: 7, newest: 'sig9', scan: null, updatedAt: new Date(0).toISOString(), solUsd: 80 };
  let errors: string[];
  beforeEach(() => {
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('answers a fresh total from KV without calling the network', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const res = await handleStats(env(memory(stored)), () => {}, 60_000);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect(await res.json()).toEqual({ lamports: '2500000000', sol: 2.5, usd: 200, claims: 7, updatedAt: stored.updatedAt });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers a stale total at once and refreshes it in the background', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 502 }));
    const tasks: Promise<unknown>[] = [];
    const kv = memory(stored);
    const res = await handleStats(env(kv), (task) => tasks.push(task), 10 * 60_000);
    expect(await res.json()).toMatchObject({ claims: 7 });
    expect(tasks).toHaveLength(1);
    await tasks[0];
    expect(kv.value).toBe(JSON.stringify(stored));
    expect(errors).toEqual(['stats: refresh failed']);
  });

  it('starts one refresh per 5 minutes, failed ones included, however many visitors arrive', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 502 }));
    vi.stubGlobal('fetch', fetch);
    const kv = memory(stored);
    const tasks: Promise<unknown>[] = [];
    await handleStats(env(kv), (task) => tasks.push(task), 10 * 60_000);
    await Promise.all(tasks);
    const calls = fetch.mock.calls.length;
    for (const minute of [10.1, 11, 14]) await handleStats(env(kv), (task) => tasks.push(task), minute * 60_000);
    expect(tasks).toHaveLength(1);
    expect(fetch.mock.calls.length).toBe(calls);
    await handleStats(env(kv), (task) => tasks.push(task), 15.1 * 60_000);
    expect(tasks).toHaveLength(2);
  });

  it('answers 503 when there is no total and the network fails, without echoing the upstream', async () => {
    vi.stubGlobal('fetch', async () => new Response('https://rpc.example.invalid/?api-key=secret-key', { status: 500 }));
    const res = await handleStats(env(memory()), () => {});
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain('secret-key');
    expect(errors.join('\n')).not.toContain('secret-key');
  });

  it('answers 503 when it is not configured', async () => {
    expect((await handleStats({}, () => {})).status).toBe(503);
  });
});
