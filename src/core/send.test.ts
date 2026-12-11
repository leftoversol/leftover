import {
  isSolanaError,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT,
  type Signature,
} from '@solana/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConfirmer, simulateBatch, sponsorBatch } from './send.ts';
import type { ReclaimBatch } from './types.ts';

describe('simulateBatch', () => {
  const batch = { transaction: new Uint8Array([1, 2, 3]) } as ReclaimBatch;
  // A fake RPC that records the call and answers with one simulation result.
  function rpcAnswering(value: unknown) {
    const calls: unknown[][] = [];
    const rpc = {
      simulateTransaction: (...args: unknown[]) => (calls.push(args), { send: async () => ({ context: { slot: 1n }, value }) }),
    } as unknown as Parameters<typeof simulateBatch>[0];
    return { rpc, calls };
  }

  it('sends the unsigned bytes as base64, without a signature check or a blockhash swap', async () => {
    const { rpc, calls } = rpcAnswering({ err: null, logs: [] });
    expect(await simulateBatch(rpc, batch)).toBeNull();
    expect(calls).toEqual([
      ['AQID', { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' }],
    ]);
  });

  it('returns a failure shaped like a rejected preflight, with the cause and the logs', async () => {
    const logs = ['Program 11111111111111111111111111111111 success'];
    const { rpc } = rpcAnswering({ err: { InsufficientFundsForRent: { account_index: 7n } }, logs, unitsConsumed: 3150n });
    const error = await simulateBatch(rpc, batch);
    if (!isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) throw new Error('not a preflight error');
    expect(error.context).toMatchObject({ logs, unitsConsumed: 3150n });
    if (!isSolanaError(error.cause, SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT)) throw new Error('wrong cause');
    expect(error.cause.context).toMatchObject({ accountIndex: 7 });
  });
});

type Status = { err: unknown; confirmationStatus: string } | null;
type Poll = { height: bigint; status: Status } | Error;

// A fake RPC that answers one poll (a block height read and a status read) per entry.
function rpcFrom(polls: Poll[]) {
  let i = 0;
  const next = () => polls[Math.min(i, polls.length - 1)];
  const answer = <T>(read: (p: Exclude<Poll, Error>) => T) => ({
    send: async () => {
      const p = next();
      if (p instanceof Error) {
        i++;
        throw p;
      }
      return read(p);
    },
  });
  return {
    getBlockHeight: () => answer((p) => p.height),
    getSignatureStatuses: () => answer((p) => (i++, { value: [p.status] })),
  } as unknown as Parameters<typeof createConfirmer>[0];
}

const SIG = 'sig' as Signature;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function run(polls: Poll[], lastValid = 100n) {
  const outcome = createConfirmer(rpcFrom(polls))(SIG, lastValid);
  outcome.catch(() => {});
  await vi.runAllTimersAsync();
  return outcome;
}

describe('createConfirmer', () => {
  it('waits through pending polls until confirmed', async () => {
    const outcome = await run([
      { height: 90n, status: null },
      { height: 91n, status: { err: null, confirmationStatus: 'processed' } },
      { height: 92n, status: { err: null, confirmationStatus: 'confirmed' } },
    ]);
    expect(outcome).toEqual({ status: 'confirmed' });
  });

  it('reports an on-chain failure', async () => {
    const err = { InstructionError: [1, 'Custom'] };
    expect(await run([{ height: 90n, status: { err, confirmationStatus: 'confirmed' } }])).toEqual({ status: 'failed', err });
  });

  it('reports expiry only once the height is past the limit', async () => {
    expect(await run([{ height: 100n, status: null }, { height: 101n, status: null }])).toEqual({ status: 'expired' });
    expect(
      await run([{ height: 100n, status: null }, { height: 101n, status: { err: null, confirmationStatus: 'confirmed' } }]),
    ).toEqual({ status: 'confirmed' });
  });

  it('prefers a landing over expiry in the same poll', async () => {
    expect(await run([{ height: 150n, status: { err: null, confirmationStatus: 'finalized' } }])).toEqual({ status: 'confirmed' });
  });

  it('rides out a few RPC errors, then gives up', async () => {
    const busy = new Error('429');
    expect(await run([busy, busy, busy, busy, { height: 90n, status: { err: null, confirmationStatus: 'confirmed' } }])).toEqual({
      status: 'confirmed',
    });
    await expect(run([busy, busy, busy, busy, busy])).rejects.toBe(busy);
  });

  it('watches every batch in flight with one status read per poll', async () => {
    const reads: string[][] = [];
    const landed = new Map<string, number>([['a', 1], ['b', 3]]);
    let poll = 0;
    const rpc = {
      getBlockHeight: () => ({ send: async () => BigInt(90 + poll) }),
      getSignatureStatuses: (sigs: string[]) => ({
        send: async () => {
          reads.push([...sigs]);
          poll++;
          return { value: sigs.map((s) => (poll >= (landed.get(s) ?? Infinity) ? { err: null, confirmationStatus: 'confirmed' } : null)) };
        },
      }),
    } as unknown as Parameters<typeof createConfirmer>[0];
    const confirm = createConfirmer(rpc);
    const outcomes = Promise.all([confirm('a' as Signature, 100n), confirm('b' as Signature, 100n), confirm('c' as Signature, 92n)]);
    await vi.runAllTimersAsync();
    expect(await outcomes).toEqual([{ status: 'confirmed' }, { status: 'confirmed' }, { status: 'expired' }]);
    expect(reads).toEqual([['a', 'b', 'c'], ['b', 'c'], ['b', 'c'], ['c']]);
  });
});

describe('sponsorBatch', () => {
  afterEach(() => vi.unstubAllGlobals());
  const SIG = '5'.repeat(88);

  it('posts the bytes as base64 and returns the signature', async () => {
    const fetch = vi.fn(async () => Response.json({ signature: SIG }));
    vi.stubGlobal('fetch', fetch);
    expect(await sponsorBatch('/api/sponsor', new Uint8Array([1, 2, 3]))).toBe(SIG);
    expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ transaction: 'AQID' });
  });

  it('returns the signature from a reply whose outcome is unknown, so the app can watch it', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'lost', signature: SIG }, { status: 504 }));
    expect(await sponsorBatch('/api/sponsor', new Uint8Array([1]))).toBe(SIG);
  });

  it('turns a transaction error into a preflight failure with it as the cause', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'fails', err: { InsufficientFundsForRent: { account_index: 1 } } }, { status: 422 }));
    const error = await sponsorBatch('/api/sponsor', new Uint8Array([1])).catch((e: unknown) => e);
    if (!isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) throw new Error('not a preflight error');
    expect(isSolanaError(error.cause, SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT)).toBe(true);
  });

  it('throws a plain error for a refusal and a transport error for a busy endpoint', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'no' }, { status: 403 }));
    const refused = await sponsorBatch('/api/sponsor', new Uint8Array([1])).catch((e: unknown) => e);
    expect(isSolanaError(refused)).toBe(false);
    expect(String(refused)).toContain('403');
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    const busy = await sponsorBatch('/api/sponsor', new Uint8Array([1])).catch((e: unknown) => e);
    if (!isSolanaError(busy, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) throw new Error('not a transport error');
    expect(busy.context.statusCode).toBe(429);
  });
});
