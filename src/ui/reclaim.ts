// The UI's only door to the reclaim core and the network. Everything the screens need goes through here.
import { address, createSolanaRpc, type Address, type Signature, type SolanaError } from '@solana/kit';
import * as core from '../core/index.ts';
import type { BatchOutcome, ReclaimBatch, ScanResult } from '../core/index.ts';
import * as mock from './dev/mock.ts';

export { PROGRAMS } from '../core/index.ts';
export type { BatchOutcome, ReclaimBatch, ReclaimItem, ScanResult, SkippedAccount, SkipReason } from '../core/index.ts';

export interface Reclaimer {
  /** Where the fee goes; null when the build has no fee wallet configured. */
  feeWallet: Address | null;
  scan(owner: Address): Promise<ScanResult>;
  /** The wallet's SOL balance in lamports; it has to cover each transaction's network fee up front. */
  balance(owner: Address): Promise<bigint>;
  /** Builds fresh transactions for a scan, with a current blockhash. */
  prepare(result: ScanResult): Promise<ReclaimBatch[]>;
  /** Null if the batch would succeed now; otherwise why it would fail. Run before the wallet is asked to sign. */
  simulate(batch: ReclaimBatch): Promise<SolanaError | null>;
  send(signedTransaction: Uint8Array): Promise<Signature>;
  confirm(signature: Signature, lastValidBlockHeight: bigint): Promise<BatchOutcome>;
}

function live(): Reclaimer {
  const rpc = createSolanaRpc(new URL('/api/rpc', location.origin).href);
  const configured = import.meta.env.VITE_FEE_WALLET as string | undefined;
  const feeWallet = configured ? address(configured) : null;
  return {
    feeWallet,
    scan: (owner) => core.scan(rpc, owner),
    balance: async (owner) => (await rpc.getBalance(owner, { commitment: 'confirmed' }).send()).value,
    async prepare(result) {
      if (!feeWallet) throw new Error('This build has no fee wallet configured (VITE_FEE_WALLET).');
      const { value } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
      return core.buildBatches(result, feeWallet, value);
    },
    simulate: (batch) => core.simulateBatch(rpc, batch),
    send: (bytes) => core.sendBatch(rpc, bytes),
    confirm: (signature, height) => core.confirmBatch(rpc, signature, height),
  };
}

// The mock only exists in dev builds with ?mock=<scenario>; production always gets the live core.
export const reclaimer: Reclaimer = import.meta.env.DEV && mock.scenario ? mock.reclaimer : live();
