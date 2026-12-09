import { handleRpc } from '../../server/rpc.ts';

// Cloudflare Pages Function for POST /api/rpc. RPC_URL is a secret: `wrangler pages secret put RPC_URL`.
export const onRequestPost = ({ request, env }: { request: Request; env: { RPC_URL?: string } }) =>
  handleRpc(request, env.RPC_URL);
