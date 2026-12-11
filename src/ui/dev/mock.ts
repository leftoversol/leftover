// Development-only stand-in for the core and the network, so every screen can be reached without a wallet
// or a chain. Pick a scenario with ?mock=<name>; production builds drop this module.
import { getSolanaErrorFromJsonRpcError, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, SolanaError } from '@solana/kit';
import type { Address, Signature } from '@solana/kit';
import type { BatchOutcome, ReclaimBatch, ReclaimItem, ScanResult, SkippedAccount, SkipReason } from '../../core/index.ts';
import type { Reclaimer } from '../reclaim.ts';
import { NETWORK_FEE, sessionFee } from '../../core/fee.ts';

const SCENARIOS = [
  'ok', // 143 reclaimable accounts in several transactions, all land
  'small', // 3 accounts, one transaction
  'partial', // one transaction fails on chain, one expires
  'empty', // token accounts exist, none has anything to reclaim
  'none', // no token accounts at all
  'rpc', // the scan fails: the proxy answers HTTP 500
  'scanning', // the scan never finishes
  'nowallet', // no wallet in the browser
  'reject-connect', // the wallet declines the connection
  'reject-sign', // the wallet declines to sign
  'dust', // an empty wallet with so little to reclaim that it would end below the rent minimum
  'rent', // the network refuses transaction 2 in preflight: an account would fall below its rent minimum
  'changed', // the check before signing finds transaction 2 would fail: an account changed since the scan
] as const;
type Scenario = (typeof SCENARIOS)[number];

// Behind the DEV check so a production build folds this to null and drops the module.
export const scenario: Scenario | null = import.meta.env.DEV ? pick(new URLSearchParams(location.search).get('mock')) : null;

function pick(param: string | null): Scenario | null {
  return SCENARIOS.find((s) => s === param) ?? (param === '' ? 'ok' : null);
}

const OLD_RENT = 2_039_280n;
const NEW_RENT = 754_534n;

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

function result(owner: Address, closes: number, excesses: number, skips: SkipReason[], rewraps = 0, excess = OLD_RENT - NEW_RENT): ScanResult {
  const items: ReclaimItem[] = [];
  for (let i = 0; i < closes + excesses; i++) {
    const close = i < closes;
    const program = random() < 0.15 ? 'token-2022' : 'spl-token';
    items.push({
      account: fakeAddress(),
      mint: fakeAddress(),
      program,
      kind: close ? 'close' : 'excess',
      lamports: close ? OLD_RENT : excess,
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
  const fee = sessionFee(gross);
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
  payer: 'LeftoverPayer111111111111111111111111111111' as Address,
  async scan(owner) {
    seed = 7;
    await wait(scenario === 'scanning' ? 1e9 : 1400);
    if (scenario === 'rpc') {
      throw new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { headers: new Headers(), message: 'Internal Server Error', statusCode: 500 });
    }
    if (scenario === 'none') return result(owner, 0, 0, []);
    if (scenario === 'empty') return result(owner, 0, 0, ['nothing-to-reclaim', 'nothing-to-reclaim', 'frozen']);
    if (scenario === 'small') return result(owner, 1, 2, ['nothing-to-reclaim']);
    if (scenario === 'dust') return result(owner, 0, 3, ['nothing-to-reclaim'], 0, 60_000n);
    return result(owner, 57, 86, SKIPS, 2);
  },
  async balance() {
    return scenario === 'dust' ? 0n : 48_210_000n;
  },
  async rentMinimum() {
    return 890_880n;
  },
  async prepare(scan) {
    await wait(300);
    const size = 21;
    const batches: ReclaimBatch[] = [];
    for (let i = 0; i < scan.items.length; i += size) {
      const items = scan.items.slice(i, i + size);
      const gross = items.reduce((sum, item) => sum + item.lamports, 0n);
      batches.push({ items, fee: (scan.fee * gross) / scan.gross, transaction: new Uint8Array([i]), lastValidBlockHeight: 1n });
    }
    // Rounding leftovers go to the last batch so the shares add up to the session fee; then each adds the network fee.
    const spread = batches.reduce((sum, b) => sum + b.fee, 0n);
    if (batches.length) batches[batches.length - 1].fee += scan.fee - spread;
    for (const batch of batches) batch.fee += NETWORK_FEE;
    sent = 0;
    signatureOutcomes = new Map();
    return batches;
  },
  async simulate(batch) {
    await wait(400);
    // prepare() puts each batch's first item index in its bytes: 21 is the second batch.
    if (scenario !== 'changed' || batch.transaction[0] !== 21) return null;
    return getSolanaErrorFromJsonRpcError({
      code: -32002,
      message: 'Transaction simulation failed',
      data: { accounts: null, err: { InstructionError: [4, { Custom: 11 }] }, logs: ['Program log: Error: Non-native account can only be closed if its balance is zero'], returnData: null, unitsConsumed: 2_917n },
    });
  },
  async send() {
    const index = sent++;
    await wait(250 + index * 180);
    if (scenario === 'rent' && index === 1) {
      throw getSolanaErrorFromJsonRpcError({
        code: -32002,
        message: 'Transaction simulation failed',
        data: { accounts: null, err: { InsufficientFundsForRent: { account_index: 7 } }, logs: [], returnData: null, unitsConsumed: 3_150n },
      });
    }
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
