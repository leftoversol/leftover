import type { ReclaimBatch } from './types.ts';

// 0.999% of what is reclaimed, with no cap.
export const FEE_NUM = 999n;
export const FEE_DEN = 100_000n;
/** What Leftover's payer spends on each transaction and adds to its fee: two signatures (payer and owner) at
 *  5,000 lamports each. The batches set no compute unit price, so there is no priority fee. */
export const NETWORK_FEE = 10_000n;
// Anything smaller is not worth reclaiming: alone in the last batch it would cost the user more than it returns.
export const MIN_RECLAIM = NETWORK_FEE;

export function sessionFee(gross: bigint): bigint {
  // Floor, so rounding favors the user.
  return (gross * FEE_NUM) / FEE_DEN;
}

/**
 * How many lamports the owner's wallet would be short of `rentMinimum` (the rent-exempt minimum for a 0-byte
 * account) after some batch lands; 0n when it never is. The batches are sent together and can land in any order,
 * and some may not land, so each one is checked after the worst set of others: every batch that takes more than it
 * returns. A rewrap moves SOL out and back within its own transaction, so only each batch's net counts.
 */
export function rentShortfall(balance: bigint, batches: ReclaimBatch[], rentMinimum: bigint): bigint {
  const nets = batches.map((batch) => batch.items.reduce((sum, item) => sum + item.lamports, 0n) - batch.fee);
  const floor = nets.reduce((sum, net) => (net < 0n ? sum + net : sum), balance);
  let short = 0n;
  for (const net of nets) {
    const after = floor + (net > 0n ? net : 0n);
    if (rentMinimum - after > short) short = rentMinimum - after;
  }
  return short;
}
