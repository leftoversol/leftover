import {
  getBase64Decoder,
  getSolanaErrorFromJsonRpcError,
  type Base64EncodedWireTransaction,
  type GetBlockHeightApi,
  type GetSignatureStatusesApi,
  type Rpc,
  type SendTransactionApi,
  type SimulateTransactionApi,
  type Signature,
  type SolanaError,
} from '@solana/kit';
import type { ReclaimBatch } from './types.ts';

/**
 * Runs a batch's unsigned bytes through the network without sending them (signatures are not checked, the
 * blockhash is kept). Null when it would succeed. A failure comes back as the same SolanaError a rejected
 * preflight throws from sendBatch, with the transaction error as its cause and the program logs in its context.
 */
export async function simulateBatch(rpc: Rpc<SimulateTransactionApi>, batch: ReclaimBatch): Promise<SolanaError | null> {
  const wire = getBase64Decoder().decode(batch.transaction) as Base64EncodedWireTransaction;
  const { value } = await rpc
    .simulateTransaction(wire, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' })
    .send();
  if (!value.err) return null;
  return getSolanaErrorFromJsonRpcError({ code: -32002, message: 'Transaction simulation failed', data: value });
}

/** Sends the wallet-signed bytes of a batch. Preflight stays on, so a batch that would fail is rejected before it costs a network fee. */
export async function sendBatch(rpc: Rpc<SendTransactionApi>, signedTransaction: Uint8Array): Promise<Signature> {
  const wire = getBase64Decoder().decode(signedTransaction) as Base64EncodedWireTransaction;
  return rpc.sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
}

export type BatchOutcome = { status: 'confirmed' } | { status: 'failed'; err: unknown } | { status: 'expired' };

const POLL_MS = 2_000;
// A sent transaction can still land while the RPC errors (a 429 from the proxy's rate limit, a dropped
// connection), so a few failed polls in a row are waited out before the error is passed on.
const MAX_POLL_ERRORS = 5;

/** Polls until the batch is confirmed, fails on chain, or its blockhash expires. */
export async function confirmBatch(
  rpc: Rpc<GetSignatureStatusesApi & GetBlockHeightApi>,
  signature: Signature,
  lastValidBlockHeight: bigint,
): Promise<BatchOutcome> {
  for (let errors = 0; ; await new Promise((resolve) => setTimeout(resolve, POLL_MS))) {
    try {
      // Height first: a status read after it cannot miss a landing in a block at or below that height.
      const height = await rpc.getBlockHeight({ commitment: 'confirmed' }).send();
      const [status] = (await rpc.getSignatureStatuses([signature]).send()).value;
      errors = 0;
      if (status?.err) return { status: 'failed', err: status.err };
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized')
        return { status: 'confirmed' };
      if (height > lastValidBlockHeight) return { status: 'expired' };
    } catch (err) {
      if (++errors >= MAX_POLL_ERRORS) throw err;
    }
  }
}
