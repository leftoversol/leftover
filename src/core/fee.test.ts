import { describe, expect, it } from 'vitest';
import { rentShortfall } from './fee.ts';
import type { ReclaimBatch } from './types.ts';

const RENT = 890_880n;
const batch = (gross: bigint, fee: bigint) =>
  ({ items: [{ lamports: gross }], fee, transaction: new Uint8Array(), lastValidBlockHeight: 0n }) as unknown as ReclaimBatch;

describe('rentShortfall', () => {
  it('is zero when a batch leaves an empty wallet at or above the minimum', () => {
    expect(rentShortfall(0n, [batch(RENT + 10_000n, 10_000n)], RENT)).toBe(0n);
  });

  it('says how much the wallet would be short', () => {
    expect(rentShortfall(0n, [batch(300_000n, 13_000n)], RENT)).toBe(RENT - 287_000n);
    expect(rentShortfall(RENT - 287_000n, [batch(300_000n, 13_000n)], RENT)).toBe(0n);
  });

  it('checks every batch, not only the first: they are sent together and can land in any order', () => {
    // The first alone would be fine, but the second can land first and leave the wallet short.
    expect(rentShortfall(0n, [batch(5_000_000n, 60_000n), batch(400_000n, 14_000n)], RENT)).toBe(RENT - 386_000n);
  });

  it('counts a batch that takes more than it returns against every other one', () => {
    // A lone 5,000-lamport item: its fee (49 + 10,000) is more than it returns, so the balance does not only grow.
    const losing = batch(5_000n, 10_049n);
    expect(rentShortfall(0n, [batch(5_000_000n, 60_000n), losing], RENT)).toBe(RENT + 5_049n);
    expect(rentShortfall(RENT + 5_049n, [batch(5_000_000n, 60_000n), losing], RENT)).toBe(0n);
  });

  it('is zero with no batches', () => {
    expect(rentShortfall(0n, [], RENT)).toBe(0n);
  });
});
