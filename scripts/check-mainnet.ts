// Scans a wallet on mainnet and simulates every batch the app would ask it to sign. Never sends anything.
//
//   CHECK_WALLET=<owner address> FEE_WALLET=<funded system account> PAYER_WALLET=<funded system account> node scripts/check-mainnet.ts
//
// FEE_WALLET must already hold the rent-exempt minimum, or the fee transfer fails like it would on chain.
// PAYER_WALLET is the fee payer, as in production; with signature checks off, any funded system account will do.
// RPC_URL defaults to the public mainnet endpoint.
//
// When the wallet's wrapped SOL associated token account holds a balance but the scan finds nothing to free
// in it (its deposit is already at the current minimum), a rewrap of it is simulated anyway, so the
// close-recreate-refill sequence is checked against the real programs.
import { address, createSolanaRpc, getBase64Decoder, getBase64Encoder, isSome, type Base64EncodedWireTransaction } from '@solana/kit';
import { TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, getTokenDecoder } from '@solana-program/token';
import { buildBatches } from '../src/core/batches.ts';
import { sessionFee } from '../src/core/fee.ts';
import { scan } from '../src/core/scan.ts';
import type { ReclaimBatch, ReclaimItem } from '../src/core/types.ts';

const { CHECK_WALLET, FEE_WALLET, PAYER_WALLET, RPC_URL = 'https://api.mainnet-beta.solana.com' } = process.env;
if (!CHECK_WALLET || !FEE_WALLET || !PAYER_WALLET) throw new Error('set CHECK_WALLET, FEE_WALLET and PAYER_WALLET');
const payer = address(PAYER_WALLET);
const owner = address(CHECK_WALLET);
const feeWallet = address(FEE_WALLET);
const WSOL_MINT = address('So11111111111111111111111111111111111111112');
const rpc = createSolanaRpc(RPC_URL);

const result = await scan(rpc, owner);
console.log(`items ${result.items.length}, skipped ${result.skipped.length}`);
for (const item of result.items) console.log(`  ${item.kind.padEnd(6)} ${item.program.padEnd(10)} ${item.account} ${item.lamports}`);
for (const skip of result.skipped) console.log(`  skip   ${skip.program.padEnd(10)} ${skip.account} ${skip.reason}`);
console.log(`gross ${result.gross} fee ${result.fee} net ${result.net}`);

const { value: latest } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
const [wsolAta] = await findAssociatedTokenPda({ owner, mint: WSOL_MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS });
const { value: before } = await rpc.getMultipleAccounts([owner, feeWallet, wsolAta], { encoding: 'base64' }).send();
const lamportsBefore = before.map((a) => a?.lamports ?? 0n);

async function simulate(label: string, batch: ReclaimBatch) {
  const wire = getBase64Decoder().decode(batch.transaction) as Base64EncodedWireTransaction;
  const { value: sim } = await rpc
    .simulateTransaction(wire, {
      encoding: 'base64',
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'confirmed',
      accounts: { addresses: [owner, feeWallet, wsolAta], encoding: 'base64' },
    })
    .send();
  const after = sim.accounts.map((a) => a?.lamports ?? 0n);
  const gross = batch.items.reduce((sum, item) => sum + item.lamports, 0n);
  // Per-program CU, from the runtime's "Program <id> consumed N of M compute units" log lines (CPIs included).
  const perInstruction = (sim.logs ?? []).flatMap((line) => {
    const m = /^Program (\w+) consumed (\d+) of/.exec(line);
    return m ? [`${m[1].slice(0, 6)}:${m[2]}`] : [];
  });
  console.log(
    `${label}: items ${batch.items.length} bytes ${batch.transaction.length} err ${JSON.stringify(sim.err, (_, v) => (typeof v === 'bigint' ? Number(v) : v))} ` +
      `cu ${sim.unitsConsumed} gross ${gross} fee ${batch.fee} ` +
      `owner delta ${after[0] - lamportsBefore[0]} fee wallet delta ${after[1] - lamportsBefore[1]}`,
  );
  console.log(`  per instruction CU: ${perInstruction.join(' ')}`);
  if (batch.items.some((item) => item.kind === 'rewrap') && sim.accounts[2]) {
    const ata = getTokenDecoder().decode(getBase64Encoder().encode(sim.accounts[2].data[0]));
    const reserve = isSome(ata.isNative) ? ata.isNative.value : null;
    console.log(`  wSOL account after: lamports ${sim.accounts[2].lamports} amount ${ata.amount} reserve ${reserve}`);
  }
  if (sim.err) console.log((sim.logs ?? []).join('\n'));
}

const batches = buildBatches(result, feeWallet, payer, latest);
for (const [i, batch] of batches.entries()) await simulate(`batch ${i}`, batch);
console.log(`batches ${batches.length}, fee sum ${batches.reduce((s, b) => s + b.fee, 0n)} (scan fee ${result.fee})`);

const wsol = before[2];
if (wsol && !result.items.some((item) => item.account === wsolAta)) {
  const token = getTokenDecoder().decode(getBase64Encoder().encode(wsol.data[0]));
  if (isSome(token.isNative) && token.amount > 0n) {
    const minimum = await rpc.getMinimumBalanceForRentExemption(165n).send();
    const freed = token.isNative.value > minimum ? token.isNative.value - minimum : 0n;
    console.log(`wSOL account before: lamports ${wsol.lamports} amount ${token.amount} reserve ${token.isNative.value} minimum ${minimum}`);
    const item: ReclaimItem = { account: wsolAta, mint: WSOL_MINT, program: 'spl-token', kind: 'rewrap', lamports: freed, wrapped: token.amount };
    const fee = sessionFee(freed);
    const [batch] = buildBatches({ owner, items: [item], skipped: [], gross: freed, fee, net: freed - fee }, feeWallet, payer, latest);
    await simulate('forced rewrap', batch);
  }
}
