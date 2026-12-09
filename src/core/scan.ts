import {
  address,
  getBase64Encoder,
  isSome,
  type Address,
  type GetMinimumBalanceForRentExemptionApi,
  type GetTokenAccountsByOwnerApi,
  type Option,
  type ReadonlyUint8Array,
  type Rpc,
} from '@solana/kit';
import { AccountState, TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, getTokenDecoder } from '@solana-program/token';
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  getTokenDecoder as getToken2022Decoder,
  type Extension,
  type Token as Token2022,
} from '@solana-program/token-2022';
import { MIN_RECLAIM, sessionFee } from './fee.ts';
import type { ReclaimItem, ScanResult, SkippedAccount, SkipReason, TokenProgram } from './types.ts';

/** The token account fields classify() needs, as read from the chain. */
export interface RawTokenAccount {
  account: Address;
  program: TokenProgram;
  lamports: bigint;
  data: ReadonlyUint8Array;
}

const isZeroed = (bytes: ReadonlyUint8Array) => bytes.every((b) => b === 0);

// Token-2022 CloseAccount refuses an account with withheld transfer fees or a confidential balance.
function token2022CloseBlocker(extensions: Option<Extension[]>): SkipReason | null {
  if (!isSome(extensions)) return null;
  for (const ext of extensions.value) {
    if (ext.__kind === 'TransferFeeAmount' && ext.withheldAmount > 0n) return 'withheld-fees';
    if (
      ext.__kind === 'ConfidentialTransferAccount' &&
      !(isZeroed(ext.pendingBalanceLow) && isZeroed(ext.pendingBalanceHigh) && isZeroed(ext.availableBalance))
    )
      return 'confidential-balance';
    if (ext.__kind === 'ConfidentialTransferFeeAmount' && !isZeroed(ext.withheldAmount)) return 'confidential-balance';
  }
  return null;
}

/**
 * Decides what can be reclaimed from one token account.
 * minimumBalance is the current rent-exempt minimum for the account's data length, and wrappedSolAta the
 * owner's associated token account for wrapped SOL under the account's token program.
 */
export function classify(
  raw: RawTokenAccount,
  owner: Address,
  minimumBalance: bigint,
  wrappedSolAta: Address,
): ReclaimItem | SkippedAccount {
  // SPL Token accounts decode to the same fields without extensions.
  let token: Omit<Token2022, 'extensions'> & { extensions?: Option<Extension[]> };
  try {
    token = raw.program === 'spl-token' ? getTokenDecoder().decode(raw.data) : getToken2022Decoder().decode(raw.data);
  } catch {
    // The mint is unknown when the data does not decode; the account address stands in for it.
    return { account: raw.account, mint: raw.account, program: raw.program, reason: 'unsupported' };
  }
  const base = { account: raw.account, mint: token.mint, program: raw.program };
  const skip = (reason: SkipReason): SkippedAccount => ({ ...base, reason });

  if (token.owner !== owner || token.state === AccountState.Uninitialized) return skip('unsupported');
  if (token.state === AccountState.Frozen) return skip('frozen');

  const native = isSome(token.isNative);
  // Why CloseAccount cannot be used here, or null when it can.
  let closeBlocker: SkipReason | null = null;
  if (native && token.amount > 0n) closeBlocker = 'wrapped-sol';
  else if (isSome(token.closeAuthority) && token.closeAuthority.value !== owner) closeBlocker = 'not-owner-closable';
  else if (token.extensions) closeBlocker = token2022CloseBlocker(token.extensions);

  // An empty account closes and returns every lamport, wrapped SOL included.
  if (token.amount === 0n && closeBlocker === null) return { ...base, kind: 'close', lamports: raw.lamports };

  // The token programs refuse WithdrawExcessLamports on wrapped SOL. One with a balance is closed and
  // recreated instead, so the owner keeps the balance and only the old deposit's surplus comes back.
  // That is only safe when the new account is the same account: the same address, which only the
  // associated token account can be given again, and no state that recreation would drop.
  if (isSome(token.isNative)) {
    if (token.amount === 0n) return skip(closeBlocker ?? 'wrapped-sol');
    if (raw.account !== wrappedSolAta) return skip('wrapped-sol');
    if (isSome(token.closeAuthority) && token.closeAuthority.value !== owner) return skip('not-owner-closable');
    if (isSome(token.delegate)) return skip('delegated');
    // A recreated Token-2022 associated token account has ImmutableOwner and nothing else.
    const extensions = token.extensions && isSome(token.extensions) ? token.extensions.value.map((e) => e.__kind) : [];
    if (extensions.join() !== (raw.program === 'token-2022' ? 'ImmutableOwner' : '')) return skip('wrapped-sol');
    const freed = token.isNative.value - minimumBalance;
    if (freed < MIN_RECLAIM) return skip('nothing-to-reclaim');
    return { ...base, kind: 'rewrap', lamports: freed, wrapped: token.amount };
  }
  const excess = raw.lamports - minimumBalance;
  if (excess >= MIN_RECLAIM) return { ...base, kind: 'excess', lamports: excess };
  return skip(closeBlocker ?? 'nothing-to-reclaim');
}

export function summarize(owner: Address, results: (ReclaimItem | SkippedAccount)[]): ScanResult {
  const items = results.filter((r): r is ReclaimItem => 'kind' in r).sort((a, b) => (b.lamports > a.lamports ? 1 : b.lamports < a.lamports ? -1 : 0));
  const skipped = results.filter((r): r is SkippedAccount => 'reason' in r);
  const gross = items.reduce((sum, item) => sum + item.lamports, 0n);
  const fee = sessionFee(gross);
  return { owner, items, skipped, gross, fee, net: gross - fee };
}

// Each token program with its wrapped SOL mint.
const PROGRAMS: [TokenProgram, Address, Address][] = [
  ['spl-token', TOKEN_PROGRAM_ADDRESS, address('So11111111111111111111111111111111111111112')],
  ['token-2022', TOKEN_2022_PROGRAM_ADDRESS, address('9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP')],
];

export async function scan(
  rpc: Rpc<GetTokenAccountsByOwnerApi & GetMinimumBalanceForRentExemptionApi>,
  owner: Address,
): Promise<ScanResult> {
  const base64 = getBase64Encoder();
  const raws = (
    await Promise.all(
      PROGRAMS.map(async ([program, programId]) => {
        const { value } = await rpc
          .getTokenAccountsByOwner(owner, { programId }, { encoding: 'base64', commitment: 'confirmed' })
          .send();
        return value.map(
          ({ pubkey, account }): RawTokenAccount => ({
            account: pubkey,
            program,
            lamports: account.lamports,
            data: base64.encode(account.data[0]),
          }),
        );
      }),
    )
  ).flat();

  // Rent is read from the cluster on every scan: SIMD-0437 keeps lowering it, so no rate is hardcoded.
  const lengths = [...new Set(raws.map((r) => r.data.length))];
  const minimums = new Map(
    await Promise.all(
      lengths.map(async (len) => [len, await rpc.getMinimumBalanceForRentExemption(BigInt(len)).send()] as const),
    ),
  );
  const wrappedSolAtas = new Map(
    await Promise.all(
      PROGRAMS.map(
        async ([program, tokenProgram, mint]) =>
          [program, (await findAssociatedTokenPda({ owner, mint, tokenProgram }))[0]] as const,
      ),
    ),
  );
  return summarize(
    owner,
    raws.map((raw) => classify(raw, owner, minimums.get(raw.data.length)!, wrappedSolAtas.get(raw.program)!)),
  );
}
