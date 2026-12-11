// Sponsor endpoint: signs, as fee payer, a reclaim transaction the owner has already signed, and sends it.
// The request body is attacker-controlled and the payer's SOL is what it would spend, so checkSponsored() lets
// through only the exact shape src/core/batches.ts builds with a payer. functions/api/sponsor.ts serves it on
// Cloudflare Pages.
import {
  address,
  createKeyPairFromBytes,
  getAddressFromPublicKey,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getSignatureFromTransaction,
  getTransactionDecoder,
  getU64Decoder,
  partiallySignTransaction,
  verifySignature,
  type Address,
  type ReadonlyUint8Array,
  type Transaction,
} from '@solana/kit';
import { COMPUTE_BUDGET_PROGRAM_ADDRESS, SET_COMPUTE_UNIT_LIMIT_DISCRIMINATOR } from '@solana-program/compute-budget';
import { SYSTEM_PROGRAM_ADDRESS, TRANSFER_SOL_DISCRIMINATOR } from '@solana-program/system';
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  CLOSE_ACCOUNT_DISCRIMINATOR,
  CREATE_ASSOCIATED_TOKEN_IDEMPOTENT_DISCRIMINATOR,
  SYNC_NATIVE_DISCRIMINATOR,
  TOKEN_PROGRAM_ADDRESS,
  WITHDRAW_EXCESS_LAMPORTS_DISCRIMINATOR,
} from '@solana-program/token';
import { TOKEN_2022_PROGRAM_ADDRESS } from '@solana-program/token-2022';
import { NETWORK_FEE } from '../src/core/fee.ts';

const PAYER = 0;
const OWNER = 1;
const SYSVAR_RENT_ADDRESS = 'SysvarRent111111111111111111111111111111111';
// Phantom's Lighthouse: assertions on account state that fail the transaction when it differs from what the wallet
// simulated. They move nothing.
const LIGHTHOUSE_PROGRAM_ADDRESS = 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95';

export type Verdict = { ok: true; transaction: Transaction } | { ok: false; reason: string };

/**
 * Decodes a wire transaction and accepts it only if it is a batch as src/core/batches.ts builds it: a legacy
 * message whose fee payer is `payer` and whose only other signer is the owner, signed by the owner and not yet by
 * the payer. It holds at most one SetComputeUnitLimit, first; then Token or Token-2022 CloseAccount and
 * WithdrawExcessLamports paying the owner, each CloseAccount optionally followed by the rest of a rewrap of the
 * same account (CreateIdempotent funded by the owner, a System transfer from the owner into it, SyncNative); then
 * one System transfer of at least NETWORK_FEE from the owner to `feeWallet`. No instruction may name the payer.
 * The reason is for logs and tests.
 */
export async function checkSponsored(wire: Uint8Array, payer: Address, feeWallet: Address): Promise<Verdict> {
  const no = (reason: string): Verdict => ({ ok: false, reason });

  let transaction: Transaction;
  let message: ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>['decode']>;
  try {
    transaction = getTransactionDecoder().decode(wire);
    const [decoded, end] = getCompiledTransactionMessageDecoder().read(transaction.messageBytes, 0);
    if (end !== transaction.messageBytes.length) return no('bytes after the message');
    message = decoded;
  } catch {
    return no('does not decode');
  }

  // Rule 1: legacy only, so no version byte and no address lookup tables.
  if (message.version !== 'legacy' || 'addressTableLookups' in message) return no('not a legacy message');

  // Rule 2: exactly two writable signers, payer first (fee payer) and the owner second.
  const { header, staticAccounts: keys, instructions } = message;
  if (header.numSignerAccounts !== 2 || header.numReadonlySignerAccounts !== 0) return no('not exactly two writable signers');
  if (new Set(keys).size !== keys.length) return no('an account is listed twice');
  if (keys[PAYER] !== payer) return no('the fee payer is not the sponsor');
  const owner = keys[OWNER];
  if (owner === feeWallet) return no('the owner is the fee wallet');
  if (transaction.signatures[payer] !== null) return no('the sponsor signature slot is not empty');
  const ownerSignature = transaction.signatures[owner];
  if (!ownerSignature) return no('the owner has not signed');
  try {
    if (!(await verifySignature(await getPublicKeyFromAddress(owner), ownerSignature, transaction.messageBytes))) {
      return no('the owner signature does not verify');
    }
  } catch {
    return no('the owner signature does not verify');
  }

  // Every index must name an account in the message; the network refuses one that doesn't, but only after a
  // simulation call here.
  if (instructions.some((ix) => ix.programAddressIndex >= keys.length || ix.accountIndices?.some((i) => i >= keys.length))) {
    return no('an instruction names an account the message does not list');
  }

  // Rule 3: no instruction names the payer, as program or as account. The header already makes it the fee payer.
  if (instructions.some((ix) => ix.programAddressIndex === PAYER || ix.accountIndices?.includes(PAYER))) {
    return no('an instruction uses the sponsor');
  }

  // Rule 4: only the instructions the app builds, in its order.
  const parts = instructions.map((ix) => ({
    program: keys[ix.programAddressIndex],
    programIndex: ix.programAddressIndex,
    data: ix.data ?? new Uint8Array(),
    accounts: ix.accountIndices ?? [],
  }));
  // Phantom appends Lighthouse assertions after the app's last instruction when it signs. Only there, and rule 3
  // already keeps them off the payer.
  while (parts.at(-1)?.program === LIGHTHOUSE_PROGRAM_ADDRESS) parts.pop();
  const isTransfer = (data: ReadonlyUint8Array) =>
    data.length === 12 && new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true) === TRANSFER_SOL_DISCRIMINATOR;
  let tokenInstructions = 0;
  for (let i = 0; i < parts.length; i++) {
    const { program, data, accounts } = parts[i];
    const last = i === parts.length - 1;

    if (program === COMPUTE_BUDGET_PROGRAM_ADDRESS) {
      // A unit price would make the payer pay a priority fee; nothing else from this program is needed either.
      if (data[0] !== SET_COMPUTE_UNIT_LIMIT_DISCRIMINATOR || data.length !== 5 || accounts.length !== 0) {
        return no('a compute budget instruction other than SetComputeUnitLimit');
      }
      if (i !== 0) return no('SetComputeUnitLimit is not first');
    } else if (program === TOKEN_PROGRAM_ADDRESS || program === TOKEN_2022_PROGRAM_ADDRESS) {
      // CloseAccount and WithdrawExcessLamports both take [account, destination, authority] and no data.
      if (data.length !== 1 || (data[0] !== CLOSE_ACCOUNT_DISCRIMINATOR && data[0] !== WITHDRAW_EXCESS_LAMPORTS_DISCRIMINATOR)) {
        return no('a token instruction other than CloseAccount or WithdrawExcessLamports');
      }
      if (accounts.length !== 3) return no('a token instruction with other than three accounts');
      if (accounts[1] !== OWNER) return no('a token instruction pays someone other than the owner');
      if (accounts[2] !== OWNER) return no('a token instruction has an authority other than the owner');
      tokenInstructions++;
    } else if (program === ASSOCIATED_TOKEN_PROGRAM_ADDRESS) {
      // The rest of a rewrap: [close A] -> CreateIdempotent(payer owner, ata A, wallet owner, mint, System, token
      // program) -> System transfer owner -> A -> SyncNative(A, Rent sysvar), all on the token program of the
      // close.
      const close = parts[i - 1];
      const refill = parts[i + 1];
      const sync = parts[i + 2];
      const a = close?.accounts[0];
      if (!close || (close.program !== TOKEN_PROGRAM_ADDRESS && close.program !== TOKEN_2022_PROGRAM_ADDRESS) || close.data[0] !== CLOSE_ACCOUNT_DISCRIMINATOR) {
        return no('an associated token instruction that does not follow a CloseAccount');
      }
      if (data.length !== 1 || data[0] !== CREATE_ASSOCIATED_TOKEN_IDEMPOTENT_DISCRIMINATOR || accounts.length !== 6) {
        return no('an associated token instruction other than CreateIdempotent');
      }
      if (accounts[0] !== OWNER || accounts[2] !== OWNER) return no('CreateIdempotent is not funded by and for the owner');
      if (accounts[1] !== a || keys[accounts[4]] !== SYSTEM_PROGRAM_ADDRESS || accounts[5] !== close.programIndex) {
        return no('CreateIdempotent does not recreate the account just closed');
      }
      if (!refill || refill.program !== SYSTEM_PROGRAM_ADDRESS || !isTransfer(refill.data) || refill.accounts.length !== 2 || refill.accounts[0] !== OWNER || refill.accounts[1] !== a) {
        return no('the rewrap refill is not a transfer from the owner to the recreated account');
      }
      if (!sync || sync.programIndex !== close.programIndex || sync.data.length !== 1 || sync.data[0] !== SYNC_NATIVE_DISCRIMINATOR || sync.accounts.length !== 2 || sync.accounts[0] !== a || keys[sync.accounts[1]] !== SYSVAR_RENT_ADDRESS) {
        return no('the rewrap does not end with SyncNative of the recreated account');
      }
      if (i + 2 === parts.length - 1) return no('the last instruction is not the fee transfer');
      i += 2;
    } else if (program === SYSTEM_PROGRAM_ADDRESS) {
      if (!last) return no('a System instruction other than the last or a rewrap refill');
      // Transfer: u32 discriminator, u64 lamports; accounts [source, destination].
      if (!isTransfer(data)) return no('the System instruction is not a transfer');
      if (accounts.length !== 2 || accounts[0] !== OWNER || keys[accounts[1]] !== feeWallet) {
        return no('the transfer is not from the owner to the fee wallet');
      }
      if (getU64Decoder().decode(data, 4) < NETWORK_FEE) return no('the fee transfer does not cover the network fee');
    } else {
      return no('an instruction for a program the app does not use');
    }
  }
  if (parts.at(-1)?.program !== SYSTEM_PROGRAM_ADDRESS) return no('the last instruction is not the fee transfer');
  if (tokenInstructions === 0) return no('no token instruction');

  return { ok: true, transaction };
}

export interface SponsorEnv {
  /** The payer keypair as the 64-number JSON array solana-keygen writes. Secret. */
  PAYER_KEY?: string;
  FEE_WALLET?: string;
  RPC_URL?: string;
}

// The body is {"transaction":"<base64>"}; a 1,232-byte transaction is 1,644 base64 characters.
const MAX_BODY = 4 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;
// Pages does not apply public/_headers to Function responses.
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: HEADERS });

type RpcReply = { result?: unknown; error?: { data?: { err?: unknown } } };

/** One JSON-RPC call upstream. Throws on a timeout, a network failure or a non-2xx status. */
async function call(upstream: string, method: string, params: unknown[]): Promise<RpcReply> {
  const response = await fetch(upstream, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`upstream status ${response.status}`);
  return (await response.json()) as RpcReply;
}

/** Why an upstream call failed, without its message: that can contain the upstream URL. */
const failureKind = (err: unknown) =>
  err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : err instanceof Error && err.message.startsWith('upstream status') ? err.message : 'request failed';

type KeyPair = Awaited<ReturnType<typeof createKeyPairFromBytes>>;

async function loadPayer(secret: string | undefined): Promise<{ keyPair: KeyPair; payer: Address } | null> {
  try {
    const bytes: unknown = JSON.parse(secret ?? '');
    if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) return null;
    const keyPair = await createKeyPairFromBytes(new Uint8Array(bytes));
    return { keyPair, payer: await getAddressFromPublicKey(keyPair.publicKey) };
  } catch {
    // Never log the error: JSON.parse quotes the start of its input.
    return null;
  }
}

/** Answers one POST to /api/sponsor. */
export async function handleSponsor(request: Request, env: SponsorEnv): Promise<Response> {
  // Browsers always send Origin on a POST; scripts can forge it, which is what the WAF rate limit is for.
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return reply(403, { error: 'This endpoint only serves the Leftover app.' });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'Send the request as JSON.' });
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return reply(413, { error: 'The request is too large.' });
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return reply(413, { error: 'The request is too large.' });

  let wire: Uint8Array;
  try {
    const body: unknown = JSON.parse(text);
    const transaction = (body as { transaction?: unknown } | null)?.transaction;
    if (typeof transaction !== 'string' || Object.keys(body as object).length !== 1) throw new Error();
    wire = new Uint8Array(getBase64Encoder().encode(transaction));
  } catch {
    return reply(400, { error: 'Send {"transaction": "<base64>"}.' });
  }

  const signer = await loadPayer(env.PAYER_KEY);
  let feeWallet: Address | null = null;
  try {
    feeWallet = address(env.FEE_WALLET ?? '');
  } catch {
    feeWallet = null;
  }
  if (!signer || !feeWallet || !env.RPC_URL) {
    console.error(`sponsor: not configured (${[!signer && 'PAYER_KEY', !feeWallet && 'FEE_WALLET', !env.RPC_URL && 'RPC_URL'].filter(Boolean).join(', ')})`);
    return reply(500, { error: 'The server is not configured.' });
  }

  const verdict = await checkSponsored(wire, signer.payer, feeWallet);
  if (!verdict.ok) {
    console.error(`sponsor: refused, ${verdict.reason}`);
    return reply(403, { error: 'Leftover only pays the network fee for the transactions it builds.' });
  }
  const signed = await partiallySignTransaction([signer.keyPair], verdict.transaction);
  const encoded = getBase64EncodedWireTransaction(signed);
  const signature = getSignatureFromTransaction(signed);

  // Simulated with both signatures checked against the real blockhash, so nothing is sent that would fail now.
  let simulation: RpcReply;
  try {
    simulation = await call(env.RPC_URL, 'simulateTransaction', [
      encoded,
      { encoding: 'base64', sigVerify: true, replaceRecentBlockhash: false, commitment: 'confirmed' },
    ]);
  } catch (err) {
    console.error(`sponsor: simulation ${failureKind(err)}`);
    return reply(502, { error: 'The Solana network did not answer. Try again.' });
  }
  const err = (simulation.result as { value?: { err?: unknown } } | undefined)?.value?.err;
  if (simulation.error || err === undefined) {
    console.error('sponsor: simulation refused by the network');
    return reply(422, { error: 'The network refused the transaction.' });
  }
  if (err !== null) return reply(422, { error: 'The transaction would fail.', err });

  // From here the transaction may reach a leader even if the answer is lost, so every reply but a refusal
  // carries the signature for the app to watch.
  let sent: RpcReply;
  try {
    sent = await call(env.RPC_URL, 'sendTransaction', [encoded, { encoding: 'base64', preflightCommitment: 'confirmed' }]);
  } catch (err) {
    console.error(`sponsor: send ${failureKind(err)}`);
    return reply(504, { error: 'The Solana network did not confirm it received the transaction.', signature });
  }
  if (sent.error) {
    const refused = sent.error.data?.err;
    return reply(422, refused != null ? { error: 'The transaction would fail.', err: refused } : { error: 'The network refused the transaction.' });
  }
  return reply(200, { signature });
}
