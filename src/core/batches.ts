import {
  appendTransactionMessageInstructions,
  assertIsTransactionMessageWithinSizeLimit,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getTransactionEncoder,
  isTransactionMessageWithinSizeLimit,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit';
import { COMPUTE_BUDGET_PROGRAM_ADDRESS, getSetComputeUnitLimitInstruction } from '@solana-program/compute-budget';
import { SYSTEM_PROGRAM_ADDRESS, getTransferSolInstruction } from '@solana-program/system';
import * as token from '@solana-program/token';
import * as token2022 from '@solana-program/token-2022';
import { NETWORK_FEE } from './fee.ts';
import type { ReclaimBatch, ReclaimItem, ScanResult } from './types.ts';

/** Every program a batch calls. The landing lists them under "What you sign"; batches.test.ts checks the list. */
export const PROGRAMS = {
  token: token.TOKEN_PROGRAM_ADDRESS,
  token2022: token2022.TOKEN_2022_PROGRAM_ADDRESS,
  associatedToken: token.ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  system: SYSTEM_PROGRAM_ADDRESS,
  computeBudget: COMPUTE_BUDGET_PROGRAM_ADDRESS,
} as const;

export interface LatestBlockhash {
  blockhash: Blockhash;
  lastValidBlockHeight: bigint;
}

// Compute unit limit per instruction. Measured on mainnet on 2026-12-09 with scripts/check-mainnet.ts:
// SPL Token close 120 and excess 270, Token-2022 close 1466-1898 and excess 1523-1631 (it grows with the
// account's extensions), rewrap 13,767 for SPL Token and about 18,600 for Token-2022 (creating the associated
// token account is most of it), SetComputeUnitLimit plus the fee transfer 300. Rounded up with headroom: a limit
// that is too low fails preflight, and one that is too high lowers the transaction's priority.
const CU = {
  base: 500,
  'spl-token': { close: 300, excess: 500, rewrap: 18_000 },
  'token-2022': { close: 3_000, excess: 3_000, rewrap: 25_000 },
};

export function computeUnits(items: ReclaimItem[]): number {
  return items.reduce((sum, item) => sum + CU[item.program][item.kind], CU.base);
}

export function reclaimInstructions(item: ReclaimItem, owner: TransactionSigner): Instruction[] {
  const lib = item.program === 'spl-token' ? token : token2022;
  const close = lib.getCloseAccountInstruction({ account: item.account, destination: owner.address, owner });
  if (item.kind === 'close') return [close];
  if (item.kind === 'excess')
    return [lib.getWithdrawExcessLamportsInstruction({ source: item.account, destination: owner.address, authority: owner })];
  // Rewrap: unwrap everything to the owner, recreate the associated token account at the current
  // deposit, and wrap the same balance back. The runtime accepts a close and a recreate of one address
  // in one transaction.
  const tokenProgram = item.program === 'spl-token' ? token.TOKEN_PROGRAM_ADDRESS : token2022.TOKEN_2022_PROGRAM_ADDRESS;
  return [
    close,
    lib.getCreateAssociatedTokenIdempotentInstruction({ payer: owner, ata: item.account, owner: owner.address, mint: item.mint, tokenProgram }),
    getTransferSolInstruction({ source: owner, destination: item.account, amount: item.wrapped! }),
    lib.getSyncNativeInstruction({ account: item.account }),
  ];
}

function buildMessage(
  owner: TransactionSigner,
  payer: TransactionSigner,
  feeWallet: Address,
  latest: LatestBlockhash,
  items: ReclaimItem[],
  fee: bigint,
) {
  const instructions = [
    getSetComputeUnitLimitInstruction({ units: computeUnits(items) }),
    ...items.flatMap((item) => reclaimInstructions(item, owner)),
    // Last, so the fee is paid out of the lamports the batch has just returned to the owner.
    getTransferSolInstruction({ source: owner, destination: feeWallet, amount: fee }),
  ];
  return pipe(
    createTransactionMessage({ version: 'legacy' }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
}

/** Splits the session fee over batches by their share of the gross, so the parts sum exactly to the total. */
export function splitFee(fee: bigint, batchGross: bigint[]): bigint[] {
  const gross = batchGross.reduce((a, b) => a + b, 0n);
  if (gross === 0n) return batchGross.map(() => 0n);
  let cumulative = 0n;
  let charged = 0n;
  return batchGross.map((g) => {
    cumulative += g;
    const due = (fee * cumulative) / gross;
    const part = due - charged;
    charged = due;
    return part;
  });
}

/**
 * Packs the scan's items into as few legacy transactions as fit the size limit. Leftover's payer is the fee payer
 * and signs after the owner; each transaction's fee is its share of the session fee plus NETWORK_FEE.
 */
export function buildBatches(scan: ScanResult, feeWallet: Address, payer: Address, latest: LatestBlockhash): ReclaimBatch[] {
  const owner = createNoopSigner(scan.owner);
  const feePayer = createNoopSigner(payer);
  const groups: ReclaimItem[][] = [];
  let current: ReclaimItem[] = [];
  for (const item of scan.items) {
    // Sized with a nonzero fee so the transfer instruction is always counted.
    if (current.length > 0 && !isTransactionMessageWithinSizeLimit(buildMessage(owner, feePayer, feeWallet, latest, [...current, item], NETWORK_FEE))) {
      groups.push(current);
      current = [];
    }
    current.push(item);
  }
  if (current.length > 0) groups.push(current);

  const fees = splitFee(
    scan.fee,
    groups.map((g) => g.reduce((sum, item) => sum + item.lamports, 0n)),
  ).map((share) => share + NETWORK_FEE);
  const encoder = getTransactionEncoder();
  return groups.map((items, i) => {
    const message = buildMessage(owner, feePayer, feeWallet, latest, items, fees[i]);
    assertIsTransactionMessageWithinSizeLimit(message);
    return {
      items,
      fee: fees[i],
      transaction: new Uint8Array(encoder.encode(compileTransaction(message))),
      lastValidBlockHeight: latest.lastValidBlockHeight,
    };
  });
}
