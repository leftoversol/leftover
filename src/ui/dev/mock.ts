// Development-only stand-in for the core and the network, so every screen can be reached without a wallet
// or a chain. Pick a scenario with ?mock=<name>; production builds drop this module.
import type { Address, Signature } from '@solana/kit';
import type { BatchOutcome, ReclaimBatch, ReclaimItem, ScanResult, SkippedAccount, SkipReason } from '../../core/index.ts';
import type { Reclaimer } from '../reclaim.ts';

const SCENARIOS = [
  'ok', // 143 reclaimable accounts in several transactions, all land
  'small', // 3 accounts, one transaction
  'partial', // one transaction fails on chain, one expires
  'empty', // token accounts exist, none has anything to reclaim
  'none', // no token accounts at all
  'rpc', // the scan fails
  'scanning', // the scan never finishes
  'nowallet', // no wallet in the browser
  'reject-connect', // the wallet declines the connection
  'reject-sign', // the wallet declines to sign
  'lowbalance', // the wallet cannot pay the network fees
] as const;
type Scenario = (typeof SCENARIOS)[number];

// Behind the DEV check so a production build folds this to null and drops the module.
export const scenario: Scenario | null = import.meta.env.DEV ? pick(new URLSearchParams(location.search).get('mock')) : null;

function pick(param: string | null): Scenario | null {
  return SCENARIOS.find((s) => s === param) ?? (param === '' ? 'ok' : null);
}

const OLD_RENT = 2_039_280n;
const NEW_RENT = 754_534n;
const FEE_BPS = 50n;
const FEE_CAP = 10_000_000n;

let seed = 7;
function random(): number {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function fakeAddress(length = 44): Address {
  return Array.from({ length }, () => BASE58[Math.floor(random() * BASE58.length)]).join('') as Address;
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function result(owner: Address, closes: number, excesses: number, skips: SkipReason[], rewraps = 0): ScanResult {
  const items: ReclaimItem[] = [];
  for (let i = 0; i < closes + excesses; i++) {
    const close = i < closes;
    const program = random() < 0.15 ? 'token-2022' : 'spl-token';
    items.push({
      account: fakeAddress(),
      mint: fakeAddress(),
      program,
      kind: close ? 'close' : 'excess',
      lamports: close ? OLD_RENT : OLD_RENT - NEW_RENT,
    });
  }
  for (let i = 0; i < rewraps; i++) {
    items.push({
      account: fakeAddress(),
      mint: 'So11111111111111111111111111111111111111112' as Address,
      program: 'spl-token',
      kind: 'rewrap',
      lamports: OLD_RENT - NEW_RENT,
      wrapped: 1_500_000_000n,
    });
  }
  const skipped: SkippedAccount[] = skips.map((reason) => ({
    account: fakeAddress(),
    mint: fakeAddress(),
    program: reason === 'withheld-fees' || reason === 'confidential-balance' ? 'token-2022' : 'spl-token',
    reason,
  }));
  const gross = items.reduce((sum, item) => sum + item.lamports, 0n);
  const fee = [(gross * FEE_BPS) / 10_000n, FEE_CAP].reduce((a, b) => (a < b ? a : b));
  return { owner, items, skipped, gross, fee, net: gross - fee };
}

const SKIPS: SkipReason[] = [
  'frozen',
  'withheld-fees',
  'wrapped-sol',
  'delegated',
  'not-owner-closable',
  'nothing-to-reclaim',
  'nothing-to-reclaim',
  'nothing-to-reclaim',
  'confidential-balance',
  'unsupported',
];

let signatureOutcomes = new Map<Signature, BatchOutcome>();
let sent = 0;

export const reclaimer: Reclaimer = {
  feeWallet: 'LeftoverFee11111111111111111111111111111111' as Address,
  async scan(owner) {
    seed = 7;
    await wait(scenario === 'scanning' ? 1e9 : 1400);
    if (scenario === 'rpc') throw new Error('fetch failed: 503 Service Unavailable');
    if (scenario === 'none') return result(owner, 0, 0, []);
    if (scenario === 'empty') return result(owner, 0, 0, ['nothing-to-reclaim', 'nothing-to-reclaim', 'frozen']);
    if (scenario === 'small') return result(owner, 1, 2, ['nothing-to-reclaim']);
    return result(owner, 57, 86, SKIPS, 2);
  },
  async balance() {
    return scenario === 'lowbalance' ? 12_000n : 48_210_000n;
  },
  async prepare(scan) {
    await wait(300);
    const size = 26;
    const batches: ReclaimBatch[] = [];
    for (let i = 0; i < scan.items.length; i += size) {
      const items = scan.items.slice(i, i + size);
      const gross = items.reduce((sum, item) => sum + item.lamports, 0n);
      batches.push({ items, fee: (scan.fee * gross) / scan.gross, transaction: new Uint8Array([i]), lastValidBlockHeight: 1n });
    }
    // Rounding leftovers go to the last batch so the fees add up to the session fee.
    const spread = batches.reduce((sum, b) => sum + b.fee, 0n);
    if (batches.length) batches[batches.length - 1].fee += scan.fee - spread;
    sent = 0;
    signatureOutcomes = new Map();
    return batches;
  },
  async send() {
    const index = sent++;
    await wait(250 + index * 180);
    const signature = fakeAddress(88) as string as Signature;
    const outcome: BatchOutcome =
      scenario === 'partial' && index === 2
        ? { status: 'failed', err: { InstructionError: [3n, { Custom: 11n }] } }
        : scenario === 'partial' && index === 4
          ? { status: 'expired' }
          : { status: 'confirmed' };
    signatureOutcomes.set(signature, outcome);
    return signature;
  },
  async confirm(signature) {
    await wait(900 + random() * 1600);
    return signatureOutcomes.get(signature) ?? { status: 'confirmed' };
  },
};
