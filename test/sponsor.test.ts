import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AccountRole,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  generateKeyPair,
  getAddressDecoder,
  getAddressFromPublicKey,
  getCompiledTransactionMessageDecoder,
  getCompiledTransactionMessageEncoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  getTransactionEncoder,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  verifySignature,
  type Address,
  type Blockhash,
  type Instruction,
  type SignatureBytes,
  type Transaction,
} from '@solana/kit';
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
  getSetLoadedAccountsDataSizeLimitInstruction,
} from '@solana-program/compute-budget';
import { getTransferSolInstruction } from '@solana-program/system';
import * as token from '@solana-program/token';
import * as token2022 from '@solana-program/token-2022';
import { buildBatches, reclaimInstructions } from '../src/core/batches.ts';
import { NETWORK_FEE, sessionFee } from '../src/core/fee.ts';
import type { ReclaimItem, ScanResult } from '../src/core/types.ts';
import { checkSponsored, handleSponsor } from '../server/sponsor.ts';

// Throwaway keys, made fresh for each run.
type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let payerKeys: KeyPair;
let ownerKeys: KeyPair;
let strangerKeys: KeyPair;
let PAYER: Address;
let OWNER: Address;
let FEE_WALLET: Address;
let OTHER: Address;
let PAYER_KEY: string;
const LATEST = { blockhash: '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY' as Blockhash, lastValidBlockHeight: 100n };

beforeAll(async () => {
  payerKeys = await generateKeyPair(true);
  ownerKeys = await generateKeyPair();
  strangerKeys = await generateKeyPair();
  PAYER = await getAddressFromPublicKey(payerKeys.publicKey);
  OWNER = await getAddressFromPublicKey(ownerKeys.publicKey);
  FEE_WALLET = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
  OTHER = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
  // The 64-number array solana-keygen writes: the 32-byte seed (the end of the PKCS#8 export), then the public key.
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', payerKeys.privateKey));
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', payerKeys.publicKey));
  PAYER_KEY = JSON.stringify([...pkcs8.slice(-32), ...raw]);
});

const account = (n: number): Address => getAddressDecoder().decode(new Uint8Array(32).fill(n + 1));

function scanOf(items: ReclaimItem[]): ScanResult {
  const gross = items.reduce((s, i) => s + i.lamports, 0n);
  const fee = sessionFee(gross);
  return { owner: OWNER, items, skipped: [], gross, fee, net: gross - fee };
}

const ITEMS: ReclaimItem[] = [
  { account: account(0), mint: account(1), program: 'spl-token', kind: 'close', lamports: 2_039_280n },
  { account: account(2), mint: account(3), program: 'token-2022', kind: 'excess', lamports: 1_284_746n },
  { account: account(4), mint: account(5), program: 'spl-token', kind: 'rewrap', lamports: 1_284_746n, wrapped: 9_000_000n },
];
const REWRAP = ITEMS[2];

async function ownerSigned(unsigned: Uint8Array, keys = ownerKeys): Promise<Uint8Array> {
  const tx = getTransactionDecoder().decode(unsigned);
  return new Uint8Array(getTransactionEncoder().encode(await partiallySignTransaction([keys], tx)));
}

/** The app's own sponsored batch, signed by the owner. */
async function appBatch(): Promise<Uint8Array> {
  const [batch] = buildBatches(scanOf(ITEMS), FEE_WALLET, PAYER, LATEST);
  return ownerSigned(batch.transaction);
}

/** A hand-built transaction, fee payer first, signed by the owner. */
async function built(instructions: Instruction[], { feePayer = PAYER, version = 'legacy' as 'legacy' | 0 } = {}): Promise<Uint8Array> {
  const message = pipe(
    createTransactionMessage({ version }),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(feePayer), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(LATEST, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  return ownerSigned(new Uint8Array(getTransactionEncoder().encode(compileTransaction(message))));
}

const owner = () => createNoopSigner(OWNER);
const limit = () => getSetComputeUnitLimitInstruction({ units: 4_000 });
const close = () => token.getCloseAccountInstruction({ account: account(0), destination: OWNER, owner: owner() });
const fee = (amount = 30_000n, destination = FEE_WALLET) => getTransferSolInstruction({ source: owner(), destination, amount });

const reason = async (wire: Uint8Array) => {
  const verdict = await checkSponsored(wire, PAYER, FEE_WALLET);
  return verdict.ok ? 'ok' : verdict.reason;
};

describe('checkSponsored', () => {
  it("accepts the app's own sponsored batch", async () => {
    expect(await reason(await appBatch())).toBe('ok');
  });

  it('accepts the hand-built equivalent, so the cases below differ from it by one thing only', async () => {
    expect(await reason(await built([limit(), close(), fee()]))).toBe('ok');
  });

  it('refuses a compute unit price', async () => {
    expect(await reason(await built([limit(), getSetComputeUnitPriceInstruction({ microLamports: 1n }), close(), fee()]))).toBe(
      'a compute budget instruction other than SetComputeUnitLimit',
    );
  });

  it('refuses a loaded accounts data size limit', async () => {
    expect(await reason(await built([getSetLoadedAccountsDataSizeLimitInstruction({ accountDataSizeLimit: 1 }), close(), fee()]))).toBe(
      'a compute budget instruction other than SetComputeUnitLimit',
    );
  });

  it('refuses an instruction that names the payer', async () => {
    const drain = getTransferSolInstruction({ source: createNoopSigner(PAYER), destination: OWNER, amount: 1_000_000n });
    expect(await reason(await built([limit(), drain, close(), fee()]))).toBe('an instruction uses the sponsor');
    const asAccount = token.getCloseAccountInstruction({ account: PAYER, destination: OWNER, owner: owner() });
    expect(await reason(await built([limit(), asAccount, fee()]))).toBe('an instruction uses the sponsor');
  });

  it('refuses a third signer', async () => {
    const third = token.getCloseAccountInstruction({ account: account(0), destination: OWNER, owner: createNoopSigner(OTHER) });
    expect(await reason(await built([limit(), third, close(), fee()]))).toBe('not exactly two writable signers');
  });

  it('refuses a v0 message', async () => {
    expect(await reason(await built([limit(), close(), fee()], { version: 0 }))).toBe('not a legacy message');
  });

  it('refuses a fee payer other than the sponsor', async () => {
    expect(await reason(await built([limit(), close(), fee()], { feePayer: OTHER }))).toBe('the fee payer is not the sponsor');
  });

  it('refuses a fee transfer to another address', async () => {
    expect(await reason(await built([limit(), close(), fee(30_000n, OTHER)]))).toBe('the transfer is not from the owner to the fee wallet');
  });

  it('refuses a fee transfer below the network fee', async () => {
    expect(await reason(await built([limit(), close(), fee(NETWORK_FEE - 1n)]))).toBe('the fee transfer does not cover the network fee');
    expect(await reason(await built([limit(), close(), fee(NETWORK_FEE)]))).toBe('ok');
  });

  it('refuses a token instruction that pays someone other than the owner', async () => {
    const elsewhere = token.getCloseAccountInstruction({ account: account(0), destination: OTHER, owner: owner() });
    expect(await reason(await built([limit(), elsewhere, fee()]))).toBe('a token instruction pays someone other than the owner');
    const excess = token2022.getWithdrawExcessLamportsInstruction({ source: account(0), destination: OTHER, authority: owner() });
    expect(await reason(await built([limit(), excess, fee()]))).toBe('a token instruction pays someone other than the owner');
  });

  it('refuses a token instruction whose authority is not the owner', async () => {
    // A non-signing authority keeps the signer count at two, so this rule is what catches it.
    const notOwner = token.getCloseAccountInstruction({ account: account(0), destination: OWNER, owner: OTHER });
    expect(await reason(await built([limit(), notOwner, fee()]))).toBe('a token instruction has an authority other than the owner');
  });

  it('refuses other token instructions and multisig accounts', async () => {
    const transfer = token.getTransferInstruction({ source: account(0), destination: account(2), authority: owner(), amount: 1n });
    expect(await reason(await built([limit(), transfer, fee()]))).toBe('a token instruction other than CloseAccount or WithdrawExcessLamports');
    const multisig = token.getCloseAccountInstruction({ account: account(0), destination: OWNER, owner: OTHER, multiSigners: [owner()] });
    expect(await reason(await built([limit(), multisig, fee()]))).toBe('a token instruction with other than three accounts');
  });

  it('refuses a missing owner signature', async () => {
    const [batch] = buildBatches(scanOf(ITEMS), FEE_WALLET, PAYER, LATEST);
    expect(await reason(batch.transaction)).toBe('the owner has not signed');
  });

  it('refuses an owner signature that does not verify', async () => {
    const [batch] = buildBatches(scanOf(ITEMS), FEE_WALLET, PAYER, LATEST);
    const tx = getTransactionDecoder().decode(batch.transaction);
    const forged: Transaction = { ...tx, signatures: { ...tx.signatures, [OWNER]: await signBytes(strangerKeys.privateKey, tx.messageBytes) } };
    expect(await reason(new Uint8Array(getTransactionEncoder().encode(forged)))).toBe('the owner signature does not verify');
  });

  it('refuses a filled payer signature slot', async () => {
    const tx = getTransactionDecoder().decode(await appBatch());
    const filled: Transaction = { ...tx, signatures: { ...tx.signatures, [PAYER]: new Uint8Array(64).fill(1) as SignatureBytes } };
    expect(await reason(new Uint8Array(getTransactionEncoder().encode(filled)))).toBe('the sponsor signature slot is not empty');
  });

  it('refuses a program the app does not use', async () => {
    const memo: Instruction = { programAddress: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr' as Address, data: new Uint8Array([104, 105]) };
    expect(await reason(await built([limit(), close(), memo, fee()]))).toBe('an instruction for a program the app does not use');
  });

  it("accepts Phantom's Lighthouse assertions after the fee transfer, and only there", async () => {
    const assert = (accounts: Address[]): Instruction => ({
      programAddress: 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95' as Address,
      accounts: accounts.map((address) => ({ address, role: AccountRole.READONLY })),
      data: new Uint8Array([2, 0, 0]),
    });
    expect(await reason(await built([limit(), close(), fee(), assert([account(0)]), assert([OWNER])]))).toBe('ok');
    expect(await reason(await built([limit(), close(), assert([account(0)]), fee()]))).toBe('an instruction for a program the app does not use');
    expect(await reason(await built([limit(), close(), fee(), assert([PAYER])]))).toBe('an instruction uses the sponsor');
    expect(await reason(await built([limit(), close(), assert([account(0)])]))).toBe('the last instruction is not the fee transfer');
  });

  it('refuses an extra System instruction', async () => {
    expect(await reason(await built([limit(), close(), fee(), fee(20_000n)]))).toBe('a System instruction other than the last or a rewrap refill');
    expect(await reason(await built([limit(), fee(), close()]))).toBe('a System instruction other than the last or a rewrap refill');
  });

  it('refuses a transaction without the fee transfer or without a token instruction', async () => {
    expect(await reason(await built([limit(), close()]))).toBe('the last instruction is not the fee transfer');
    expect(await reason(await built([limit(), fee()]))).toBe('no token instruction');
  });

  it('refuses an account index past the end of the message', async () => {
    const decoded = getTransactionDecoder().decode(await built([limit(), close(), fee()]));
    const message = getCompiledTransactionMessageDecoder().decode(decoded.messageBytes);
    if (!('instructions' in message)) throw new Error('expected a legacy message');
    const instructions = message.instructions.map((ix, i) => (i === 1 ? { ...ix, accountIndices: [200, ...(ix.accountIndices ?? []).slice(1)] } : ix));
    const messageBytes = getCompiledTransactionMessageEncoder().encode({ ...message, instructions });
    const signatures = { ...decoded.signatures, [OWNER]: await signBytes(ownerKeys.privateKey, messageBytes) };
    const tampered = getTransactionEncoder().encode({ messageBytes, signatures } as Transaction);
    expect(await reason(new Uint8Array(tampered))).toBe('an instruction names an account the message does not list');
  });

  it('refuses bytes after the message and bytes that do not decode', async () => {
    const wire = await appBatch();
    expect(await reason(new Uint8Array([...wire, 0]))).toBe('bytes after the message');
    expect(await reason(new Uint8Array([2, 1, 2, 3]))).toBe('does not decode');
  });
});

describe('checkSponsored, rewrap', () => {
  // close, CreateIdempotent, refill, SyncNative, as the app builds them.
  const rewrap = () => reclaimInstructions(REWRAP, owner());
  const swap = (at: number, ix: Instruction) => rewrap().map((x, i) => (i === at ? ix : x));
  const refill = (destination: Address) => getTransferSolInstruction({ source: owner(), destination, amount: REWRAP.wrapped! });
  const create = (fields: Partial<Parameters<typeof token.getCreateAssociatedTokenIdempotentInstruction>[0]>) =>
    token.getCreateAssociatedTokenIdempotentInstruction({ payer: owner(), ata: REWRAP.account, owner: OWNER, mint: REWRAP.mint, ...fields });

  it('accepts the rewrap sequence the app builds', async () => {
    expect(await reason(await built([limit(), ...rewrap(), close(), fee()]))).toBe('ok');
    const { instructions } = { instructions: rewrap() };
    expect(instructions.map((ix) => ix.programAddress)).toEqual([
      token.TOKEN_PROGRAM_ADDRESS,
      token.ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      '11111111111111111111111111111111',
      token.TOKEN_PROGRAM_ADDRESS,
    ]);
  });

  it('refuses a rewrap the sponsor would fund', async () => {
    expect(await reason(await built([limit(), ...swap(1, create({ payer: createNoopSigner(PAYER) })), fee()]))).toBe('an instruction uses the sponsor');
  });

  it('refuses a recreate of another account or for another wallet', async () => {
    expect(await reason(await built([limit(), ...swap(1, create({ ata: account(0) })), fee()]))).toBe('CreateIdempotent does not recreate the account just closed');
    expect(await reason(await built([limit(), ...swap(1, create({ owner: OTHER })), fee()]))).toBe('CreateIdempotent is not funded by and for the owner');
  });

  it('refuses a refill to another account', async () => {
    expect(await reason(await built([limit(), ...swap(2, refill(OTHER)), fee()]))).toBe('the rewrap refill is not a transfer from the owner to the recreated account');
  });

  it('refuses a rewrap without its SyncNative, or a CreateIdempotent without the close before it', async () => {
    const [closeIx, createIx, refillIx] = rewrap();
    expect(await reason(await built([limit(), closeIx, createIx, refillIx, close(), fee()]))).toBe('the rewrap does not end with SyncNative of the recreated account');
    expect(await reason(await built([limit(), createIx, close(), fee()]))).toBe('an associated token instruction that does not follow a CloseAccount');
  });

  it('refuses a rewrap with no fee transfer after it', async () => {
    expect(await reason(await built([limit(), ...rewrap()]))).toBe('the last instruction is not the fee transfer');
  });
});

describe('handleSponsor', () => {
  const RPC_URL = 'https://rpc.example.invalid/?api-key=secret-key';
  let logs: string[];
  let env: { PAYER_KEY: string; FEE_WALLET: string; RPC_URL: string };
  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logs.push(args.join(' ')));
    env = { PAYER_KEY, FEE_WALLET, RPC_URL };
  });
  afterEach(() => vi.unstubAllGlobals());

  const HOST = 'https://leftoversol.com';
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request(`${HOST}/api/sponsor`, {
      method: 'POST',
      headers: { origin: HOST, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const base64 = (bytes: Uint8Array) => getBase64EncodedWireTransaction(getTransactionDecoder().decode(bytes));

  /** Stubs the upstream RPC: simulate answers with simErr, send answers with sendReply. */
  function upstream(simErr: unknown = null, sendReply: object = { result: 'ignored' }) {
    const calls: { method: string; params: unknown[] }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      expect(url).toBe(RPC_URL);
      const { method, params } = JSON.parse(init.body as string);
      calls.push({ method, params });
      return Response.json({ jsonrpc: '2.0', id: 1, ...(method === 'simulateTransaction' ? { result: { context: { slot: 1 }, value: { err: simErr } } } : sendReply) });
    });
    return calls;
  }

  it('signs as payer, simulates with signatures checked, sends, and returns the signature', async () => {
    const calls = upstream();
    const res = await handleSponsor(post({ transaction: base64(await appBatch()) }), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { signature } = (await res.json()) as { signature: string };
    expect(calls.map((c) => c.method)).toEqual(['simulateTransaction', 'sendTransaction']);
    expect(calls[0].params[1]).toEqual({ encoding: 'base64', sigVerify: true, replaceRecentBlockhash: false, commitment: 'confirmed' });
    expect(calls[1].params[1]).toEqual({ encoding: 'base64', preflightCommitment: 'confirmed' });
    const sent = getTransactionDecoder().decode(new Uint8Array(getBase64Encoder().encode(calls[1].params[0] as string)));
    expect(getSignatureFromTransaction(sent)).toBe(signature);
    expect(await verifySignature(payerKeys.publicKey, sent.signatures[PAYER]!, sent.messageBytes)).toBe(true);
    expect(await verifySignature(ownerKeys.publicKey, sent.signatures[OWNER]!, sent.messageBytes)).toBe(true);
  });

  it('refuses a transaction it would not build without calling upstream', async () => {
    const calls = upstream();
    const res = await handleSponsor(post({ transaction: base64(await built([limit(), close(), fee(1n)])) }), env);
    expect(res.status).toBe(403);
    expect(calls).toEqual([]);
    expect(logs.join()).toContain('the fee transfer does not cover the network fee');
  });

  it('does not send what fails simulation, and passes the transaction error on', async () => {
    const calls = upstream({ InsufficientFundsForRent: { account_index: 1 } });
    const res = await handleSponsor(post({ transaction: base64(await appBatch()) }), env);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'The transaction would fail.', err: { InsufficientFundsForRent: { account_index: 1 } } });
    expect(calls.map((c) => c.method)).toEqual(['simulateTransaction']);
  });

  it('returns the signature when the send outcome is unknown', async () => {
    upstream();
    const fetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (JSON.parse(init.body as string).method === 'sendTransaction') throw new TypeError(`fetch to ${url} failed`);
      return fetch(url, init);
    });
    const res = await handleSponsor(post({ transaction: base64(await appBatch()) }), env);
    expect(res.status).toBe(504);
    expect(((await res.json()) as { signature?: string }).signature).toBeTypeOf('string');
    expect(logs.join()).not.toContain('secret-key');
  });

  it('rejects other origins, non-JSON and oversized bodies', async () => {
    const body = { transaction: 'AA==' };
    expect((await handleSponsor(post(body, { origin: 'https://evil.example' }), env)).status).toBe(403);
    expect((await handleSponsor(post(body, { 'content-type': 'text/plain' }), env)).status).toBe(415);
    expect((await handleSponsor(post({ transaction: 'A'.repeat(5000) }), env)).status).toBe(413);
    expect((await handleSponsor(post({ transaction: 'AA==', extra: 1 }), env)).status).toBe(400);
    expect((await handleSponsor(post('{'), env)).status).toBe(400);
  });

  it('never shows the payer key, in a reply or a log', async () => {
    upstream();
    const broken = { ...env, PAYER_KEY: PAYER_KEY.slice(0, -1) };
    const res = await handleSponsor(post({ transaction: base64(await appBatch()) }), broken);
    expect(res.status).toBe(500);
    const seen = JSON.stringify(await res.json()) + logs.join();
    expect(seen).not.toContain(PAYER_KEY.slice(1, 20));
    expect(seen).toContain('PAYER_KEY');
  });
});
