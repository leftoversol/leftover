import {
  isSolanaError,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT,
  type Signature,
} from '@solana/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmBatch, simulateBatch } from './send.ts';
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
  } as unknown as Parameters<typeof confirmBatch>[0];
}

const SIG = 'sig' as Signature;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function run(polls: Poll[], lastValid = 100n) {
  const outcome = confirmBatch(rpcFrom(polls), SIG, lastValid);
  outcome.catch(() => {});
  await vi.runAllTimersAsync();
  return outcome;
}

describe('confirmBatch', () => {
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
});
