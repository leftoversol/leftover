import {
  getBase58Decoder,
  getSolanaErrorFromJsonRpcError,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { declinedInWallet, errorSummary, explainError, refusedByNode, signatureOf, transactionError } from './chain.ts';

describe('refusedByNode', () => {
  it('treats a preflight failure as not forwarded', () => {
    const error = new SolanaError(SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE, {
      accounts: null,
      err: 'BlockhashNotFound',
      innerInstructions: null,
      logs: null,
      replacementBlockhash: null,
      returnData: null,
      unitsConsumed: null,
    } as never);
    expect(refusedByNode(error)).toBe(true);
  });

  it('treats an HTTP failure from the proxy as unknown', () => {
    const error = new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
      headers: new Headers(),
      message: 'Gateway Timeout',
      statusCode: 504,
    });
    expect(refusedByNode(error)).toBe(false);
  });

  it('treats a plain fetch failure as unknown', () => {
    expect(refusedByNode(new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('signatureOf', () => {
  it('reads the fee payer signature from the signed bytes', () => {
    const signature = new Uint8Array(64).fill(7);
    // Legacy message: header (1 signer), one account key, a blockhash, no instructions.
    const message = [1, 0, 0, 1, ...new Uint8Array(32).fill(9), ...new Uint8Array(32).fill(3), 0];
    const bytes = new Uint8Array([1, ...signature, ...message]);
    expect(signatureOf(bytes)).toBe(getBase58Decoder().decode(signature));
  });

  it('returns null for bytes that are not a transaction', () => {
    expect(signatureOf(new Uint8Array([0]))).toBeNull();
  });
});

// Shaped like what kit throws: the transport's HTTP error, and a preflight refusal built by kit's own parser.
const http = (statusCode: number) =>
  new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { headers: new Headers(), message: 'Internal Server Error', statusCode });
const preflight = (err: unknown, logs: string[] = []) =>
  getSolanaErrorFromJsonRpcError({
    code: -32002,
    message: 'Transaction simulation failed',
    data: { accounts: null, err, innerInstructions: null, logs, replacementBlockhash: null, returnData: null, unitsConsumed: 3_150n },
  });

describe('explainError', () => {
  it('says the network was out of reach on an HTTP error or a failed fetch', () => {
    expect(explainError(http(500))).toBe("Leftover couldn't reach the Solana network.");
    expect(explainError(new TypeError('Failed to fetch'))).toBe("Leftover couldn't reach the Solana network.");
    expect(explainError(http(429))).toBe('The Solana network is busy right now.');
  });

  it('reads the cause of a preflight refusal', () => {
    expect(explainError(preflight({ InsufficientFundsForRent: { account_index: 7 } }))).toBe(
      'It would have left an account below its rent minimum.',
    );
    expect(explainError(preflight('BlockhashNotFound'))).toBe('Its blockhash expired before it could land.');
    expect(explainError(preflight('InsufficientFundsForFee'))).toBe("Leftover can't pay the network fee right now. Try again later.");
    expect(explainError(preflight({ InstructionError: [2, { Custom: 11 }] }))).toBe('An account changed since the scan.');
    expect(explainError(preflight(undefined))).toBe('The network gave no reason.');
  });

  it('explains a transaction that failed on chain', () => {
    expect(explainError(transactionError({ InstructionError: [3n, { Custom: 11n }] }))).toBe('An account changed since the scan.');
    expect(explainError(transactionError({ InsufficientFundsForRent: { account_index: 7n } }))).toBe(
      'It would have left an account below its rent minimum.',
    );
  });

  it('falls back to a plain sentence, never the raw text', () => {
    const raw = 'Solana error #-32002; Decode this error by running npx @solana/errors decode -- -32002 \'eyJ...\'';
    expect(explainError(new Error(raw))).toBe("Leftover couldn't tell what went wrong.");
    expect(explainError(undefined)).toBe("Leftover couldn't tell what went wrong.");
    expect(explainError(new Error('User rejected the request.'))).toBe('You declined it in your wallet.');
  });
});

describe('errorSummary', () => {
  it('names the error and keeps its context, with the logs trimmed', () => {
    const logs = Array.from({ length: 30 }, (_, i) => `Program log: line ${i}`);
    const summary = errorSummary(preflight({ InsufficientFundsForRent: { account_index: 7 } }, logs));
    expect(summary).toMatch(/^SEND_TRANSACTION_PREFLIGHT_FAILURE \{/);
    expect(summary).toContain('"unitsConsumed":"3150"');
    expect(summary).toContain('line 29');
    expect(summary).not.toContain('line 19"');
    expect(summary).toContain('; cause: INSUFFICIENT_FUNDS_FOR_RENT {"accountIndex":7}');
    expect(summary).not.toContain('Decode this error');
  });

  it('keeps the HTTP status', () => {
    expect(errorSummary(http(500))).toBe('RPC_TRANSPORT_HTTP_ERROR {"headers":{},"message":"Internal Server Error","statusCode":500}');
  });
});

describe('declinedInWallet', () => {
  it('recognises a decline from an injected wallet and from the Mobile Wallet Adapter', () => {
    expect(declinedInWallet({ code: 4001, message: 'x' })).toBe(true);
    expect(declinedInWallet(new Error('User rejected the request.'))).toBe(true);
    expect(declinedInWallet(new Error('transaction not signed', { cause: { code: -3 } }))).toBe(true);
  });
  it('leaves other failures to the one-at-a-time retry', () => {
    expect(declinedInWallet(new Error('too many payloads', { cause: { code: -5 } }))).toBe(false);
    expect(declinedInWallet(new Error('Wallet not connected'))).toBe(false);
    expect(declinedInWallet(undefined)).toBe(false);
  });
});
