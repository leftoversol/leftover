import { getAddressDecoder, some, type Address } from '@solana/kit';
import { AccountState, getTokenEncoder } from '@solana-program/token';
import { getTokenEncoder as getToken2022Encoder, type ExtensionArgs } from '@solana-program/token-2022';
import { describe, expect, it } from 'vitest';
import { sessionFee } from './fee.ts';
import { classify, summarize, type RawTokenAccount } from './scan.ts';

const addr = (n: number): Address => getAddressDecoder().decode(new Uint8Array(32).fill(n));

const OWNER = addr(1);
const MINT = addr(2);
const ACCOUNT = addr(3);
const MIN = 754_475n;
const OLD = 2_039_280n;

type Fields = {
  amount?: bigint;
  state?: AccountState;
  isNative?: bigint;
  closeAuthority?: Address;
  delegate?: Address;
  owner?: Address;
};

function token(fields: Fields = {}) {
  return {
    mint: MINT,
    owner: fields.owner ?? OWNER,
    amount: fields.amount ?? 0n,
    delegate: fields.delegate ?? null,
    state: fields.state ?? AccountState.Initialized,
    isNative: fields.isNative ?? null,
    delegatedAmount: 0n,
    closeAuthority: fields.closeAuthority ?? null,
  };
}

const spl = (fields: Fields = {}, lamports = OLD): RawTokenAccount => ({
  account: ACCOUNT,
  program: 'spl-token',
  lamports,
  data: getTokenEncoder().encode(token(fields)),
});

const t22 = (extensions: ExtensionArgs[], fields: Fields = {}, lamports = OLD): RawTokenAccount => ({
  account: ACCOUNT,
  program: 'token-2022',
  lamports,
  data: getToken2022Encoder().encode({ ...token(fields), extensions: some(extensions) }),
});

const confidential = (balance: number): ExtensionArgs => ({
  __kind: 'ConfidentialTransferAccount',
  approved: true,
  elgamalPubkey: addr(9),
  pendingBalanceLow: new Uint8Array(64),
  pendingBalanceHigh: new Uint8Array(64),
  availableBalance: new Uint8Array(64).fill(balance),
  decryptableAvailableBalance: new Uint8Array(36),
  allowConfidentialCredits: true,
  allowNonConfidentialCredits: true,
  pendingBalanceCreditCounter: 0,
  maximumPendingBalanceCreditCounter: 0,
  expectedPendingBalanceCreditCounter: 0,
  actualPendingBalanceCreditCounter: 0,
});

const outcome = (r: ReturnType<typeof classify>) => ('kind' in r ? `${r.kind} ${r.lamports}` : r.reason);

describe('classify', () => {
  it('closes an empty account for all its lamports', () => {
    expect(outcome(classify(spl(), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
  });

  it('closes an empty account whose close authority is the owner', () => {
    expect(outcome(classify(spl({ closeAuthority: OWNER }), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
  });

  it('withdraws the excess of an account that holds tokens', () => {
    expect(outcome(classify(spl({ amount: 1n }), OWNER, MIN, ACCOUNT))).toBe(`excess ${OLD - MIN}`);
  });

  it('skips an account with tokens already at the minimum', () => {
    expect(outcome(classify(spl({ amount: 1n }, MIN), OWNER, MIN, ACCOUNT))).toBe('nothing-to-reclaim');
    expect(outcome(classify(spl({ amount: 1n }, MIN + 9_999n), OWNER, MIN, ACCOUNT))).toBe('nothing-to-reclaim');
    expect(outcome(classify(spl({ amount: 1n }, MIN + 10_000n), OWNER, MIN, ACCOUNT))).toBe('excess 10000');
  });

  it('skips frozen accounts, empty or not', () => {
    expect(outcome(classify(spl({ state: AccountState.Frozen }), OWNER, MIN, ACCOUNT))).toBe('frozen');
    expect(outcome(classify(spl({ state: AccountState.Frozen, amount: 5n }), OWNER, MIN, ACCOUNT))).toBe('frozen');
  });

  it('falls back to the excess when someone else holds the close authority', () => {
    expect(outcome(classify(spl({ closeAuthority: addr(7) }), OWNER, MIN, ACCOUNT))).toBe(`excess ${OLD - MIN}`);
    expect(outcome(classify(spl({ closeAuthority: addr(7) }, MIN), OWNER, MIN, ACCOUNT))).toBe('not-owner-closable');
  });

  it('closes empty wrapped SOL for all its lamports', () => {
    expect(outcome(classify(spl({ isNative: OLD }), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
    expect(outcome(classify(spl({ isNative: OLD, closeAuthority: addr(7) }), OWNER, MIN, ACCOUNT))).toBe('not-owner-closable');
  });

  describe('wrapped SOL with a balance', () => {
    const WRAPPED = 9_078_776n;
    const wsol = (fields: Fields = {}, reserve = OLD) => spl({ isNative: reserve, amount: WRAPPED, ...fields }, reserve + WRAPPED);

    it('rewraps the associated token account and frees only the old deposit above the minimum', () => {
      const item = classify(wsol(), OWNER, MIN, ACCOUNT);
      expect(item).toMatchObject({ kind: 'rewrap', lamports: OLD - MIN, wrapped: WRAPPED });
    });

    it('frees only the deposit even when unsynced lamports sit in the account', () => {
      const unsynced = { ...wsol(), lamports: OLD + WRAPPED + 123n };
      expect(classify(unsynced, OWNER, MIN, ACCOUNT)).toMatchObject({ kind: 'rewrap', lamports: OLD - MIN, wrapped: WRAPPED });
    });

    it('leaves a wrapped SOL account alone when it is not the associated token account', () => {
      expect(outcome(classify(wsol(), OWNER, MIN, addr(42)))).toBe('wrapped-sol');
    });

    it('leaves it alone when recreating it would drop a delegate or a close authority', () => {
      expect(outcome(classify(wsol({ delegate: addr(7) }), OWNER, MIN, ACCOUNT))).toBe('delegated');
      expect(outcome(classify(wsol({ closeAuthority: addr(7) }), OWNER, MIN, ACCOUNT))).toBe('not-owner-closable');
      expect(outcome(classify(wsol({ closeAuthority: OWNER }), OWNER, MIN, ACCOUNT))).toBe(`rewrap ${OLD - MIN}`);
      expect(outcome(classify(wsol({ state: AccountState.Frozen }), OWNER, MIN, ACCOUNT))).toBe('frozen');
    });

    it('skips it when the freed deposit is dust or nothing', () => {
      expect(outcome(classify(wsol({}, MIN), OWNER, MIN, ACCOUNT))).toBe('nothing-to-reclaim');
      expect(outcome(classify(wsol({}, MIN + 9_999n), OWNER, MIN, ACCOUNT))).toBe('nothing-to-reclaim');
      expect(outcome(classify(wsol({}, MIN + 10_000n), OWNER, MIN, ACCOUNT))).toBe('rewrap 10000');
    });

    it('rewraps a Token-2022 one only when its only extension is ImmutableOwner', () => {
      const t22wsol = (extensions: ExtensionArgs[]) => t22(extensions, { isNative: OLD, amount: WRAPPED }, OLD + WRAPPED);
      expect(outcome(classify(t22wsol([{ __kind: 'ImmutableOwner' }]), OWNER, MIN, ACCOUNT))).toBe(`rewrap ${OLD - MIN}`);
      expect(outcome(classify(t22wsol([]), OWNER, MIN, ACCOUNT))).toBe('wrapped-sol');
      const memo: ExtensionArgs = { __kind: 'MemoTransfer', requireIncomingTransferMemos: true };
      expect(outcome(classify(t22wsol([{ __kind: 'ImmutableOwner' }, memo]), OWNER, MIN, ACCOUNT))).toBe('wrapped-sol');
    });
  });

  it('skips accounts that belong to someone else or do not decode', () => {
    expect(outcome(classify(spl({ owner: addr(8) }), OWNER, MIN, ACCOUNT))).toBe('unsupported');
    expect(outcome(classify({ ...spl(), data: new Uint8Array(10) }, OWNER, MIN, ACCOUNT))).toBe('unsupported');
    expect(outcome(classify(spl({ state: AccountState.Uninitialized }), OWNER, MIN, ACCOUNT))).toBe('unsupported');
  });

  it('closes an empty Token-2022 account with harmless extensions', () => {
    expect(outcome(classify(t22([{ __kind: 'ImmutableOwner' }]), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
  });

  it('does not close a Token-2022 account with withheld fees, but takes its excess', () => {
    const withheld = t22([{ __kind: 'TransferFeeAmount', withheldAmount: 3n }]);
    expect(outcome(classify(withheld, OWNER, MIN, ACCOUNT))).toBe(`excess ${OLD - MIN}`);
    const atMin = t22([{ __kind: 'TransferFeeAmount', withheldAmount: 3n }], {}, MIN);
    expect(outcome(classify(atMin, OWNER, MIN, ACCOUNT))).toBe('withheld-fees');
    expect(outcome(classify(t22([{ __kind: 'TransferFeeAmount', withheldAmount: 0n }]), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
  });

  it('does not close a Token-2022 account with a confidential balance', () => {
    expect(outcome(classify(t22([confidential(1)], {}, MIN), OWNER, MIN, ACCOUNT))).toBe('confidential-balance');
    expect(outcome(classify(t22([confidential(0)]), OWNER, MIN, ACCOUNT))).toBe(`close ${OLD}`);
  });
});

describe('fee', () => {
  it('is 0.999% rounded down', () => {
    expect(sessionFee(0n)).toBe(0n);
    expect(sessionFee(100n)).toBe(0n); // 0.999
    expect(sessionFee(101n)).toBe(1n); // 1.00899
    expect(sessionFee(OLD)).toBe(20_372n); // 20_372.4072
  });

  it('has no cap', () => {
    // 2 SOL: past the point where any cap would bite.
    expect(sessionFee(2_000_000_000n)).toBe(19_980_000n);
    // 10,000 SOL, and the whole u64 range, stay at 0.999%.
    expect(sessionFee(10_000_000_000_000n)).toBe(99_900_000_000n);
    expect(sessionFee(2n ** 64n - 1n)).toBe(((2n ** 64n - 1n) * 999n) / 100_000n);
  });

  it('summarizes gross, fee and net', () => {
    const results = [classify(spl(), OWNER, MIN, ACCOUNT), classify(spl({ amount: 1n }), OWNER, MIN, ACCOUNT), classify(spl({ state: AccountState.Frozen }), OWNER, MIN, ACCOUNT)];
    const scan = summarize(OWNER, results);
    expect(scan.items.map((i) => i.kind)).toEqual(['close', 'excess']);
    expect(scan.skipped.map((s) => s.reason)).toEqual(['frozen']);
    expect(scan.gross).toBe(OLD + OLD - MIN);
    expect(scan.fee + scan.net).toBe(scan.gross);
  });

  it('charges a rewrap on the freed deposit, never on the wrapped balance', () => {
    const wrapped = 3_000_000_000n; // 3 SOL wrapped: a fee on it would be about 0.03 SOL
    const rewrap = classify(spl({ isNative: OLD, amount: wrapped }, OLD + wrapped), OWNER, MIN, ACCOUNT);
    const scan = summarize(OWNER, [rewrap]);
    expect(scan.gross).toBe(OLD - MIN);
    expect(scan.fee).toBe(((OLD - MIN) * 999n) / 100_000n);
  });
});
