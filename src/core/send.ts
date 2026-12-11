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

// One status read covers this many signatures; the proxy's 16 KiB body limit fits about 100.
const MAX_WATCHED = 100;

function outcomeOf(
  status: { err: unknown; confirmationStatus: string | null } | null,
  height: bigint,
  lastValidBlockHeight: bigint,
): BatchOutcome | null {
  if (status?.err) return { status: 'failed', err: status.err };
  if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return { status: 'confirmed' };
  return height > lastValidBlockHeight ? { status: 'expired' } : null;
}

/**
 * Returns a function that watches a sent batch until it is confirmed, fails on chain, or its blockhash expires.
 * Every batch in flight shares one poll, a block height read and one status read for all of them, so a claim of
 * any size costs two requests every 2 seconds.
 */
export function createConfirmer(rpc: Rpc<GetSignatureStatusesApi & GetBlockHeightApi>) {
  type Watch = { signature: Signature; lastValidBlockHeight: bigint; resolve(outcome: BatchOutcome): void; reject(err: unknown): void };
  const pending: Watch[] = [];
  let running = false;

  async function poll() {
    running = true;
    // Batches sent together join the first poll instead of each starting their own.
    await null;
    for (let errors = 0; pending.length > 0; await new Promise((resolve) => setTimeout(resolve, POLL_MS))) {
      const watched = pending.slice(0, MAX_WATCHED);
      try {
        // Height first: a status read after it cannot miss a landing in a block at or below that height.
        const height = await rpc.getBlockHeight({ commitment: 'confirmed' }).send();
        const { value } = await rpc.getSignatureStatuses(watched.map((w) => w.signature)).send();
        errors = 0;
        watched.forEach((w, i) => {
          const outcome = outcomeOf(value[i] ?? null, height, w.lastValidBlockHeight);
          if (!outcome) return;
          pending.splice(pending.indexOf(w), 1);
          w.resolve(outcome);
        });
      } catch (err) {
        if (++errors < MAX_POLL_ERRORS) continue;
        errors = 0;
        for (const w of pending.splice(0)) w.reject(err);
      }
    }
    running = false;
  }

  return (signature: Signature, lastValidBlockHeight: bigint) =>
    new Promise<BatchOutcome>((resolve, reject) => {
      pending.push({ signature, lastValidBlockHeight, resolve, reject });
      if (!running) void poll();
    });
}
