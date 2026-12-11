import {
  decompileTransactionMessage,
  getAddressDecoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Address,
  type Blockhash,
  type Instruction,
} from '@solana/kit';
import { COMPUTE_BUDGET_PROGRAM_ADDRESS, getSetComputeUnitLimitInstructionDataDecoder } from '@solana-program/compute-budget';
import { SYSTEM_PROGRAM_ADDRESS, getTransferSolInstructionDataDecoder } from '@solana-program/system';
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  CLOSE_ACCOUNT_DISCRIMINATOR,
  SYNC_NATIVE_DISCRIMINATOR,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token';
import { describe, expect, it } from 'vitest';
import { buildBatches, PROGRAMS, splitFee } from './batches.ts';
import { sessionFee } from './fee.ts';
import type { ReclaimItem, ScanResult, TokenProgram } from './types.ts';

const addr = (n: number): Address => {
  const bytes = new Uint8Array(32);
  new DataView(bytes.buffer).setUint32(0, n + 1);
  return getAddressDecoder().decode(bytes);
};
const OWNER = addr(1_000_000);
const FEE_WALLET = addr(1_000_001);
const LATEST = { blockhash: addr(1_000_002) as string as Blockhash, lastValidBlockHeight: 100n };

function scanOf(count: number, lamports: bigint, program: (i: number) => TokenProgram = () => 'spl-token'): ScanResult {
  const items: ReclaimItem[] = Array.from({ length: count }, (_, i) => ({
    account: addr(i),
    mint: addr(500_000 + i),
    program: program(i),
    kind: i % 2 ? 'excess' : 'close',
    lamports,
  }));
  const gross = items.reduce((s, i) => s + i.lamports, 0n);
  const fee = sessionFee(gross);
  return { owner: OWNER, items, skipped: [], gross, fee, net: gross - fee };
}

function decode(wire: Uint8Array) {
  const { messageBytes } = getTransactionDecoder().decode(wire);
  const message = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(messageBytes));
  return { instructions: message.instructions as readonly Instruction[] };
}

function feeTransfer(wire: Uint8Array) {
  const last = decode(wire).instructions.at(-1)!;
  if (last.programAddress !== SYSTEM_PROGRAM_ADDRESS) return null;
  return { to: last.accounts![1].address, amount: getTransferSolInstructionDataDecoder().decode(last.data!).amount };
}

describe('splitFee', () => {
  it('sums exactly to the fee and stays proportional', () => {
    const grosses = [7n, 13n, 1_000_003n, 999_999_999n, 1n];
    const fee = 10_000_000n;
    const parts = splitFee(fee, grosses);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(fee);
    const total = grosses.reduce((a, b) => a + b, 0n);
    parts.forEach((p, i) => {
      const exact = (fee * grosses[i]) / total;
      expect(p >= exact - 1n && p <= exact + 1n).toBe(true);
    });
  });

  it('charges nothing when there is nothing', () => {
    expect(splitFee(0n, [0n, 0n])).toEqual([0n, 0n]);
  });
});

describe('buildBatches', () => {
  it('fits 24 single-program items in one transaction, 25 need two', () => {
    const full = buildBatches(scanOf(24, 2_039_280n), FEE_WALLET, LATEST);
    expect(full.map((b) => b.items.length)).toEqual([24]);
    expect(full[0].transaction.length).toBeLessThanOrEqual(1232);
    expect(full[0].transaction.length).toBeGreaterThan(1232 - 39);
    expect(buildBatches(scanOf(25, 2_039_280n), FEE_WALLET, LATEST).map((b) => b.items.length)).toEqual([24, 1]);
  });

  it('fits 23 items when both token programs are in the transaction', () => {
    const mixed = buildBatches(scanOf(46, 2_039_280n, (i) => (i % 3 ? 'spl-token' : 'token-2022')), FEE_WALLET, LATEST);
    expect(mixed.map((b) => b.items.length)).toEqual([23, 23]);
    for (const b of mixed) expect(b.transaction.length).toBeLessThanOrEqual(1232);
  });

  it('puts each batch fee in its transaction and the fees sum to the session fee', () => {
    const scan = scanOf(100, 2_039_280n);
    const batches = buildBatches(scan, FEE_WALLET, LATEST);
    expect(batches.length).toBe(5);
    expect(batches.flatMap((b) => b.items)).toEqual(scan.items);
    expect(batches.reduce((s, b) => s + b.fee, 0n)).toBe(scan.fee);
    for (const b of batches) {
      expect(feeTransfer(b.transaction)).toEqual({ to: FEE_WALLET, amount: b.fee });
      expect(b.lastValidBlockHeight).toBe(100n);
    }
  });

  it('splits a large fee exactly across batches', () => {
    const scan = scanOf(1_000, 3_000_000n); // gross 3 SOL, fee 0.02997 SOL
    expect(scan.fee).toBe(29_970_000n);
    const batches = buildBatches(scan, FEE_WALLET, LATEST);
    expect(batches.reduce((s, b) => s + b.fee, 0n)).toBe(29_970_000n);
  });

  it('leaves the transfer out of a batch whose fee rounds to zero', () => {
    const [batch] = buildBatches(scanOf(1, 100n), FEE_WALLET, LATEST);
    expect(batch.fee).toBe(0n);
    expect(feeTransfer(batch.transaction)).toBeNull();
  });
});

describe('rewrap', () => {
  const WSOL_MINT = 'So11111111111111111111111111111111111111112' as Address;
  const rewrapItem: ReclaimItem = {
    account: addr(7),
    mint: WSOL_MINT,
    program: 'spl-token',
    kind: 'rewrap',
    lamports: 1_284_805n,
    wrapped: 9_078_776n,
  };
  const scanWith = (items: ReclaimItem[]): ScanResult => {
    const gross = items.reduce((s, i) => s + i.lamports, 0n);
    return { owner: OWNER, items, skipped: [], gross, fee: sessionFee(gross), net: gross - sessionFee(gross) };
  };

  it('closes, recreates, refills and syncs the account, then pays the fee', () => {
    const [batch] = buildBatches(scanWith([rewrapItem]), FEE_WALLET, LATEST);
    const ixs = decode(batch.transaction).instructions;
    expect(ixs.map((ix) => ix.programAddress)).toEqual([
      COMPUTE_BUDGET_PROGRAM_ADDRESS,
      TOKEN_PROGRAM_ADDRESS,
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      SYSTEM_PROGRAM_ADDRESS,
      TOKEN_PROGRAM_ADDRESS,
      SYSTEM_PROGRAM_ADDRESS,
    ]);
    const [, close, create, refill, sync] = ixs;
    expect(close.data![0]).toBe(CLOSE_ACCOUNT_DISCRIMINATOR);
    expect(close.accounts!.map((a) => a.address)).toEqual([rewrapItem.account, OWNER, OWNER]);
    // CreateIdempotent: payer, ata, wallet, mint, system program, token program.
    expect(create.data![0]).toBe(1);
    expect(create.accounts!.map((a) => a.address)).toEqual([
      OWNER,
      rewrapItem.account,
      OWNER,
      WSOL_MINT,
      SYSTEM_PROGRAM_ADDRESS,
      TOKEN_PROGRAM_ADDRESS,
    ]);
    expect(refill.accounts!.map((a) => a.address)).toEqual([OWNER, rewrapItem.account]);
    expect(getTransferSolInstructionDataDecoder().decode(refill.data!).amount).toBe(rewrapItem.wrapped);
    expect(sync.data![0]).toBe(SYNC_NATIVE_DISCRIMINATOR);
    expect(sync.accounts![0].address).toBe(rewrapItem.account);
    // The fee is on the freed deposit only.
    expect(feeTransfer(batch.transaction)).toEqual({ to: FEE_WALLET, amount: sessionFee(rewrapItem.lamports) });
  });

  it('budgets the rewrap compute units', () => {
    const [batch] = buildBatches(scanWith([rewrapItem]), FEE_WALLET, LATEST);
    const limit = decode(batch.transaction).instructions[0];
    expect(getSetComputeUnitLimitInstructionDataDecoder().decode(limit.data!).units).toBe(500 + 18_000);
  });

  it('still packs within the size limit with a rewrap among many items', () => {
    const many = scanOf(40, 2_039_280n);
    const batches = buildBatches(scanWith([rewrapItem, ...many.items]), FEE_WALLET, LATEST);
    for (const b of batches) expect(b.transaction.length).toBeLessThanOrEqual(1232);
    expect(batches[0].items[0]).toBe(rewrapItem);
    expect(batches[0].items.length).toBeLessThan(24);
    expect(batches.flatMap((b) => b.items).length).toBe(41);
  });

  it('calls only the programs the landing lists, and every one of them', () => {
    const items = [
      rewrapItem,
      { ...rewrapItem, account: addr(8), program: 'token-2022' as const },
      ...scanOf(6, 2_039_280n, (i) => (i % 2 ? 'spl-token' : 'token-2022')).items,
    ];
    const called = buildBatches(scanWith(items), FEE_WALLET, LATEST).flatMap((b) =>
      decode(b.transaction).instructions.map((ix) => ix.programAddress),
    );
    expect(new Set(called)).toEqual(new Set(Object.values(PROGRAMS)));
  });
});
