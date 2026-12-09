import type { Signature } from '@solana/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmBatch } from './send.ts';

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
