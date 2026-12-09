import {
  getBase58Decoder,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { declinedInWallet, describeTransactionError, refusedByNode, signatureOf } from './chain.ts';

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

describe('describeTransactionError', () => {
  it('prints the bigint fields the RPC client decodes', () => {
    expect(describeTransactionError({ InstructionError: [3n, { Custom: 11n }] })).toBe('{"InstructionError":[3,{"Custom":11}]}');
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
