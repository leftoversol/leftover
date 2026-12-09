import { getSignatureFromTransaction, getTransactionDecoder, isSolanaError, type Signature } from '@solana/kit';

/** A signed transaction's own signature, readable without a successful send; null if the bytes do not decode. */
export function signatureOf(signedTransaction: Uint8Array): Signature | null {
  try {
    return getSignatureFromTransaction(getTransactionDecoder().decode(signedTransaction));
  } catch {
    return null;
  }
}

/** MWA's "not signed" protocol error, which the adapter wraps as the cause of a plain Error. */
const MWA_NOT_SIGNED = -3;

/** True when the person declined in the wallet, as opposed to the wallet failing. */
export function declinedInWallet(error: unknown): boolean {
  const { code, cause, message } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown }; message?: unknown };
  return code === 4001 || cause?.code === MWA_NOT_SIGNED || /reject|declin|denied|cancel/i.test(String(message ?? error));
}

/**
 * True when a node answered the send with a JSON-RPC error (preflight failure, bad signature), so the
 * transaction was never forwarded. Anything else (a timeout, a 429 or 5xx from the proxy) leaves it unknown:
 * the transaction may have reached a leader before the answer was lost.
 */
export function refusedByNode(error: unknown): boolean {
  if (!isSolanaError(error)) return false;
  const code = error.context.__code;
  return code >= -32768 && code <= -32000;
}

/** An on-chain transaction error as text. The RPC client decodes its numbers as bigint, which JSON.stringify rejects. */
export const describeTransactionError = (err: unknown): string =>
  JSON.stringify(err, (_, value: unknown) => (typeof value === 'bigint' ? Number(value) : value));
