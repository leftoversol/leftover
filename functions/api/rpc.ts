import { handleRpc } from '../../server/rpc.ts';

// The per-IP rate limit is a WAF rule on the leftoversol.com zone, so the proxy answers only there: on
// *.pages.dev it would run without that limit.
const HOST = 'leftoversol.com';

// Cloudflare Pages Function for POST /api/rpc. RPC_URL is a secret: `wrangler pages secret put RPC_URL`.
export const onRequestPost = ({ request, env }: { request: Request; env: { RPC_URL?: string } }) =>
  new URL(request.url).hostname === HOST
    ? handleRpc(request, env.RPC_URL)
    : Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: `Use https://${HOST}.` } }, { status: 403 });
