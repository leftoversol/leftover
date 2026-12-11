import {
  getBase64Decoder,
  getSolanaErrorFromJsonRpcError,
  signature as toSignature,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
  type Base64EncodedWireTransaction,
  type GetBlockHeightApi,
  type GetSignatureStatusesApi,
  type Rpc,
  type SimulateTransactionApi,
  type Signature,
} from '@solana/kit';
import type { ReclaimBatch } from './types.ts';

/**
 * Runs a batch's unsigned bytes through the network without sending them (signatures are not checked, the
 * blockhash is kept). Null when it would succeed. A failure comes back as the same SolanaError a rejected
 * preflight throws from sponsorBatch, with the transaction error as its cause and the program logs in its context.
 */
export async function simulateBatch(rpc: Rpc<SimulateTransactionApi>, batch: ReclaimBatch): Promise<SolanaError | null> {
  const wire = getBase64Decoder().decode(batch.transaction) as Base64EncodedWireTransaction;
  const { value } = await rpc
    .simulateTransaction(wire, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' })
    .send();
  if (!value.err) return null;
  return getSolanaErrorFromJsonRpcError({ code: -32002, message: 'Transaction simulation failed', data: value });
}

/**
 * Hands the wallet-signed bytes of a batch to the sponsor endpoint (server/sponsor.ts), which signs as fee payer
 * and sends them with preflight on. A refusal from the network throws a preflight-failure SolanaError with the
 * transaction error as its cause. Any other failure means nothing was sent, except an answer carrying a signature:
 * then the transaction went out and only the result is unknown.
 */
export async function sponsorBatch(endpoint: string, signedTransaction: Uint8Array): Promise<Signature> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transaction: getBase64Decoder().decode(signedTransaction) }),
  });
  const body = (await response.json().catch(() => ({}))) as { signature?: unknown; err?: unknown; error?: unknown };
  if (typeof body.signature === 'string') return toSignature(body.signature);
  if (body.err != null) {
    throw getSolanaErrorFromJsonRpcError({
      code: -32002,
      message: 'Transaction simulation failed',
      data: { accounts: null, err: body.err, logs: [], returnData: null, unitsConsumed: null },
    });
  }
  const message = typeof body.error === 'string' ? body.error : response.statusText;
  // A 429 or 5xx reads as a busy or unreachable network; a 4xx is the endpoint refusing the transaction itself.
  if (response.status === 429 || response.status >= 500) {
    throw new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { headers: response.headers, message, statusCode: response.status });
  }
  throw new Error(`The sponsor endpoint refused the transaction (${response.status}): ${message}`);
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
