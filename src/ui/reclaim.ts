// The UI's only door to the reclaim core and the network. Everything the screens need goes through here.
import { address, createSolanaRpc, type Address, type Signature, type SolanaError } from '@solana/kit';
import * as core from '../core/index.ts';
import type { BatchOutcome, ReclaimBatch, ScanResult } from '../core/index.ts';
import * as mock from './dev/mock.ts';

export { PROGRAMS, NETWORK_FEE, rentShortfall } from '../core/index.ts';
export type { BatchOutcome, ReclaimBatch, ReclaimItem, ScanResult, SkippedAccount, SkipReason } from '../core/index.ts';

export interface Reclaimer {
  /** Where the fee goes; null when the build has no fee wallet configured. */
  feeWallet: Address | null;
  /** Leftover's payer, the fee payer of every transaction; null when the build has none configured. */
  payer: Address | null;
  scan(owner: Address): Promise<ScanResult>;
  /** The wallet's SOL balance in lamports. */
  balance(owner: Address): Promise<bigint>;
  /** The rent-exempt minimum for a 0-byte account: the wallet has to end every transaction with at least this. */
  rentMinimum(): Promise<bigint>;
  /** Builds fresh transactions for a scan, with a current blockhash and Leftover's payer as fee payer. */
  prepare(result: ScanResult): Promise<ReclaimBatch[]>;
  /** Null if the batch would succeed now; otherwise why it would fail. Run before the wallet is asked to sign. */
  simulate(batch: ReclaimBatch): Promise<SolanaError | null>;
  /** Hands the wallet-signed bytes to /api/sponsor, which signs as fee payer and sends them. */
  send(signedTransaction: Uint8Array): Promise<Signature>;
  confirm(signature: Signature, lastValidBlockHeight: bigint): Promise<BatchOutcome>;
}

function live(): Reclaimer {
  const rpc = createSolanaRpc(new URL('/api/rpc', location.origin).href);
  const configured = import.meta.env.VITE_FEE_WALLET as string | undefined;
  const feeWallet = configured ? address(configured) : null;
  const configuredPayer = import.meta.env.VITE_PAYER_WALLET as string | undefined;
  const payer = configuredPayer ? address(configuredPayer) : null;
  return {
    feeWallet,
    payer,
    scan: (owner) => core.scan(rpc, owner),
    balance: async (owner) => (await rpc.getBalance(owner, { commitment: 'confirmed' }).send()).value,
    rentMinimum: () => rpc.getMinimumBalanceForRentExemption(0n, { commitment: 'confirmed' }).send(),
    async prepare(result) {
      if (!feeWallet) throw new Error('This build has no fee wallet configured (VITE_FEE_WALLET).');
      if (!payer) throw new Error('This build has no payer configured (VITE_PAYER_WALLET).');
      const { value } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
      return core.buildBatches(result, feeWallet, payer, value);
    },
    simulate: (batch) => core.simulateBatch(rpc, batch),
    send: (bytes) => core.sponsorBatch(new URL('/api/sponsor', location.origin).href, bytes),
    confirm: core.createConfirmer(rpc),
  };
}

// The mock only exists in dev builds with ?mock=<scenario>; production always gets the live core.
export const reclaimer: Reclaimer = import.meta.env.DEV && mock.scenario ? mock.reclaimer : live();
