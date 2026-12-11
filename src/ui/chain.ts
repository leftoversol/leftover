import {
  getSignatureFromTransaction,
  getSolanaErrorFromTransactionError,
  getTransactionDecoder,
  isSolanaError,
  SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED,
  SOLANA_ERROR__INSTRUCTION_ERROR__UNKNOWN,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT,
  type Signature,
} from '@solana/kit';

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
  if (code === 4001 || cause?.code === MWA_NOT_SIGNED) return true;
  // A SolanaError's message is base64 in production, so its text means nothing here.
  return !isSolanaError(error) && /reject|declin|denied|cancel/i.test(String(message ?? error));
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

// Production builds of kit strip error messages (the message becomes a code plus base64 context), so errors
// are told apart by code and context, never by their text.

const SENTENCE = {
  unreachable: "Leftover couldn't reach the Solana network.",
  busy: 'The Solana network is busy right now.',
  rent: 'It would have left an account below its rent minimum.',
  noFee: "Leftover can't pay the network fee right now. Try again later.",
  expired: 'Its blockhash expired before it could land.',
  changed: 'An account changed since the scan.',
  duplicate: 'The network had already processed it.',
  refused: 'The network gave no reason.',
  unknown: "Leftover couldn't tell what went wrong.",
};

// Instruction errors share one block of codes: 4615000 and up.
const isInstructionError = (code: number) =>
  code >= SOLANA_ERROR__INSTRUCTION_ERROR__UNKNOWN && code < SOLANA_ERROR__INSTRUCTION_ERROR__UNKNOWN + 1000;

/** One short sentence for the screen. The raw error never reaches the page; errorSummary keeps it for support. */
export function explainError(error: unknown): string {
  if (!isSolanaError(error)) {
    if (declinedInWallet(error)) return 'You declined it in your wallet.';
    return error instanceof TypeError ? SENTENCE.unreachable : SENTENCE.unknown; // TypeError: fetch() failed outright
  }
  const code = error.context.__code;
  if (code === SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) {
    return (error.context as { statusCode?: number }).statusCode === 429 ? SENTENCE.busy : SENTENCE.unreachable;
  }
  if (code === SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE) {
    return isSolanaError(error.cause) ? explainError(error.cause) : SENTENCE.refused;
  }
  if (code === SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT) return SENTENCE.rent;
  if (code === SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE) return SENTENCE.noFee;
  if (code === SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND || code === SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED) {
    return SENTENCE.expired;
  }
  if (code === SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED) return SENTENCE.duplicate;
  if (isInstructionError(code)) return SENTENCE.changed;
  if (refusedByNode(error)) return SENTENCE.refused;
  return SENTENCE.unknown;
}

const NAMES: Record<number, string> = {
  [SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED]: 'BLOCK_HEIGHT_EXCEEDED',
  [SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE]: 'SEND_TRANSACTION_PREFLIGHT_FAILURE',
  [SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR]: 'RPC_TRANSPORT_HTTP_ERROR',
  [SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED]: 'ALREADY_PROCESSED',
  [SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND]: 'BLOCKHASH_NOT_FOUND',
  [SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE]: 'INSUFFICIENT_FUNDS_FOR_FEE',
  [SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT]: 'INSUFFICIENT_FUNDS_FOR_RENT',
};

/**
 * The error as one readable line for a bug report: code name (or number, which `npx @solana/errors decode`
 * resolves), its context as JSON with the program logs cut to the last ten, then its cause.
 */
export function errorSummary(error: unknown, depth = 0): string {
  if (!isSolanaError(error)) return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const { __code, ...context } = error.context as { __code: number } & Record<string, unknown>;
  const json = JSON.stringify(context, (key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : key === 'logs' && Array.isArray(value) ? value.slice(-10) : value,
  );
  const cause = error.cause !== undefined && depth < 3 ? `; cause: ${errorSummary(error.cause, depth + 1)}` : '';
  return `${NAMES[__code] ?? `Solana error ${__code}`} ${json}${cause}`;
}

/** An on-chain transaction error (the `err` of a failed signature status) as a SolanaError. */
export const transactionError = (err: unknown) => getSolanaErrorFromTransactionError(err as Parameters<typeof getSolanaErrorFromTransactionError>[0]);
