import { handleStats, type Kv } from '../../server/stats.ts';

// Cloudflare Pages Function for GET /api/stats. FEE_WALLET is a project variable, RPC_URL the same secret the
// proxy uses, and leftover_stats the KV namespace bound in wrangler.toml.
type Context = { env: { RPC_URL?: string; FEE_WALLET?: string; leftover_stats?: Kv }; waitUntil(task: Promise<unknown>): void };
export const onRequestGet = (context: Context) =>
  handleStats(
    { kv: context.env.leftover_stats, rpcUrl: context.env.RPC_URL, feeWallet: context.env.FEE_WALLET },
    (task) => context.waitUntil(task),
  );
