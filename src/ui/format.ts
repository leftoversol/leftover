const LAMPORTS_PER_SOL = 1_000_000_000n;
const grouped = new Intl.NumberFormat('en-US');

/** Lamports as SOL with a fixed number of decimals, rounded down so an amount is never overstated. */
export function sol(lamports: bigint, decimals = 6): string {
  const whole = lamports / LAMPORTS_PER_SOL;
  const fraction = (lamports % LAMPORTS_PER_SOL).toString().padStart(9, '0').slice(0, decimals);
  return decimals > 0 ? `${grouped.format(whole)}.${fraction}` : grouped.format(whole);
}

export function lamports(value: bigint): string {
  return grouped.format(value);
}

/** First and last four characters of an address or signature. */
export function short(value: string): string {
  return value.length > 10 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

export function count(n: number, one: string, many: string): string {
  return `${grouped.format(n)} ${n === 1 ? one : many}`;
}
