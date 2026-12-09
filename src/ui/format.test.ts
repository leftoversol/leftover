import { expect, test } from 'vitest';
import { count, lamports, short, sol } from './format.ts';

test('sol rounds down and keeps fixed decimals', () => {
  expect(sol(2_039_280n)).toBe('0.002039');
  expect(sol(1_284_746n)).toBe('0.001284');
  expect(sol(0n)).toBe('0.000000');
  expect(sol(999n)).toBe('0.000000');
  expect(sol(1_000_000_000n)).toBe('1.000000');
  expect(sol(12_345_678_901_234n, 4)).toBe('12,345.6789');
  expect(sol(1_500_000_000n, 0)).toBe('1');
});

test('lamports are grouped', () => {
  expect(lamports(2_039_280n)).toBe('2,039,280');
});

test('short keeps both ends', () => {
  expect(short('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU')).toBe('7xKX…gAsU');
  expect(short('abc')).toBe('abc');
});

test('count picks the plural', () => {
  expect(count(1, 'account', 'accounts')).toBe('1 account');
  expect(count(1200, 'account', 'accounts')).toBe('1,200 accounts');
});
