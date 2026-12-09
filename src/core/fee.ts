export const FEE_BPS = 50n;
export const FEE_CAP = 10_000_000n;
// The network fee for one signature. Anything smaller is not worth reclaiming: alone in the last batch it
// would cost the user more than it returns.
export const MIN_RECLAIM = 5_000n;

export function sessionFee(gross: bigint): bigint {
  // Floor, so rounding favors the user.
  const fee = (gross * FEE_BPS) / 10_000n;
  return fee < FEE_CAP ? fee : FEE_CAP;
}
