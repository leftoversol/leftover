// Contract between the reclaim core (src/core) and the UI (src/ui).
// The core owns the implementation; the UI only imports these types and the functions in ./index.ts.
//
// Changes from the first draft:
// - ReclaimBatch.transaction is now the unsigned wire bytes (Uint8Array), which is what the wallet's
//   solana:signTransaction takes. Send the wallet's signedTransaction bytes with sponsorBatch().
// - ReclaimBatch.lastValidBlockHeight was added; confirmBatch() needs it to tell "expired" from "pending".
//   All batches from one buildBatches() call share one blockhash (about a minute of life), so send them all
//   before confirming any.
// - SkipReason gained 'confidential-balance' (Token-2022 confidential balance left, so close would fail)
//   and 'unsupported' (an account the core cannot decode).
// - ReclaimKind gained 'rewrap': a wrapped SOL account with a balance is closed and recreated at the same
//   address with the same balance, in one transaction, to free the part of its old rent deposit above the
//   current minimum. ReclaimItem.wrapped carries that balance (rewrap only). The fee is charged on
//   ReclaimItem.lamports, the freed rent, never on the wrapped balance.
// - SkipReason gained 'delegated' (a wrapped SOL account with a delegate: recreating it would drop the
//   delegation). 'wrapped-sol' now means wrapped SOL that cannot be recreated at its address (not the
//   owner's associated token account, or a Token-2022 one with extensions the new account would not have).
// - The proxy at /api/rpc allows only: getTokenAccountsByOwner, getMinimumBalanceForRentExemption,
//   getLatestBlockhash, getBlockHeight, getBalance, simulateTransaction, getSignatureStatuses,
//   each only with the params the app sends (server/rpc.ts).
// - Leftover pays the network fee: buildBatches() takes the payer's address and makes it the fee payer, and each
//   batch's fee includes NETWORK_FEE. The app never sends a transaction itself: sponsorBatch() hands the
//   wallet-signed bytes to /api/sponsor (server/sponsor.ts), which signs as fee payer and sends them.
import type { Address } from '@solana/kit';

export type TokenProgram = 'spl-token' | 'token-2022';

/** close: an empty account, CloseAccount returns all its lamports.
 *  excess: an account that holds tokens, WithdrawExcessLamports returns what sits above the rent-exempt minimum.
 *  rewrap: a wrapped SOL account with a balance is closed and recreated with the same balance and the current,
 *  lower deposit; the difference returns to the owner. */
export type ReclaimKind = 'close' | 'excess' | 'rewrap';

export interface ReclaimItem {
  account: Address;
  mint: Address;
  program: TokenProgram;
  kind: ReclaimKind;
  /** Lamports this item returns to the owner before the fee. */
  lamports: bigint;
  /** rewrap only: the wrapped SOL balance, in lamports, put back into the recreated account. */
  wrapped?: bigint;
}

export type SkipReason =
  | 'frozen'
  | 'withheld-fees'
  | 'confidential-balance'
  | 'wrapped-sol'
  | 'delegated'
  | 'not-owner-closable'
  | 'nothing-to-reclaim'
  | 'unsupported';

export interface SkippedAccount {
  account: Address;
  mint: Address;
  program: TokenProgram;
  reason: SkipReason;
}

export interface ScanResult {
  owner: Address;
  items: ReclaimItem[];
  skipped: SkippedAccount[];
  /** Sum of items' lamports. */
  gross: bigint;
  /** 0.999% of gross, rounded down, with no cap. */
  fee: bigint;
  /** gross - fee, before the network fee each batch's fee adds (ReclaimBatch.fee). */
  net: bigint;
}

export interface ReclaimBatch {
  items: ReclaimItem[];
  /** This batch's share of the session fee plus NETWORK_FEE, the network fee Leftover's payer spends on it.
   *  The batches' fees sum to ScanResult.fee plus NETWORK_FEE per batch. */
  fee: bigint;
  /** Unsigned legacy transaction in wire format, ready for the wallet's signTransaction. */
  transaction: Uint8Array;
  /** The transaction is dead once the chain passes this block height. */
  lastValidBlockHeight: bigint;
}
