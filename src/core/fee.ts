// 0.999% of what is reclaimed, with no cap.
export const FEE_NUM = 999n;
export const FEE_DEN = 100_000n;
// The network fee for one signature. Anything smaller is not worth reclaiming: alone in the last batch it
// would cost the user more than it returns.
export const MIN_RECLAIM = 5_000n;

export function sessionFee(gross: bigint): bigint {
  // Floor, so rounding favors the user.
  return (gross * FEE_NUM) / FEE_DEN;
}
